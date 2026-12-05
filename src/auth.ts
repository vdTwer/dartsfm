/**
 * The shared family password and the sessions it opens.
 *
 * @module
 */

/** Name of the cookie that holds the session token. */
export const SESSION_COOKIE = "darts_session";

/** A session ends one hour after its last request. */
export const SESSION_LIFETIME_MS = 60 * 60 * 1000;

/** The shortest password the settings page accepts. */
export const MIN_PASSWORD_LENGTH = 8;

const ITERATIONS = 600_000; // OWASP's 2023 recommendation for PBKDF2-HMAC-SHA256

/**
 * Hashes a password with PBKDF2-HMAC-SHA256 and a random salt.
 *
 * @returns `pbkdf2$<iterations>$<salt>$<hash>`, salt and hash in base64.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  return ["pbkdf2", ITERATIONS, toBase64(salt), toBase64(hash)].join("$");
}

/** Whether `password` matches a hash made by {@linkcode hashPassword}. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iterations, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2") return false;
  const expected = fromBase64(hash);
  const actual = await derive(password, fromBase64(salt), Number(iterations));
  // Compare every byte so the time taken does not reveal where they differ.
  let difference = actual.length ^ expected.length;
  for (let i = 0; i < Math.min(actual.length, expected.length); i++) difference |= actual[i] ^ expected[i];
  return difference === 0;
}

/** A new random session token. */
export function newSessionToken(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32))).replaceAll(/[+/=]/g, "");
}

async function derive(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}
