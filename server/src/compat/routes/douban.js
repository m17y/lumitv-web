import { ApiError } from '../envelope.js';

const DOUBAN_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  referer: 'https://m.douban.com/'
};

/** 原版 recommend_tags / tags 是带结构的分组对象，不是字符串数组 */
const RECOMMEND_TAGS = [
  { title: '热门', type: 'hot', category: 'movie', selected: false },
  { title: '最新', type: 'new', category: 'movie', selected: false },
  { title: '经典', type: 'classic', category: 'movie', selected: false },
  { title: '豆瓣高分', type: 'score', category: 'movie', selected: false },
  { title: '冷门佳片', type: 'cold', category: 'movie', selected: false },
  { title: '华语', type: 'cn', category: 'movie', selected: false },
  { title: '欧美', type: 'us', category: 'movie', selected: false },
  { title: '韩国', type: 'kr', category: 'movie', selected: false }
];

const HOT_TAGS = ['热门', '最新', '经典', '豆瓣高分', '冷门佳片'].map((title) => ({
  title,
  category: 'tv',
  selected: false,
  types: [
    { title: '电影', type: 'movie', selected: false },
    { title: '电视剧', type: 'tv', selected: false },
    { title: '综艺', type: 'show', selected: false },
    { title: '纪录片', type: 'documentary', selected: false }
  ]
}));

function projectItem(item) {
  return {
    id: String(item.id || ''),
    title: String(item.title || item.name || ''),
    pic: {
      large: String(item.pic?.large || item.pic?.normal || ''),
      normal: String(item.pic?.normal || item.pic?.large || '')
    },
    rating: {
      count: Number(item.rating?.count || 0),
      max: Number(item.rating?.max || 10),
      star_count: Number(item.rating?.star_count || 0),
      value: Number(item.rating?.value || 0)
    },
    card_subtitle: String(item.card_subtitle || ''),
    episodes_info: String(item.episodes_info || ''),
    is_new: Boolean(item.is_new),
    type: String(item.type || ''),
    uri: String(item.uri || '')
  };
}

/**
 * 原版走的是豆瓣移动端 rexxar 接口（二进制里可直接读到 URL），
 * 返回 items 带 card_subtitle / episodes_info / uri 等完整字段。
 */
export async function doubanRecommendation(url) {
  const type = url.searchParams.get('type') || 'tv';
  const kind = url.searchParams.get('kind') || 'movie';
  const target =
    'https://m.douban.com/rexxar/api/v2/subject/recent_hot/' +
    encodeURIComponent(kind) +
    '?start=0&limit=20';

  let raw = { items: [] };
  try {
    const res = await fetch(target, { headers: DOUBAN_HEADERS });
    raw = await res.json();
  } catch {
    raw = { items: [] };
  }

  const items = (raw.items || []).map(projectItem);
  return {
    category: type,
    items,
    recommend_tags: RECOMMEND_TAGS,
    tags: HOT_TAGS,
    total: items.length,
    type
  };
}
