const utf8 = new TextEncoder();
export const bytes = (text) => utf8.encode(text);
export const b64 = (data) =>
  btoa(Array.from(new Uint8Array(data), (n) => String.fromCharCode(n)).join(''));
const raw = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
export const url64 = (data) =>
  b64(data).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const fromUrl = (text) => raw(text.replaceAll('-', '+').replaceAll('_', '/'));
/**
 * The HKDF salt for every key derived from BOOKING_KEY, in every deployment. It is not a secret.
 * It carries the name of the first deployment, book.ivannovak.com; changing it would invalidate
 * every manage link, offer and pass already issued, and every sealed refresh token.
 */
const KEY_SALT = 'ivannovak-booking-v1';

export async function keys(encoded) {
  const secret = raw(encoded);
  if (secret.length !== 32) throw Error('Invalid server key');
  const root = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  function derive(purpose, algorithm, ops) {
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: bytes(KEY_SALT), info: bytes(purpose) },
      root,
      algorithm,
      false,
      ops,
    );
  }
  const [signing, storage] = await Promise.all([
    derive('sign', { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign', 'verify']),
    derive('grant storage', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt']),
  ]);
  return { signing, storage };
}
export async function sign(key, purpose, value) {
  return url64(await crypto.subtle.sign('HMAC', key, bytes(purpose + '\0' + value)));
}
export async function verify(key, purpose, value, signature) {
  return (
    /^[A-Za-z0-9_-]{43}$/.test(signature) &&
    crypto.subtle.verify('HMAC', key, fromUrl(signature), bytes(purpose + '\0' + value))
  );
}
export async function seal(key, label, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: bytes(label) },
    key,
    bytes(text),
  );
  return b64(iv) + '.' + b64(cipher);
}
export async function unseal(key, label, text) {
  const [iv, cipher] = text.split('.');
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: raw(iv), additionalData: bytes(label) },
      key,
      raw(cipher),
    ),
  );
}
