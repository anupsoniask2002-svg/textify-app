/**
 * Textify FCM HTTP v1 Push Relay — Cloudflare Workers (100% Free Tier, no card)
 *
 * Security design:
 *  - Verifies caller's Firebase Auth ID Token cryptographically against Google's
 *    public RS256 JWKs (securetoken@system.gserviceaccount.com).
 *  - NEVER accepts client-supplied FCM tokens, sender names, or message bodies.
 *  - Reads chats/{chatId}/messages/{msgId} or calls/{callId} server-side via
 *    Firestore REST using Service Account OAuth2 to verify membership/ownership.
 *  - Enforces each recipient's blockedIds list server-side.
 *  - Reads recipient FCM tokens from owner-only users/{uid}/devices/{deviceId}.
 *  - Sends high-priority DATA-ONLY FCM HTTP v1 messages so TextifyMessagingService
 *    wakes in Doze/closed/Recents-removed state, posts alerts respecting user prefs,
 *    deduplicates via notified_keys, and marks delivered double-ticks via WorkManager.
 *  - Automatically deletes stale/UNREGISTERED tokens from Firestore.
 *
 * Required Cloudflare Worker secrets:
 *  - FIREBASE_PROJECT_ID     (e.g., textify-9ba00)
 *  - FIREBASE_CLIENT_EMAIL   (from Firebase Service Account JSON)
 *  - FIREBASE_PRIVATE_KEY    (from Firebase Service Account JSON; \n escaped ok)
 *
 * Optional encrypted secrets for Admin Panel (ZERO message-reading endpoints!):
 *  - ADMIN_PASSWORD_HASH     (recommended: "sha256$<salt>$<hex>")
 *    OR ADMIN_PASSWORD       (encrypted Cloudflare secret; compared via constant-time SHA-256)
 *  - ADMIN_SESSION_SECRET    (optional HMAC key for 2h admin session tokens)
 */

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

let cachedOAuthToken = '';
let cachedOAuthExpMs = 0;
let cachedJwks = null;
let cachedJwksExpMs = 0;
const adminFailedAttempts = new Map();

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Bytes(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return new Uint8Array(buf);
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function verifyAdminPassword(env, suppliedPassword) {
  const pw = String(suppliedPassword || '');
  if (!pw) return false;

  const hashCfg = String(env.ADMIN_PASSWORD_HASH || '').trim();
  if (hashCfg) {
    // Expected format: sha256$<salt>$<hex>
    const parts = hashCfg.split('$');
    if (parts.length !== 3 || parts[0] !== 'sha256' || !parts[1] || !parts[2]) return false;
    const expectedHex = parts[2].toLowerCase();
    const actualHex = bytesToHex(await sha256Bytes(`${parts[1]}:${pw}`));
    return timingSafeEqualBytes(
      new TextEncoder().encode(actualHex),
      new TextEncoder().encode(expectedHex)
    );
  }

  const plainSecret = String(env.ADMIN_PASSWORD || '');
  if (plainSecret) {
    const [a, b] = await Promise.all([sha256Bytes(pw), sha256Bytes(plainSecret)]);
    return timingSafeEqualBytes(a, b);
  }

  return false;
}

function isAdminConfigured(env) {
  return Boolean(
    String(env.ADMIN_PASSWORD_HASH || '').trim() || String(env.ADMIN_PASSWORD || '')
  );
}

async function getAdminSigningKey(env) {
  const raw =
    String(env.ADMIN_SESSION_SECRET || '') ||
    `${env.FIREBASE_PRIVATE_KEY || ''}|${env.ADMIN_PASSWORD_HASH || env.ADMIN_PASSWORD || ''}|textify-admin-v1`;
  const digest = await sha256Bytes(raw);
  return crypto.subtle.importKey(
    'raw',
    digest,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function issueAdminToken(env) {
  const expiresAt = Date.now() + 2 * 60 * 60 * 1000;
  const payloadB64 = base64UrlEncode(JSON.stringify({ role: 'admin', exp: expiresAt }));
  const key = await getAdminSigningKey(env);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return { token: `${payloadB64}.${base64UrlEncode(sig)}`, expiresAt };
}

async function verifyAdminToken(authHeader, env) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing admin session token');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) throw new Error('Malformed admin token');
  const key = await getAdminSigningKey(env);
  const sigBytes = base64UrlDecode(parts[1]);
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    new TextEncoder().encode(parts[0])
  );
  if (!valid) throw new Error('Invalid admin session token');
  const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
  if (payload.role !== 'admin' || typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
    throw new Error('Admin session expired');
  }
}

async function fsPatchDoc(projectId, accessToken, docPath, fields, maskPaths) {
  const mask = maskPaths.map((p) => `updateMask.fieldPaths=${encodeURIComponent(p)}`).join('&');
  const res = await fetch(`${fsBase(projectId)}/${docPath}?${mask}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  return res.ok;
}

async function deleteFirebaseAuthUser(projectId, accessToken, uid) {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:delete`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ localId: uid }),
    }
  );
  if (res.ok) return true;
  const body = await res.json().catch(() => ({}));
  const msg = String(body?.error?.message || '');
  // Treat already-absent Auth user as cleanly deleted
  return msg.includes('USER_NOT_FOUND');
}

