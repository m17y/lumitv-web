import { ApiError, ok, fail, readBody, assertJsonBody, paginate, send } from './envelope.js';
import * as auth from './auth.js';
import * as store from './store.js';
import { newId, nowIso, toCamel, rows, findById, insert, remove, save, getSetting, setSetting } from './store.js';
import * as media from './routes/media.js';
import * as iptv from './routes/iptv.js';
import * as live from './routes/live.js';
import * as user from './routes/user.js';
import * as misc from './routes/misc.js';
import { doubanRecommendation } from './routes/douban.js';
import { forwardDanmaku } from '../providers/danmaku.js';
import * as cproxy from './proxy.js';
import { tmdbEnabled, tmdbSearch, tmdbDetail } from '../providers/tmdb.js';
import { config } from '../config.js';

/**
 * 原版（lampon/omnibox:v1.4.4）接口兼容层。
 * 路由与 gin 路由表一一对应；响应信封 {code,message,data,success}
 * （例外：/api/drive-manage* 原版用的是 {data, ok}）。
 */

const routes = [];
function on(method, pattern, handler, opts = {}) {
  routes.push({ method, pattern, handler, auth: opts.auth !== false });
}

function ids(body) {
  return (body.ids || []).map(String);
}

/**
 * 原版各 handler 的 body 绑定措辞（实测自 v1.4.4）。
 * 空 body / 非法 JSON 一律先 400，措辞按模块区分；%s 处填 Go 解码器错误。
 */
