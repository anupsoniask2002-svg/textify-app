/**
 * Optional Textify FCM HTTP v1 Push Relay for Cloudflare Workers (100% Free Tier).
 *
 * Why this exists:
 *  - Textify v1.0.8 already ships a built-in native Android background service
 *    (TextifyKeepAliveService + BootReceiver) that receives messages, marks
 *    delivered double-ticks, and rings incoming calls even when swiped from Recents.
 *  - To match WhatsApp with ZERO persistent notification bar icon and instant OS
 *    wakeup via Google Play Services, deploy this Worker on Cloudflare's free plan
 *    (100,000 req/day, no credit card) and enable FCM inside the Android app.
 *
 * Required Cloudflare Worker secrets:
 *  - FIREBASE_PROJECT_ID     (e.g., textify-9ba00)
 *  - FIREBASE_CLIENT_EMAIL   (from Firebase Service Account JSON)
 *  - FIREBASE_PRIVATE_KEY    (from Firebase Service Account JSON)
 *  - RELAY_SHARED_SECRET     (optional guard; verify Firebase ID token before prod!)
 */

let cachedToken = '';
let cachedTokenExpMs = 0;

function base64Url(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getGoogleAccessToken(env) {
  const now = Date.now();
  if (cachedToken && now < cachedTokenExpMs - 60_000) return cachedToken;

  const rawKey = env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n');
  const pemHeader = '-----BEGIN PRIVATE KEY-----';
  const pemFooter = '-----END PRIVATE KEY-----';
  const pemBody = rawKey
    .substring(rawKey.indexOf(pemHeader) + pemHeader.length, rawKey.indexOf(pemFooter))
    .replace(/\s+/g, '');

  const der = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const iat = Math.floor(now / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      iss: env.FIREBASE_CLIENT_EMAIL,
      sub: env.FIREBASE_CLIENT_EMAIL,
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp: iat + 3600,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
    })
  );
  const unsigned = `${header}.${payload}`;
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned)
  );
  const jwt = `${unsigned}.${base64Url(sig)}`;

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
    throw new Error(`OAuth token exchange failed: ${JSON.stringify(data)}`);
  }
  cachedToken = data.access_token;
  cachedTokenExpMs = now + (Number(data.expires_in) || 3600) * 1000;
  return cachedToken;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }
    if (request.method !== 'POST') {
      return new Response('POST { fcmToken, title, body, chatId, isCall }', { status: 405 });
    }
    try {
      const { fcmToken, title, body, chatId = '', isCall = false, senderId = '' } =
        await request.json();
      if (!fcmToken) {
        return new Response(JSON.stringify({ error: 'Missing fcmToken' }), { status: 400 });
      }
      const accessToken = await getGoogleAccessToken(env);
      const fcmRes = await fetch(
        `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token: fcmToken,
              android: { priority: 'HIGH' },
              data: {
                title: String(title || 'Textify'),
                body: String(body || 'New message'),
                chatId: String(chatId),
                isCall: isCall ? '1' : '0',
                senderId: String(senderId),
              },
            },
          }),
        }
      );
      const result = await fcmRes.json();
      return new Response(JSON.stringify({ ok: fcmRes.ok, result }), {
        status: fcmRes.ok ? 200 : fcmRes.status,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  },
};
