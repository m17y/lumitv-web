import { api, esc } from '../lib/api.js';
import { grid, loading, empty, sectionHead, skeletonGrid } from '../lib/ui.js';

export async function renderSearch({ params, view, config, setTitle }) {
  const keyword = (params.get('q') || '').trim();
  setTitle(keyword ? `搜索：${keyword}` : '搜索');

  const input = document.getElementById('search-input');
  if (input && keyword) input.value = keyword;

  if (!keyword) {
    view.innerHTML = empty('输入关键词开始搜索', '支持多源并发聚合，结果按源分组展示。');
    return;
  }

  if (!config.sources.length) {
    view.innerHTML = empty('还没有可搜索的源', '先到 <a href="#/admin" style="color:var(--accent)">管理</a> 里添加采集站或爬虫源。');
    return;
  }

  view.innerHTML = `<div class="search-summary">正在并发搜索 ${config.sources.length} 个源…</div>` + skeletonGrid(12);

  let data;
  try {
    data = await api(`/api/search?q=${encodeURIComponent(keyword)}`);
  } catch (err) {
    view.innerHTML = empty('搜索失败', esc(err.message));
    return;
  }

  const total = data.groups.reduce((sum, group) => sum + group.items.length, 0);
  const parts = [`<div class="search-summary">「${esc(keyword)}」共 ${total} 条结果，来自 ${data.groups.length}/${config.sources.length} 个源，耗时 ${data.took}ms</div>`];

  if (!data.groups.length) {
    parts.push(empty('没有搜到结果', '换个关键词，或检查源是否可用（管理 → 测试）。'));
  }
  for (const group of data.groups) {
    parts.push(`
      <section class="section">
        ${sectionHead(group.sourceName, { count: `${group.items.length} 条 · ${group.ms}ms` })}
        ${grid(group.items)}
      </section>`);
  }
  if (data.errors?.length) {
    parts.push(data.errors.map((err) => `<div class="source-error">${esc(err.source ? err.source + '：' : '')}${esc(err.message || err)}</div>`).join(''));
  }
  view.innerHTML = parts.join('');
}
