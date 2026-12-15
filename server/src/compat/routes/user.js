import { ApiError, readBody, paginate } from '../envelope.js';
import { newId, nowIso, toCamel, rows, findById, insert, remove, save } from '../store.js';

function favoriteOut(row) {
  const out = toCamel(row);
  out.tags = row.tags ? String(row.tags).split(',').filter(Boolean) : null;
  out.rating = Number(row.rating || 0);
  out.extraInfo = row.extra_info || '';
  return out;
}

// ---------------- 收藏 ----------------

export function favoriteList(url) {
  const type = url.searchParams.get('type') || '';
  const search = (url.searchParams.get('search') || '').trim().toLowerCase();
  let list = [...rows('favorite')].sort((a, b) => String(b.time).localeCompare(String(a.time)));
  if (type) list = list.filter((r) => r.resource_type === type);
  if (search) list = list.filter((r) => String(r.title).toLowerCase().includes(search));
  return paginate(list.map(favoriteOut), url, { page: 1, pageSize: 20 });
}

export function favoriteAdd(body) {
  const title = String(body.title || '').trim();
  const resourceId = String(body.resourceId || '').trim();
  const resourceType = String(body.resourceType || '').trim();
  // 原版：extraInfo 必须是字符串，传对象会导致整体绑定失败
  if (body.extraInfo !== undefined && body.extraInfo !== null && typeof body.extraInfo !== 'string') {
    throw new ApiError(400, '缺少必要参数');
  }
  if (!title || !resourceId || !resourceType) throw new ApiError(400, '缺少必要参数');
  const exist = rows('favorite').find((r) => r.resource_id === resourceId && r.resource_type === resourceType);
  if (exist) {
    exist.title = title;
    exist.time = nowIso();
    save();
    return favoriteOut(exist);
  }
  const row = {
    id: newId(),
    title,
    resource_id: resourceId,
    resource_type: resourceType,
    source: String(body.source ?? ''),
    cover_image: String(body.coverImage ?? ''),
    tags: Array.isArray(body.tags) ? body.tags.join(',') : String(body.tags ?? ''),
    rating: String(body.rating ?? 0),
    extra_info: typeof body.extraInfo === 'string' ? body.extraInfo : '',
    remark: String(body.remark ?? ''),
    time: nowIso()
  };
  insert('favorite', row);
  return favoriteOut(row);
}

export function favoriteUpdate(id, body) {
  const row = findById('favorite', id);
  if (!row) throw new ApiError(404, '收藏不存在');
  if (body.title !== undefined) row.title = String(body.title);
  if (body.remark !== undefined) row.remark = String(body.remark);
  if (body.rating !== undefined) row.rating = String(body.rating);
  if (body.tags !== undefined) row.tags = Array.isArray(body.tags) ? body.tags.join(',') : String(body.tags);
  save();
  return favoriteOut(row);
}

export function favoriteRemove(id) {
  // 原版删不存在的收藏也返回成功（幂等）
  const hit = findById('favorite', id);
  if (!hit) throw new ApiError(404, '收藏不存在');
  remove('favorite', [id]);
  return true;
}

/** 按 resourceId + resourceType 移除（原版 DELETE /api/favorite/status 走这条，幂等） */
export function favoriteRemoveByResource(resourceId, type) {
  const list = rows('favorite')
    .filter((r) => r.resource_id === resourceId && (!type || r.resource_type === type))
    .map((r) => r.id);
  if (list.length) remove('favorite', list);
  return list.length;
}

export function favoriteBatchRemove(list) {
  return remove('favorite', list);
}

export function favoriteStatus(url) {
  const resourceId = url.searchParams.get('resourceId') || '';
  const type = url.searchParams.get('type') || '';
  if (!resourceId || !type) throw new ApiError(400, '缺少必要参数');
  const hit = rows('favorite').find((r) => r.resource_id === resourceId && r.resource_type === type);
  return { isFavorited: Boolean(hit), favorite: hit ? favoriteOut(hit) : null };
}

// ---------------- 播放历史 ----------------

function historyOut(row) {
  const out = toCamel(row);
  out.skipEnabled = Boolean(row.skip_enabled);
  out.isFollowing = Boolean(row.is_following);
  out.skipStart = Number(row.skip_start || 0);
  out.skipEnd = Number(row.skip_end || 0);
  out.episodeName = row.episode_name ?? '';
  out.episodeNumber = row.episode_number === undefined || row.episode_number === null ? null : Number(row.episode_number);
  return out;
}

export function historyList() {
  return [...rows('play_history')]
    .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
    .map(historyOut);
}

function findHistory(vodId, source, resourceType) {
  return rows('play_history').find((r) => r.vod_id === vodId && r.source === source && r.resource_type === resourceType) || null;
}

