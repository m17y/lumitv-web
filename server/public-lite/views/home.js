import { api, esc } from '../lib/api.js';
import { card, grid, loading, skeletonGrid, empty, sectionHead } from '../lib/ui.js';

function trendCard(item) {
  const href = `#/search?q=${encodeURIComponent(item.title)}`;
  return `
    <a class="card" href="${href}" title="${esc(item.title)}">
      <div class="poster">
        <img loading="lazy" src="${esc(item.poster)}" alt="${esc(item.title)}" onerror="this.style.display='none';this.nextElementSibling.style.display='grid'" />
        <span class="fallback" style="display:none">${esc((item.title || '?').slice(0, 1))}</span>
        ${item.vote ? `<span class="badge">★ ${esc(item.vote)}</span>` : ''}
      </div>
      <div class="meta">
        <div class="title">${esc(item.title)}</div>
        <div class="sub">${esc(item.year || '')}${item.mediaType === 'tv' ? ' · 剧集' : ' · 电影'}</div>
      </div>
    </a>`;
}

export async function renderHome({ view, config, setTitle }) {
  setTitle('');
  view.innerHTML = skeletonGrid(12);

  const [home, trending] = await Promise.all([
    api('/api/home').catch((err) => ({ blocks: [], errors: [{ message: err.message }] })),
    config.features?.tmdb ? api('/api/tmdb/trending').then((r) => r.items).catch(() => []) : Promise.resolve([])
  ]);

  const parts = [];

  if (trending.length) {
    parts.push(`
      <section class="section">
        ${sectionHead('TMDB 本周热门', { count: trending.length, extra: '<a href="#/pan">网盘找资源 →</a>' })}
        <div class="row-scroll">${trending.map(trendCard).join('')}</div>
      </section>`);
  }

  if (home.blocks.length) {
    for (const block of home.blocks) {
      parts.push(`
        <section class="section">
          ${sectionHead(block.title, { count: block.items.length })}
          ${grid(block.items, { showSource: true })}
        </section>`);
    }
  }

  if (home.errors?.length) {
    parts.push(home.errors.map((err) => `<div class="source-error">${esc(err.source ? err.source + '：' : '')}${esc(err.message)}</div>`).join(''));
  }

  if (!home.blocks.length) {
    parts.push(empty(
      '还没有内容 —— 先添加一个源',
      `LumiTV 本身不带内容，首页内容全部来自你配置的源。最快的做法：<br/>
       1. 打开 <a href="#/admin" style="color:var(--accent)">管理</a> → 新增源 → 类型选 <code>采集站</code>，填入苹果CMS 接口（如 <code>https://xxx.com/api.php/provide/vod</code>）；<br/>
       2. 或者选 <code>TVBox 订阅</code>，粘贴一个订阅链接，自动导入采集站与直播源；<br/>
       3. 也可以在「管理 → GitHub 导入」里直接拉取现成的 <code>.js</code>/<code>.py</code> 爬虫源。`
    ));
  }

  view.innerHTML = parts.join('');
}
