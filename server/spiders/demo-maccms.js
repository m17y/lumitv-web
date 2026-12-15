/**
 * 示例源：一个自己解析苹果CMS V10 接口的 JS 源。
 *
 * 源跑在 Node 的 vm 沙箱里，可以直接写 CommonJS 风格的 module.exports；
 * 网络请求必须走注入的 OmniBox 对象（没有 require / import / process）。
 *
 * 需要实现：
 *   search(keyword, page)  -> 数组，每项 { id, title, poster, year, remarks }
 *   detail(id)             -> { ...同上, desc, routes: [{ name, episodes: [{ name, url }] }] }
 * 可选：
 *   home()                 -> [{ title: '最新更新', items: [...] }]  用于首页
 *   resolve(url)           -> { url, headers }  当剧集地址是网页而不是直链时，用来二次解析出真实播放地址
 *
 * 这个文件不是自动加载的，需要你把它粘进「管理 → 新增源 → 类型 JS」。
 * 想直接跑一个现成的，把 type 改成 cms、填入接口地址即可，不需要写代码。
 */
module.exports = {
  async search(keyword, page = 1) {
    const url = `https://example.com/api.php/provide/vod?ac=detail&wd=${encodeURIComponent(keyword)}&pg=${page}`;
    const data = await OmniBox.json(url);
    return (data.list || []).map((item) => ({
      id: String(item.vod_id),
      title: item.vod_name,
      poster: item.vod_pic,
      year: item.vod_year,
      remarks: item.vod_remarks
    }));
  },

  async detail(id) {
    const url = `https://example.com/api.php/provide/vod?ac=detail&ids=${encodeURIComponent(id)}`;
    const data = await OmniBox.json(url);
    const item = (data.list || [])[0];
    if (!item) throw new Error('接口没有返回这部影片');

    // vod_play_from = "线路一$$$线路二"，vod_play_url = "第1集$url#第2集$url$$$..."
    const froms = String(item.vod_play_from || '').split('$$$');
    const urls = String(item.vod_play_url || '').split('$$$');
    const routes = froms.map((name, index) => ({
      name,
      episodes: String(urls[index] || '')
        .split('#')
        .map((segment) => segment.split('$'))
        .filter((parts) => parts.length === 2 && parts[1])
        .map(([episodeName, episodeUrl]) => ({ name: episodeName, url: episodeUrl }))
    })).filter((route) => route.episodes.length);

    return {
      id: String(item.vod_id),
      title: item.vod_name,
      poster: item.vod_pic,
      year: item.vod_year,
      area: item.vod_area,
      type: item.type_name,
      remarks: item.vod_remarks,
      actor: item.vod_actor,
      director: item.vod_director,
      desc: OmniBox.stripTags(item.vod_content || ''),
      routes
    };
  },

  async home() {
    const data = await OmniBox.json('https://example.com/api.php/provide/vod?ac=detail&pg=1');
    return [{
      title: '最新更新',
      items: (data.list || []).slice(0, 24).map((item) => ({
        id: String(item.vod_id),
        title: item.vod_name,
        poster: item.vod_pic,
        year: item.vod_year,
        remarks: item.vod_remarks
      }))
    }];
  },

  /**
   * 有些站的剧集地址是一个 H5 播放页，需要再请求一次、从页面里抠出 m3u8。
   * 这里演示用 OmniBox.html() 取属性，返回 { url, headers } 后主程序会走代理播放。
   */
  async resolve(pageUrl) {
    const doc = OmniBox.html(await OmniBox.get(pageUrl));
    const video = doc.first('video');
    const source = video ? doc.attr(video, 'src') : '';
    const player = doc.first('.player');
    const dataUrl = player ? doc.attr(player, 'data-url') : '';
    const target = source || dataUrl;
    if (!target) throw new Error('页面里没有找到播放地址');
    return {
      url: new URL(target, pageUrl).href,
      headers: { referer: pageUrl }
    };
  }
};
