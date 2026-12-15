import { esc } from './api.js';

export function card(item, { showSource = false } = {}) {
  const source = item.source || '';
  const id = item.id || '';
  const href = `#/detail?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`;
  const initial = esc((item.title || '?').slice(0, 1));
  const sub = [item.year, item.type, item.area].filter(Boolean).slice(0, 2).map(esc).join(' · ');
  const poster = item.poster
    ? `<img loading="lazy" src="${esc(item.poster)}" alt="${esc(item.title)}" onerror="this.style.display='none';this.nextElementSibling.style.display='grid'" /><span class="fallback" style="display:none">${initial}</span>`
    : `<span class="fallback" style="display:grid">${initial}</span>`;
  return `
    <a class="card" href="${href}" title="${esc(item.title)}">
      <div class="poster">
        ${poster}
        ${item.remarks ? `<span class="badge">${esc(item.remarks)}</span>` : ''}
        ${showSource && item.sourceName ? `<span class="source-tag">${esc(item.sourceName)}</span>` : ''}
      </div>
      <div class="meta">
        <div class="title">${esc(item.title)}</div>
        ${sub ? `<div class="sub">${sub}</div>` : ''}
      </div>
    </a>`;
}

export function grid(items, options) {
  return `<div class="grid">${items.map((item) => card(item, options)).join('')}</div>`;
}

export function loading(text = '正在加载…') {
  return `<div class="loading"><span class="spinner"></span> ${esc(text)}</div>`;
}

export function skeletonGrid(count = 12) {
  return `<div class="grid">${Array.from({ length: count }).map(() => `
    <div class="skeleton-card">
      <div class="bar poster-bar"></div>
      <div class="bar line-bar"></div>
    </div>`).join('')}</div>`;
}

export function empty(title, body) {
  return `<div class="empty"><strong>${title}</strong><div>${body || ''}</div></div>`;
}

export function sectionHead(title, { count = '', extra = '' } = {}) {
  return `<div class="section-head"><h2>${esc(title)}</h2>${count ? `<span class="count">${esc(String(count))}</span>` : ''}<span class="spacer"></span>${extra}</div>`;
}
