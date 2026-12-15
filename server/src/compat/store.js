import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

/**
 * 原版是 GORM + SQLite，9 张表。这里用 JSON 落盘保持同样的字段语义：
 * 库里是 snake_case，对外 JSON 是 camelCase。
 */

const FILE = () => path.join(config.dataDir, 'compat.json');

const TABLES = [
  'site', 'iptv', 'live_room', 'analyze', 'drive', 'favorite',
  'play_history', 'setting', 'cloud_drive_metadata'
];

function emptyDb() {
  const db = { schemaVersion: 3 };
  for (const t of TABLES) db[t] = [];
  return db;
}

let cache = null;
let saveTimer = null;

function load() {
  if (cache) return cache;
  try {
    const raw = fs.readFileSync(FILE(), 'utf8');
    const parsed = JSON.parse(raw);
    cache = { ...emptyDb(), ...parsed };
  } catch {
    cache = emptyDb();
  }
  for (const t of TABLES) if (!Array.isArray(cache[t])) cache[t] = [];
  return cache;
}

export function data() {
  return load();
}

export function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flush();
  }, 120);
}

export function flush() {
  try {
    fs.mkdirSync(path.dirname(FILE()), { recursive: true });
    fs.writeFileSync(FILE(), JSON.stringify(cache ?? emptyDb(), null, 0));
  } catch (err) {
    console.error('[compat] 数据落盘失败:', err.message);
  }
}

export function newId() {
  return crypto.randomUUID();
}

export function nowIso() {
  return new Date().toISOString();
}

/** snake_case 行 → camelCase 对象 */
const CAMEL_FIX = {
  is_active: 'isActive',
  is_default: 'isDefault',
  room_id: 'roomId',
  cron_expr: 'cronExpr',
  proxy_mode: 'proxyMode',
  custom_proxy: 'customProxy',
  vod_id: 'vodId',
  resource_id: 'resourceId',
  resource_type: 'resourceType',
  cover_image: 'coverImage',
  extra_info: 'extraInfo',
  skip_start: 'skipStart',
  skip_end: 'skipEnd',
  skip_enabled: 'skipEnabled',
  is_following: 'isFollowing',
  current_progress: 'currentProgress',
  total_duration: 'totalDuration',
  episode_number: 'episodeNumber',
  episode_name: 'episodeName',
  share_url: 'shareUrl',
  drive_type: 'driveType',
  scrape_platform: 'scrapePlatform',
  scrape_type: 'scrapeType',
  scrape_data: 'scrapeData',
  video_mappings: 'videoMappings',
  danmu_mappings: 'danmuMappings',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  home_page: 'homePage'
};

export function toCamel(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) out[CAMEL_FIX[k] || k] = v;
  return out;
}

export function rows(table) {
  return load()[table];
}

export function findById(table, id) {
  return rows(table).find((r) => String(r.id) === String(id)) || null;
}

export function insert(table, row) {
  load()[table].push(row);
  save();
  return row;
}

export function remove(table, ids) {
  const set = new Set(ids.map(String));
  const db = load();
  const before = db[table].length;
  db[table] = db[table].filter((r) => !set.has(String(r.id)));
  save();
  return before - db[table].length;
}

export function getSetting(key, fallback = '') {
  const row = rows('setting').find((r) => r.key === key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  const db = load();
  const row = db.setting.find((r) => r.key === key);
  if (row) row.value = String(value);
  else db.setting.push({ id: newId(), key, value: String(value) });
  save();
  return row || db.setting[db.setting.length - 1];
}
