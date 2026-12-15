import crypto from 'node:crypto';

/** 原版使用 JWT HS256，claim 里放 password_hash。这里保持同样的 token 语义。 */

const SECRET = process.env.JWT_SECRET || 'omnibox-compat-jwt-secret';

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

export function sign(payload, expiresInSeconds = 10 * 365 * 24 * 3600) {
  const now = Math.floor(Date.now() / 1000);
  const body = { ...payload, nbf: now, iat: now, exp: now + expiresInSeconds };
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const data = b64url(JSON.stringify(body));
  const sig = crypto.createHmac('sha256', SECRET).update(`${head}.${data}`).digest('base64url');
  return { token: `${head}.${data}.${sig}`, expiresAt: new Date((now + expiresInSeconds) * 1000).toISOString(), exp: now + expiresInSeconds };
}

export function verify(token) {
  if (typeof token !== 'string' || token.split('.').length !== 3) return null;
  const [head, data, sig] = token.split('.');
  const expect = crypto.createHmac('sha256', SECRET).update(`${head}.${data}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
