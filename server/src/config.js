import fs from 'node:fs';
import path from 'node:path';

export const ROOT_DIR = path.resolve(import.meta.dirname, '..');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const PUBLIC_LITE_DIR = path.join(ROOT_DIR, 'public-lite');
export const SPIDER_DIR = path.join(ROOT_DIR, 'spiders');

const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT_DIR, 'data');
fs.mkdirSync(dataDir, { recursive: true });

/** 运行期配置：环境变量为默认值，可被 data/db.json 的 settings 覆盖 */
export const config = {
  port: Number(process.env.PORT || 7023),
  host: process.env.HOST || '0.0.0.0',
  siteName: process.env.SITE_NAME || 'OmniBox',
  dataDir,

  // 管理口令：留空首次启动自动生成
  adminToken: process.env.ADMIN_TOKEN || '',

  fetchTimeout: Number(process.env.FETCH_TIMEOUT || 12000),
  searchTimeout: Number(process.env.SEARCH_TIMEOUT || 12000),
  allowPrivateHosts: process.env.ALLOW_PRIVATE_HOSTS === '1',
  proxyUA: process.env.PROXY_UA ||
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',

  pansouUrl: (process.env.PANSOU_URL || '').replace(/\/+$/, ''),
  tmdbKey: process.env.TMDB_API_KEY || '',
  tmdbLang: process.env.TMDB_LANG || 'zh-CN',
  danmakuUrl: (process.env.DANMAKU_API_URL || '').replace(/\/+$/, '')
};

const SETTING_KEYS = ['siteName', 'pansouUrl', 'tmdbKey', 'tmdbLang', 'danmakuUrl', 'proxyUA', 'adminToken'];

/** 用持久化的 settings 覆盖默认配置 */
export function applySettings(saved) {
  if (!saved || typeof saved !== 'object') return;
  for (const key of SETTING_KEYS) {
    const value = saved[key];
    if (typeof value === 'string' && value.trim()) config[key] = key === 'pansouUrl' || key === 'danmakuUrl'
      ? value.trim().replace(/\/+$/, '')
      : value.trim();
  }
}

/** 对外暴露的公开配置（不含任何口令） */
export function publicConfig() {
  return {
    siteName: config.siteName,
    features: {
      pansou: Boolean(config.pansouUrl),
      tmdb: Boolean(config.tmdbKey),
      danmaku: Boolean(config.danmakuUrl),
      live: true
    }
  };
}
