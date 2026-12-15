import crypto from 'node:crypto';
import { ApiError } from './envelope.js';
import { getSetting, setSetting } from './store.js';
import * as jwt from './jwt.js';

export const SECURITY_KEY = 'security_settings';

/** 原版把密码 hash 塞进 setting.security_settings(JSON)。这里用 scrypt，语义一致：只判断对错。 */

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function checkPassword(password, stored) {
  if (!stored) return false;
  const [algo, salt, hash] = String(stored).split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const calc = crypto.scryptSync(String(password), salt, 32).toString('hex');
  const a = Buffer.from(calc, 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function security() {
  try {
    return JSON.parse(getSetting(SECURITY_KEY, '{}')) || {};
  } catch {
    return {};
  }
}

/** 是否设置过密码（与是否启用无关） */
export function passwordSet() {
  return Boolean(security().password);
}

/** 访问密码是否生效；老数据里没有 enabled 字段，按启用处理 */
export function securityEnabled() {
  const conf = security();
  return Boolean(conf.password) && conf.enabled !== false;
}

/** 前端用它决定要不要弹出「安全访问验证」，关闭后就是 false */
export function hasPassword() {
  return securityEnabled();
}

export function setPassword(password) {
  if (!password || String(password).length < 6) throw new ApiError(400, '密码长度至少6位');
  const conf = security();
  conf.password = hashPassword(password);
  conf.enabled = true;
  setSetting(SECURITY_KEY, JSON.stringify(conf));
  return true;
}

/** 开启/关闭访问密码：开启要求已有密码，关闭保留密码（随时能再开） */
export function setEnabled(enabled) {
  const conf = security();
  if (enabled) {
    if (!conf.password) throw new ApiError(400, '请先设置访问密码');
    conf.enabled = true;
  } else {
    if (!conf.password) throw new ApiError(400, '当前没有访问密码，无需关闭');
    conf.enabled = false;
  }
  setSetting(SECURITY_KEY, JSON.stringify(conf));
  return true;
}

/** 校验某个密码是否正确（用于改密/关闭开关时的二次确认） */
export function verify(password) {
  return checkPassword(password, security().password);
}

export function passwordHash() {
  return security().password || '';
}

export function login(password) {
  // 访问密码关闭时直接签发 token：前端靠它进站，接口也不再校验
  if (!securityEnabled()) {
    if (!passwordSet()) throw new ApiError(401, '安全密码未设置，请先设置密码');
    return jwt.sign({ password_hash: crypto.createHash('sha1').update('disabled').digest('hex').slice(0, 16) });
  }
  if (!hasPassword()) throw new ApiError(401, '安全密码未设置，请先设置密码');
  if (!checkPassword(password, security().password)) throw new ApiError(401, '密码错误');
  const { token, expiresAt } = jwt.sign({ password_hash: crypto.createHash('sha1').update(String(passwordHash())).digest('hex').slice(0, 16) });
  return { token, expiresAt };
}

/** 取 Authorization: Bearer <token> */
export function bearer(req) {
  const raw = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(raw);
  return m ? m[1].trim() : '';
}

export function authed(req) {
  // 访问密码关闭时不做校验：整个服务按「无口令」运行，这是开关的本意
  if (!securityEnabled()) return true;
  const token = bearer(req);
  if (!token) return false;
  return Boolean(jwt.verify(token));
}

export function requireAuth(req) {
  if (!securityEnabled()) return true;
  if (!authed(req)) throw new ApiError(401, '未提供认证信息');
  return true;
}

/** 原版服务端渲染的 cookie 名（catvod 等） */
export function sessionCookie() {
  return 'session=' + jwt.sign({ role: 'admin' }).token + '; Path=/; HttpOnly';
}
