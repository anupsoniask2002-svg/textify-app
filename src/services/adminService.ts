import { FCM_RELAY_URL } from './pushRelay';

/**
 * Admin Panel client for Textify v1.1.6.
 *
 * Security model:
 *  - ZERO passwords or secrets are ever stored in this repo or APK.
 *  - Login verifies against encrypted Cloudflare Worker secrets (ADMIN_PASSWORD_HASH or ADMIN_PASSWORD).
 *  - Session token lives in React memory ONLY (cleared immediately on logout or app close).
 *  - Server exposes strictly user directory + delete-user endpoints — ZERO access to chats or messages.
 */

export interface AdminUserRow {
  uid: string;
  name: string;
  username: string;
  email: string;
  deleted: boolean;
  online: boolean;
  createdAt?: string;
  lastSeen?: string;
}

export interface AdminDeleteResult {
  ok: boolean;
  uid: string;
  authDeleted: boolean;
  profileWiped: boolean;
  usernameReleased: boolean;
  devicesRemoved: number;
}

function requireBaseUrl(): string {
  if (!FCM_RELAY_URL) {
    throw new Error('Admin backend URL is not configured.');
  }
  return FCM_RELAY_URL;
}

export async function adminLogin(username: string, password: string): Promise<{ token: string; expiresAt: number }> {
  const base = requireBaseUrl();
  const res = await fetch(`${base}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.trim(), password }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    token?: string;
    expiresAt?: number;
    error?: string;
  };
  if (!res.ok || !data.token) {
    throw new Error(data.error || `Admin login failed (${res.status}).`);
  }
  return { token: data.token, expiresAt: data.expiresAt ?? Date.now() + 2 * 60 * 60 * 1000 };
}

export async function adminListUsers(token: string): Promise<AdminUserRow[]> {
  const base = requireBaseUrl();
  const res = await fetch(`${base}/admin/users`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    users?: AdminUserRow[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Could not load users (${res.status}).`);
  }
  return Array.isArray(data.users) ? data.users : [];
}

export async function adminDeleteUser(token: string, uid: string): Promise<AdminDeleteResult> {
  const base = requireBaseUrl();
  const res = await fetch(`${base}/admin/delete-user`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ uid }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminDeleteResult> & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Could not delete user (${res.status}).`);
  }
  return {
    ok: true,
    uid: data.uid || uid,
    authDeleted: Boolean(data.authDeleted),
    profileWiped: Boolean(data.profileWiped),
    usernameReleased: Boolean(data.usernameReleased),
    devicesRemoved: Number(data.devicesRemoved ?? 0),
  };
}
