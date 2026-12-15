import fs from 'node:fs';
import path from 'node:path';
import { PUBLIC_DIR, PUBLIC_LITE_DIR } from '../config.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.jar': 'application/java-archive',
  '.m3u': 'audio/x-mpegurl; charset=utf-8',
  '.m3u8': 'application/vnd.apple.mpegurl'
};

function safeJoin(root, requestPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPath.split('?')[0]);
  } catch {
    return null;
  }
  const resolved = path.resolve(root, `.${decoded}`);
  return resolved === root || resolved.startsWith(root + path.sep) ? resolved : null;
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * 静态资源：
 *   默认根 = 原版前端构建产物（server/public）
 *   /lite/* = 自带轻前端（server/public-lite）
 * 非文件路径回落 SPA 入口。
 */
export function serveStatic(req, res, pathname) {
  let root = PUBLIC_DIR;
  let target = pathname;

  // /lite 补斜杠，保证 html 里的相对资源路径能落到 /lite/*
  if (pathname === '/lite') {
    res.writeHead(301, { location: '/lite/' });
    res.end();
    return true;
  }
  if (pathname.startsWith('/lite/')) {
    root = PUBLIC_LITE_DIR;
    target = pathname.slice('/lite'.length) || '/';
  }

  if (target === '/' || target === '') target = '/index.html';
  const filePath = safeJoin(root, target);

  if (filePath && isFile(filePath)) return sendFile(res, filePath, target);

  // 原版前端用 hash 路由，除静态资源外一律回落 index.html
  if (path.extname(target) && path.extname(target) !== '.html') {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return true;
  }

  const index = path.join(root, 'index.html');
  if (isFile(index)) return sendFile(res, index, '/index.html');

  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('前端未构建（缺少 index.html）');
  return true;
}

function sendFile(res, filePath, urlPath) {
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const immutable = /\.(js|css|png|jpg|jpeg|webp|gif|svg|woff2?|ttf|jar)$/i.test(filePath) || urlPath.startsWith('/assets/');
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'content-length': stat.size,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache'
  });
  if (res.req?.method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(filePath).pipe(res);
  return true;
}