const BODY_GUARDS = [
  ['POST', /^\/api\/auth\/login$/, '请求参数错误'],
  ['POST', /^\/api\/settings\/security$/, '请求参数错误'],
  ['POST', /^\/api\/settings\/tvbox-token$/, '请求参数无效'],
  ['POST', /^\/api\/setting\//, '请求参数无效'],
  ['POST', /^\/api\/site$/, '请求参数无效'],
  ['PUT', /^\/api\/site(\/|$)/, '请求参数无效'],
  ['POST', /^\/api\/iptv$/, '参数格式错误'],
  ['PUT', /^\/api\/iptv(\/|$)/, '参数格式错误'],
  ['PUT', /^\/api\/analyze(\/|$)/, '参数格式错误'],
  ['POST', /^\/api\/live-room(\/|$)/, '参数错误'],
  ['PUT', /^\/api\/live-room(\/|$)/, '参数错误'],
  ['PUT', /^\/api\/favorite(\/|$)/, '参数格式错误'],
  ['POST', /^\/api\/play-history$/, '参数错误: %s'],
  ['PUT', /^\/api\/play-history(\/|$)/, '参数错误: %s'],
  ['POST', /^\/api\/pancheck(\/|$)/, '请求参数无效: %s'],
  ['PUT', /^\/api\/pancheck(\/|$)/, '请求参数无效: %s'],
  ['POST', /^\/api\/cloud-drive(\/|$)/, '请求参数错误: %s'],
  ['PUT', /^\/api\/cloud-drive(\/|$)/, '请求参数错误: %s'],
  ['POST', /^\/api\/cloud-auth$/, '请求参数错误'],
  ['PUT', /^\/api\/cloud-auth$/, '请求参数错误'],
  ['PUT', /^\/api\/ai-model$/, '请求参数格式错误'],
  ['PUT', /^\/api\/network-proxy$/, '请求参数格式错误'],
  ['POST', /^\/api\/danmu\/match$/, '请求参数错误'],
  ['PUT', /^\/api\/drive-manage(\/|$)/, '参数格式错误'],
  ['POST', /^\/api\/drive-manage\/active$/, '参数错误'],
  ['POST', /^\/api\/proxy\/tencent-sug$/, 'Invalid request body: %s']
];

/** 这些路径不绑定 body（生成类/健康检查/扫码初始化） */
const BODY_GUARD_SKIP = [/\/generate$/, /\/health$/, /\/initialize$/, /\/default$/];

function bodyGuardFor(method, pathname) {
  if (BODY_GUARD_SKIP.some((re) => re.test(pathname))) return null;
  for (const [m, re, template] of BODY_GUARDS) {
    if (m === method && re.test(pathname)) return template;
  }
  return null;
}

// ---------------- 鉴权 / 安全 ----------------

/**
 * 设置/修改/关闭访问密码。
 *   {password}              —— 设置或修改（沿用原版前端的行为）
 *   {password, enabled}     —— 同时指定开关
 *   {enabled:false}         —— 关闭（需要 currentPassword 或已登录）
 *   {enabled:true}          —— 打开（需要已有密码或同时给 password）
 * 已有密码时，改密/关闭都要求 currentPassword 或 Bearer token，避免局域网里被人随手改掉。
 */
on('POST', /^\/api\/settings\/security$/, async (req, res) => {
  const body = await readBody(req);
  const password = String(body.password || '').trim();
  const currentPassword = String(body.currentPassword || '').trim();
  const hasEnabled = typeof body.enabled === 'boolean';
  const loggedIn = auth.authed(req);

  // 已有密码且启用中：敏感操作要证明身份
  if (auth.passwordSet() && auth.securityEnabled() && !loggedIn) {
    if (!currentPassword) throw new ApiError(401, '请输入当前密码');
    if (!auth.verify(currentPassword)) throw new ApiError(401, '当前密码错误');
  }

  if (hasEnabled && body.enabled === false) {
    auth.setEnabled(false);
    return ok(res, { enabled: false, hasPassword: auth.hasPassword() }, '访问密码已关闭');
  }

  if (hasEnabled && body.enabled === true) {
    if (password) auth.setPassword(password);
    auth.setEnabled(true);
    return ok(res, { enabled: true, hasPassword: auth.hasPassword() }, '访问密码已开启');
  }

  // 原版是 binding 校验：password 缺失或空串都是「请求参数错误」，长度不足才是长度提示
  if (!password) throw new ApiError(400, '请求参数错误');
  auth.setPassword(password);
  return ok(res, { enabled: true, hasPassword: auth.hasPassword() }, '安全设置更新成功');
}, { auth: false });

on('GET', /^\/api\/settings\/security$/, async (req, res) => {
  // 默认态与原版逐字段一致：只有 hasPassword。
  // 仅在关闭访问密码时多带一个 enabled:false，供前端跳过验证流程（对齐契约差分用）。
  const payload = { hasPassword: auth.passwordSet() };
  if (!auth.securityEnabled()) payload.enabled = false;
  return ok(res, payload, 'success');
}, { auth: false });

on('POST', /^\/api\/auth\/login$/, async (req, res) => {
  const body = await readBody(req);
  return ok(res, auth.login(String(body.password || '')), '登录成功');
}, { auth: false });

// ---------------- setting ----------------

on('GET', /^\/api\/setting$/, async (req, res) => ok(res, misc.settingAll(), '获取所有设置成功'));
on('GET', /^\/api\/setting\/pansou$/, async (req, res) => ok(res, misc.pansouGet(), '获取盘搜配置成功'));
on('POST', /^\/api\/setting\/pansou$/, async (req, res) => ok(res, misc.pansouSet(await readBody(req)), '更新盘搜配置成功'));
on('GET', /^\/api\/setting\/pansou\/health$/, async (req, res) => ok(res, { status: 'unknown' }, '未配置盘搜服务'));
on('POST', /^\/api\/setting\/pansou\/initialize$/, async (req, res) => ok(res, null, '未配置盘搜服务'));
on('GET', /^\/api\/setting\/catvod-password$/, async (req, res) => ok(res, misc.catvodPasswordGet(), '获取密码成功'));
on('POST', /^\/api\/setting\/catvod-password\/generate$/, async (req, res) => ok(res, misc.catvodPasswordGenerate(), '生成成功'));
on('GET', /^\/api\/setting\/([^/]+)$/, async (req, res, url, p) => ok(res, misc.settingGet(p[0]), '获取设置成功'));
on('POST', /^\/api\/setting\/([^/]+)$/, async (req, res, url, p) => {
  misc.settingSet(p[0], await readBody(req));
  return ok(res, null, '设置更新成功');
});
on('DELETE', /^\/api\/setting\/([^/]+)$/, async (req, res, url, p) => {
  misc.settingDelete(p[0]);
  return ok(res, null, '删除成功');
});

// ---------------- settings/tvbox-token ----------------

on('GET', /^\/api\/settings\/tvbox-token$/, async (req, res) => {
  if (!getSetting('tvbox_token', '')) misc.tvboxTokenGenerate();
  return ok(res, misc.tvboxTokenGet(), '获取成功');
});
on('POST', /^\/api\/settings\/tvbox-token$/, async (req, res) => ok(res, misc.tvboxTokenSet(await readBody(req)), '更新成功'));
on('POST', /^\/api\/settings\/tvbox-token\/generate$/, async (req, res) => ok(res, misc.tvboxTokenGenerate(), '生成成功'));

// ---------------- site ----------------

function siteOut(row) {
  const out = toCamel(row);
  const list = row.tags ? String(row.tags).split(',').filter(Boolean) : [];
  out.tags = list.length ? list : null;
  return out;
}

function siteFromBody(body, base = {}) {
  const row = {
    id: base.id || newId(),
    key: String(body.key ?? base.key ?? '').trim(),
    name: String(body.name ?? base.name ?? '').trim(),
    api: String(body.api ?? base.api ?? '').trim(),
    type: Number(body.type ?? base.type ?? 2),
    is_active: Number(body.isActive ?? base.is_active ?? 1) === 1 ? 1 : 0,
    time: base.time || nowIso(),
    is_default: Number(body.isDefault ?? base.is_default ?? 0),
    remark: String(body.remark ?? base.remark ?? ''),
    tags: Array.isArray(body.tags) ? body.tags.join(',') : String(body.tags ?? base.tags ?? ''),
    priority: Number(body.priority ?? base.priority ?? 0),
    proxy_mode: String(body.proxyMode ?? base.proxy_mode ?? 'none'),
    custom_proxy: String(body.customProxy ?? base.custom_proxy ?? '')
  };
  if (!row.key || !row.name || !row.api || !Number.isFinite(row.type)) throw new ApiError(400, '请求参数无效');
  return row;
}

on('GET', /^\/api\/site$/, async (req, res, url) => {
  const sorted = [...rows('site')].sort((a, b) => (b.is_default - a.is_default) || (a.priority - b.priority));
  return ok(res, paginate(sorted.map(siteOut), url, { page: 1, pageSize: 20 }), '获取站点列表成功');
});

on('GET', /^\/api\/site\/enabled$/, async (req, res) => {
  return ok(res, rows('site').filter((r) => Number(r.is_active) === 1).map(siteOut), '获取成功');
});

on('GET', /^\/api\/site\/tags$/, async (req, res) => {
  const set = new Set();
  for (const row of rows('site')) String(row.tags || '').split(',').filter(Boolean).forEach((t) => set.add(t.trim()));
  return ok(res, [...set], '获取成功');
});

on('POST', /^\/api\/site$/, async (req, res) => {
  const row = siteFromBody(await readBody(req));
  if (rows('site').some((r) => r.key === row.key)) throw new ApiError(400, '新增失败，key可能已存在');
  insert('site', row);
  return ok(res, siteOut(row), '新增成功');
});

on('PUT', /^\/api\/site\/([^/]+)$/, async (req, res, url, p) => {
  const target = findById('site', p[0]);
  if (!target) throw new ApiError(404, '站点不存在');
  Object.assign(target, siteFromBody({ ...toCamel(target), ...(await readBody(req)) }, target));
  save();
  return ok(res, siteOut(target), '更新成功');
});

on('POST', /^\/api\/site\/active$/, async (req, res) => {
  const body = await readBody(req);
  const isActive = Number(body.isActive) === 1 || body.isActive === true ? 1 : 0;
  let updated = 0;
  for (const row of rows('site')) {
    if (ids(body).includes(String(row.id))) {
      row.is_active = isActive;
      updated += 1;
    }
  }
  save();
  if (!ids(body).length) throw new ApiError(400, '参数错误');
  return ok(res, null, '更新成功');
});

on('POST', /^\/api\/site\/([^/]+)\/default$/, async (req, res, url, p) => {
  for (const row of rows('site')) row.is_default = String(row.id) === String(p[0]) ? 1 : 0;
  save();
  return ok(res, null, '设置成功');
});

on('DELETE', /^\/api\/site$/, async (req, res, url) => {
  const body = await readBody(req).catch(() => ({}));
  const list = (body.ids || []).map(String);
  if (!list.length) throw new ApiError(400, 'ids必须为非空数组');
  remove('site', list);
  return ok(res, null, '删除成功');
});

// ---------------- site-media ----------------

on('GET', /^\/api\/site-media\/([^/]+)\/speed$/, async (req, res, url, p) => {
  const result = await media.speed(p[0]);
  return ok(res, result.data, result.message);
});

on('GET', /^\/api\/site-media\/([^/]+)\/([^/]+)$/, async (req, res, url, p) => {
  const result = await media.handle(p[1], p[0], url);
  return ok(res, result.data, result.message);
});

// ---------------- iptv ----------------

on('GET', /^\/api\/iptv$/, async (req, res, url) => ok(res, iptv.list(url), '获取IPTV列表成功'));
on('GET', /^\/api\/iptv\/enabled$/, async (req, res) => ok(res, iptv.enabled(), '获取启用IPTV成功'));
on('POST', /^\/api\/iptv$/, async (req, res) => ok(res, iptv.create(await readBody(req)), '创建IPTV成功'));
on('PUT', /^\/api\/iptv\/([^/]+)$/, async (req, res, url, p) => ok(res, iptv.update(p[0], await readBody(req)), '更新IPTV成功'));
on('DELETE', /^\/api\/iptv$/, async (req, res) => {
  const body = await readBody(req).catch(() => ({}));
  if (!ids(body).length) throw new ApiError(400, 'ids必须为非空数组');
  return ok(res, { deleted: iptv.removeByIds(ids(body)) }, '删除IPTV成功');
});
on('POST', /^\/api\/iptv\/active$/, async (req, res) => {
  const body = await readBody(req);
  if (!ids(body).length) throw new ApiError(400, '参数错误');
  iptv.setActive(ids(body), Number(body.isActive) === 1 ? 1 : 0);
  return ok(res, null, '更新IPTV激活状态成功');
});
on('POST', /^\/api\/iptv\/([^/]+)\/default$/, async (req, res, url, p) => {
  iptv.setDefault(p[0]);
  return ok(res, null, '设置默认IPTV成功');
});
on('GET', /^\/api\/iptv\/proxy$/, async (req, res, url) => {
  // 原版缺参时是纯文本 400，不是信封
  if (!url.searchParams.get('url')) {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Missing url parameter');
    return true;
  }
  return cproxy.handleProxy(req, res, url);
});
on('GET', /^\/api\/iptv\/([^/]+)\/channels\/custom$/, async (req, res, url, p) => ok(res, await iptv.channels(p[0]), '获取频道列表成功'));
on('GET', /^\/api\/iptv\/([^/]+)\/channels$/, async (req, res, url, p) => ok(res, await iptv.channels(p[0]), '获取频道列表成功'));

// ---------------- live-room ----------------

on('GET', /^\/api\/live\/platforms$/, async (req, res) => ok(res, { platforms: live.PLATFORMS }, '获取支持的平台列表成功'));
on('GET', /^\/api\/live\/stream\/([^/]+)\/([^/]+)$/, async (req, res, url, p) => {
  const result = await live.stream(p[0], p[1]);
  return ok(res, result, '获取直播流信息成功');
});
on('GET', /^\/api\/live\/platforms\/([^/]+)\/validate\/([^/]+)$/, async (req, res, url, p) => {
  if (!live.PLATFORMS.includes(p[0])) throw new ApiError(400, 'unsupported platform');
  const result = await live.stream(p[0], p[1]).catch((err) => ({ success: false, message: err.message }));
  return ok(res, { valid: Boolean(result.success) }, '验证房间号成功');
});
on('GET', /^\/api\/live\/platforms\/([^/]+)$/, async (req, res, url, p) => {
  const info = live.PLATFORM_INFO[p[0]];
  if (!info) throw new ApiError(400, 'unsupported platform');
  return ok(res, info, '获取平台信息成功');
});
on('GET', /^\/api\/live\/([^/]+)\/([^/]+)$/, async (req, res, url, p) => {
  if (!live.PLATFORMS.includes(p[0])) throw new ApiError(400, 'unsupported platform');
  const result = await live.stream(p[0], p[1]).catch(() => ({ success: false }));
  const target = result?.data?.stream_urls?.hls || result?.data?.stream_urls?.flv;
  if (!target) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Live stream not found');
    return true;
  }
  res.writeHead(302, { location: target });
  res.end();
  return true;
});
on('GET', /^\/api\/live\/stream\/([^/]+)\/([^/]+)$/, async (req, res, url, p) => {
  if (!live.PLATFORMS.includes(p[0])) throw new ApiError(400, 'unsupported platform');
  const result = await live.stream(p[0], p[1]);
  return ok(res, result, '获取直播流信息成功');
});

