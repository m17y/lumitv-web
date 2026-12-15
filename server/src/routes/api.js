import { config, publicConfig } from '../config.js';
import { db } from '../lib/db.js';
import {
  isAuthed, verifyToken, sessionCookie, clearCookie, loginAllowed, noteLoginFailure
} from '../lib/auth.js';
import {
  listSources, publicSources, createSource, updateSource, deleteSource, getSource,
  searchAll, getDetail, resolvePlay, getHome
} from '../sources/registry.js';
import { invoke } from '../sources/runtime.js';
import { listRepoFiles, importFromRepo } from '../sources/importer.js';
import { searchPansou, pansouEnabled } from '../providers/pansou.js';
import { tmdbEnabled, tmdbTrending, tmdbSearch, tmdbDetail } from '../providers/tmdb.js';
import { loadPlaylist, forgetPlaylist } from '../providers/live.js';
import { forwardDanmaku } from '../providers/danmaku.js';
import { loadTvbox } from '../providers/tvbox.js';
import { createLogger } from '../lib/log.js';

const log = createLogger('api');
const startedAt = Date.now();

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store'
  });
  res.end(body);
}

function fail(res, err) {
  const status = Number(err?.status) || 500;
  if (status >= 500) log.error(err?.stack || err?.message || 'unknown error');
  json(res, status, { error: err?.message || '服务器内部错误' });
}

function requireAdmin(req) {
  if (!isAuthed(req)) throw httpError(401, '请先登录管理后台');
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4 * 1024 * 1024) throw httpError(413, '请求体过大');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, '请求体不是合法 JSON');
  }
}

function clientIp(req) {
  return req.socket?.remoteAddress || 'unknown';
}