function jsonRes(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function getGoogleJwks() {
  const now = Date.now();
  if (cachedJwks && now < cachedJwksExpMs) return cachedJwks;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error(`Failed to fetch Google JWKs (${res.status})`);
  const data = await res.json();
  cachedJwks = data.keys || [];
  cachedJwksExpMs = now + 60 * 60 * 1000;
  return cachedJwks;
}

async function verifyFirebaseIdToken(authHeader, projectId) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing Bearer token');
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');

  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
  if (header.alg !== 'RS256' || !header.kid) throw new Error('Unsupported JWT alg');

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.aud !== projectId) throw new Error('Invalid token audience');
  if (payload.iss !== expectedIss) throw new Error('Invalid token issuer');
  if (!payload.sub || typeof payload.sub !== 'string') throw new Error('Missing token subject');
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) throw new Error('Token expired');
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) throw new Error('Invalid iat');

  const keys = await getGoogleJwks();
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    cachedJwksExpMs = 0;
    const fresh = await getGoogleJwks();
    jwk = fresh.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new Error('Signing key not found');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const sig = base64UrlDecode(parts[2]);
  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sig, signedData);
  if (!valid) throw new Error('Invalid JWT signature');

  return { uid: payload.sub, emailVerified: Boolean(payload.email_verified) };
}

async function getGoogleAccessToken(env) {
  const now = Date.now();
  if (cachedOAuthToken && now < cachedOAuthExpMs - 60_000) return cachedOAuthToken;

  const rawKey = String(env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  const pemHeader = '-----BEGIN PRIVATE KEY-----';
  const pemFooter = '-----END PRIVATE KEY-----';
  const start = rawKey.indexOf(pemHeader);
  const end = rawKey.indexOf(pemFooter);
  if (start === -1 || end === -1) {
    throw new Error('FIREBASE_PRIVATE_KEY is missing or malformed');
  }
  const pemBody = rawKey.slice(start + pemHeader.length, end).replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const iat = Math.floor(now / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: env.FIREBASE_CLIENT_EMAIL,
      sub: env.FIREBASE_CLIENT_EMAIL,
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp: iat + 3600,
      scope:
        'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
    })
  );
  const unsigned = `${header}.${payload}`;
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned)
  );
  const jwt = `${unsigned}.${base64UrlEncode(sig)}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`OAuth token exchange failed (${res.status})`);
  }
  cachedOAuthToken = data.access_token;
  cachedOAuthExpMs = now + (Number(data.expires_in) || 3600) * 1000;
  return cachedOAuthToken;
}

function fsBase(projectId) {
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
}

async function fsGetDoc(projectId, accessToken, docPath) {
  const res = await fetch(`${fsBase(projectId)}/${docPath}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore GET ${docPath} failed (${res.status})`);
  return res.json();
}

async function fsListDocs(projectId, accessToken, colPath) {
  const res = await fetch(`${fsBase(projectId)}/${colPath}?pageSize=50`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return [];
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.documents) ? data.documents : [];
}

async function fsDeleteDoc(projectId, accessToken, fullName) {
  const url = `https://firestore.googleapis.com/v1/${fullName}`;
  await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => {});
}