on('GET', /^\/api\/live-room$/, async (req, res, url) => ok(res, live.list(url), '获取直播间列表成功'));
on('GET', /^\/api\/live-room\/info$/, async (req, res, url) => {
  const page = live.list(url);
  const data = [];
  for (const room of page.list) {
    const info = await live.stream(room.platform, room.roomId).catch(() => ({ success: false }));
    const payload = info.success ? info.data : null;
    data.push({
      id: room.id,
      title: payload?.title || room.title,
      cronExpr: room.cronExpr,
      platform: room.platform,
      roomId: room.roomId,
      remark: room.remark,
      isActive: room.isActive,
      isDefault: room.isDefault,
      isLive: Boolean(payload?.status),
      cover: payload?.cover || '',
      streamer: payload?.streamer || '',
      viewCount: String(payload?.view_count ?? ''),
      playUrl: payload?.play_url || '',
      time: room.time,
      hasMultiStream: Boolean(payload?.multi_stream_urls?.length),
      multiStreamUrls: payload?.multi_stream_urls || []
    });
  }
  return ok(res, {
    data,
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
    pages: Math.ceil(page.total / page.pageSize) || 0,
    elapsed: 0
  }, '获取直播间列表成功');
});
on('GET', /^\/api\/live-room\/([^/]+)$/, async (req, res, url, p) => {
  const row = findById('live_room', p[0]);
  if (!row) throw new ApiError(404, '直播间不存在');
  return ok(res, toCamel(row), '获取直播间成功');
});
on('POST', /^\/api\/live-room$/, async (req, res) => ok(res, live.create(await readBody(req)), '创建直播间成功'));
on('PUT', /^\/api\/live-room\/([^/]+)$/, async (req, res, url, p) => ok(res, live.update(p[0], await readBody(req)), '更新直播间成功'));
on('DELETE', /^\/api\/live-room$/, async (req, res, url) => {
  // 坑：原版 ids 走 query，body 里的 ids 不认
  const queryIds = (url.searchParams.get('ids') || '').split(',').filter(Boolean);
  if (!queryIds.length) throw new ApiError(400, 'ID不能为空');
  live.removeByIds(queryIds);
  return ok(res, null, '删除成功');
});
on('POST', /^\/api\/live-room\/active$/, async (req, res) => {
  const body = await readBody(req);
  return ok(res, { updated: live.setActive(ids(body), Number(body.isActive) === 1 ? 1 : 0) }, '更新成功');
});

