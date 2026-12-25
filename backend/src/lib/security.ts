import { createHash, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 128 * 2 ** 20 };
const derive = (password: string, salt: Buffer, o: ScryptOptions) => new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, o, (e, key) => e ? no(e) : ok(key)));

export async function hashPassword(password: string) {
  const salt = randomBytes(16), key = await derive(password, salt, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}
let decoy: Promise<string> | undefined;
/** With no stored hash it still does the same work, so timing does not reveal which emails have accounts. */
export async function checkPassword(password: string, stored: string | undefined) {
  const [, N, r, p, salt, key] = (stored ?? await (decoy ??= hashPassword(randomUUID()))).split('$');
  const expected = Buffer.from(key, 'base64url');
  const actual = await derive(password, Buffer.from(salt, 'base64url'), { N: +N, r: +r, p: +p, maxmem: COST.maxmem });
  return timingSafeEqual(expected, actual) && stored !== undefined;
}
export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const sign = (text: string, secret: string) => createHmac('sha256', secret).update(text).digest('base64url');
export function signatureMatches(text: string, signature: string, secret: string) {
  const a = Buffer.from(sign(text, secret)), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const PASS_SECONDS = 30;
export interface PassCode { id: string; userId: string; expires: number }
export function issuePassCode(userId: string, now: Date, secret: string) {
  const expires = now.getTime() + PASS_SECONDS * 1000;
  const body = Buffer.from(JSON.stringify([randomUUID(), userId, expires])).toString('base64url');
  return { code: `FV1.${body}.${sign(`FV1.${body}`, secret)}`, expiresAt: new Date(expires).toISOString() };
}
export function readPassCode(code: string, secret: string): PassCode | null {
  const [version, body, signature, extra] = code.split('.');
  if (version !== 'FV1' || !body || !signature || extra !== undefined || !signatureMatches(`FV1.${body}`, signature, secret)) return null;
  const [id, userId, expires] = JSON.parse(Buffer.from(body, 'base64url').toString());
  return { id, userId, expires };
}
