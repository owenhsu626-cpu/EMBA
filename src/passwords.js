const iterations = 100000;
const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
export function validPassword(password) {
  return typeof password === 'string' && password.length >= 12 && password.length <= 128;
}
async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations}, key, 256));
}
export async function passwordHash(password) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(32)));
  return `pbkdf2-sha256$${iterations}$${salt}$${hex(await derive(password, salt))}`;
}
export async function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || password.length > 128) return false;
  const [algorithm, count, salt, expected] = String(encoded || '').split('$');
  if (algorithm !== 'pbkdf2-sha256' || Number(count) !== iterations || !/^[a-f0-9]{64}$/.test(salt || '') || !/^[a-f0-9]{64}$/.test(expected || '')) return false;
  const actual = hex(await derive(password, salt));
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}