// ---------------- favorite ----------------

on('GET', /^\/api\/favorite$/, async (req, res, url) => ok(res, user.favoriteList(url), '获取收藏列表成功'));
on('GET', /^\/api\/favorite\/status$/, async (req, res, url) => {
  if (!url.searchParams.get('resourceId') && !url.searchParams.get('resource_id')) throw new ApiError(400, '缺少必要参数');
  return ok(res, user.favoriteStatus(url), '检查成功');
});
on('POST', /^\/api\/favorite$/, async (req, res) => ok(res, user.favoriteAdd(await readBody(req)), '添加收藏成功'));
on('PUT', /^\/api\/favorite\/([^/]+)$/, async (req, res, url, p) => ok(res, user.favoriteUpdate(p[0], await readBody(req)), '更新收藏成功'));
// 原版：DELETE /api/favorite/status?resourceId=&type= 幂等移除，恒返回成功
on('DELETE', /^\/api\/favorite\/status$/, async (req, res, url) => {
  user.favoriteRemoveByResource(url.searchParams.get('resourceId') || '', url.searchParams.get('type') || '');
  return ok(res, null, '移除收藏成功');
});
on('DELETE', /^\/api\/favorite\/([^/]+)$/, async (req, res, url, p) => {
  user.favoriteRemove(p[0]);
  return ok(res, null, '移除收藏成功');
});
on('DELETE', /^\/api\/favorite$/, async (req, res) => {
  const body = await readBody(req).catch(() => ({}));
  if (!Array.isArray(body.ids)) throw new ApiError(400, '缺少必要参数');
  user.favoriteBatchRemove(ids(body));
  return ok(res, null, '批量移除收藏成功');
});

