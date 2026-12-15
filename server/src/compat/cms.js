import { ApiError } from './envelope.js';
import { request } from '../lib/http.js';

/** 用 Go encoding/json 的口吻复述解析错误，与原版对外文案一致 */
export function goJsonError(text, err) {
  const s = String(text ?? '');
  const trimmed = s.trim();
  if (!trimmed) return 'unexpected end of JSON input';
  if (err && /Unexpected end of JSON input/i.test(err.message)) return 'unexpected end of JSON input';
  const ch = trimmed[0];
  if (ch === '<') return "invalid character '<' looking for beginning of value";
  if ('{[,":'.includes(ch)) return 'unexpected end of JSON input';
  if (/^[0-9-]/.test(ch)) return 'invalid character ' + JSON.stringify(ch) + ' after top-level value';
  return "invalid character '" + ch + "' looking for beginning of value";
}


/**
 * 原版对采集站的上游调用约定（实测自 v1.4.4）：
 *   首页   ?ac=list&pg=1
 *   分类   ?ac=videolist&pg=<page>&t=<tid>
 *   搜索   ?ac=list&pg=1&wd=<kw>
 *   详情   ?ac=detail&ids=<id>
 *   测速   ?ac=list&pg=1
 * type 枚举：2 = 苹果CMS（唯一可用），其余 0/1/3/4/5 原版直接报「不支持的采集站类型」。
 */

export const SUPPORTED_TYPE = 2;

/** 采集站响应的短 TTL 缓存：原版每次导航都打上游，这里只做本地加速，不改契约 */
// 默认不缓存：原版每次都打上游，缓存会在上游抖动时造成行为差异
const CACHE_TTL = Number(process.env.CMS_CACHE_TTL || 0);
const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expire) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  if (!CACHE_TTL) return;
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expire: Date.now() + CACHE_TTL });
}

function buildUrl(api, params) {
  const base = String(api || '').trim();
  const sep = base.includes('?') ? '&' : '?';
  const qs = new URLSearchParams(params).toString();
  return base + sep + qs;
}

function asArray(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return Object.values(v);
  return [];
}

/** 原版把缺失字段输出成字符串 "<nil>"（Go fmt.Sprint(nil)），数值也统一转字符串 */
function str(v) {
  if (v === undefined || v === null) return '<nil>';
  if (Array.isArray(v)) return v.join(',');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

const LIST_FIELDS = ['vod_id', 'vod_name', 'vod_pic', 'type_id', 'type_name', 'vod_en', 'vod_time', 'vod_remarks', 'vod_play_from', 'vod_play_url', 'vod_year', 'vod_douban_score'];
const DETAIL_FIELDS = ['vod_id', 'vod_name', 'vod_pic', 'type_name', 'vod_year', 'vod_area', 'vod_remarks', 'vod_actor', 'vod_director', 'vod_content', 'vod_play_from', 'vod_play_url', 'vod_douban_score'];

/** 列表项投影成原版的 12 字段（全字符串） */
export function projectList(item) {
  const out = {};
  for (const key of LIST_FIELDS) out[key] = str(item[key]);
  return out;
}

/** 详情投影成原版的 13 字段（全字符串） */
export function projectDetail(item) {
  const out = {};
  for (const key of DETAIL_FIELDS) out[key] = str(item[key]);
  return out;
}

function normalizeClass(list) {
  return asArray(list).map((c) => ({
    type_id: String(c.type_id ?? c.id ?? ''),
    // 原版把 nil 用 fmt.Sprint 打成了字符串 "<nil>"，这里保持同样输出
    type_pid: c.type_pid === undefined || c.type_pid === null ? '<nil>' : String(c.type_pid),
    type_name: String(c.type_name ?? c.name ?? '')
  }));
}

export async function fetchRaw(api, params, timeout = 12000) {
  const url = buildUrl(api, params);
  const hit = cacheGet(url);
  if (hit) return hit;
  let text;
  try {
    // Go 对 4xx/5xx 不报错，照样把 body 交给 json.Unmarshal
    const res = await request(url, { timeout, headers: { accept: 'application/json, text/plain, */*' } });
    text = await res.text();
  } catch (err) {
    throw new ApiError(500, 'Error fetching data: ' + (err?.message || 'unknown'));
  }
  let raw;
  try {
    raw = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new ApiError(500, goJsonError(text, err));
  }
  cacheSet(url, raw);
  return raw;
}

/** 首页：{page,pagecount,total,list,class,filters} */
export async function home(api, page = 1) {
  const raw = await fetchRaw(api, { ac: 'list', pg: page });
  return {
    page: Number(raw.page ?? page) || 1,
    pagecount: Number(raw.pagecount ?? 0) || 0,
    total: Number(raw.total ?? 0) || 0,
    list: asArray(raw.list).map(projectList),
    class: normalizeClass(raw.class),
    // 原版是 map[string]interface{}，缺省序列化成 {} 而不是 null
    filters: raw.filters ?? {}
  };
}

/** 分类：{page,pagecount,total,list} */
export async function category(api, tid, page = 1) {
  const raw = await fetchRaw(api, { ac: 'videolist', pg: page, t: tid });
  return {
    page: Number(raw.page ?? page) || 1,
    pagecount: Number(raw.pagecount ?? 0) || 0,
    total: Number(raw.total ?? 0) || 0,
    list: asArray(raw.list).map(projectList)
  };
}

/** 搜索：{page,pagecount,total,list} —— 原版固定 pg=1 */
export async function search(api, wd) {
  const raw = await fetchRaw(api, { ac: 'list', pg: 1, wd });
  return {
    page: Number(raw.page ?? 1) || 1,
    pagecount: Number(raw.pagecount ?? 0) || 0,
    total: Number(raw.total ?? 0) || 0,
    list: asArray(raw.list).map(projectList)
  };
}

/** 详情：直接返回单条原始数据 */
export async function detail(api, id) {
  const raw = await fetchRaw(api, { ac: 'detail', ids: id });
  const first = asArray(raw.list)[0];
  if (!first) throw new Error('未获取到详情数据');
  return projectDetail(first);
}

export async function speed(api) {
  const start = Date.now();
  await fetchRaw(api, { ac: 'list', pg: 1 }, 15000);
  return { ms: Date.now() - start };
}
