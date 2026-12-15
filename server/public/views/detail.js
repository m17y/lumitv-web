import { api, esc } from '../lib/api.js';
import { loading, empty } from '../lib/ui.js';

export async function renderDetail({ params, view, navigate, setTitle }) {
  const source = params.get('source') || '';
  const id = params.get('id') || '';
  if (!source || !id) {
    view.innerHTML = empty('缺少参数', '请从搜索结果进入详情页。');
    return;
  }

  setTitle('详情');
  view.innerHTML = loading('正在解析详情…');

  let detail;
  try {
    ({ detail } = await api(`/api/detail?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`));
  } catch (err) {
    view.innerHTML = empty('详情解析失败', esc(err.message));
    return;
  }

  setTitle(detail.title);
  const facts = [
    detail.year && `${detail.year}`,
    detail.area,
    detail.type,
    detail.remarks,
    `来源：${detail.sourceName}`
  ].filter(Boolean).map((text) => `<span class="chip">${esc(text)}</span>`).join('');

  const people = [
    detail.director ? `导演：${detail.director}` : '',
    detail.actor ? `主演：${detail.actor}` : ''
  ].filter(Boolean).map((text) => `<div class="sub" style="color:var(--muted);font-size:12.5px;margin-bottom:8px">${esc(text)}</div>`).join('');

  const renderRoutes = () => {
    const activeRoute = Number(sessionStorage.getItem(`ob:route:${source}:${id}`) || 0);
    const routes = detail.routes;
    const current = routes[Math.min(activeRoute, routes.length - 1)];
    const tabs = routes.map((route, index) => `
      <button class="route-tab ${index === Math.min(activeRoute, routes.length - 1) ? 'active' : ''}" data-route="${index}">
        ${esc(route.name)} <span style="opacity:.6">${route.episodes.length}</span>
      </button>`).join('');
    const episodes = current.episodes.map((episode, index) => `
      <a class="episode" href="#/play?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&route=${routes.indexOf(current)}&ep=${index}" title="${esc(episode.name)}">
        ${esc(episode.name)}
      </a>`).join('');
    return `
      <div class="route-tabs">${tabs}</div>
      <div class="episodes">${episodes}</div>`;
  };

  view.innerHTML = `
    <div class="detail-hero">
      <div class="backdrop" style="${detail.poster ? `background-image:url('${esc(detail.poster)}')` : ''}"></div>
      <div class="body">
        <div class="detail-poster">${detail.poster ? `<img src="${esc(detail.poster)}" alt="${esc(detail.title)}" onerror="this.parentNode.style.display='none'" />` : ''}</div>
        <div class="detail-info">
          <h1>${esc(detail.title)}</h1>
          <div class="facts">${facts}</div>
          ${people}
          <div class="desc">${esc(detail.desc || '暂无简介')}</div>
        </div>
      </div>
    </div>
    <section class="section">
      ${renderRoutes()}
    </section>`;

  view.querySelectorAll('[data-route]').forEach((button) => {
    button.addEventListener('click', () => {
      sessionStorage.setItem(`ob:route:${source}:${id}`, button.dataset.route);
      view.querySelectorAll('.route-tab').forEach((node) => node.classList.toggle('active', node === button));
      const routes = detail.routes;
      const current = routes[Number(button.dataset.route)];
      view.querySelector('.episodes').innerHTML = current.episodes.map((episode, index) => `
        <a class="episode" href="#/play?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&route=${Number(button.dataset.route)}&ep=${index}" title="${esc(episode.name)}">
          ${esc(episode.name)}
        </a>`).join('');
    });
  });
}