// ---------------- play-history ----------------

on('GET', /^\/api\/play-history$/, async (req, res, url) => ok(res, user.historyList(url), '获取播放历史成功'));
on('GET', /^\/api\/play-history\/video$/, async (req, res, url) => ok(res, user.historyVideo(url), '获取播放历史成功'));
on('GET', /^\/api\/play-history\/following$/, async (req, res, url) => ok(res, user.followingList(url), '获取加追列表成功'));
on('GET', /^\/api\/play-history\/progress$/, async (req, res, url) => {
  const data = user.historyProgressGet(url);
  if (data.notFound) return ok(res, null, '未找到播放记录');
  return ok(res, data, '获取播放进度成功');
});
on('POST', /^\/api\/play-history$/, async (req, res) => ok(res, user.historyAdd(await readBody(req)), '添加播放历史成功'));
on('PUT', /^\/api\/play-history\/progress$/, async (req, res) => ok(res, user.historyProgressUpdate(await readBody(req)), '更新播放进度成功'));
on('PUT', /^\/api\/play-history\/following$/, async (req, res) => ok(res, user.followingUpdate(await readBody(req)), '更新加追状态成功'));
on('PUT', /^\/api\/play-history\/skip-settings$/, async (req, res) => ok(res, user.historySkip(await readBody(req)), '更新跳过设置成功'));
on('DELETE', /^\/api\/play-history\/([^/]+)$/, async (req, res, url, p) => {
  user.historyDelete(p[0]);
  return ok(res, null, '删除成功');
});
on('DELETE', /^\/api\/play-history$/, async (req, res) => {
  const body = await readBody(req).catch(() => ({}));
  return ok(res, user.historyClear(body), '清空播放历史成功');
});

// ---------------- analyze ----------------

on('GET', /^\/api\/analyze$/, async (req, res, url) => ok(res, misc.analyzeList(url), '获取解析列表成功'));
on('GET', /^\/api\/analyze\/enabled$/, async (req, res) => ok(res, misc.analyzeEnabled(), '获取成功'));
on('GET', /^\/api\/analyze\/play$/, async (req, res, url) => ok(res, misc.analyzePlay(url), '获取成功'));
on('POST', /^\/api\/analyze$/, async (req, res) => ok(res, misc.analyzeCreate(await readBody(req)), '新增解析成功'));
on('PUT', /^\/api\/analyze\/([^/]+)$/, async (req, res, url, p) => ok(res, misc.analyzeUpdate(p[0], await readBody(req)), '更新成功'));
on('DELETE', /^\/api\/analyze$/, async (req, res) => {
  const body = await readBody(req).catch(() => ({}));
  if (!ids(body).length) throw new ApiError(400, 'ids必须为非空数组');
  return ok(res, { deleted: misc.analyzeDelete(ids(body)) }, '删除成功');
});
on('POST', /^\/api\/analyze\/active$/, async (req, res) => {
  const body = await readBody(req);
  if (!ids(body).length) throw new ApiError(400, '参数错误');
  misc.analyzeActive(ids(body), Number(body.isActive) === 1 ? 1 : 0);
  return ok(res, null, '操作成功');
});
on('POST', /^\/api\/analyze\/([^/]+)\/default$/, async (req, res, url, p) => {
  misc.analyzeDefault(p[0]);
  return ok(res, null, '设置成功');
});

// ---------------- drive-manage（原版用 {data, ok} 信封） ----------------

function driveOk(res, data) {
  return send(res, 200, { data, ok: true });
}

on('GET', /^\/api\/drive-manage$/, async (req, res, url) => driveOk(res, misc.driveManageList(url)));
on('GET', /^\/api\/drive-manage\/enabled$/, async (req, res) => driveOk(res, misc.driveManageEnabled()));
on('POST', /^\/api\/drive-manage$/, async (req, res) => driveOk(res, misc.driveManageCreate(await readBody(req))));
on('POST', /^\/api\/drive-manage\/batch$/, async (req, res) => {
  const body = await readBody(req);
  const list = Array.isArray(body.drives) ? body.drives : [];
  return driveOk(res, list.map((item) => misc.driveManageCreate(item)));
});
on('PUT', /^\/api\/drive-manage\/([^/]+)$/, async (req, res, url, p) => driveOk(res, misc.driveManageUpdate(p[0], await readBody(req))));
on('DELETE', /^\/api\/drive-manage$/, async (req, res) => {
  const body = await readBody(req).catch(() => ({}));
  if (!ids(body).length) throw new ApiError(400, 'ids必须为非空数组');
  return driveOk(res, { deleted: misc.driveManageDelete(ids(body)) });
});
on('POST', /^\/api\/drive-manage\/active$/, async (req, res) => {
  const body = await readBody(req);
  return driveOk(res, { updated: misc.driveManageActive(ids(body), Number(body.isActive) === 1 ? 1 : 0) });
});
on('POST', /^\/api\/drive-manage\/([^/]+)\/default$/, async (req, res, url, p) => {
  misc.driveManageDefault(p[0]);
  return driveOk(res, null);
});

// ---------------- 配置类 ----------------