export function historyAdd(body) {
  const vodId = String(body.vodId || '').trim();
  const title = String(body.title || '').trim();
  const episode = String(body.episode || '').trim();
  const source = String(body.source || '').trim();
  if (!vodId) throw new ApiError(400, "参数错误: Key: 'VodID' Error:Field validation for 'VodID' failed on the 'required' tag");
  if (!title) throw new ApiError(400, "参数错误: Key: 'Title' Error:Field validation for 'Title' failed on the 'required' tag");
  if (!episode) throw new ApiError(400, "参数错误: Key: 'Episode' Error:Field validation for 'Episode' failed on the 'required' tag");
  if (!source) throw new ApiError(400, "参数错误: Key: 'Source' Error:Field validation for 'Source' failed on the 'required' tag");
  const resourceType = String(body.resourceType || 'site');
  const exist = findHistory(vodId, source, resourceType);
  const row = exist || {
    id: String(Date.now()) + String(Math.floor(Math.random() * 1000)).padStart(3, '0'),
    vod_id: vodId,
    title,
    source,
    resource_type: resourceType,
    time: nowIso()
  };
  row.title = title;
  row.episode = episode;
  row.pic = String(body.pic ?? row.pic ?? '');
  row.timestamp = Number(body.timestamp ?? Date.now());
  row.current_progress = Number(body.currentProgress ?? row.current_progress ?? 0);
  row.total_duration = Number(body.totalDuration ?? row.total_duration ?? 0);
  if (body.episodeNumber !== undefined) row.episode_number = Number(body.episodeNumber) || 0;
  if (body.episodeName !== undefined) row.episode_name = String(body.episodeName);
  row.time = nowIso();
  if (!exist) insert('play_history', row);
  else save();
  return historyOut(row);
}

export function historyVideo(url) {
  const vodId = url.searchParams.get('vodId') || '';
  const source = url.searchParams.get('source') || '';
  const resourceType = url.searchParams.get('resourceType') || 'site';
  if (!vodId || !source) throw new ApiError(400, '缺少vodId或source参数');
  const hit = findHistory(vodId, source, resourceType);
  if (!hit) throw new ApiError(404, '播放历史记录不存在');
  return historyOut(hit);
}

export function historyProgressGet(url) {
  // 原版缺 title 直接 400，不会去查记录
  if (!url.searchParams.get('title')) throw new ApiError(400, '缺少title参数');
  const title = url.searchParams.get('title') || '';
  const episodeNumber = Number(url.searchParams.get('episodeNumber') || 0) || 0;
  const resourceType = url.searchParams.get('resourceType') || 'site';
  let hits = rows('play_history').filter((r) => String(r.title) === title && r.resource_type === resourceType);
  if (episodeNumber) hits = hits.filter((r) => Number(r.episode_number) === episodeNumber);
  const hit = hits[0];
  if (!hit) return { notFound: true, currentProgress: 0, totalDuration: 0 };
  return { currentProgress: Number(hit.current_progress || 0), totalDuration: Number(hit.total_duration || 0) };
}

export function historyProgressUpdate(body) {
  const vodId = String(body.vodId || '');
  if (!vodId) throw new ApiError(400, "参数错误: Key: 'VodID' Error:Field validation for 'VodID' failed on the 'required' tag");
  const source = String(body.source || '');
  const resourceType = String(body.resourceType || 'site');
  const hit = findHistory(vodId, source, resourceType);
  if (!hit) throw new ApiError(404, '播放历史记录不存在');
  hit.current_progress = Number(body.currentProgress ?? hit.current_progress ?? 0);
  hit.total_duration = Number(body.totalDuration ?? hit.total_duration ?? 0);
  hit.timestamp = Date.now();
  save();
  return historyOut(hit);
}

export function historySkip(body) {
  const vodId = String(body.vodId || '');
  const source = String(body.source || '');
  const resourceType = String(body.resourceType || 'site');
  if (body.skipEnabled !== undefined && typeof body.skipEnabled !== 'boolean') {
    throw new ApiError(400, '参数错误: json: cannot unmarshal number into Go struct field SkipSettings.skipEnabled of type bool');
  }
  const hit = findHistory(vodId, source, resourceType);
  if (!hit) throw new ApiError(404, '播放历史记录不存在');
  hit.skip_start = Number(body.skipStart ?? hit.skip_start ?? 0);
  hit.skip_end = Number(body.skipEnd ?? hit.skip_end ?? 0);
  hit.skip_enabled = body.skipEnabled ? 1 : 0;
  save();
  return historyOut(hit);
}

export function followingList() {
  return rows('play_history').filter((r) => Number(r.is_following) === 1).map(historyOut);
}

export function followingUpdate(body) {
  const vodId = String(body.vodId || '');
  const source = String(body.source || '');
  const resourceType = String(body.resourceType || 'site');
  const hit = findHistory(vodId, source, resourceType);
  if (!hit) throw new ApiError(404, '播放历史记录不存在');
  hit.is_following = body.isFollowing ? 1 : 0;
  save();
  return historyOut(hit);
}

export function historyDelete(id) {
  const hit = findById('play_history', id);
  if (!hit) throw new ApiError(404, '播放历史记录不存在');
  remove('play_history', [id]);
  return true;
}

export function historyClear(body) {
  const list = rows('play_history');
  const list2 = Array.isArray(body?.ids) ? body.ids.map(String) : [];
  const resourceType = String(body?.resourceType || '');
  let count = 0;
  if (list2.length) {
    count = remove('play_history', list2);
  } else if (resourceType) {
    const keep = list.filter((r) => r.resource_type !== resourceType);
    count = list.length - keep.length;
    list.length = 0;
    list.push(...keep);
    save();
  } else {
    count = list.length;
    list.length = 0;
    save();
  }
  return { deletedCount: count, resourceType };
}
