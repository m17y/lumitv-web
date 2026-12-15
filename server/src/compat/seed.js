import { newId, nowIso, rows, insert, getSetting, setSetting } from './store.js';
import { setPassword, SECURITY_KEY } from './auth.js';

/**
 * 首次启动播种的默认影视站资源。
 *
 * 全是苹果CMS（MacCMS V10）公开采集接口，type=2。
 * 收录标准：2026-12 实测 ?ac=list&pg=1 能返回 20 条列表 + 分类表。
 * priority 越大越靠前，按实测响应速度排的（快的在前）。
 */
const DEFAULT_SITES = [
  { key: 'jinying', name: '金鹰资源', api: 'https://jyzyapi.com/api.php/provide/vod/', priority: 90 },
  { key: 'hongniu', name: '红牛资源', api: 'https://www.hongniuzy2.com/api.php/provide/vod/', priority: 85 },
  { key: 'tianya', name: '天涯资源', api: 'https://tyyszy.com/api.php/provide/vod/', priority: 80 },
  { key: 'zuid', name: '最大资源', api: 'https://api.zuidapi.com/api.php/provide/vod/', priority: 75 },
  { key: 'modu', name: '魔都资源', api: 'https://www.mdzyapi.com/api.php/provide/vod/', priority: 70 },
  { key: 'zy360', name: '360资源', api: 'https://360zy.com/api.php/provide/vod/', priority: 65 },
  { key: 'guangsu', name: '光速资源', api: 'https://api.guangsuapi.com/api.php/provide/vod/', priority: 60 },
  { key: 'shandian', name: '闪电资源', api: 'https://sdzyapi.com/api.php/provide/vod/', priority: 55 },
  { key: 'haohua', name: '豪华资源', api: 'https://hhzyapi.com/api.php/provide/vod/', priority: 50 }
];

/** 已播种过就不再动，避免用户删光后被强行塞回来 */
const SEEDED_FLAG = 'defaults_seeded';

/**
 * 首次启动写入默认影视站。已存在的（同 api）跳过，可重复调用。
 * @returns {number} 本次新增条数
 */
export function ensureDefaultSites() {
  if (getSetting(SEEDED_FLAG, '')) return 0;

  const existing = new Set(rows('site').map((r) => String(r.api || '').trim().toLowerCase()));
  let added = 0;

  for (const item of DEFAULT_SITES) {
    const api = item.api.trim().toLowerCase();
    if (existing.has(api)) continue;
    insert('site', {
      id: newId(),
      key: item.key,
      name: item.name,
      api: item.api,
      type: 2,
      is_active: 1,
      time: nowIso(),
      is_default: 0,
      remark: '',
      tags: '',
      priority: item.priority,
      proxy_mode: 'none',
      custom_proxy: ''
    });
    existing.add(api);
    added += 1;
  }

  setSetting(SEEDED_FLAG, '1');
  return added;
}

/**
 * 全新安装的引导口令。
 *
 * 兼容模式（/api/*）下登录用的是安全密码，而启动时打印的「管理口令」是自带模式
 * 的会话令牌，两者不是一回事——直接照抄会得到「安全密码未设置，请先设置密码」。
 * 这里把 ADMIN_TOKEN 或已生成的管理口令直接落成安全密码，让打印出来的口令真能用。
 *
 * 只在「还没有密码」时执行，绝不覆盖用户已设的密码。
 * @returns {boolean} 是否写入了密码
 */
export function ensureInitialPassword(token) {
  if (getSetting(SECURITY_KEY, '')) return false;
  const pw = String(token || '').trim();
  if (pw.length < 6) return false;
  try {
    setPassword(pw);
    return true;
  } catch {
    return false;
  }
}
