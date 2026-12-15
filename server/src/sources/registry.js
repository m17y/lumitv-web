import fs from 'node:fs';
import path from 'node:path';
import { db, newId } from '../lib/db.js';
import { config } from '../config.js';
import { invoke, normalizeItem, normalizeDetail, writePythonSource } from './runtime.js';
import { detailCache, searchCache } from '../lib/cache.js';
import { proxyUrlFor, guessMediaKind } from '../lib/http.js';
import { createLogger } from '../lib/log.js';

const log = createLogger('registry');
const VALID_TYPES = new Set(['js', 'python', 'cms']);
const SEARCH_CONCURRENCY = 6;

function assertType(type) {
  if (!VALID_TYPES.has(type)) throw Object.assign(new Error('源类型必须是 js / python / cms'), { status: 400 });
}

function normalizeApis(input) {
  const list = Array.isArray(input) ? input : [];
  return list
    .map((entry) => {
      if (typeof entry === 'string') return { name: '', api: entry.trim() };
      if (entry && typeof entry === 'object' && entry.api) {
        return { name: String(entry.name || '').trim(), api: String(entry.api).trim() };
      }
      return null;
    })
    .filter((entry) => entry && /^https?:\/\//i.test(entry.api));
}

export function listSources({ withCode = true } = {}) {
  return db.sources.map((source) => {
    const base = {
      id: source.id,
      name: source.name,
      type: source.type,
      enabled: source.enabled !== false,
      searchable: source.searchable !== false,
      createdAt: source.createdAt,
      updatedAt: source.updatedAt,
      apis: source.type === 'cms' ? (source.config?.apis || []) : undefined
    };
    return withCode ? { ...base, code: source.code || '' } : base;
  });
}

export function publicSources() {
  return db.sources
    .filter((source) => source.enabled !== false && source.searchable !== false)
    .map((source) => ({ id: source.id, name: source.name, type: source.type }));
}

export function getSource(id) {
  return db.sources.find((source) => source.id === id) || null;
}

export function createSource(payload = {}) {
  const type = String(payload.type || 'js');
  assertType(type);
  const name = String(payload.name || '').trim();
  if (!name) throw Object.assign(new Error('源名称不能为空'), { status: 400 });
  const code = type === 'cms' ? '' : String(payload.code || '');
  if (type !== 'cms' && code.trim().length < 10) {
    throw Object.assign(new Error('源代码不能为空'), { status: 400 });
  }
  const source = {
    id: newId('src'),
    name,
    type,
    code,
    config: type === 'cms' ? { apis: normalizeApis(payload.apis || payload.config?.apis) } : (payload.config || {}),
    enabled: payload.enabled !== false,
    searchable: payload.searchable !== false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  if (type === 'cms' && !source.config.apis.length) {
    throw Object.assign(new Error('采集站源至少需要一个接口地址'), { status: 400 });
  }
  db.sources.push(source);
  if (type === 'python') writePythonSource(source);
  db.save();
  return source;
}

export function updateSource(id, patch = {}) {
  const source = getSource(id);
  if (!source) throw Object.assign(new Error('源不存在'), { status: 404 });
  if (patch.type && patch.type !== source.type) {
    assertType(patch.type);
    source.type = patch.type;
  }
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    if (!name) throw Object.assign(new Error('源名称不能为空'), { status: 400 });
    source.name = name;
  }
  if (patch.code !== undefined) source.code = String(patch.code);
  if (patch.apis !== undefined) source.config = { ...(source.config || {}), apis: normalizeApis(patch.apis) };
  if (patch.config !== undefined) source.config = { ...(source.config || {}), ...(patch.config || {}) };
  if (patch.enabled !== undefined) source.enabled = Boolean(patch.enabled);
  if (patch.searchable !== undefined) source.searchable = Boolean(patch.searchable);
  source.updatedAt = new Date().toISOString();
  if (source.type === 'python') writePythonSource(source);
  detailCache.clear();
  searchCache.clear();
  db.save();
  return source;
}

export function deleteSource(id) {
  const index = db.sources.findIndex((source) => source.id === id);
  if (index < 0) throw Object.assign(new Error('源不存在'), { status: 404 });
  db.sources.splice(index, 1);
  try {
    fs.unlinkSync(path.join(config.dataDir, 'sources', `${id}.py`));
  } catch {
    // 文件不存在就算了
  }
  detailCache.clear();
  db.save();
  return true;
}

async function runPool(tasks, concurrency) {
  const results = new Array(tasks.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const index = cursor++;
      try {
        results[index] = await tasks[index]();
      } catch (err) {
        results[index] = { error: err };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export async function searchAll(keyword, { sourceIds, page = 1 } = {}) {
  const key = String(keyword || '').trim();
  if (!key) throw Object.assign(new Error('搜索关键词不能为空'), { status: 400 });
  const cacheKey = `${sourceIds?.join(',') || 'all'}|${page}|${key}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const wanted = new Set(Array.isArray(sourceIds) ? sourceIds : []);
  const sources = db.sources.filter((source) =>
    source.enabled !== false && source.searchable !== false && (!wanted.size || wanted.has(source.id)));

  const startedAt = Date.now();
  const tasks = sources.map((source) => async () => {
    const begin = Date.now();
    const raw = await invoke(source, 'search', [key, page], { timeoutMs: config.searchTimeout });
    const list = Array.isArray(raw) ? raw : (raw?.items || []);
    return {
      source,
      items: list.map((item) => normalizeItem(source, item)),
      errors: raw?.errors || [],
      ms: Date.now() - begin
    };
  });

  const settled = await runPool(tasks, SEARCH_CONCURRENCY);
  const groups = [];
  const errors = [];
  for (const entry of settled) {
    if (!entry || entry.error) {
      errors.push({ message: entry?.error?.message || '未知错误' });
      continue;
    }
    if (entry.errors?.length) errors.push(...entry.errors.map((e) => ({ source: entry.source.name, ...e })));
    const items = entry.items.filter((item) => item.title);
    if (items.length) {
      groups.push({ sourceId: entry.source.id, sourceName: entry.source.name, ms: entry.ms, items });
    }
  }
  const payload = { keyword: key, page, groups, errors, took: Date.now() - startedAt };
  searchCache.set(cacheKey, payload, 60 * 1000);
  return payload;
}

export async function getDetail(sourceId, id) {
  const source = getSource(sourceId);
  if (!source) throw Object.assign(new Error('源不存在'), { status: 404 });
  const cacheKey = `${sourceId}|${id}`;
  const cached = detailCache.get(cacheKey);
  if (cached) return cached;
  const raw = await invoke(source, 'detail', [id], { timeoutMs: config.searchTimeout });
  const detail = normalizeDetail(source, raw || {});
  if (!detail.title) throw Object.assign(new Error('详情解析失败：缺少标题'), { status: 502 });
  if (!detail.routes.length) throw Object.assign(new Error('详情里没有可用播放地址'), { status: 502 });
  detailCache.set(cacheKey, detail);
  return detail;
}

export async function resolvePlay(sourceId, { id, route = 0, ep = 0, direct = false } = {}) {
  const source = getSource(sourceId);
  const detail = await getDetail(sourceId, id);
  const routeIndex = Number(route) || 0;
  const episodeIndex = Number(ep) || 0;
  const playRoute = detail.routes[routeIndex];
  if (!playRoute) throw Object.assign(new Error('线路不存在'), { status: 404 });
  const episode = playRoute.episodes[episodeIndex];
  if (!episode) throw Object.assign(new Error('剧集不存在'), { status: 404 });

  let target = episode.url;
  let headers = {};
  let kind = guessMediaKind(target);
  if (kind === 'page' && typeof source?.type === 'string' && source.type !== 'cms') {
    try {
      const resolved = await invoke(source, 'resolve', [target], { timeoutMs: config.searchTimeout });
      if (resolved?.url) {
        target = resolved.url;
        headers = resolved.headers || {};
        kind = guessMediaKind(target);
      }
    } catch (err) {
      log.warn(`解析播放地址失败（${source.name}）：${err.message}`);
    }
  }
  return {
    episode,
    route: playRoute.name,
    kind,
    directUrl: target,
    url: direct ? target : proxyUrlFor(target, headers.referer || headers.Referer),
    headers
  };
}

export async function getHome() {
  const sources = db.sources.filter((source) => source.enabled !== false);
  const startedAt = Date.now();
  const tasks = sources.map((source) => async () => {
    const raw = await invoke(source, 'home', [], { timeoutMs: config.searchTimeout });
    const groups = Array.isArray(raw) ? raw : (raw?.groups || []);
    return {
      sourceId: source.id,
      sourceName: source.name,
      groups: groups.map((group) => ({
        title: String(group.title || source.name),
        items: (group.items || []).map((item) => normalizeItem(source, item)).filter((item) => item.title)
      })).filter((group) => group.items.length)
    };
  });
  const settled = await runPool(tasks, SEARCH_CONCURRENCY);
  const blocks = [];
  const errors = [];
  for (const entry of settled) {
    if (!entry || entry.error) {
      errors.push({ message: entry?.error?.message || '未知错误' });
      continue;
    }
    blocks.push(...entry.groups);
  }
  return { blocks, errors, took: Date.now() - startedAt };
}
