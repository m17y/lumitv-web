import { config } from '../config.js';
import { request } from '../lib/http.js';

export function danmakuEnabled() {
  return Boolean(config.danmakuUrl);
}

/**
 * 把前端的弹幕请求透传到自建的弹幕 API（弹弹play 兼容接口）。
 * 只放通 /api/ 下的路径，避免被当成任意代理。
 */
export async function forwardDanmaku(pathWithQuery) {
  if (!danmakuEnabled()) throw Object.assign(new Error('未配置 DANMAKU_API_URL'), { status: 400 });
  const path = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;
  if (!path.startsWith('/api/')) throw Object.assign(new Error('不支持的弹幕接口路径'), { status: 400 });
  const res = await request(`${config.danmakuUrl}${path}`, { timeout: 15000 });
  const body = await res.text();
  return { status: res.status, contentType: res.headers.get('content-type') || 'application/json', body };
}
