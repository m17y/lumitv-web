import { ApiError, readBody, paginate } from '../envelope.js';
import { newId, nowIso, toCamel, rows, findById, insert, remove, save } from '../store.js';
import { getJSON } from '../../lib/http.js';

/** 原版支持的直播平台（顺序即前端下拉顺序） */
export const PLATFORMS = ['bilibili', 'douyu', 'huya', 'douyin', 'youtube'];

export const PLATFORM_INFO = {
  bilibili: { name: '哔哩哔哩', supported_cdns: ['线路一', '线路二'], supported_formats: ['flv', 'hls'] },
  douyu: { name: '斗鱼', supported_cdns: ['线路一'], supported_formats: ['flv', 'hls'] },
  huya: { name: '虎牙', supported_cdns: ['线路一'], supported_formats: ['flv', 'hls'] },
  douyin: { name: '抖音', supported_cdns: ['线路一'], supported_formats: ['flv', 'hls'] },
  youtube: { name: 'YouTube', supported_cdns: ['线路一'], supported_formats: ['hls'] }
};

// ---------- 直播间 CRUD ----------

export function list(url) {
  const sorted = [...rows('live_room')].sort((a, b) => (b.is_default - a.is_default) || String(a.time).localeCompare(String(b.time)));
  return paginate(sorted.map(toCamel), url, { page: 1, pageSize: 10 });
}

export function create(body) {
  const title = String(body.title || '').trim();
  const roomId = String(body.roomId || body.room_id || '').trim();
  const platform = String(body.platform || '').trim();
  if (!title || !roomId || !platform) throw new ApiError(400, '标题、房间号、平台不能为空');
  if (!PLATFORMS.includes(platform)) {
    return { success: false, message: 'unsupported platform: ' + platform, error_code: 400 };
  }
  const row = {
    id: newId(),
    title,
    room_id: roomId,
    cron_expr: String(body.cronExpr ?? ''),
    platform,
    remark: String(body.remark ?? ''),
    is_active: Number(body.isActive ?? 1) === 1 ? 1 : 0,
    time: nowIso(),
    is_default: Number(body.isDefault ?? 0)
  };
  insert('live_room', row);
  return toCamel(row);
}

export function update(id, body) {
  const row = findById('live_room', id);
  if (!row) throw new ApiError(404, '直播间不存在');
  if (body.title !== undefined) row.title = String(body.title).trim();
  if (body.roomId !== undefined) row.room_id = String(body.roomId).trim();
  if (body.platform !== undefined) {
    if (!PLATFORMS.includes(String(body.platform))) throw new ApiError(400, '不支持的平台');
    row.platform = String(body.platform);
  }
  if (body.remark !== undefined) row.remark = String(body.remark);
  if (body.cronExpr !== undefined) row.cron_expr = String(body.cronExpr);
  if (body.isActive !== undefined) row.is_active = Number(body.isActive) === 1 ? 1 : 0;
  save();
  return toCamel(row);
}

export function removeByIds(ids) {
  return remove('live_room', ids);
}

export function setActive(ids, isActive) {
  let updated = 0;
  for (const row of rows('live_room')) {
    if (ids.includes(String(row.id))) {
      row.is_active = isActive;
      updated += 1;
    }
  }
  save();
  return updated;
}

export function setDefault(id) {
  for (const row of rows('live_room')) row.is_default = String(row.id) === String(id) ? 1 : 0;
  save();
}

// ---------- 拉流 ----------

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';

