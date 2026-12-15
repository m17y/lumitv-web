import { getText } from '../lib/http.js';
import { TtlCache } from '../lib/cache.js';

const cache = new TtlCache({ ttl: 10 * 60 * 1000, max: 40 });

function groupChannels(channels) {
  const map = new Map();
  for (const channel of channels) {
    const group = channel.group || '未分组';
    if (!map.has(group)) map.set(group, []);
    map.get(group).push(channel);
  }
  return [...map.entries()].map(([name, list]) => ({ name, channels: list }));
}

/** 解析 m3u / m3u8 直播源 */
export function parseM3u(text) {
  const channels = [];
  let pending = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const attrs = {};
      const attrRe = /([\w-]+)="([^"]*)"/g;
      let match;
      while ((match = attrRe.exec(line))) attrs[match[1].toLowerCase()] = match[2];
      const name = line.split(',').pop().trim() || '未命名频道';
      pending = {
        name,
        logo: attrs['tvg-logo'] || '',
        group: attrs['group-title'] || attrs['tvg-group'] || '未分组',
        tvgId: attrs['tvg-id'] || ''
      };
    } else if (line.startsWith('#')) {
      continue;
    } else if (pending) {
      channels.push({ ...pending, url: line });
      pending = null;
    }
  }
  return groupChannels(channels);
}

/** 解析 TVBox 风格的直播 JSON */
export function parseLiveJson(raw) {
  const list = Array.isArray(raw) ? raw : (raw?.lives || raw?.channels || []);
  const channels = list
    .map((item) => ({
      name: String(item.name || item.title || '').trim(),
      url: String(item.url || item.url_ || '').trim(),
      logo: String(item.logo || item.tvg_logo || ''),
      group: String(item.group || item.group_title || '未分组')
    }))
    .filter((item) => item.name && /^https?:\/\//i.test(item.url));
  return groupChannels(channels);
}

export async function loadPlaylist(source) {
  const cached = cache.get(source.id);
  if (cached) return cached;
  const text = await getText(source.url, { timeout: 20000 });
  const groups = text.trim().startsWith('{') || text.trim().startsWith('[')
    ? parseLiveJson(JSON.parse(text))
    : parseM3u(text);
  const payload = { groups, fetchedAt: new Date().toISOString() };
  cache.set(source.id, payload);
  return payload;
}

export function forgetPlaylist(id) {
  cache.delete(id);
}
