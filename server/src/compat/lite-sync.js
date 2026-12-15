import { rows } from './store.js';
import { db } from '../lib/db.js';

/**
 * 让自研轻前端（/lite）复用原版兼容层的数据。
 *
 * /lite 读的是自研接口（/api/sources、/api/home、/api/live…），
 * 而原版接口（/api/site、/api/iptv…）才是真正被 UI 与服务端写入的地方。
 * 这里把 compat 的 site / iptv 投影成 legacy 的 sources / liveSources，
 * 每次请求前重算，保证两边看到的是同一份数据（legacy 侧的写入会被覆盖，
 * 单色界面只做浏览，源管理请用原版后台）。
 */

function siteToSource(row) {
  return {
    id: row.id,
    name: row.name,
    type: 'cms',
    enabled: Number(row.is_active) === 1,
    searchable: true,
    createdAt: row.time,
    updatedAt: row.time,
    config: { apis: [{ name: row.name, api: row.api }] },
    code: ''
  };
}

function iptvToLiveSource(row) {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    enabled: Number(row.is_active) === 1,
    createdAt: row.time
  };
}

export function syncLegacyFromCompat() {
  const sites = rows('site').map(siteToSource);
  const iptv = rows('iptv').filter((row) => String(row.type) === 'm3u').map(iptvToLiveSource);

  const changed =
    JSON.stringify(db.data.sources) !== JSON.stringify(sites) ||
    JSON.stringify(db.data.liveSources) !== JSON.stringify(iptv);

  if (!changed) return false;
  db.data.sources = sites;
  db.data.liveSources = iptv;
  // 只改内存，不落 db.json，避免两套数据互相覆盖
  return true;
}
