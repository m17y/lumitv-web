import { ApiError, ok, readBody, paginate, send } from '../envelope.js';
import { newId, nowIso, toCamel, rows, findById, insert, remove, save, getSetting, setSetting } from '../store.js';
import { config } from '../../config.js';
import { tmdbEnabled, tmdbSearch, tmdbDetail } from '../../providers/tmdb.js';
import { danmakuEnabled, forwardDanmaku } from '../../providers/danmaku.js';

function jsonSetting(key, fallback) {
  try {
    const raw = getSetting(key, '');
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

function saveJsonSetting(key, value) {
  setSetting(key, JSON.stringify(value));
  return value;
}

// ---------------- settings ----------------

export function tvboxTokenGet() {
  return { token: getSetting('tvbox_token', '') };
}

export function tvboxTokenSet(body) {
  const token = String(body.token || '').trim();
  if (!token) throw new ApiError(400, '令牌不能为空');
  setSetting('tvbox_token', token);
  return { token };
}

export function tvboxTokenGenerate() {
  const token = Array.from({ length: 32 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 62)]).join('');
  setSetting('tvbox_token', token);
  return { token };
}

// ---------------- setting ----------------

export function settingAll() {
  return rows('setting').map(toCamel);
}

export function settingGet(key) {
  return { value: getSetting(key, '') };
}

export function settingSet(key, body) {
  const value = typeof body === 'string' ? body : String(body.value ?? '');
  setSetting(key, value);
  return { key, value };
}

export function settingDelete(key) {
  const list = rows('setting');
  const idx = list.findIndex((r) => r.key === key);
  if (idx >= 0) list.splice(idx, 1);
  save();
  return true;
}

export function pansouGet() {
  return jsonSetting('pansou', { apiUrl: '', src: 'all', cloudTypes: [] });
}

export function pansouSet(body) {
  const current = pansouGet();
  return saveJsonSetting('pansou', {
    apiUrl: String(body.apiUrl ?? current.apiUrl ?? ''),
    src: String(body.src ?? current.src ?? 'all'),
    cloudTypes: Array.isArray(body.cloudTypes) ? body.cloudTypes : current.cloudTypes || []
  });
}

export function catvodPasswordGet() {
  return { password: getSetting('catvod_password', '') };
}

export function catvodPasswordGenerate() {
  const password = Array.from({ length: 12 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
  setSetting('catvod_password', password);
  return { password };
}

// ---------------- 其它设置项 ----------------

export function networkProxyGet() {
  return jsonSetting('network_proxy', { proxyEnabled: false, proxyUrl: '' });
}

export function networkProxySet(body) {
  const current = networkProxyGet();
  return saveJsonSetting('network_proxy', {
    proxyEnabled: Boolean(body.proxyEnabled ?? current.proxyEnabled),
    proxyUrl: String(body.proxyUrl ?? current.proxyUrl ?? '')
  });
}

export function aiModelGet() {
  return jsonSetting('ai_model', { apiUrl: '', apiKey: '', assistants: null });
}

export function aiModelSet(body) {
  const current = aiModelGet();
  return saveJsonSetting('ai_model', {
    apiUrl: String(body.apiUrl ?? current.apiUrl ?? ''),
    apiKey: String(body.apiKey ?? current.apiKey ?? ''),
    assistants: body.assistants ?? current.assistants ?? null
  });
}

export function cloudAuthGet() {
  return jsonSetting('cloud_auth', {});
}

export function cloudAuthSet(body) {
  return saveJsonSetting('cloud_auth', { ...cloudAuthGet(), ...body });
}

const PANCHECK_DEFAULT = {
  apiUrl: '',
  enabled: false,
  selectedPlatforms: null,
  monitorEnabled: false,
  defaultCronExpr: '0 0 0/6 * * ?',
  defaultAutoDestroyHours: 168,
  adminPassword: ''
};

export function pancheckGet() {
  return jsonSetting('pancheck', PANCHECK_DEFAULT);
}

export function pancheckSet(body) {
  const current = pancheckGet();
  return saveJsonSetting('pancheck', { ...current, ...body });
}

export function torrentHealth() {
  const mem = process.memoryUsage();
  return {
    activeSessions: 0,
    maxSessions: 10,
    memory: { alloc: mem.heapUsed, numGC: 0, sys: mem.rss, totalAlloc: mem.heapTotal },
    status: 'healthy',
    timestamp: Math.floor(Date.now() / 1000),
    usedPorts: 0
  };
}

export function driveList() {
  return {
    drives: ['uc', 'aliyun', 'tianyi', 'xunlei', 'quark', 'baidu', 'mobile', '123', '115'].map((name) => ({ displayName: name, name }))
  };
}

// ---------------- analyze（解析） ----------------

export function analyzeList(url) {
  const sorted = [...rows('analyze')].sort((a, b) => (b.is_default - a.is_default) || String(a.name).localeCompare(String(b.name)));
  return paginate(sorted.map(toCamel), url, { page: 1, pageSize: 20 });
}

export function analyzeEnabled() {
  return rows('analyze').filter((r) => Number(r.is_active) === 1).map(toCamel);
}

export function analyzeCreate(body) {
  const key = String(body.key || '').trim();
  const target = String(body.url || '').trim();
  if (!key || !target) throw new ApiError(400, 'key和url必填');
  const name = String(body.name || key).trim();
  const row = {
    id: newId(),
    name,
    url: target,
    type: Number(body.type ?? 1),
    is_active: Number(body.isActive ?? 1) === 1 ? 1 : 0,
    time: nowIso(),
    is_default: Number(body.isDefault ?? 0)
  };
  insert('analyze', row);
  return toCamel(row);
}

export function analyzeUpdate(id, body) {
  const row = findById('analyze', id);
  if (!row) throw new ApiError(404, '解析不存在');
  if (body.name !== undefined) row.name = String(body.name).trim();
  if (body.url !== undefined) row.url = String(body.url).trim();
  if (body.type !== undefined) row.type = Number(body.type);
  if (body.isActive !== undefined) row.is_active = Number(body.isActive) === 1 ? 1 : 0;
  save();
  return toCamel(row);
}

export function analyzeDelete(ids) {
  return remove('analyze', ids);
}

export function analyzeActive(ids, isActive) {
  let updated = 0;
  for (const row of rows('analyze')) {
    if (ids.includes(String(row.id))) {
      row.is_active = isActive;
      updated += 1;
    }
  }
  save();
  return updated;
}

export function analyzeDefault(id) {
  for (const row of rows('analyze')) row.is_default = String(row.id) === String(id) ? 1 : 0;
  save();
}

export function analyzePlay(url) {
  const target = url.searchParams.get('url') || '';
  if (!target) throw new ApiError(400, '缺少参数');
  const list = rows('analyze').filter((r) => Number(r.is_active) === 1);
  const row = list.find((r) => Number(r.is_default) === 1) || list[0];
  if (!row) throw new ApiError(400, '没有启用的解析接口');
  return { url: String(row.url) + encodeURIComponent(target), parse: Number(row.type) || 0 };
}

// ---------------- drive-manage（网盘） ----------------

export function driveManageList(url) {
  const sorted = [...rows('drive')].sort((a, b) => (b.is_default - a.is_default) || String(a.name).localeCompare(String(b.name)));
  return paginate(sorted.map(toCamel), url, { page: 1, pageSize: 20 });
}

export function driveManageEnabled() {
  return rows('drive').filter((r) => Number(r.is_active) === 1).map(toCamel);
}

export function driveManageCreate(body) {
  const name = String(body.name || '').trim();
  if (!name) throw new ApiError(400, '名称不能为空');
  const key = String(body.key || '').trim() || name;
  if (rows('drive').some((r) => r.key === key)) throw new ApiError(400, '网盘标识已存在');
  const row = {
    id: newId(),
    key,
    type: String(body.type ?? ''),
    name,
    server: String(body.server ?? ''),
    home_page: String(body.homePage ?? body.home_page ?? ''),
    is_active: Number(body.isActive ?? 1) === 1 ? 1 : 0,
    time: nowIso(),
    is_default: Number(body.isDefault ?? 0)
  };
  insert('drive', row);
  return toCamel(row);
}

export function driveManageUpdate(id, body) {
  const row = findById('drive', id);
  if (!row) throw new ApiError(404, '网盘不存在');
  for (const [key, target] of Object.entries({ name: 'name', type: 'type', server: 'server', homePage: 'home_page' })) {
    if (body[key] !== undefined) row[target] = String(body[key]);
  }
  if (body.isActive !== undefined) row.is_active = Number(body.isActive) === 1 ? 1 : 0;
  save();
  return toCamel(row);
}

export function driveManageDelete(ids) {
  return remove('drive', ids);
}

export function driveManageActive(ids, isActive) {
  let updated = 0;
  for (const row of rows('drive')) {
    if (ids.includes(String(row.id))) {
      row.is_active = isActive;
      updated += 1;
    }
  }
  save();
  return updated;
}

export function driveManageDefault(id) {
  for (const row of rows('drive')) row.is_default = String(row.id) === String(id) ? 1 : 0;
  save();
}

// ---------------- TMDB ----------------

export function tmdbConfig() {
  return { enabled: tmdbEnabled() };
}

// ---------------- 弹幕 ----------------

export function danmuRoot() {
  if (!danmakuEnabled()) {
    return {
      message: '弹幕功能未启用',
      data: {
        description: '弹幕服务未部署',
        enabled: false,
        message: 'OmniBox Danmu API',
        repository: 'https://github.com/huangxd-/danmu_api.git',
        type: 'danmu-api',
        version: '1.0.0'
      }
    };
  }
  return { message: 'success', data: { enabled: true, type: 'remote', message: 'OmniBox Danmu API', version: 'v0.1-go', description: '', repository: 'https://github.com/huangxd-/danmu_api.git' } };
}

// ---------------- 豆瓣 ----------------

const DOUBAN_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36',
  referer: 'https://movie.douban.com/'
};

export async function doubanSearch(url) {
  const q = (url.searchParams.get('q') || url.searchParams.get('keyword') || url.searchParams.get('wd') || '').trim();
  if (!q) throw new ApiError(400, '缺少搜索关键词');
  const target = `https://movie.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`;
  const res = await fetch(target, { headers: DOUBAN_HEADERS });
  const list = await res.json().catch(() => []);
  const subjects = (Array.isArray(list) ? list : []).map((item) => ({
    id: String(item.id || ''),
    title: String(item.title || ''),
    year: String(item.year || ''),
    type: String(item.type || ''),
    pic: String(item.img || ''),
    url: String(item.url || ''),
    episode: String(item.episode || '')
  }));
  return { subjects, total: subjects.length };
}

export async function doubanRecommendation(url) {
  const type = url.searchParams.get('type') || 'tv';
  const tag = url.searchParams.get('tag') || '热门';
  const target = `https://movie.douban.com/j/search_subjects?type=${encodeURIComponent(type)}&tag=${encodeURIComponent(tag)}&sort=recommend&page_limit=20&page_start=0`;
  const res = await fetch(target, { headers: DOUBAN_HEADERS });
  const raw = await res.json().catch(() => ({ subjects: [] }));
  const items = (raw.subjects || []).map((item) => ({
    id: String(item.id || ''),
    title: String(item.title || ''),
    pic: { large: String(item.cover || ''), normal: String(item.cover || '') },
    rating: { count: 0, max: 10, star_count: 0, value: Number(item.rate || 0) },
    card_subtitle: '',
    episodes_info: '',
    is_new: false
  }));
  return {
    category: type,
    items,
    recommend_tags: ['热门', '最新', '经典', '豆瓣高分', '冷门佳片'],
    tags: ['热门', '最新', '经典', '豆瓣高分', '冷门佳片'],
    total: items.length,
    type
  };
}

export function torrentSessions() {
  return { sessions: null };
}

export function danmuLogs() {
  return { logs: '' };
}
