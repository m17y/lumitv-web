import crypto from 'node:crypto';
import { config } from '../config.js';
import { db } from './db.js';

const COOKIE_NAME = 'ob_session';
const SESSION_MAX_AGE = 7 * 24 * 3600;

/** 首次启动生成管理口令并落盘 */
export function ensureAdminToken() {
  if (config.adminToken) return config.adminToken;
  let token = db.settings.adminToken;
  if (!token) {
    token = crypto.randomBytes(9).toString('base64url');
    db.settings.adminToken = token;
    db.save();
    db.flush();
    console.log(`\n  ★ 已生成管理口令：${token}\n    登录地址：http://localhost:${config.port}/#/admin   （或设置环境变量 ADMIN_TOKEN 覆盖）\n`);
  }
  config.adminToken = token;
  return token;
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function secretHash(token) {
  return crypto.createHash('sha256').update(`omnibox-session:${token}`).digest('hex');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function isAuthed(req) {
  if (!config.adminToken) return false;
  const value = parseCookies(req.headers.cookie)[COOKIE_NAME];
  return Boolean(value) && safeEqual(value, secretHash(config.adminToken));
}

export function verifyToken(token) {
  if (!config.adminToken || typeof token !== 'string' || !token) return false;
  return safeEqual(token, config.adminToken);
}

export function sessionCookie() {
  return `${COOKIE_NAME}=${secretHash(config.adminToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`;
}

export function clearCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/** 登录失败限流：同一 IP 10 分钟内最多 10 次 */
const attempts = new Map();
export function loginAllowed(ip) {
  const now = Date.now();
  const record = attempts.get(ip);
  if (!record || now - record.since > 600000) {
    attempts.set(ip, { since: now, count: 0 });
    return true;
  }
  return record.count < 10;
}
export function noteLoginFailure(ip) {
  const record = attempts.get(ip) || { since: Date.now(), count: 0 };
  record.count += 1;
  attempts.set(ip, record);
}
