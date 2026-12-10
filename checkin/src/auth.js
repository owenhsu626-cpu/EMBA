// 共用密碼登入：後台一組（ADMIN_PASSWORD）、工作人員一組（STAFF_PASSWORD）
// Session 為 HMAC 簽章 cookie，金鑰由密碼推導，改密碼即讓舊登入全部失效。
const enc = new TextEncoder();
const COOKIE = 'ck_session';
const HOURS = 14;
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function passwordFor(env, role) {
  const p = role === 'admin' ? env.ADMIN_PASSWORD : role === 'staff' ? env.STAFF_PASSWORD : '';
  return typeof p === 'string' && p.length >= 8 ? p : '';
}
async function key(env, role) {
  const material = await crypto.subtle.digest('SHA-256', enc.encode(`emback:${role}:${passwordFor(env, role)}:${env.SESSION_SECRET || ''}`));
  return crypto.subtle.importKey('raw', material, {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
}
async function sign(env, role, payload) {
  return b64url(await crypto.subtle.sign('HMAC', await key(env, role), enc.encode(payload)));
}
function safeEqual(a, b) {
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function checkPassword(env, role, password) {
  const expected = passwordFor(env, role);
  if (!expected) return false;
  // 比對雜湊，避免長度與時間差洩漏
  const [a, b] = await Promise.all([password, expected].map(v => crypto.subtle.digest('SHA-256', enc.encode(String(v ?? '')))));
  return safeEqual(b64url(a), b64url(b));
}

export async function sessionCookie(env, role) {
  const payload = `${role}.${Date.now() + HOURS * 3600e3}`;
  return `${COOKIE}=${payload}.${await sign(env, role, payload)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${HOURS * 3600}`;
}
export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export async function currentRole(request, env) {
  const raw = request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  if (!raw) return null;
  const [role, exp, sig] = raw.split('.');
  if (!['admin', 'staff'].includes(role) || !passwordFor(env, role) || !(Number(exp) > Date.now())) return null;
  return safeEqual(sig, await sign(env, role, `${role}.${exp}`)) ? role : null;
}
