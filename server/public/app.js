import { api, toast, esc } from './lib/api.js';
import { renderHome } from './views/home.js';
import { renderSearch } from './views/search.js';
import { renderDetail } from './views/detail.js';
import { renderPlay } from './views/play.js';
import { renderLive } from './views/live.js';
import { renderPan } from './views/pan.js';
import { renderAdmin } from './views/admin.js';

const view = document.getElementById('view');

export const state = {
  config: { siteName: 'LumiTV', features: {}, sources: [], authed: false },
  cleanups: []
};

export function navigate(path) {
  location.hash = path.startsWith('#') ? path : `#${path}`;
}

export function onCleanup(fn) {
  state.cleanups.push(fn);
}

function runCleanups() {
  while (state.cleanups.length) {
    const fn = state.cleanups.pop();
    try {
      fn();
    } catch {
      // 清理失败不影响页面切换
    }
  }
}

export function setTitle(text) {
  document.title = text ? `${text} · ${state.config.siteName}` : state.config.siteName;
}

const routes = [
  [/^\/$/, renderHome],
  [/^\/search$/, renderSearch],
  [/^\/detail$/, renderDetail],
  [/^\/play$/, renderPlay],
  [/^\/live$/, renderLive],
  [/^\/pan$/, renderPan],
  [/^\/admin$/, renderAdmin]
];

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  return { path: path || '/', params: new URLSearchParams(query) };
}

async function route() {
  runCleanups();
  const { path, params } = parseHash();
  const entry = routes.find(([pattern]) => pattern.test(path));
  markNav(path);
  if (!entry) {
    view.innerHTML = '<div class="empty"><strong>页面不存在</strong><div>请从顶部导航重新进入。</div></div>';
    return;
  }
  try {
    await entry[1]({ params, view, config: state.config, navigate, setTitle });
  } catch (err) {
    view.innerHTML = `<div class="empty"><strong>加载失败</strong><div>${esc(err.message)}</div></div>`;
  }
  window.scrollTo({ top: 0 });
}

function markNav(path) {
  const base = path === '/' ? '/' : `/${path.split('/')[1]}`;
  document.querySelectorAll('#nav a').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === base);
  });
}

async function boot() {
  const searchForm = document.getElementById('search-form');
  const searchInput = document.getElementById('search-input');

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const keyword = searchInput.value.trim();
    if (!keyword) return;
    navigate(`/search?q=${encodeURIComponent(keyword)}`);
  });

  try {
    state.config = await api('/api/config');
  } catch (err) {
    toast(`读取配置失败：${err.message}`, 'error');
  }
  document.getElementById('brand-name').textContent = state.config.siteName || 'LumiTV';
  document.title = state.config.siteName || 'LumiTV';

  window.addEventListener('hashchange', route);
  await route();
}

boot();