const routes = [
  ['GET', /^\/api\/health$/, async (req, res) => json(res, 200, {
    ok: true,
    name: 'omnibox',
    version: '1.0.0',
    uptime: Math.round((Date.now() - startedAt) / 1000),
    sources: db.sources.length
  })],

  ['GET', /^\/api\/config$/, async (req, res) => json(res, 200, {
    ...publicConfig(),
    authed: isAuthed(req),
    sources: publicSources(),
    stats: {
      sources: db.sources.length,
      liveSources: db.liveSources.length
    }
  })],

  ['POST', /^\/api\/login$/, async (req, res) => {
    const ip = clientIp(req);
    if (!loginAllowed(ip)) throw httpError(429, '登录尝试过于频繁，请稍后再试');
    const body = await readJson(req);
    const token = String(body.token || '').trim();
    if (!token) throw httpError(400, '请输入管理口令');
    if (!verifyToken(token)) {
      noteLoginFailure(ip);
      throw httpError(401, '口令不正确');
    }
    res.setHeader('set-cookie', sessionCookie());
    json(res, 200, { ok: true });
  }],

  ['POST', /^\/api\/logout$/, async (req, res) => {
    res.setHeader('set-cookie', clearCookie());
    json(res, 200, { ok: true });
  }],

  ['GET', /^\/api\/sources$/, async (req, res) => {
    requireAdmin(req);
    json(res, 200, { sources: listSources() });
  }],

  ['POST', /^\/api\/sources$/, async (req, res) => {
    requireAdmin(req);
    const body = await readJson(req);
    const source = createSource(body);
    json(res, 201, { source });
  }],

  ['PATCH', /^\/api\/sources\/([\w-]+)$/, async (req, res, url, params) => {
    requireAdmin(req);
    const body = await readJson(req);
    json(res, 200, { source: updateSource(params[0], body) });
  }],

  ['DELETE', /^\/api\/sources\/([\w-]+)$/, async (req, res, url, params) => {
    requireAdmin(req);
    deleteSource(params[0]);
    json(res, 200, { ok: true });
  }],

  ['POST', /^\/api\/sources\/([\w-]+)\/test$/, async (req, res, url, params) => {
    requireAdmin(req);
    const source = getSource(params[0]);
    if (!source) throw httpError(404, '源不存在');
    const body = await readJson(req);
    const keyword = String(body.keyword || '庆余年').trim();
    const begin = Date.now();
    let result;
    try {
      result = await invoke(source, 'search', [keyword, 1], { timeoutMs: config.searchTimeout });
    } catch (err) {
      json(res, 200, { ok: false, error: err.message, ms: Date.now() - begin });
      return;
    }
    const items = Array.isArray(result) ? result : (result?.items || []);
    json(res, 200, {
      ok: items.length > 0,
      ms: Date.now() - begin,
      count: items.length,
      sample: items.slice(0, 5),
      warnings: result?.errors || []
    });
  }],

  ['POST', /^\/api\/sources\/import\/list$/, async (req, res) => {
    requireAdmin(req);
    const body = await readJson(req);
    json(res, 200, await listRepoFiles(body.repo, body.branch || 'main'));
  }],

  ['POST', /^\/api\/sources\/import\/apply$/, async (req, res) => {
    requireAdmin(req);
    const body = await readJson(req);
    const result = await importFromRepo(body.repo, body.files, body.branch || 'main');
    json(res, 200, result);
  }],

  ['GET', /^\/api\/search$/, async (req, res, url) => {
    const keyword = url.searchParams.get('q') || '';
    const page = Number(url.searchParams.get('page') || 1) || 1;
    const ids = (url.searchParams.get('sources') || '').split(',').map((s) => s.trim()).filter(Boolean);
    json(res, 200, await searchAll(keyword, { sourceIds: ids, page }));
  }],

  ['GET', /^\/api\/detail$/, async (req, res, url) => {
    const source = url.searchParams.get('source');
    const id = url.searchParams.get('id');
    if (!source || !id) throw httpError(400, '缺少 source 或 id 参数');
    json(res, 200, { detail: await getDetail(source, id) });
  }],

  ['GET', /^\/api\/play$/, async (req, res, url) => {
    const source = url.searchParams.get('source');
    const id = url.searchParams.get('id');
    if (!source || !id) throw httpError(400, '缺少 source 或 id 参数');
    const payload = await resolvePlay(source, {
      id,
      route: Number(url.searchParams.get('route') || 0),
      ep: Number(url.searchParams.get('ep') || 0),
      direct: url.searchParams.get('direct') === '1'
    });
    json(res, 200, payload);
  }],

  ['GET', /^\/api\/home$/, async (req, res) => {
    json(res, 200, await getHome());
  }],

  ['GET', /^\/api\/pansou$/, async (req, res, url) => {
    if (!pansouEnabled()) throw httpError(400, '未配置 PANSOU_URL');
    const keyword = (url.searchParams.get('q') || '').trim();
    if (!keyword) throw httpError(400, '请输入搜索关键词');
    json(res, 200, await searchPansou(keyword));
  }],

  ['GET', /^\/api\/live$/, async (req, res) => {
    const sources = db.liveSources.filter((source) => source.enabled !== false);
    const settled = await Promise.allSettled(sources.map(async (source) => ({
      source: { id: source.id, name: source.name },
      ...(await loadPlaylist(source))
    })));
    const playlists = [];
    const errors = [];
    settled.forEach((entry, index) => {
      if (entry.status === 'fulfilled') playlists.push(entry.value);
      else errors.push({ source: sources[index]?.name, message: entry.reason?.message || '加载失败' });
    });
    json(res, 200, { playlists, errors });
  }],

  ['GET', /^\/api\/live\/sources$/, async (req, res) => {
    requireAdmin(req);
    json(res, 200, { sources: db.liveSources });
  }],

  ['POST', /^\/api\/live\/sources$/, async (req, res) => {
    requireAdmin(req);
    const body = await readJson(req);
    const name = String(body.name || '').trim();
    const target = String(body.url || '').trim();
    if (!name || !/^https?:\/\//i.test(target)) throw httpError(400, '请填写名称与合法的 m3u 地址');
    const liveSource = {
      id: `live_${Date.now().toString(36)}`,
      name,
      url: target,
      enabled: body.enabled !== false,
      createdAt: new Date().toISOString()
    };
    db.liveSources.push(liveSource);
    db.save();
    json(res, 201, { source: liveSource });
  }],

  ['DELETE', /^\/api\/live\/sources\/([\w-]+)$/, async (req, res, url, params) => {
    requireAdmin(req);
    const index = db.liveSources.findIndex((source) => source.id === params[0]);
    if (index < 0) throw httpError(404, '直播源不存在');
    db.liveSources.splice(index, 1);
    forgetPlaylist(params[0]);
    db.save();
    json(res, 200, { ok: true });
  }],

  ['GET', /^\/api\/tmdb\/trending$/, async (req, res) => {
    if (!tmdbEnabled()) throw httpError(400, '未配置 TMDB_API_KEY');
    json(res, 200, { items: await tmdbTrending('week') });
  }],

  ['GET', /^\/api\/tmdb\/search$/, async (req, res, url) => {
    if (!tmdbEnabled()) throw httpError(400, '未配置 TMDB_API_KEY');
    const keyword = (url.searchParams.get('q') || '').trim();
    if (!keyword) throw httpError(400, '请输入关键词');
    json(res, 200, { items: await tmdbSearch(keyword, Number(url.searchParams.get('page') || 1)) });
  }],

  ['GET', /^\/api\/tmdb\/detail$/, async (req, res, url) => {
    if (!tmdbEnabled()) throw httpError(400, '未配置 TMDB_API_KEY');
    const id = url.searchParams.get('id');
    if (!id) throw httpError(400, '缺少 id');
    json(res, 200, { detail: await tmdbDetail(url.searchParams.get('type') || 'movie', id) });
  }],

  ['POST', /^\/api\/tvbox\/import$/, async (req, res) => {
    requireAdmin(req);
    const body = await readJson(req);
    const target = String(body.url || '').trim();
    if (!/^https?:\/\//i.test(target)) throw httpError(400, '请填写合法的订阅地址');
    const parsed = await loadTvbox(target);
    const created = { sources: [], liveSources: [] };

    if (parsed.apis.length && body.withSources !== false) {
      const existing = db.sources.find((source) => source.type === 'cms' && source.name === 'TVBox 采集源');
      if (existing) {
        existing.config = { ...(existing.config || {}), apis: parsed.apis };
        existing.updatedAt = new Date().toISOString();
        created.sources.push({ id: existing.id, name: existing.name, updated: true });
      } else {
        const source = createSource({ name: 'TVBox 采集源', type: 'cms', apis: parsed.apis });
        created.sources.push({ id: source.id, name: source.name, updated: false });
      }
    }

    for (const liveUrl of parsed.liveUrls) {
      if (db.liveSources.some((live) => live.url === liveUrl)) continue;
      const liveSource = {
        id: `live_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: `TVBox 直播 ${db.liveSources.length + 1}`,
        url: liveUrl,
        enabled: true,
        createdAt: new Date().toISOString()
      };
      db.liveSources.push(liveSource);
      created.liveSources.push({ id: liveSource.id, name: liveSource.name, url: liveUrl });
    }
    db.save();
    json(res, 200, { counts: parsed.counts, created });
  }],

  ['GET', /^\/api\/danmaku(\/.*)$/, async (req, res, url, params) => {
    const forwarded = await forwardDanmaku(params[0] + (url.search || ''));
    res.writeHead(forwarded.status, {
      'content-type': forwarded.contentType,
      'cache-control': 'no-store',
      'access-control-allow-origin': '*'
    });
    res.end(forwarded.body);
  }]
];

export async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  for (const [routeMethod, pattern, handler] of routes) {
    if (routeMethod !== method && !(routeMethod === 'GET' && method === 'HEAD')) continue;
    const match = url.pathname.match(pattern);
    if (!match) continue;
    try {
      await handler(req, res, url, match.slice(1));
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return true;
      }
      fail(res, err);
    }
    return true;
  }
  return false;
}
