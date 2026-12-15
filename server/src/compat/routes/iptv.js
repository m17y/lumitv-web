import { ApiError, ok, readBody, paginate } from '../envelope.js';
import { newId, nowIso, toCamel, rows, findById, insert, remove, save } from '../store.js';
import { parseM3u } from '../../providers/live.js';
import { getText } from '../../lib/http.js';

/** 原版 IPTV 源：type 只接受 m3u / txt */

const TYPES = new Set(['m3u', 'txt']);

export function list(url) {
  const sorted = [...rows('iptv')].sort((a, b) => (b.is_default - a.is_default) || String(a.name).localeCompare(String(b.name)));
  return paginate(sorted.map(toCamel), url, { page: 1, pageSize: 20 });
}

export function enabled() {
  return rows('iptv').filter((r) => Number(r.is_active) === 1).map(toCamel);
}

export function create(body) {
  const type = String(body.type || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  if (!name) throw new ApiError(400, '名称不能为空');
  if (!TYPES.has(type)) throw new ApiError(400, '不支持的IPTV类型');
  const row = {
    id: newId(),
    name,
    url: String(body.url || '').trim(),
    content: String(body.content || ''),
    type,
    is_active: Number(body.isActive ?? 1) === 1 ? 1 : 0,
    time: nowIso(),
    is_default: Number(body.isDefault ?? 0),
    header: body.header ?? null
  };
  if (!row.url && !row.content) throw new ApiError(400, '播放地址不能为空');
  insert('iptv', row);
  return toCamel(row);
}

export function update(id, body) {
  const row = findById('iptv', id);
  if (!row) throw new ApiError(404, 'IPTV不存在');
  if (body.type !== undefined) {
    const type = String(body.type || '').trim().toLowerCase();
    if (!TYPES.has(type)) throw new ApiError(400, '不支持的IPTV类型');
    row.type = type;
  }
  if (body.name !== undefined) row.name = String(body.name).trim();
  if (body.url !== undefined) row.url = String(body.url).trim();
  if (body.content !== undefined) row.content = String(body.content);
  if (body.isActive !== undefined) row.is_active = Number(body.isActive) === 1 ? 1 : 0;
  if (body.header !== undefined) row.header = body.header;
  save();
  return toCamel(row);
}

export function removeByIds(ids) {
  return remove('iptv', ids);
}

export function setDefault(id) {
  for (const row of rows('iptv')) row.is_default = String(row.id) === String(id) ? 1 : 0;
  save();
}

export function setActive(ids, isActive) {
  let updated = 0;
  for (const row of rows('iptv')) {
    if (ids.includes(String(row.id))) {
      row.is_active = isActive;
      updated += 1;
    }
  }
  save();
  return updated;
}

async function loadSource(row) {
  if (row.content && String(row.content).trim()) return String(row.content);
  if (!row.url) throw new ApiError(400, '该IPTV源没有内容');
  return getText(row.url, { timeout: 20000 });
}

/** {groups:[{id,name,channels:[{id,name,logo,playUrls:[{url,line,ua}],format}]}]} */
export async function channels(id) {
  const row = findById('iptv', id);
  if (!row) throw new ApiError(404, 'IPTV不存在');
  const text = await loadSource(row);
  const groups = parseM3u(text);
  return {
    groups: groups.map((group) => ({
      id: newId(),
      name: group.name,
      channels: group.channels.map((channel) => ({
        id: newId(),
        name: channel.name,
        logo: channel.logo || '',
        playUrls: [{ url: channel.url, line: '', ua: '' }],
        format: /.m3u8(\?|$)/i.test(channel.url) ? 'm3u8' : 'flv'
      }))
    }))
  };
}
