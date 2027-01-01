/**
 * The encryption of the diary, with what the browser has built in (Web Crypto). Every entry is encrypted with one random
 * key. That key is kept only in locked form: once with the password, and once with the recovery code. Neither of those,
 * nor the open key, is ever stored or sent.
 */
export type Box = { salt: string; iv: string; box: string };
export type VaultData = { v: 1; rounds: number; password: Box; recovery: Box };
export type Vault = { key_id: string; data: VaultData };
export type Opener = 'password' | 'recovery';
/** What an entry says. All of it is encrypted. */
export type Page = { day: string; text: string };

/** How often the password is hashed, so that guessing is slow. OWASP asks for 600,000 with SHA-256. */
export const ROUNDS = 600_000;
export const SHORTEST = 10;
const SEAL = 'v1.';
/** Encrypted texts are filled up to a multiple of this, so their length says little. */
const BLOCK = 512;

const utf8 = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;
const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
function to64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
const from64 = (text: string): Bytes => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

// Letters that cannot be taken for one another: no I, L, O or U.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 160 random bits, in eight groups of four. */
export const newCode = () =>
  [...random(32)]
    .map((b) => ALPHABET[b & 31])
    .join('')
    .replace(/(.{4})(?=.)/g, '$1-');
const readCode = (text: string) =>
  text
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^0-9A-Z]/g, '');
/** The same password typed on another keyboard has to give the same key. */
const plainSecret = (by: Opener, secret: string) =>
  by === 'recovery' ? readCode(secret) : secret.normalize('NFKC');

async function keyFrom(by: Opener, secret: string, salt: Bytes, rounds: number) {
  const base = await crypto.subtle.importKey('raw', utf8.encode(plainSecret(by, secret)), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
/** A locked key opens only in its own place. */
const place = (by: Opener, keyId: string) => utf8.encode(`diary key ${by} ${keyId}`);
async function lockKey(raw: Bytes, by: Opener, secret: string, keyId: string, rounds: number): Promise<Box> {
  const [salt, iv] = [random(16), random(12)];
  const key = await keyFrom(by, secret, salt, rounds);
  const box = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: place(by, keyId) },
    key,
    raw,
  );
  return { salt: to64(salt), iv: to64(iv), box: to64(new Uint8Array(box)) };
}
/** The raw key, or null when the password or code is wrong. */
async function rawKey({ key_id, data }: Vault, by: Opener, secret: string): Promise<Bytes | null> {
  const { salt, iv, box } = data[by];
  const key = await keyFrom(by, secret, from64(salt), data.rounds);
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: from64(iv), additionalData: place(by, key_id) },
        key,
        from64(box),
      ),
    );
  } catch {
    return null;
  }
}
/** Scripts can use the open key, but not read it out. */
const usable = (raw: Bytes) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function newVault(password: string, code: string, rounds = ROUNDS) {
  const raw = random(32);
  const key_id = crypto.randomUUID();
  const [byPassword, byCode] = await Promise.all([
    lockKey(raw, 'password', password, key_id, rounds),
    lockKey(raw, 'recovery', code, key_id, rounds),
  ]);
  const vault: Vault = { key_id, data: { v: 1, rounds, password: byPassword, recovery: byCode } };
  const key = await usable(raw);
  raw.fill(0);
  return { vault, key };
}
export async function openVault(vault: Vault, by: Opener, secret: string): Promise<CryptoKey | null> {
  const raw = await rawKey(vault, by, secret);
  if (!raw) return null;
  const key = await usable(raw);
  raw.fill(0);
  return key;
}
/** The same key behind a new password or a new recovery code. Entries stay as they are. */
export async function relock(
  vault: Vault,
  by: Opener,
  secret: string,
  change: { what: Opener; to: string },
): Promise<Vault | null> {
  const raw = await rawKey(vault, by, secret);
  if (!raw) return null;
  const box = await lockKey(raw, change.what, change.to, vault.key_id, vault.data.rounds);
  raw.fill(0);
  return { ...vault, data: { ...vault.data, [change.what]: box } };
}

const PURPOSE = utf8.encode('diary entry v1');
export async function seal(key: CryptoKey, page: Page): Promise<string> {
  const said = utf8.encode(JSON.stringify(page));
  const filled = new Uint8Array(Math.ceil((said.length + 1) / BLOCK) * BLOCK).fill(32);
  filled.set(said);
  const iv = random(12);
  const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: PURPOSE }, key, filled);
  return `${SEAL}${to64(iv)}.${to64(new Uint8Array(box))}`;
}
/** What an entry says, or null when it was damaged or belongs to another key. */
export async function unseal(key: CryptoKey, sealed: string): Promise<Page | null> {
  if (!sealed.startsWith(SEAL)) return null;
  const [iv = '', box = ''] = sealed.slice(SEAL.length).split('.');
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: from64(iv), additionalData: PURPOSE },
      key,
      from64(box),
    );
    return JSON.parse(new TextDecoder().decode(plain)) as Page;
  } catch {
    return null;
  }
}
