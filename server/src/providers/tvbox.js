import { getText } from '../lib/http.js';
import { parseLiveJson } from './live.js';

const CMS_TYPES = new Set(['0', '1', 'cms', 'api', 'douban']);

/**
 * 解析 TVBox 订阅（JSON）。
 * 只取「采集站接口」和「直播源」，其它（解析、弹幕等）忽略。
 */
export function parseTvboxConfig(raw) {
  const sites = Array.isArray(raw?.sites) ? raw.sites : [];
  const apis = [];
  for (const site of sites) {
    const type = String(site.type ?? '');
    if (!CMS_TYPES.has(type) || !site.api) continue;
    if (!/^https?:\/\//i.test(String(site.api))) continue;
    apis.push({ name: String(site.name || site.key || '').trim(), api: String(site.api).trim() });
  }
  const lives = Array.isArray(raw?.lives) ? raw.lives : [];
  const liveUrls = lives.map((live) => String(live.url || '')).filter((url) => /^https?:\/\//i.test(url));
  return {
    apis,
    liveUrls,
    livesRaw: lives.length ? parseLiveJson({ lives }) : [],
    counts: { sites: sites.length, apis: apis.length, lives: lives.length }
  };
}

export async function loadTvbox(url) {
  const text = await getText(url, { timeout: 20000 });
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw Object.assign(new Error('订阅内容不是合法 JSON'), { status: 400 });
  }
  return parseTvboxConfig(parsed);
}
