// Hashes, keys and signatures. Shared by both editions of the game.
const { subtle } = globalThis.crypto;
const bytes = (text) => new TextEncoder().encode(text);
export const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const fromB64 = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

// JSON with sorted keys, so the same turn always gives the same bytes to hash and sign.
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function sha256(text) {
  return [...new Uint8Array(await subtle.digest('SHA-256', bytes(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const EC = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };
export const createKeys = () => subtle.generateKey(EC, false, ['sign', 'verify']); // the private key cannot be exported
export const publicKey = async (keys) => toB64(await subtle.exportKey('raw', keys.publicKey));
export const playerId = async (key) => (await sha256(key)).slice(0, 10);
export const signText = async (keys, text) => toB64(await subtle.sign(SIGN, keys.privateKey, bytes(text)));
export async function textSigned(key, sig, text) {
  try {
    const open = await subtle.importKey('raw', fromB64(key), EC, false, ['verify']);
    return await subtle.verify(SIGN, open, fromB64(sig), bytes(text));
  } catch {
    return false;
  }
}
