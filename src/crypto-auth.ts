import crypto from 'node:crypto';

const REPLAY_WINDOW_SECONDS = 300;
const seenNonces = new Map<string, number>();

function pruneNonces(nowSec: number): void {
  if (seenNonces.size < 256) return;
  for (const [key, exp] of seenNonces) {
    if (exp <= nowSec) seenNonces.delete(key);
  }
}

export function normalizeMac(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-F]/g, '');
  if (cleaned.length !== 12) return '';
  return cleaned.match(/.{1,2}/g)!.join(':');
}

export function computeRouterHmac(
  secretKey: string,
  routerId: string,
  timestampSec: string,
  nonce: string,
  method: string,
  pathName: string,
  rawBody: string,
): string {
  const bodyHash = crypto.createHash('sha256').update(rawBody, 'utf8').digest('hex');
  const canonical = `${routerId}\n${timestampSec}\n${nonce}\n${method.toUpperCase()}\n${pathName}\n${bodyHash}`;
  return crypto.createHmac('sha256', secretKey).update(canonical, 'utf8').digest('hex');
}

export function verifyRouterHmacRequest(params: {
  secretKey: string;
  routerId: string;
  timestampHeader: string;
  nonceHeader: string;
  signatureHeader: string;
  method: string;
  pathName: string;
  rawBody: string;
  nowEpochSec?: number;
}): { ok: boolean; reason?: string } {
  const nowSec = params.nowEpochSec ?? Math.floor(Date.now() / 1000);
  const ts = Number.parseInt(params.timestampHeader, 10);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > REPLAY_WINDOW_SECONDS) {
    return { ok: false, reason: 'TIMESTAMP_OUT_OF_WINDOW' };
  }
  if (!params.nonceHeader || params.nonceHeader.length < 8 || params.nonceHeader.length > 96) {
    return { ok: false, reason: 'INVALID_NONCE' };
  }
  pruneNonces(nowSec);
  const nonceKey = `${params.routerId}:${params.nonceHeader}`;
  const existingExp = seenNonces.get(nonceKey);
  if (existingExp && existingExp > nowSec) {
    return { ok: false, reason: 'REPLAY_DETECTED' };
  }

  const expected = computeRouterHmac(
    params.secretKey,
    params.routerId,
    String(ts),
    params.nonceHeader,
    params.method,
    params.pathName,
    params.rawBody,
  );
  const sigBuf = Buffer.from(params.signatureHeader || '', 'hex');
  const expBuf = Buffer.from(expected, 'hex');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, reason: 'BAD_HMAC_SIGNATURE' };
  }

  seenNonces.set(nonceKey, nowSec + REPLAY_WINDOW_SECONDS + 30);
  return { ok: true };
}

export function signCaptivePortalParams(secretKey: string, routerId: string, mac: string, tsSec: number): string {
  return crypto
    .createHmac('sha256', secretKey)
    .update(`captive:${routerId}:${mac}:${tsSec}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
}

export function hashPassword(password: string, salt?: string): string {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 32).toString('hex');
  return `${actualSalt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = String(storedHash || '').split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const expBuf = Buffer.from(expectedHex, 'hex');
  return derived.length === expBuf.length && crypto.timingSafeEqual(derived, expBuf);
}

export function createSignedAdminToken(sessionSecret: string, username: string, ttlSec = 43200): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = Buffer.from(JSON.stringify({ sub: username, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret).update(payload, 'utf8').digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySignedAdminToken(sessionSecret: string, token: string): { valid: boolean; username?: string } {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return { valid: false };
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', sessionSecret).update(payload, 'utf8').digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string; exp?: number };
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return { valid: false };
    return { valid: true, username: data.sub };
  } catch {
    return { valid: false };
  }
}

export function verifyMercadoPagoWebhookSignature(params: {
  webhookSecret: string;
  xSignatureHeader: string;
  xRequestIdHeader: string;
  dataId: string;
}): boolean {
  if (!params.webhookSecret) return false;
  const parts = Object.fromEntries(
    String(params.xSignatureHeader || '')
      .split(',')
      .map((kv) => kv.trim().split('='))
      .filter((p) => p.length === 2),
  ) as Record<string, string>;
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;

  const manifest = `id:${params.dataId};request-id:${params.xRequestIdHeader};ts:${ts};`;
  const expected = crypto.createHmac('sha256', params.webhookSecret).update(manifest, 'utf8').digest('hex');
  const a = Buffer.from(v1, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