on('GET', /^\/api\/network-proxy$/, async (req, res) => ok(res, misc.networkProxyGet(), '获取代理设置成功'));
on('PUT', /^\/api\/network-proxy$/, async (req, res) => ok(res, misc.networkProxySet(await readBody(req)), '更新成功'));
on('GET', /^\/api\/ai-model$/, async (req, res) => ok(res, misc.aiModelGet(), '获取AI模型设置成功'));
on('PUT', /^\/api\/ai-model$/, async (req, res) => ok(res, misc.aiModelSet(await readBody(req)), '更新成功'));
on('GET', /^\/api\/cloud-auth$/, async (req, res) => ok(res, misc.cloudAuthGet(), '获取成功'));
on('PUT', /^\/api\/cloud-auth$/, async (req, res) => ok(res, misc.cloudAuthSet(await readBody(req)), '更新成功'));
on('POST', /^\/api\/cloud-auth\/test\/([^/]+)$/, async (req, res) => ok(res, { ok: false, message: '未配置账号，请先扫码登录' }, '测试完成'));
on('GET', /^\/api\/pancheck\/config$/, async (req, res) => ok(res, misc.pancheckGet(), '获取配置成功'));
on('PUT', /^\/api\/pancheck\/config$/, async (req, res) => ok(res, misc.pancheckSet(await readBody(req)), '更新成功'));
on('POST', /^\/api\/pancheck\/test$/, async (req, res) => ok(res, { ok: false, message: '未配置盘搜服务' }, '测试完成'));

// ---------------- tmdb ----------------

on('GET', /^\/api\/tmdb\/config$/, async (req, res) => ok(res, misc.tmdbConfig(), 'TMDB配置获取成功'));
on('GET', /^\/api\/tmdb\/search\/(movie|tv)$/, async (req, res, url, p) => {
  if (!tmdbEnabled()) throw new ApiError(400, 'TMDB API密钥未配置');
  const q = url.searchParams.get('query') || url.searchParams.get('q') || '';
  if (!q) throw new ApiError(400, '缺少查询参数');
  const page = Number(url.searchParams.get('page') || 1) || 1;
  const results = (await tmdbSearch(q, page)).filter((item) => item.mediaType === p[0]).map((item) => ({
    id: item.tmdbId, title: item.title, name: item.title, original_title: item.title,
    poster_path: item.poster, backdrop_path: item.backdrop, release_date: item.year,
    first_air_date: item.year, overview: item.overview, vote_average: Number(item.vote) || 0
  }));
  return ok(res, { page, total_pages: 1, total_results: results.length, results }, p[0] === 'movie' ? '搜索电影成功' : '搜索电视剧成功');
});
on('GET', /^\/api\/tmdb\/(movie|tv)\/([^/]+)$/, async (req, res, url, p) => {
  if (!tmdbEnabled()) throw new ApiError(400, 'TMDB API密钥未配置');
  return ok(res, await tmdbDetail(p[0], p[1]), '获取成功');
});
on('GET', /^\/api\/tmdb\/(movie|tv)\/([^/]+)\/credits$/, async (req, res, url, p) => {
  const label = p[0] === 'movie' ? '电影' : '电视剧';
  if (!tmdbEnabled()) throw new ApiError(500, '获取' + label + '演员信息失败');
  try {
    const detail = await tmdbDetail(p[0], p[1]);
    return ok(res, { id: Number(p[1]), cast: (detail && detail.credits && detail.credits.cast) || [] }, '获取' + label + '演员信息成功');
  } catch {
    throw new ApiError(500, '获取' + label + '演员信息失败');
  }
});

// ---------------- 豆瓣 ----------------

on('GET', /^\/api\/douban-search$/, async (req, res, url) => ok(res, await misc.doubanSearch(url), '获取成功'));
on('GET', /^\/api\/douban-recommendation$/, async (req, res, url) => ok(res, await doubanRecommendation(url), '获取成功'));

// ---------------- 弹幕 ----------------

on('GET', /^\/api\/danmu\/$/, async (req, res) => {
  const { message, data } = misc.danmuRoot();
  return send(res, 200, { code: 200, message, data, success: true });
});
on('GET', /^\/api\/danmu\/logs$/, async (req, res) => ok(res, misc.danmuLogs(), '获取日志成功'));
// 原版先校验参数，再转发到弹幕服务
on('GET', /^\/api\/danmu\/comment\/([^/]+)$/, async (req, res, url, p) => {
  if (!/^\d+$/.test(p[0])) throw new ApiError(400, '无效的commentId');
  const result = await forwardDanmaku('/comment/' + p[0] + (url.search || ''));
  return ok(res, result, '获取弹幕成功');
});
on('GET', /^\/api\/danmu\/search\/episodes$/, async (req, res, url) => {
  if (!url.searchParams.get('anime')) throw new ApiError(400, '缺少anime参数');
  const result = await forwardDanmaku('/search/episodes' + (url.search || ''));
  return ok(res, result, '搜索剧集成功');
});
on('GET', /^\/api\/danmu\/(search\/anime|search\/episodes|bangumi\/[^/]+|comment\/[^/]+)$/, async (req, res, url) => {
  const target = url.pathname.replace('/api/danmu', '');
  const result = await forwardDanmaku(target + (url.search || ''));
  res.writeHead(result.status, { 'content-type': result.contentType });
  res.end(result.body);
  return true;
});
on('POST', /^\/api\/danmu\/match$/, async (req, res) => ok(res, null, '弹幕匹配成功'));