const QN_NAME = { 30000: '杜比', 20000: '4K', 10000: '原画', 401: '蓝光', 400: '蓝光', 250: '超清', 150: '高清', 80: '流畅' };
const CDN_NAMES = ['线路一', '线路二', '线路三', '线路四'];
const BILI_HEADERS = { referer: 'https://live.bilibili.com/', 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36' };

async function bilibili(roomId) {
  // 注意：/xlive/web-room/v1/index/getInfoByRoom 对数据中心 IP 返回 -352（风控），
  // 原版同样走 get_info + get_anchor_in_room，这里保持一致。
  const init = await getJSON(`https://api.live.bilibili.com/room/v1/Room/room_init?id=${encodeURIComponent(roomId)}`, { timeout: 12000, headers: BILI_HEADERS });
  if (init?.code !== 0) throw new Error(init?.message || '房间不存在');
  const realId = init.data.room_id;
  const [room, anchor] = await Promise.all([
    getJSON(`https://api.live.bilibili.com/room/v1/Room/get_info?room_id=${realId}`, { timeout: 12000, headers: BILI_HEADERS }),
    getJSON(`https://api.live.bilibili.com/live_user/v1/UserInfo/get_anchor_in_room?roomid=${realId}`, { timeout: 12000, headers: BILI_HEADERS }).catch(() => null)
  ]);
  const roomInfo = room?.data || {};
  const anchorInfo = anchor?.data?.info || {};
  const play = await getJSON(
    `https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo?room_id=${realId}&protocol=0,1&format=0,1,2&codec=0,1&qn=10000&platform=web&ptype=8`,
    { timeout: 12000, headers: BILI_HEADERS }
  );
  const streams = play?.data?.playurl_info?.playurl?.stream || [];
  const qnDesc = new Map();
  for (const item of play?.data?.playurl_info?.playurl?.g_qn_desc || []) qnDesc.set(Number(item.qn), item.desc);
  const multi = [];
  const slots = new Map();
  let playUrl = '';
  for (const stream of streams) {
    for (const format of stream.format || []) {
      const fmtName = format.format_name || '';
      // 原版只取 HLS 系列（ts / fmp4），跳过 flv
      if (fmtName !== 'ts' && fmtName !== 'fmp4') continue;
      const codecs = (format.codec || []).filter((c) => /m3u8/i.test(c.base_url || ''));
      // 房间同时提供 avc/hevc 时，原版只输出 HEVC 那一套
      const hevc = codecs.filter((c) => /hevc/i.test(c.codec_name || ''));
      const chosen = hevc.length ? hevc : codecs;
      for (const codec of chosen) {
        const base = codec.base_url || '';
        const isHevc = /hevc/i.test(codec.codec_name || '');
        const urls = codec.url_info || [];
        for (const qn of codec.accept_qn || []) {
          const bitRate = Number(qn);
          const name = `${qnDesc.get(bitRate) || QN_NAME[bitRate] || '原画'}${isHevc ? ' (HEVC)' : ''}`;
          urls.forEach((entry, i) => {
            // 原版拼接顺序：host + base_url + extra
            const url = `${entry.host || ''}${base}${entry.extra || ''}`;
            if (!url) return;
            const cdn = CDN_NAMES[i] || `线路${i + 1}`;
            const slotKey = `${bitRate}|${cdn}`;
            const record = {
              quality: { name, bit_rate: bitRate, codec_type: isHevc ? 1 : 0 },
              line: { cdn_type: cdn, priority: i + 1 },
              url,
              format: 'hls'
            };
            if (slots.has(slotKey)) multi[slots.get(slotKey)] = record;
            else {
              slots.set(slotKey, multi.length);
              multi.push(record);
            }
            if (fmtName === 'fmp4' && isHevc && i === 0) playUrl = url;
          });
        }
      }
    }
  }
  if (!playUrl) playUrl = multi[0]?.url || '';
  return {
    platform: 'bilibili',
    room_id: String(roomId),
    title: roomInfo.title || '',
    streamer: anchorInfo.uname || '',
    cover: roomInfo.user_cover || roomInfo.keyframe || '',
    view_count: String(roomInfo.online ?? ''),
    status: Number(roomInfo.live_status) === 1 ? 1 : 0,
    play_url: playUrl,
    stream_urls: { hls: playUrl },
    multi_stream_urls: multi,
    created_at: nowIso(),
    updated_at: nowIso()
  };
}
async function douyu(roomId) {
  const info = await getJSON(`https://www.douyu.com/betard/${encodeURIComponent(roomId)}`, { timeout: 12000, headers: { 'user-agent': UA } });
  const room = info?.room || {};
  if (!room.room_id) throw new Error('房间不存在');
  const res = await fetch(`https://www.douyu.com/lapi/live/getH5Play/${room.room_id}`, {
    method: 'POST',
    headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded', referer: `https://www.douyu.com/${room.room_id}` },
    body: 'cdn=&rate=0&iar=0&ive=0&hevc=0'
  });
  const json = await res.json().catch(() => null);
  if (json?.error !== 0) throw new Error(json?.msg || '拉流失败');
  const url = json.data?.rtmp_url && json.data?.rtmp_live ? `${json.data.rtmp_url}/${json.data.rtmp_live}` : '';
  return {
    platform: 'douyu',
    room_id: String(roomId),
    title: room.room_name || '',
    anchor: room.owner_name || '',
    status: room.show_status === 1 ? 1 : 0,
    cover: room.room_pic || '',
    user_count: String(room.room_biz_all?.hot != null ? room.room_biz_all.hot : ''),
    avatar: room.owner_avatar || '',
    stream_urls: { hls: url, flv: url },
    multi_stream_urls: url ? [{ quality: { name: '原画', bit_rate: 0, codec_type: 0 }, line: { cdn_type: '线路一', priority: 1 }, url, format: /m3u8/.test(url) ? 'hls' : 'flv' }] : [],
    created_at: nowIso(),
    updated_at: nowIso()
  };
}

async function huya(roomId) {
  const html = await (await fetch(`https://www.huya.com/${encodeURIComponent(roomId)}`, { headers: { 'user-agent': UA } })).text();
  const m = /"liveLineUrl":"([^"]+)"/.exec(html) || /liveLineUrl\s*[:=]\s*"([^"]+)"/.exec(html);
  if (!m) throw new Error('未获取到直播流（可能未开播）');
  const url = m[1].replace(/\\\//g, '/').replace(/^\/\//, 'https://');
  const title = (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || '';
  return {
    platform: 'huya',
    room_id: String(roomId),
    title,
    anchor: '',
    status: 1,
    cover: '',
    user_count: '',
    avatar: '',
    stream_urls: { hls: /m3u8/.test(url) ? url : '', flv: url },
    multi_stream_urls: [{ quality: { name: '原画', bit_rate: 0, codec_type: 0 }, line: { cdn_type: '线路一', priority: 1 }, url, format: /m3u8/.test(url) ? 'hls' : 'flv' }],
    created_at: nowIso(),
    updated_at: nowIso()
  };
}

const RESOLVERS = { bilibili, douyu, huya };

export async function stream(platform, roomId) {
  if (!PLATFORMS.includes(platform)) {
    return { success: false, message: 'unsupported platform: ' + platform, error_code: 400 };
  }
  const resolver = RESOLVERS[platform];
  if (!resolver) throw new ApiError(400, `${platform} 暂未实现拉流`);
  const data = await resolver(roomId);
  if (!data.stream_urls.hls && !data.stream_urls.flv) {
    return { success: false, message: '未开播或获取流失败', error_code: 0, data: null };
  }
  return { success: true, message: 'Success', data };
}
