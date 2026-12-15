import { ApiError } from '../envelope.js';

const DOUBAN_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  accept: 'application/json',
  referer: 'https://m.douban.com/'
};

/**
 * 原版是纯透传：把豆瓣 rexxar 的响应原样塞进信封。
 * 请求形状是从原版二进制抓包确认的（limit 固定 14）：
 *   GET /rexxar/api/v2/subject/recent_hot/{primaryCategory}
 *       ?category={secondaryCategory}&limit=14&start={start}&type={tertiaryType}
 */
export async function doubanRecommendation(url) {
  const primary = url.searchParams.get('primaryCategory') || 'tv';
  const secondary = url.searchParams.get('secondaryCategory') || primary;
  const tertiary = url.searchParams.get('tertiaryType') || secondary;
  const start = url.searchParams.get('start') || '0';

  const path = '/rexxar/api/v2/subject/recent_hot/' + encodeURIComponent(primary);
  const qs = new URLSearchParams({
    category: secondary,
    limit: '14',
    start: String(start),
    type: tertiary
  }).toString();

  let raw;
  try {
    const res = await fetch('https://m.douban.com' + path + '?' + qs, { headers: DOUBAN_HEADERS });
    const text = await res.text();
    raw = JSON.parse(text);
  } catch {
    throw new ApiError(500, '获取豆瓣推荐失败');
  }

  // 原样透传上游字段，缺省就是 Go 的零值
  return {
    category: raw.category ?? '',
    tags: raw.tags ?? null,
    items: raw.items ?? null,
    recommend_tags: raw.recommend_tags ?? null,
    total: raw.total ?? 0,
    type: raw.type ?? ''
  };
}
