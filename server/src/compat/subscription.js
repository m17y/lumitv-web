import { rows, getSetting } from './store.js';
import { parseM3u } from '../providers/live.js';
import { getText } from '../lib/http.js';
import { fetchRaw } from './cms.js';

/** TVBox / UZ 订阅与 CatVod 相关输出 */

function baseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1:7023';
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${proto}://${host}`;
}

export function tvboxSubscription(url, req) {
  const origin = baseUrl(req);
  const sites = rows('site').filter((r) => Number(r.is_active) === 1);
  return {
    sites: sites.map((row) => ({
      key: row.key,
      name: row.name,
      type: 3,
      api: `${origin}/api/catvod-api/sites/comprehensive?site=${row.id}`,
      searchable: 1,
      quickSearch: 1,
      filter: 1
    })),
    lives: rows('iptv')
      .filter((r) => Number(r.is_active) === 1)
      .map((row) => ({ name: row.name, url: row.url, type: 0 })),
    parsers: rows('analyze')
      .filter((r) => Number(r.is_active) === 1)
      .map((row) => ({ name: row.name, type: row.type, url: row.url })),
    flags: ['qq', 'iqiyi', 'youku', 'mgtv', 'bilibili']
  };
}

export function uzSubscription(url, req) {
  const conf = tvboxSubscription(url, req);
  return { sites: conf.sites, lives: conf.lives, parsers: conf.parsers };
}

export async function customM3U(id) {
  const row = rows('iptv').find((r) => String(r.id) === String(id));
  if (!row) return '#EXTM3U\n';
  const text = row.content && String(row.content).trim() ? String(row.content) : await getText(row.url, { timeout: 20000 });
  return text.startsWith('#EXTM3U') ? text : '#EXTM3U\n' + text;
}

export async function liveRoomsM3U() {
  const lines = ['#EXTM3U'];
  for (const room of rows('live_room').filter((r) => Number(r.is_active) === 1)) {
    lines.push(`#EXTINF:-1 tvg-name="${room.title}" group-title="直播间",${room.title}`);
    lines.push(`/api/live/stream/${room.platform}/${room.room_id}`);
  }
  return lines.join('\n') + '\n';
}

export async function siteContent(siteId) {
  const row = rows('site').find((r) => String(r.id) === String(siteId) || r.key === String(siteId));
  if (!row) return JSON.stringify({ code: 404, message: '站点不存在' });
  return JSON.stringify({ key: row.key, name: row.name, type: 3, api: row.api, searchable: 1 });
}

export function driveJS() {
  return 'var rule = { title: "OmniBox", host: "", url: "/api/tvbox/drive/", searchUrl: "", searchable: 0, quickSearch: 0 };';
}

export function catvodIndex() {
  return 'var OmniBox = { getConfig: function () { return { sites: [], lives: [], parsers: [] }; } };';
}

export async function searchAll(wd) {
  const sites = rows('site').filter((r) => Number(r.is_active) === 1 && Number(r.type) === 2);
  const out = [];
  await Promise.all(sites.map(async (row) => {
    try {
      const data = await (await import('./cms.js')).search(row.api, wd);
      for (const item of data.list || []) out.push({ ...item, site_key: row.key, site_name: row.name });
    } catch {
      // 单站失败忽略
    }
  }));
  return { list: out, total: out.length };
}
