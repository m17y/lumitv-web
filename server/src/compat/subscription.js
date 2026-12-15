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

// 原版 spider 里写死的 md5 常量（与本仓库 /Omnibox.jar 对应）
const SPIDER_MD5 = 'cc3b3d2ddf389338b62eccd4a938b610';

// UZ 端弹幕/推荐插件的 codeID，同样是原版编译期常量
const UZ_DANMU_CODE_ID = 'dvfIhtDpoScOYbi61ICYlfBbqCBw9iC4';
const UZ_RECOMMEND_CODE_ID = 'hZC5h9Id3nP6mwaolSXqNemBLQCMFqhw';

export function tvboxSubscription(url, req) {
  const origin = baseUrl(req);
  const token = url.searchParams.get('token') || '';

  // 键顺序与原版一致：lives / parses / sites / spider
  const lives = rows('iptv')
    .filter((r) => Number(r.is_active) === 1)
    .map((row) => ({ name: row.name, type: 0, url: row.url }));

  const parses = rows('analyze')
    .filter((r) => Number(r.is_active) === 1)
    .map((row) => ({ name: row.name, type: row.type, url: row.url }));

  const sites = [
    // 原版内置的豆瓣 JS 站
    { api: `${origin}/js/douban_min.js`, filterable: 1, key: 'js_douban', name: '豆瓣推荐', searchable: 0, type: 3 }
  ];
  for (const row of rows('site').filter((r) => Number(r.is_active) === 1)) {
    // 采集站走 JS 代理站（type 4），地址里必须带 tvbox token，否则 APK 拉不到内容
    sites.push({
      api: `${origin}/api/tvbox/site/${row.id}/?token=${token}`,
      key: String(row.id),
      name: row.name,
      type: 4
    });
  }
  // 网盘相关站（mobile / comprehensive_drive / push_agent）按需求不输出

  return {
    lives,
    parses,
    sites,
    // 原版内置 spider 的 md5 常量。我们 /Omnibox.jar 与原版逐字节相同，
    // 但原版输出的是编译期常量而非实算值，这里照抄以保证行为一致。
    spider: `${origin}/Omnibox.jar;md5;${SPIDER_MD5}`
  };
}

export function uzSubscription(url, req) {
  const origin = baseUrl(req);

  // 键顺序与原版一致：danMu / live / recommend / vod
  return {
    danMu: [
      {
        api: 'https://raw.githubusercontent.com/YYDS678/uzVideo-extensions/main/danMu/js/danMu5.txt',
        codeID: UZ_DANMU_CODE_ID,
        env: '豆儿弹幕API##使用兼容弹弹Play协议的API 格式 线路名称1@地址1|线路名称2@地址2',
        name: '豆儿弹幕',
        order: 'A02',
        remark: '🍃豆儿出品，不属精品！',
        type: 400,
        version: 9
      }
    ],
    live: rows('iptv')
      .filter((r) => Number(r.is_active) === 1)
      .map((row) => ({ api: row.url, name: row.name, type: 10 })),
    recommend: [
      {
        api: 'https://raw.githubusercontent.com/YYDS678/uzVideo-extensions/main/recommend/js/douban.txt',
        codeID: UZ_RECOMMEND_CODE_ID,
        name: '豆瓣推荐',
        remark: 'iOS14 以上版本可用',
        type: 200,
        version: 4
      }
    ],
    vod: rows('site')
      .filter((r) => Number(r.is_active) === 1)
      .map((row) => ({ api: row.api, name: `[采] ${row.name}`, type: 0 }))
    // 网盘条目（type 101，/api/js/drive/*.js）按需求不输出
  };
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

// ---- TVBox 站点代理：把采集站输出转成 TVBox 认的 JSON ----

// 原版列表/详情项的字段与顺序（17 个，缺值输出字符串 "<nil>"）
const TVBOX_FIELDS = [
  'vod_id', 'vod_name', 'vod_pic', 'vod_content', 'vod_year', 'vod_area', 'vod_lang',
  'vod_actor', 'vod_director', 'vod_play_url', 'vod_play_from', 'type_name',
  'vod_time', 'vod_remarks', 'vod_sub', 'vod_tag', 'vod_class'
];

function tvboxStr(v) {
  if (v === undefined || v === null) return '<nil>';
  if (Array.isArray(v)) return v.join(',');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function tvboxItem(item) {
  const out = {};
  for (const key of TVBOX_FIELDS) out[key] = tvboxStr(item?.[key]);
  return out;
}

// class 只有两个字段（原版 TVBox 输出不带 type_pid）
function tvboxClass(list) {
  const arr = Array.isArray(list) ? list : Array.isArray(list?.class) ? list.class : [];
  return arr.map((c) => ({ type_id: String(c?.type_id ?? ''), type_name: String(c?.type_name ?? '') }));
}

export async function siteContent(siteId, url) {
  const row = rows('site').find((r) => String(r.id) === String(siteId) || r.key === String(siteId));
  if (!row) throw new ApiError(404, '采集站不存在');

  const q = url?.searchParams;
  const wd = q?.get('wd');
  const ids = q?.get('ids');

  // 搜索：{list, pagecount, total}
  if (wd) {
    const raw = await fetchRaw(row.api, { ac: 'list', pg: 1, wd });
    return {
      list: (Array.isArray(raw.list) ? raw.list : []).map(tvboxItem),
      pagecount: Number(raw.pagecount ?? 0) || 0,
      total: Number(raw.total ?? 0) || 0
    };
  }

  // 详情：{list}
  if (ids) {
    const raw = await fetchRaw(row.api, { ac: 'detail', ids });
    return { list: (Array.isArray(raw.list) ? raw.list : []).map(tvboxItem) };
  }

  // 分类 / 首页：形状都是 {class, list}。
  // 原版**忽略** t 参数（实测 t=1/2/6 与首页同结果，上游带 t 反而可能空），
  // 只把 pg 传给上游，这里保持一致。
  const pg = Number(q?.get('pg') || 1) || 1;
  const raw = await fetchRaw(row.api, { ac: 'list', pg });
  return { class: tvboxClass(raw.class), list: (Array.isArray(raw.list) ? raw.list : []).map(tvboxItem) };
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
