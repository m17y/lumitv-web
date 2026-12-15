import { api } from './api.js';

/** 从自建弹幕 API（弹弹play 兼容）拿弹幕，失败时静默降级 */
export async function fetchDanmaku(title, episodeName) {
  const search = await api(`/api/danmaku/api/v2/search/episodes?anime=${encodeURIComponent(title)}&episode=${encodeURIComponent(episodeName || '')}`);
  const animes = search?.anime?.animes || search?.animes || [];
  const episodes = animes.flatMap((anime) => anime.episodes || []);
  const target = episodes[0];
  const episodeId = target?.episodeId ?? target?.episode_id ?? target?.id;
  if (!episodeId) return [];
  const detail = await api(`/api/danmaku/api/v2/comment/${encodeURIComponent(episodeId)}?withRelated=true&chConvert=1`);
  const comments = detail?.comments || detail?.data?.comments || [];
  return comments
    .map((comment) => ({
      time: Number(comment.time ?? comment.p ?? 0),
      color: comment.color ? `#${String(comment.color).padStart(6, '0')}` : '#ffffff',
      text: String(comment.m ?? comment.text ?? '').trim()
    }))
    .filter((comment) => comment.text);
}

/** 把弹幕铺到播放器上（简单两轨滚动，够用） */
export function mountDanmaku(layer, video, comments) {
  layer.innerHTML = '';
  let timers = [];

  const spawn = (comment, lane) => {
    const node = document.createElement('div');
    node.className = 'danmaku-item';
    node.textContent = comment.text;
    node.style.top = `${lane === 0 ? 8 : 46}%`;
    node.style.color = comment.color || '#fff';
    const duration = 8 + Math.random() * 3;
    node.style.animationDuration = `${duration}s`;
    layer.appendChild(node);
    setTimeout(() => node.remove(), duration * 1000);
  };

  const start = () => {
    const begin = video.currentTime;
    comments.forEach((comment, index) => {
      const delay = Math.max(0, (comment.time - begin) * 1000);
      if (delay > 5 * 60 * 1000) return;
      const timer = setTimeout(() => {
        if (!video.paused) spawn(comment, index % 2);
      }, delay);
      timers.push(timer);
    });
  };

  const clear = () => {
    timers.forEach(clearTimeout);
    timers = [];
    layer.innerHTML = '';
  };

  video.addEventListener('play', start, { once: true });
  video.addEventListener('seeking', clear);

  return {
    destroy() {
      clear();
      video.removeEventListener('seeking', clear);
      layer.innerHTML = '';
    }
  };
}
