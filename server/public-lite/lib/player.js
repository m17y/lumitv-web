/** 统一播放器：按地址类型选择 hls.js 或原生 video */
export function attachVideo(video, url, { autoplay = true, onError } = {}) {
  let hls = null;
  const isHls = /\.m3u8(\?|$)/i.test(url);

  if (isHls && window.Hls && window.Hls.isSupported()) {
    hls = new window.Hls({
      maxBufferLength: 30,
      manifestLoadingMaxRetry: 3,
      fragLoadingMaxRetry: 4
    });
    hls.loadSource(url);
    hls.attachMedia(video);
    hls.on(window.Hls.Events.ERROR, (_event, data) => {
      if (!data?.fatal) return;
      if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
      else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
      else {
        hls.destroy();
        hls = null;
        onError?.(data);
      }
    });
  } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = url;
  } else {
    video.src = url;
  }

  if (autoplay) {
    video.play().catch(() => {
      // 浏览器自动播放策略拦截时忽略，让用户手动点播放
    });
  }

  return {
    destroy() {
      if (hls) {
        hls.destroy();
        hls = null;
      }
      video.removeAttribute('src');
      video.load();
    }
  };
}