function strField(fields, key) {
  return fields?.[key]?.stringValue || '';
}

function boolField(fields, key, fallback = false) {
  if (typeof fields?.[key]?.booleanValue === 'boolean') return fields[key].booleanValue;
  return fallback;
}

function numField(fields, key) {
  const v = fields?.[key];
  if (!v) return 0;
  if (v.integerValue !== undefined) return Number(v.integerValue) || 0;
  if (v.doubleValue !== undefined) return Number(v.doubleValue) || 0;
  return 0;
}

function stringArrayField(fields, key) {
  const vals = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(vals)) return [];
  return vals.map((x) => x.stringValue).filter((x) => typeof x === 'string' && x.length > 0);
}

function participantNameFromChat(chatFields, senderUid) {
  const map = chatFields?.participantProfiles?.mapValue?.fields;
  return map?.[senderUid]?.mapValue?.fields?.name?.stringValue || '';
}

function deriveMessagePreview(msgFields) {
  const text = strField(msgFields, 'text');
  if (text) return text.slice(0, 180);
  if (strField(msgFields, 'stickerId')) return 'Sticker';
  const att = msgFields?.attachment?.mapValue?.fields;
  if (att) {
    const kind = strField(att, 'kind');
    if (kind === 'audio') {
      const dur = strField(att, 'duration') || strField(att, 'fileSize');
      return dur ? `Voice note (${dur})` : 'Voice note';
    }
    const fileName = strField(att, 'fileName');
    return fileName ? `File: ${fileName}`.slice(0, 180) : 'Attachment';
  }
  return 'New message';
}

