import { api, esc, toast } from '../lib/api.js';
import { empty, loading } from '../lib/ui.js';
import { attachVideo } from '../lib/player.js';
import { fetchDanmaku, mountDanmaku } from '../lib/danmaku.js';
import { onCleanup } from '../app.js';

export async function renderPlay({ params, view, config, navigate, setTitle }) {
  const source = params.get('source') || '';
  const id = params.get('id') || '';
  const routeIndex = Number(params.get('route') || 0) || 0;
  const epIndex = Number(params.get('ep') || 0) || 0;
  if (!source || !id) {
    view.innerHTML = empty('缺少参数', '请从详情页选择剧集进入播放。');
    return;
  }

  setTitle('播放中');
  view.innerHTML = loading('正在解析播放地址…');

  let detail;
  try {
    ({ detail } = await api(`/api/detail?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`));
  } catch (err) {
    view.innerHTML = empty('无法播放', esc(err.message));
    return;
  }

  const route = detail.routes[Math.min(routeIndex, detail.routes.length - 1)];
  const episode = route.episodes[Math.min(epIndex, route.episodes.length - 1)];
  setTitle(`${detail.title} ${episode.name}`);

  view.innerHTML = `
    <div class="player-shell">
      <video id="player" controls playsinline preload="metadata"></video>
      <div class="danmaku-layer" id="danmaku-layer"></div>
      <div class="player-hint" id="player-hint">解析中…</div>
    </div>
    <div class="play-head">
      <h1>${esc(detail.title)}</h1>
      <span class="sub">${esc(route.name)} · ${esc(episode.name)}</span>
    </div>
    <div class="play-toolbar">
      <a class="btn btn-sm btn-ghost" href="#/detail?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}">← 返回详情</a>
      ${epIndex > 0 ? `<a class="btn btn-sm" href="#/play?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&route=${routeIndex}&ep=${epIndex - 1}">上一集</a>` : ''}
      ${epIndex < route.episodes.length - 1 ? `<a class="btn btn-sm" href="#/play?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&route=${routeIndex}&ep=${epIndex + 1}">下一集</a>` : ''}
      ${config.features?.danmaku ? '<button class="btn btn-sm" id="danmaku-toggle">弹幕：关</button>' : ''}
      <button class="btn btn-sm btn-ghost" id="open-direct">打开原始地址</button>
    </div>
    <section class="section">
      <div class="route-tabs">
        ${detail.routes.map((item, index) => `<a class="route-tab ${index === Math.min(routeIndex, detail.routes.length - 1) ? 'active' : ''}" href="#/play?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&route=${index}&ep=0">${esc(item.name)}</a>`).join('')}
      </div>
      <div class="episodes-scroll">
        <div class="episodes">
          ${route.episodes.map((item, index) => `
            <a class="episode" style="${index === Math.min(epIndex, route.episodes.length - 1) ? 'border-color:rgb(var(--fg-rgb) / .6)' : ''}"
               href="#/play?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&route=${routeIndex}&ep=${index}">${esc(item.name)}</a>`).join('')}
        </div>
      </div>
    </section>`;

  const video = view.querySelector('#player');
  const hint = view.querySelector('#player-hint');

  let payload;
  try {
    payload = await api(`/api/play?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}&route=${routeIndex}&ep=${epIndex}`);
  } catch (err) {
    hint.textContent = `解析失败：${err.message}`;
    view.innerHTML = empty('播放地址解析失败', esc(err.message));
    return;
  }

  hint.textContent = `${payload.kind === 'hls' ? 'HLS 直播流/切片' : payload.kind === 'file' ? '直链视频' : '网页地址'} · 已通过本机代理转发`;

  const player = attachVideo(video, payload.url, {
    onError: () => {
      hint.textContent = '播放失败：可能是源失效或需要解析，试试切换线路/集数。';
    }
  });
  onCleanup(() => player.destroy());

  view.querySelector('#open-direct')?.addEventListener('click', () => {
    window.open(payload.directUrl, '_blank', 'noopener');
  });

  if (config.features?.danmaku) {
    const toggle = view.querySelector('#danmaku-toggle');
    const layer = view.querySelector('#danmaku-layer');
    let mounted = null;
    let enabled = false;
    toggle.addEventListener('click', async () => {
      enabled = !enabled;
      toggle.textContent = `弹幕：${enabled ? '开' : '关'}`;
      if (!enabled) {
        mounted?.destroy();
        mounted = null;
        return;
      }
      try {
        const comments = await fetchDanmaku(detail.title, episode.name);
        if (!comments.length) {
          toast('没有找到这部片的弹幕', 'error');
          toggle.textContent = '弹幕：关';
          enabled = false;
          return;
        }
        mounted = mountDanmaku(layer, video, comments);
      } catch (err) {
        toast(`弹幕加载失败：${err.message}`, 'error');
        toggle.textContent = '弹幕：关';
        enabled = false;
      }
    });
    onCleanup(() => mounted?.destroy());
  }
}
