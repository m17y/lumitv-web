import crypto from 'node:crypto';
import { ApiError } from './envelope.js';
import { getSetting, setSetting } from './store.js';
import * as jwt from './jwt.js';

const SECURITY_KEY = 'security_settings';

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

export function hasPassword() {
  return Boolean(security().password);
}

export function setPassword(password) {
  if (!password || String(password).length < 6) throw new ApiError(400, '密码长度至少6位');
  const conf = security();
  conf.password = hashPassword(password);
  setSetting(SECURITY_KEY, JSON.stringify(conf));
  return true;
}

export function passwordHash() {
  return security().password || '';
}

export function login(password) {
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
  const token = bearer(req);
  if (!token) return false;
  return Boolean(jwt.verify(token));
}

export function requireAuth(req) {
  if (!authed(req)) throw new ApiError(401, '未提供认证信息');
  return true;
}

/** 原版服务端渲染的 cookie 名（catvod 等） */
export function sessionCookie() {
  return 'session=' + jwt.sign({ role: 'admin' }).token + '; Path=/; HttpOnly';
}
