import { Readable } from 'node:stream';
import { request, rewriteM3u8, HttpError } from '../lib/http.js';

/**
 * 原版 /api/proxy/* 行为（实测）：
 *   proxy        —— 字节级透传 + m3u8 分片重写
 *   hot?date=    —— 透传 https://www.ky.live/api/fullhot?vt=2&sd=<date>&plt=0
 *   douban-image —— 图片代理，失败时返回 JSON 信封 {code:403,...}
 *   tencent-*    —— 腾讯搜索联想 / banner
 */

function jsonFail(res, status, message) {
  const body = JSON.stringify({ code: status, message, data: null, success: false });
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

async function pipe(res, upstream, opts = {}) {
  const headers = {
    'content-type': upstream.headers.get('content-type') || opts.fallbackType || 'application/octet-stream',
    'access-control-allow-origin': '*',
    'cache-control': opts.cacheControl || 'public, max-age=60'
  };
  for (const key of ['content-length', 'accept-ranges', 'content-range', 'etag', 'last-modified']) {
    const value = upstream.headers.get(key);
    if (value) headers[key] = value;
  }
  res.writeHead(upstream.status, headers);
  if (!upstream.body) {
    res.end();
    return true;
  }
  Readable.fromWeb(upstream.body).pipe(res);
  return true;
}

/** 通用播放代理 */
export async function handleProxy(req, res, url, options = {}) {
  const target = url.searchParams.get('url');
  if (!target) return jsonFail(res, 400, '缺少url参数');

  const referer = url.searchParams.get('ref') || options.referer || '';
  const headers = { 'user-agent': options.ua || 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', accept: '*/*' };
  if (referer) {
    headers.referer = referer;
    try {
      headers.origin = new URL(referer).origin;
    } catch {
      // 忽略非法 referer
    }
  }
  if (req.headers.range) headers.range = req.headers.range;

  let upstream;
  try {
    upstream = await request(target, { headers, timeout: 25000, redirect: 'follow' });
  } catch (err) {
    return jsonFail(res, err instanceof HttpError ? err.status : 502, 'Error processing request: ' + (err.message || ''));
  }

  const contentType = upstream.headers.get('content-type') || '';
  if (options.imageOnly && !/^image\//i.test(contentType)) {
    return jsonFail(res, 403, '图片请求失败');
  }

  const isPlaylist = /\.m3u8?(\?|$)/i.test(target) || /mpegurl/i.test(contentType);
  if (isPlaylist) {
    const text = await upstream.text();
    const rewritten = rewriteM3u8(text, upstream.url || target, referer);
    res.writeHead(upstream.ok ? 200 : upstream.status, {
      'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*'
    });
    res.end(rewritten);
    return true;
  }

  return pipe(res, upstream);
}

/** 豆瓣图片代理 */
export async function doubanImage(req, res, url) {
  const target = url.searchParams.get('url');
  if (!target) return jsonFail(res, 400, '缺少url参数');
  let upstream;
  try {
    upstream = await request(target, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        referer: 'https://movie.douban.com/',
        accept: 'image/avif,image/webp,image/*,*/*;q=0.8'
      },
      timeout: 20000,
      redirect: 'follow'
    });
  } catch {
    return jsonFail(res, 500, '请求图片失败');
  }
  if (!upstream.ok || !/^image\//i.test(upstream.headers.get('content-type') || '')) {
    return jsonFail(res, 403, '图片请求失败');
  }
  return pipe(res, upstream, { cacheControl: 'public, max-age=86400' });
}

/** 影视热度榜（腾讯/ky.live） */
export async function hot(req, res, url) {
  const date = url.searchParams.get('date') || '';
  if (!date) return jsonFail(res, 400, '缺少date参数');
  try {
    const upstream = await request(`https://www.ky.live/api/fullhot?vt=2&sd=${encodeURIComponent(date)}&plt=0`, {
      headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' },
      timeout: 20000,
      redirect: 'follow'
    });
    const body = await upstream.text();
    res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
    res.end(body);
    return true;
  } catch {
    const body = JSON.stringify({ status: false, message: '获取热门数据失败', data: null });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(body);
    return true;
  }
}

/** 腾讯搜索联想 */
export async function tencentSug(req, res, body) {
  const keyword = String(body?.keyword || '').trim();
  if (!keyword) return jsonFail(res, 400, 'Query parameter is required');
  try {
    const target = `https://actapi.video.qq.com/trpc.videosearch.smartboxServer.SugRecallHttp/GetSugHttp?vplatform=2b3312fa7e23ee7e4988e056be3f82d19181d9c6efe8141120314088f5013875ac656398d8a2ed19d2a85c8edd3ec2aefaa87ca22be8b05378eb1c71ef320ad746e1d3b628ba79b9859f741e082542a385502f25dbf55296c3a545e3872760ab73617de4a96262c6f5d9e98bf9292dc29f8f41dbd289a147ce9da3113b5f0b8c00a60b1ce1d7e819d7a431d7c90ea0e5f&query=${encodeURIComponent(keyword)}`;
    const upstream = await request(target, { headers: { 'user-agent': 'Mozilla/5.0' }, timeout: 15000 });
    const text = await upstream.text();
    const words = [...text.matchAll(/"word":"([^"]+)"/g)].map((m) => m[1]);
    const body2 = JSON.stringify({ data: (words.length ? words : [keyword]).map((w) => ({ keyword: w })) });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(body2);
    return true;
  } catch {
    const body2 = JSON.stringify({ data: [{ keyword }] });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(body2);
    return true;
  }
}

/** 腾讯首页 banner 数据 */
export async function tencentBannerData(req, res) {
  try {
    const upstream = await request(
      'https://pbaccess.video.qq.com/trpc.vector_layout.page_view.PageService/getPage?video_appid=3000010&vversion_platform=2',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0', referer: 'https://v.qq.com/' },
        body: JSON.stringify({ page_params: { page_id: 'channel_100113', page_type: 'channel' } }),
        timeout: 20000
      }
    );
    const raw = await upstream.json().catch(() => null);
    const cards = raw?.data?.CardList || [];
    const items = [];
    for (const card of cards) {
      for (const child of card.children_list || []) {
        const params = child.params || {};
        if (!params.title) continue;
        items.push({
          id: String(params.cid || params.id || items.length),
          title: String(params.title),
          subtitle: String(params.subtitle || ''),
          imageUrl: String(params.image_url || params.pic_url || ''),
          backgroundImage: String(params.background_image || ''),
          genre: String(params.type_name || ''),
          actors: String(params.actors || ''),
          score: String(params.score || ''),
          isAd: false
        });
      }
      if (items.length >= 12) break;
    }
    const body2 = JSON.stringify({ code: 200, message: '获取banner数据成功', data: { items, total: items.length }, success: true });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(body2);
    return true;
  } catch {
    const body2 = JSON.stringify({ code: 500, message: '获取banner数据失败', data: { items: [], total: 0 }, success: false });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(body2);
    return true;
  }
}