// ---------------- 代理 ----------------

on('GET', /^\/api\/proxy\/proxy$/, async (req, res, url) => cproxy.handleProxy(req, res, url));
on('GET', /^\/api\/proxy\/douban-image$/, async (req, res, url) => cproxy.doubanImage(req, res, url));
on('GET', /^\/api\/proxy\/hot$/, async (req, res, url) => cproxy.hot(req, res, url));
on('GET', /^\/api\/proxy\/youtube-live$/, async (req, res, url) => {
  const target = url.searchParams.get('url');
  if (!target) throw new ApiError(400, "Please provide a 'url' query parameter.");
  return cproxy.handleProxy(req, res, url);
});
on('POST', /^\/api\/proxy\/tencent-sug$/, async (req, res) => cproxy.tencentSug(req, res, await readBody(req)));
on('POST', /^\/api\/proxy\/tencent-banner$/, async (req, res) => {
  return ok(res, { CardList: [] }, 'success');
});
on('GET', /^\/api\/proxy\/tencent-banner-data$/, async (req, res) => cproxy.tencentBannerData(req, res));
on('GET', /^\/api\/proxy\/tencent-banner-data$/, async (req, res) => ok(res, { items: [], total: 0 }, '获取成功'));

// ---------------- 云盘 / 种子（未配置降级） ----------------

on('GET', /^\/api\/drive\/list$/, async (req, res) => ok(res, misc.driveList(), '获取成功'));
on('POST', /^\/api\/drive\/(share-info|file-list|video-play|all-videos|simple-video-play|check-links)$/, async (req, res) => {
  throw new ApiError(400, '网盘账号未配置，请先在「云盘管理」里添加并登录');
});
on('GET', /^\/api\/drive\/(proxy-play|proxy-download|search)$/, async (req, res) => {
  throw new ApiError(400, '网盘账号未配置');
});
on('GET', /^\/api\/cloud-drive\/metadata$/, async (req, res, url) => {
  const shareUrl = url.searchParams.get('shareUrl') || url.searchParams.get('share_url') || '';
  if (!shareUrl) throw new ApiError(400, '缺少shareUrl参数');
  const hit = rows('cloud_drive_metadata').find((r) => r.share_url === shareUrl);
  return ok(res, hit ? toCamel(hit) : null, '获取成功');
});
on('POST', /^\/api\/cloud-drive\/(save-metadata|scrape-and-save)$/, async (req, res) => {
  throw new ApiError(400, '网盘刮削未配置');
});
on('PUT', /^\/api\/cloud-drive\/(update-video-mapping|update-danmu-mapping)$/, async (req, res) => {
  throw new ApiError(400, '网盘刮削未配置');
});
on('DELETE', /^\/api\/cloud-drive\/metadata\/([^/]+)$/, async (req, res, url, p) => {
  return ok(res, { deleted: remove('cloud_drive_metadata', [p[0]]) }, '删除成功');
});
on('GET', /^\/api\/torrent\/health$/, async (req, res) => ok(res, misc.torrentHealth(), '获取成功'));
on('GET', /^\/api\/torrent\/sessions$/, async (req, res) => ok(res, misc.torrentSessions(), '获取成功'));
on('POST', /^\/api\/torrent\/add$/, async (req, res) => {
  const body = await readBody(req).catch(() => ({}));
  if (!String(body.magnet || body.url || '').trim()) throw new ApiError(400, '缺少磁力链接');
  throw new ApiError(404, '会话未找到');
});
on('GET', /^\/api\/torrent\/([^/]+)\/(info|[^/]+)$/, async (req, res) => {
  throw new ApiError(404, '会话未找到');
});
on('DELETE', /^\/api\/torrent\/([^/]+)$/, async (req, res) => {
  throw new ApiError(404, '会话未找到');
});

// ---------------- 扫码登录（未配置） ----------------

on('GET', /^\/api\/pan115\/token$/, async (req, res) => ok(res, { code: 400, data: null, message: '未配置 115 账号', state: '' }, '获取成功'));
on('GET', /^\/api\/pan115\/result$/, async (req, res) => {
  throw new ApiError(400, '未配置 115 账号');
});
on('GET', /^\/api\/(quark-uc-qr|uc-token-qr|ali-qr|ali-open-qr|baidu-qr)\/(qr|cookie)$/, async (req, res) => {
  throw new ApiError(400, '该网盘扫码登录暂未实现');
});
on('GET', /^\/api\/(quark-uc-qr|uc-token-qr|ali-qr|ali-open-qr|baidu-qr)\/status$/, async (req, res) => {
  throw new ApiError(400, '该网盘扫码登录暂未实现');
});

// ---------------- TVBox / UZ / CatVod ----------------

