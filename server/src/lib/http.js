import net from 'node:net';
import dns from 'node:dns/promises';
import { config } from '../config.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** 判断主机名/IP 是否属于内网、回环或链路本地 */
export function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (!net.isIP(host)) return false;
  if (host.includes(':')) {
    return host === '::1' || host === '::' || /^f[cd]/.test(host) || /^fe80/.test(host) || /^::ffff:127\./.test(host);
  }
  const [a, b] = host.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/** 校验 URL：协议白名单 + 内网地址拦截（含 DNS 复解析，防 DNS rebinding 的简单场景） */
export async function assertSafeUrl(raw, { allowPrivate = config.allowPrivateHosts } = {}) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, 'URL 无效');
  }
  if (!/^https?:$/.test(url.protocol)) throw new HttpError(400, '仅支持 http/https 协议');
  if (!allowPrivate) {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isPrivateHost(host)) throw new HttpError(403, `禁止访问内网地址：${host}`);
    if (!net.isIP(host)) {
      try {
        const records = await dns.lookup(host, { all: true });
        if (records.some((r) => isPrivateHost(r.address))) throw new HttpError(403, `目标解析到内网地址：${host}`);
      } catch (err) {
        if (err instanceof HttpError) throw err;
        // DNS 失败交给 fetch 自身报错
      }
    }
  }
  return url;
}

function withTimeout(timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`请求超时（${timeout}ms）`)), timeout);
  if (typeof timer.unref === 'function') timer.unref();
  return { controller, done: () => clearTimeout(timer) };
}

/** 统一的上游请求入口（带超时、默认 UA、内网拦截） */
export async function request(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeout = config.fetchTimeout,
    redirect = 'follow',
    allowPrivate
  } = options;
  const target = await assertSafeUrl(url, { allowPrivate });
  const { controller, done } = withTimeout(timeout);
  try {
    return await fetch(target, {
      method,
      body,
      redirect,
      headers: { 'user-agent': config.proxyUA, 'accept': '*/*', ...headers },
      signal: controller.signal
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw new HttpError(504, `上游超时：${target.host}`);
    throw new HttpError(502, `上游请求失败：${err.message}`);
  } finally {
    done();
  }
}

export async function getText(url, options = {}) {
  const res = await request(url, options);
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status, `上游返回 ${res.status}`);
  return text;
}

export async function getJSON(url, options = {}) {
  const text = await getText(url, {
    ...options,
    headers: { accept: 'application/json, text/plain, */*', ...(options.headers || {}) }
  });
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    // 保留原始 body，让调用方拿到 Go 风格的解析错误文案
    const e = new HttpError(502, '上游返回非 JSON');
    e.bodyText = text;
    e.parseError = err;
    throw e;
  }
}

/** 生成走本机代理的播放地址 */
export function proxyUrlFor(url, referer) {
  const params = new URLSearchParams({ url });
  if (referer) params.set('ref', referer);
  return `/api/proxy?${params.toString()}`;
}

/** 把 m3u8 内的分片/密钥/子播放列表地址改写成走代理的绝对地址 */
export function rewriteM3u8(text, baseUrl, referer) {
  const base = new URL(baseUrl);
  const absolutize = (uri) => {
    try {
      return new URL(uri, base).toString();
    } catch {
      return uri;
    }
  };
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_m, uri) => `URI="${proxyUrlFor(absolutize(uri), referer)}"`);
      }
      return proxyUrlFor(absolutize(trimmed), referer);
    })
    .join('\n');
}

export function guessMediaKind(url) {
  const path = String(url).split('?')[0].toLowerCase();
  if (path.endsWith('.m3u8')) return 'hls';
  if (/\.(mp4|m4v|webm|mkv|mov)$/.test(path)) return 'file';
  if (/\.(flv)$/.test(path)) return 'flv';
  return 'page';
}
