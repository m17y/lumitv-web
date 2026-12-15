import { Readable } from 'node:stream';
import { config } from '../config.js';
import { request, rewriteM3u8, HttpError } from '../lib/http.js';
import { createLogger } from '../lib/log.js';

const log = createLogger('proxy');

function fail(res, status, message) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: message }));
}

/**
 * 播放代理：绕过上游的 Referer / CORS 限制，支持 Range（拖动进度条）与 m3u8 改写。
 * GET|HEAD /api/proxy?url=<encoded>&ref=<referer>
 */
export async function handleProxy(req, res, url) {
  const target = url.searchParams.get('url');
  if (!target) return fail(res, 400, '缺少 url 参数');

  const referer = url.searchParams.get('ref') || '';
  const headers = { 'user-agent': config.proxyUA, accept: '*/*' };
  if (referer) {
    headers.referer = referer;
    try {
      headers.origin = new URL(referer).origin;
    } catch {
      // 忽略非法 referer
    }
  }
  if (req.headers.range) headers.range = req.headers.range;

  let upstream;
  try {
    upstream = await request(target, { headers, timeout: 25000, redirect: 'follow' });
  } catch (err) {
    log.warn(`代理失败：${target} -> ${err.message}`);
    return fail(res, err instanceof HttpError ? err.status : 502, err.message);
  }

  const contentType = upstream.headers.get('content-type') || '';
  const isPlaylist = /\.m3u8?(\?|$)/i.test(target) || /mpegurl/i.test(contentType);

  if (isPlaylist) {
    const text = await upstream.text();
    const rewritten = rewriteM3u8(text, upstream.url || target, referer);
    res.writeHead(upstream.ok ? 200 : upstream.status, {
      'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*'
    });
    res.end(rewritten);
    return true;
  }

  const passthrough = {
    'content-type': contentType || 'application/octet-stream',
    'accept-ranges': upstream.headers.get('accept-ranges') || 'bytes',
    'cache-control': 'public, max-age=60',
    'access-control-allow-origin': '*'
  };
  const length = upstream.headers.get('content-length');
  const range = upstream.headers.get('content-range');
  if (length) passthrough['content-length'] = length;
  if (range) passthrough['content-range'] = range;

  res.writeHead(upstream.status, passthrough);
  if (req.method === 'HEAD' || !upstream.body) {
    res.end();
    return true;
  }
  Readable.fromWeb(upstream.body).pipe(res);
  return true;
}
