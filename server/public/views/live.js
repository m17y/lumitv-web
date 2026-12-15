import { api, esc, toast } from '../lib/api.js';
import { empty, loading } from '../lib/ui.js';
import { attachVideo } from '../lib/player.js';
import { onCleanup } from '../app.js';

export async function renderLive({ view, config, setTitle }) {
  setTitle('直播');
  view.innerHTML = loading('正在加载直播源…');

  let data;
  try {
    data = await api('/api/live');
  } catch (err) {
    view.innerHTML = empty('直播源加载失败', esc(err.message));
    return;
  }

  const groups = [];
  for (const playlist of data.playlists || []) {
    for (const group of playlist.groups || []) {
      groups.push({ sourceName: playlist.source.name, name: group.name, channels: group.channels });
    }
  }

  if (!groups.length) {
    view.innerHTML = empty(
      '还没有直播源',
      `到 <a href="#/admin" style="color:var(--accent)">管理</a> 里添加一个 m3u 直播源，或用 TVBox 订阅导入直播列表。${(data.errors || []).map((err) => `<br/>${esc(err.source || '')} ${esc(err.message)}`).join('')}`
    );
    return;
  }

  view.innerHTML = `
    <section class="section" id="live-player-wrap" style="display:none">
      <div class="player-shell">
        <video id="live-video" controls playsinline></video>
        <div class="player-hint" id="live-hint"></div>
      </div>
      <div class="play-head"><h1 id="live-title"></h1><span class="sub" id="live-sub"></span></div>
    </section>
    <div class="live-layout">
      <div class="live-groups">
        ${groups.map((group, index) => `<button class="live-group ${index === 0 ? 'active' : ''}" data-group="${index}">${esc(group.name)} <span style="opacity:.55">${group.channels.length}</span></button>`).join('')}
      </div>
      <div class="channel-grid" id="channel-grid"></div>
    </div>`;

  const grid = view.querySelector('#channel-grid');
  const wrap = view.querySelector('#live-player-wrap');
  const video = view.querySelector('#live-video');
  const hint = view.querySelector('#live-hint');
  const titleNode = view.querySelector('#live-title');
  const subNode = view.querySelector('#live-sub');
  let player = null;

  const play = (channel, group) => {
    wrap.style.display = '';
    titleNode.textContent = channel.name;
    subNode.textContent = `${group.sourceName} · ${group.name}`;
    hint.textContent = '正在加载直播流…';
    player?.destroy();
    player = attachVideo(video, channel.url, {
      onError: () => {
        hint.textContent = '该频道播放失败，可能已失效，换一个频道试试。';
      }
    });
    hint.textContent = '直播流 · 已通过本机代理转发';
    wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const renderGroup = (index) => {
    const group = groups[index];
    grid.innerHTML = group.channels.map((channel, channelIndex) => `
      <button class="channel" data-channel="${channelIndex}">
        ${channel.logo ? `<img src="${esc(channel.logo)}" alt="" onerror="this.remove()" />` : ''}
        <span>${esc(channel.name)}</span>
      </button>`).join('');
    grid.querySelectorAll('[data-channel]').forEach((button) => {
      button.addEventListener('click', () => play(group.channels[Number(button.dataset.channel)], group));
    });
  };

  view.querySelectorAll('[data-group]').forEach((button) => {
    button.addEventListener('click', () => {
      view.querySelectorAll('.live-group').forEach((node) => node.classList.toggle('active', node === button));
      renderGroup(Number(button.dataset.group));
    });
  });

  onCleanup(() => player?.destroy());
  renderGroup(0);
}
