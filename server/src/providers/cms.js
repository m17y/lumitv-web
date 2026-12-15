import { getJSON } from '../lib/http.js';

/** 苹果CMS（MacCMS V10）采集站适配：一套接口，所有采集站通用 */

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') return Object.values(value);
  return [];
}

function splitSegments(text) {
  return String(text || '').split('$$$');
}

export function parsePlayUrls(playFrom, playUrl) {
  const froms = splitSegments(playFrom);
  const urls = splitSegments(playUrl);
  const routes = [];
  froms.forEach((name, index) => {
    const episodes = String(urls[index] || '')
      .split('#')
      .map((segment) => {
        const [epName, epUrl] = segment.split('$');
        return { name: (epName || '').trim() || `正片`, url: (epUrl || '').trim() };
      })
      .filter((ep) => ep.url);
    if (episodes.length) routes.push({ name: (name || '').trim() || `线路${routes.length + 1}`, episodes });
  });
  return routes;
}

export function normalizeCmsItem(raw, apiName = '') {
  return {
    id: String(raw.vod_id ?? raw.id ?? ''),
    title: String(raw.vod_name ?? raw.name ?? '').trim(),
    poster: String(raw.vod_pic ?? raw.pic ?? '').trim(),
    year: String(raw.vod_year ?? '').trim(),
    area: String(raw.vod_area ?? '').trim(),
    type: String(raw.type_name ?? raw.vod_class ?? '').trim(),
    remarks: String(raw.vod_remarks ?? raw.note ?? '').trim(),
    apiName
  };
}

function buildUrl(base, params) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  return url.toString();
}

const LIST_PARAMS = [
  { ac: 'videolist' },
  { ac: 'detail' },
  { ac: 'list' }
];

async function fetchList(api, params) {
  let lastError;
  for (const extra of LIST_PARAMS) {
    try {
      const url = buildUrl(api, { ...extra, ...params });
      const data = await getJSON(url, { timeout: 9000 });
      const list = asArray(data.list);
      if (list.length) return { list, url };
      // 接口通但没有数据：直接返回，避免无谓重试
      if (data && (data.code === 1 || data.total !== undefined)) return { list: [], url };
    } catch (err) {
      lastError = err;
    }
  }
  if (lastError) throw lastError;
  return { list: [], url: api };
}

export async function cmsSearch(apis, keyword, page = 1) {
  const results = await Promise.allSettled(
    apis.map(async (entry) => {
      const { list } = await fetchList(entry.api, { wd: keyword, pg: page });
      return list.map((raw) => normalizeCmsItem(raw, entry.name || ''));
    })
  );
  const items = [];
  const errors = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') items.push(...result.value);
    else errors.push({ api: apis[index]?.name || apis[index]?.api, message: result.reason?.message || '请求失败' });
  });
  return { items, errors };
}

export async function cmsDetail(apis, id) {
  let lastError;
  for (const entry of apis) {
    for (const extra of [{ ac: 'videolist' }, { ac: 'detail' }]) {
      try {
        const url = buildUrl(entry.api, { ...extra, ids: id });
        const data = await getJSON(url, { timeout: 9000 });
        const raw = asArray(data.list)[0];
        if (!raw) continue;
        const item = normalizeCmsItem(raw, entry.name || '');
        return {
          ...item,
          actor: String(raw.vod_actor ?? '').trim(),
          director: String(raw.vod_director ?? '').trim(),
          lang: String(raw.vod_lang ?? '').trim(),
          desc: String(raw.vod_content ?? raw.vod_blurb ?? '').replace(/<[^>]*>/g, '').trim(),
          routes: parsePlayUrls(raw.vod_play_from, raw.vod_play_url)
        };
      } catch (err) {
        lastError = err;
      }
    }
  }
  if (lastError) throw lastError;
  throw new Error('未找到该影片详情');
}

export async function cmsHome(apis, limit = 24) {
  const groups = [];
  for (const entry of apis) {
    try {
      const { list } = await fetchList(entry.api, { pg: 1 });
      const items = list.slice(0, limit).map((raw) => normalizeCmsItem(raw, entry.name || ''));
      if (items.length) groups.push({ title: entry.name || new URL(entry.api).hostname, items });
    } catch {
      // 单个采集站失败不影响首页
    }
  }
  return groups;
}
