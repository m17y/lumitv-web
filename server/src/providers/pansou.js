import { getJSON } from '../lib/http.js';
import { config } from '../config.js';

const CLOUD_LABELS = {
  quark: '夸克网盘',
  aliyun: '阿里云盘',
  baidu: '百度网盘',
  uc: 'UC 网盘',
  tianyi: '天翼云盘',
  mobile: '移动云盘',
  '115': '115 网盘',
  pikpak: 'PikPak',
  xunlei: '迅雷网盘',
  '123': '123 网盘',
  magnet: '磁力链接',
  ed2k: '电驴链接',
  others: '其他'
};

export function pansouEnabled() {
  return Boolean(config.pansouUrl);
}

function normalizeLink(raw, type) {
  return {
    type,
    typeLabel: CLOUD_LABELS[type] || type,
    url: String(raw.url || '').trim(),
    password: String(raw.password || '').trim(),
    note: String(raw.note || raw.title || '').trim(),
    source: String(raw.source || '').trim(),
    datetime: String(raw.datetime || '').trim()
  };
}

/** 调用 Pansou（网盘搜索）并归一化成 <云盘类型> 分组 */
export async function searchPansou(keyword) {
  if (!pansouEnabled()) throw Object.assign(new Error('未配置 PANSOU_URL'), { status: 400 });
  const url = `${config.pansouUrl}/api/search?kw=${encodeURIComponent(keyword)}&res=merge`;
  const data = await getJSON(url, { timeout: 20000 });
  const merged = data?.data?.merged_by_type || data?.merged_by_type;

  if (merged && typeof merged === 'object') {
    const groups = Object.entries(merged)
      .map(([type, links]) => ({
        type,
        typeLabel: CLOUD_LABELS[type] || type,
        items: (Array.isArray(links) ? links : []).map((link) => normalizeLink(link, type)).filter((link) => link.url)
      }))
      .filter((group) => group.items.length);
    return { keyword, groups, total: groups.reduce((sum, group) => sum + group.items.length, 0) };
  }

  const flat = Array.isArray(data?.data) ? data.data : [];
  const items = flat.map((link) => normalizeLink(link, link.type || 'others')).filter((link) => link.url);
  return {
    keyword,
    groups: items.length ? [{ type: 'others', typeLabel: CLOUD_LABELS.others, items }] : [],
    total: items.length
  };
}