async function sendFcmDataPush(projectId, accessToken, fcmToken, dataMap, ttlSec) {
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token: fcmToken,
          android: {
            priority: 'HIGH',
            ttl: `${ttlSec}s`,
          },
          data: dataMap,
        },
      }),
    }
  );
  const body = await res.json().catch(() => ({}));
  const errCode =
    body?.error?.details?.find((d) => d.errorCode)?.errorCode || body?.error?.status || '';
  const stale =
    res.status === 404 ||
    errCode === 'UNREGISTERED' ||
    errCode === 'INVALID_ARGUMENT' &&
      JSON.stringify(body).toLowerCase().includes('registration token');
  return { ok: res.ok, status: res.status, stale, errCode };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      return jsonRes({
        ok: true,
        service: 'textify-fcm-relay',
        version: '1.1.6',
        project: env.FIREBASE_PROJECT_ID || '',
        configured: Boolean(
          env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY
        ),
        adminConfigured: isAdminConfigured(env),
      });
    }

    // -----------------------------------------------------------------------
    // Admin Panel endpoints — STRICTLY users management ONLY (ZERO message access!)
    // -----------------------------------------------------------------------
    if (url.pathname === '/admin/login' && request.method === 'POST') {
      if (!isAdminConfigured(env)) {
        return jsonRes(
          { error: 'Admin password secret is not configured yet in Cloudflare Worker.' },
          503
        );
      }
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const now = Date.now();
      const rec = adminFailedAttempts.get(ip) || { count: 0, lockedUntil: 0 };
      if (rec.lockedUntil > now) {
        return jsonRes({ error: 'Too many failed attempts. Wait 5 minutes and try again.' }, 429);
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonRes({ error: 'Invalid JSON body' }, 400);
      }
      const uname = String(body?.username || '').trim().toLowerCase();
      const pw = String(body?.password || '');
      const ok = uname === 'admin' && (await verifyAdminPassword(env, pw));
      if (!ok) {
        rec.count += 1;
        if (rec.count >= 5) {
          rec.lockedUntil = now + 5 * 60 * 1000;
          rec.count = 0;
        }
        adminFailedAttempts.set(ip, rec);
        return jsonRes({ error: 'Invalid Admin credentials.' }, 401);
      }
      adminFailedAttempts.delete(ip);
      const session = await issueAdminToken(env);
      return jsonRes({ ok: true, token: session.token, expiresAt: session.expiresAt });
    }

    if (url.pathname === '/admin/users' && request.method === 'GET') {
      if (!isAdminConfigured(env)) {
        return jsonRes({ error: 'Admin password secret is not configured.' }, 503);
      }
      try {
        await verifyAdminToken(request.headers.get('Authorization'), env);
      } catch (err) {
        return jsonRes({ error: err.message }, 401);
      }
      const projectId = env.FIREBASE_PROJECT_ID;
      if (!projectId || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
        return jsonRes({ error: 'Worker Firebase secrets not configured' }, 500);
      }
      try {
        const accessToken = await getGoogleAccessToken(env);
        const docs = [];
        let pageToken = '';
        for (let page = 0; page < 5; page += 1) {
          const qs = pageToken
            ? `?pageSize=200&pageToken=${encodeURIComponent(pageToken)}`
            : '?pageSize=200';
          const res = await fetch(`${fsBase(projectId)}/users${qs}`, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (!res.ok) throw new Error(`Firestore list users failed (${res.status})`);
          const data = await res.json();
          if (Array.isArray(data.documents)) docs.push(...data.documents);
          if (!data.nextPageToken) break;
          pageToken = data.nextPageToken;
        }
        // Explicitly return ONLY non-message profile metadata (never chats/messages!)
        const users = docs
          .map((d) => {
            const f = d.fields || {};
            const uid = String(d.name || '').split('/').pop() || strField(f, 'uid');
            return {
              uid,
              name: strField(f, 'name') || 'Textify User',
              username: strField(f, 'username') || '',
              email: strField(f, 'email') || '',
              deleted: boolField(f, 'deleted', false),
              online: boolField(f, 'online', false),
              createdAt: f.createdAt?.timestampValue || '',
              lastSeen: f.lastSeen?.timestampValue || '',
            };
          })
          .sort((a, b) => Number(a.deleted) - Number(b.deleted) || a.name.localeCompare(b.name));
        return jsonRes({ ok: true, users });
      } catch (err) {
        return jsonRes({ error: err.message || 'Failed to list users' }, 500);
      }
    }

    if (url.pathname === '/admin/delete-user' && request.method === 'POST') {
      if (!isAdminConfigured(env)) {
        return jsonRes({ error: 'Admin password secret is not configured.' }, 503);
      }
      try {
        await verifyAdminToken(request.headers.get('Authorization'), env);
      } catch (err) {
        return jsonRes({ error: err.message }, 401);
      }
      const projectId = env.FIREBASE_PROJECT_ID;
      if (!projectId || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
        return jsonRes({ error: 'Worker Firebase secrets not configured' }, 500);
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonRes({ error: 'Invalid JSON body' }, 400);
      }
      const targetUid = String(body?.uid || '').trim();
      if (!targetUid || targetUid.includes('/') || targetUid.length > 128) {
        return jsonRes({ error: 'Valid target uid required' }, 400);
      }
      try {
        const accessToken = await getGoogleAccessToken(env);
        const userDoc = await fsGetDoc(projectId, accessToken, `users/${encodeURIComponent(targetUid)}`);
        const oldSlug = userDoc?.fields
          ? strField(userDoc.fields, 'usernameKey') ||
            strField(userDoc.fields, 'username').replace(/^@+/, '').toLowerCase()
          : '';

        // 1) Delete Firebase Auth account (prevents login permanently)
        const authDeleted = await deleteFirebaseAuthUser(projectId, accessToken, targetUid);

        // 2) Wipe & tombstone Firestore user profile (friends see "Deleted Account")
        const profileWiped = await fsPatchDoc(
          projectId,
          accessToken,
          `users/${encodeURIComponent(targetUid)}`,
          {
            deleted: { booleanValue: true },
            online: { booleanValue: false },
            name: { stringValue: 'Deleted Account' },
            username: { stringValue: '' },
            usernameKey: { stringValue: '' },
            email: { stringValue: '' },
            avatar: { stringValue: '' },
            bio: { stringValue: '' },
            blockedIds: { arrayValue: { values: [] } },
          },
          ['deleted', 'online', 'name', 'username', 'usernameKey', 'email', 'avatar', 'bio', 'blockedIds']
        );

        // 3) Release @username reservation if owned by this user
        let usernameReleased = false;
        if (oldSlug && !oldSlug.includes('/')) {
          const unameDoc = await fsGetDoc(projectId, accessToken, `usernames/${encodeURIComponent(oldSlug)}`);
          if (unameDoc && strField(unameDoc.fields, 'uid') === targetUid && unameDoc.name) {
            await fsDeleteDoc(projectId, accessToken, unameDoc.name);
            usernameReleased = true;
          }
        }

        // 4) Remove all FCM device tokens so pushes stop immediately
        const devices = await fsListDocs(
          projectId,
          accessToken,
          `users/${encodeURIComponent(targetUid)}/devices`
        );
        for (const dev of devices) {
          if (dev.name) await fsDeleteDoc(projectId, accessToken, dev.name);
        }

        // NOTE: Never reads or returns any chats or messages!
        return jsonRes({
          ok: true,
          uid: targetUid,
          authDeleted,
          profileWiped,
          usernameReleased,
          devicesRemoved: devices.length,
        });
      } catch (err) {
        return jsonRes({ error: err.message || 'Delete user failed' }, 500);
      }
    }
    if (request.method !== 'POST' || (url.pathname !== '/send' && url.pathname !== '/')) {
      return jsonRes({ error: 'Use POST /send with Firebase Bearer ID token' }, 405);
    }

    const projectId = env.FIREBASE_PROJECT_ID;
    if (!projectId || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
      return jsonRes({ error: 'Worker Firebase secrets not configured' }, 500);
    }

    let caller;
    try {
      caller = await verifyFirebaseIdToken(request.headers.get('Authorization'), projectId);
    } catch (err) {
      return jsonRes({ error: `Unauthorized: ${err.message}` }, 401);
    }

    let reqBody;
    try {
      reqBody = await request.json();
    } catch {
      return jsonRes({ error: 'Invalid JSON body' }, 400);
    }

    const kind = reqBody?.kind === 'call' ? 'call' : 'message';
    try {
      const accessToken = await getGoogleAccessToken(env);
      const recipients = [];
      let dataPayload = null;
      let ttlSec = 28 * 24 * 3600;

      if (kind === 'message') {
        const chatId = String(reqBody.chatId || '').trim();
        const msgId = String(reqBody.msgId || '').trim();
        if (!chatId || !msgId || chatId.includes('/') || msgId.includes('/')) {
          return jsonRes({ error: 'Valid chatId and msgId required' }, 400);
        }

        const [chatDoc, msgDoc] = await Promise.all([
          fsGetDoc(projectId, accessToken, `chats/${encodeURIComponent(chatId)}`),
          fsGetDoc(
            projectId,
            accessToken,
            `chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(msgId)}`
          ),
        ]);
        if (!chatDoc || !msgDoc) {
          // 404 tells sender's persistent retry queue the offline write hasn't synced yet
          return jsonRes({ error: 'Chat or message not yet available in Firestore' }, 404);
        }

        const chatFields = chatDoc.fields || {};
        const msgFields = msgDoc.fields || {};
        const participants = stringArrayField(chatFields, 'participants');
        if (!participants.includes(caller.uid)) {
          return jsonRes({ error: 'Caller is not a participant in this chat' }, 403);
        }
        if (strField(msgFields, 'senderId') !== caller.uid) {
          return jsonRes({ error: 'Message senderId mismatch' }, 403);
        }

        const isGroup = boolField(chatFields, 'isGroup', false);
        const senderName =
          strField(msgFields, 'senderName') ||
          participantNameFromChat(chatFields, caller.uid) ||
          'Textify';
        const groupName = strField(chatFields, 'groupName') || 'Group';
        const preview = deriveMessagePreview(msgFields);

        participants.forEach((uid) => {
          if (uid !== caller.uid) recipients.push(uid);
        });

        dataPayload = {
          type: 'message',
          chatId,
          msgId,
          callId: '',
          senderId: caller.uid,
          title: isGroup ? groupName : senderName,
          body: isGroup ? `${senderName}: ${preview}` : preview,
          isCall: '0',
          ts: String(Date.now()),
        };
      } else {
        const callId = String(reqBody.callId || '').trim();
        if (!callId || callId.includes('/')) {
          return jsonRes({ error: 'Valid callId required' }, 400);
        }
        const callDoc = await fsGetDoc(
          projectId,
          accessToken,
          `calls/${encodeURIComponent(callId)}`
        );
        if (!callDoc) {
          return jsonRes({ error: 'Call doc not yet available in Firestore' }, 404);
        }
        const f = callDoc.fields || {};
        if (strField(f, 'callerId') !== caller.uid) {
          return jsonRes({ error: 'Caller mismatch' }, 403);
        }
        const status = strField(f, 'status');
        if (status !== 'ringing') {
          return jsonRes({ ok: true, skipped: 'call_not_ringing', sent: 0 });
        }
        const createdAtMs = numField(f, 'callerCreatedAt');
        if (createdAtMs > 0 && Date.now() - createdAtMs > 120_000) {
          return jsonRes({ ok: true, skipped: 'call_expired', sent: 0 });
        }
        const calleeId = strField(f, 'calleeId');
        const callerName = (strField(f, 'callerName') || 'Friend').slice(0, 100);
        const callerHandle = (strField(f, 'callerHandle') || '@friend').slice(0, 60);
        const callType = strField(f, 'type') === 'video' ? 'video' : 'voice';
        if (calleeId && calleeId !== caller.uid) recipients.push(calleeId);
        ttlSec = 60;
        dataPayload = {
          type: 'call',
          chatId: '',
          msgId: '',
          callId,
          senderId: caller.uid,
          callerName,
          callerHandle,
          callType,
          title: `Incoming ${callType} call`,
          body: `${callerName} is calling you…`,
          isCall: '1',
          ts: String(createdAtMs || Date.now()),
        };
      }

      let sent = 0;
      let pruned = 0;
      let skippedBlocked = 0;
      let totalTokens = 0;

      for (const recipientUid of recipients) {
        const userDoc = await fsGetDoc(
          projectId,
          accessToken,
          `users/${encodeURIComponent(recipientUid)}`
        );
        if (!userDoc || boolField(userDoc.fields, 'deleted', false)) continue;
        const blockedIds = stringArrayField(userDoc.fields, 'blockedIds');
        if (blockedIds.includes(caller.uid)) {
          skippedBlocked += 1;
          continue;
        }

        const deviceDocs = await fsListDocs(
          projectId,
          accessToken,
          `users/${encodeURIComponent(recipientUid)}/devices`
        );
        for (const dev of deviceDocs) {
          const df = dev.fields || {};
          const fcmToken = strField(df, 'token');
          if (!fcmToken) continue;
          if (kind === 'call' && !boolField(df, 'callAlerts', true)) continue;
          totalTokens += 1;

          const result = await sendFcmDataPush(
            projectId,
            accessToken,
            fcmToken,
            dataPayload,
            ttlSec
          );
          if (result.ok) {
            sent += 1;
          } else if (result.stale && dev.name) {
            await fsDeleteDoc(projectId, accessToken, dev.name);
            pruned += 1;
          }
        }
      }

      return jsonRes({ ok: true, kind, sent, pruned, skippedBlocked, totalTokens });
    } catch (err) {
      return jsonRes({ error: err.message || 'Relay failed' }, 500);
    }
  },
};
