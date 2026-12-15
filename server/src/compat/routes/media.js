import { ApiError } from '../envelope.js';
import { rows, findById } from '../store.js';
import * as cms from '../cms.js';

/** /api/site-media/:id/:action —— 原版按 action 分发到采集站适配器 */

export const ACTIONS = ['search', 'detail', 'category', 'home', 'play'];

function site(id) {
  const row = findById('site', id);
  if (!row) throw new ApiError(404, '采集站不存在');
  if (Number(row.type) !== cms.SUPPORTED_TYPE) throw new ApiError(400, '不支持的采集站类型');
  return row;
}

export async function handle(action, id, url) {
  if (!ACTIONS.includes(action)) throw new ApiError(400, '不支持的action');
  const row = site(id);
  switch (action) {
    case 'home': {
      const page = Number(url.searchParams.get('page') || 1) || 1;
      return { message: '获取成功', data: await cms.home(row.api, page) };
    }
    case 'category': {
      const page = Number(url.searchParams.get('page') || 1) || 1;
      const tid = url.searchParams.get('tid') || '';
      return { message: '获取成功', data: await cms.category(row.api, tid, page) };
    }
    case 'search': {
      // 原版固定 pg=1，wd 允许为空
      const wd = url.searchParams.get('wd') || '';
      return { message: '获取成功', data: await cms.search(row.api, wd) };
    }
    case 'play': {
      return { message: '获取成功', data: { parse: 1, url: '' } };
    }
    case 'detail': {
      const vid = url.searchParams.get('id') || '';
      if (!vid) throw new ApiError(400, '缺少id参数');
      try {
        return { message: '获取成功', data: await cms.detail(row.api, vid) };
      } catch (err) {
        throw new ApiError(500, '未找到详情信息');
      }
    }
    default:
      throw new ApiError(400, '不支持的action');
  }
}

export async function speed(id) {
  const row = site(id);
  try {
    return { message: '测试成功', data: await cms.speed(row.api) };
  } catch (err) {
    throw new ApiError(500, '测试失败: ' + (err?.message || '未知错误'));
  }
}