on('GET', /^\/api\/tvbox\/subscription$/, async (req, res, url) => {
  requireTvboxToken(url);
  const { tvboxSubscription } = await import('./subscription.js');
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(tvboxSubscription(url, req)));
  return true;
});
on('GET', /^\/api\/uz\/subscription$/, async (req, res, url) => {
  requireTvboxToken(url);
  const { uzSubscription } = await import('./subscription.js');
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(uzSubscription(url, req)));
  return true;
});
on('GET', /^\/api\/(tvbox|uz)\/iptv\/([^/]+)\/([^/]+)\.m3u$/, async (req, res, url, p) => {
  if (p[0] === 'tvbox') requireTvboxToken(url);
  const { customM3U } = await import('./subscription.js');
  const content = await customM3U(p[1]);
  res.writeHead(200, { 'content-type': 'audio/x-mpegurl; charset=utf-8' });
  res.end(content);
  return true;
});
on('GET', /^\/api\/(tvbox|uz)\/live-rooms\.m3u$/, async (req, res, url, p) => {
  if (p[0] === 'tvbox') requireTvboxToken(url);
  const { liveRoomsM3U } = await import('./subscription.js');
  res.writeHead(200, { 'content-type': 'audio/x-mpegurl; charset=utf-8' });
  res.end(await liveRoomsM3U());
  return true;
});
on('GET', /^\/api\/(tvbox|uz)\/site\/([^/]+)\/?$/, async (req, res, url, p) => {
  requireTvboxToken(url);
  const { siteContent } = await import('./subscription.js');
  // 原版这里是 JSON（TVBox 站点代理），不是 JS
  const body = await siteContent(p[1], url);
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
  return true;
});
on('GET', /^\/api\/tvbox\/drive\/([^/]+)$/, async (req, res, url) => {
  requireTvboxToken(url);
  const { driveJS } = await import('./subscription.js');
  res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
  res.end(driveJS());
  return true;
});
on('GET', /^\/api\/js\/drive\/([^/]+)$/, async (req, res, url) => {
  requireTvboxToken(url);
  const { driveJS } = await import('./subscription.js');
  res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
  res.end(driveJS());
  return true;
});
on('GET', /^\/api\/catvod-api\/sites\/comprehensive$/, async (req, res, url) => {
  const siteId = url.searchParams.get('site') || '';
  const enabled = rows('site').filter((r) => Number(r.is_active) === 1 && (!siteId || String(r.id) === siteId));
  const classes = [];
  const seen = new Set();
  for (const row of enabled) {
    let info = [];
    try {
      info = await (await import('./cms.js')).home(row.api, 1);
    } catch {
      info = { class: [] };
    }
    for (const c of info.class || []) {
      const key = String(c.type_id);
      if (seen.has(key)) continue;
      seen.add(key);
      classes.push({ type_id: key, type_name: c.type_name, type_pid: c.type_pid, site_id: String(row.id) });
    }
  }
  return ok(res, { class: classes, filters: {}, list: [] }, '获取成功');
});
on('GET', /^\/api\/catvod-api\/sites\/search$/, async (req, res, url) => {
  const wd = url.searchParams.get('wd') || url.searchParams.get('keyword') || '';
  if (!wd) throw new ApiError(400, '缺少搜索关键词');
  const { searchAll } = await import('./subscription.js');
  return ok(res, await searchAll(wd), '获取成功');
});
on('GET', /^\/api\/catvod\/.*$/, async (req, res) => {
  const { catvodIndex } = await import('./subscription.js');
  res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
  res.end(catvodIndex());
  return true;
});

// ---------------- 分发 ----------------

/** 原版实测的免鉴权前缀（/api/live-room 不在此列） */
const PUBLIC_PREFIXES = [
  '/api/auth/login',
  '/api/settings/security',
  '/api/setting',
  '/api/live/',
  '/api/proxy/',
  '/api/danmu/',
  '/api/pan115/',
  '/api/iptv/proxy',
  '/api/drive/proxy-play',
  '/api/drive/proxy-download',
  '/api/torrent/',
  '/api/catvod-api/',
  '/api/uz/',
  // 原版 /api/tvbox/* 不走 Bearer，改为路由内校验 ?token=（TVBox APK 只带 token）
  '/api/tvbox/'
];

const PUBLIC_RE = /^\/api\/(quark-uc-qr|uc-token-qr|ali-qr|ali-open-qr|baidu-qr)\//;

/**
 * TVBox / UZ 的 ?token= 校验（原版语义）：
 * - 缺失或空串 -> 401 缺少访问令牌
 * - 与 tvbox_token 设置不一致 -> 401 访问令牌无效
 * APK 端只会带这个 token，不会带 Bearer。
 */
function requireTvboxToken(url) {
  const given = url.searchParams.get('token');
  if (!given) throw new ApiError(401, '缺少访问令牌');
  const expected = getSetting('tvbox_token', '');
  if (!expected || given !== expected) throw new ApiError(401, '访问令牌无效');
  return given;
}

function isPublic(pathname) {
  if (PUBLIC_RE.test(pathname)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));
}

export async function handleCompat(req, res, url) {
  for (const route of routes) {
    if (route.method !== req.method) continue;
    const m = url.pathname.match(route.pattern);
    if (!m) continue;
    try {
      if (route.auth && !isPublic(url.pathname)) auth.requireAuth(req);
            const guard = bodyGuardFor(req.method, url.pathname);
      if (guard) await assertJsonBody(req, guard);
      await route.handler(req, res, url, m.slice(1));
      return true;
    } catch (err) {
      if (res.headersSent) {
        try {
          res.end();
        } catch {}
        return true;
      }
      if (err instanceof ApiError) fail(res, err.code, err.message);
      else {
        console.error('[compat] 处理失败', url.pathname, err?.stack || err);
        fail(res, 500, err?.message || '服务器内部错误');
      }
      return true;
    }
  }
  return false;
}

export function compatRoutes() {
  return routes.length;
}
