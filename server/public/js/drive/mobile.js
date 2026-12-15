// ignore
//@name:[网盘] 中国移动云盘
//@version:1
//@webSite:http://localhost:7023/
//@remark:LumiTV 中国移动云盘资源
//@type:101
//@order: A
// ignore
const appConfig = {
  _webSite: "http://localhost:7023/",
  get webSite() {
    return this._webSite;
  },
  set webSite(value) {
    this._webSite = value;
  },
  _uzTag: "",
  get uzTag() {
    return this._uzTag;
  },
  set uzTag(value) {
    this._uzTag = value;
  },
  UA: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  cookie: "",
  driveType: "mobile",
};

async function getClassList(args) {
  const webUrl = args.url;
  appConfig.webSite = UZUtils.removeTrailingSlash(webUrl);
  let backData = new RepVideoClassList();
  try {
    backData.error = null;
    backData.data = [
      { type_id: "history", type_name: "播放历史", hasSubclass: false },
      { type_id: "favorite", type_name: "我的收藏", hasSubclass: false },
    ];
  } catch (error) {
    backData.error = "获取分类失败～" + error.message;
  }
  return JSON.stringify(backData);
}

async function getVideoList(args) {
  var backData = new RepVideoList();
  try {
    const categoryType = args.url || "history";
    const page = args.page || 1;
    const baseURL = UZUtils.removeTrailingSlash(appConfig.webSite);
    const webUrl = `${baseURL}/api/tvbox/drive/${appConfig.driveType}?t=${encodeURIComponent(categoryType)}&ac=detail&pg=${page}&token={token}`;
    const pro = await req(webUrl, { headers: { "User-Agent": appConfig.UA } });
    backData.error = pro.error;
    let data = pro.data;
    if (data.list && Array.isArray(data.list)) {
      let videos = [];
      data.list.forEach((item) => {
        let videoDet = new VideoDetail();
        videoDet.vod_id = item.vod_id || "";
        videoDet.vod_name = item.vod_name || "";
        videoDet.vod_pic = item.vod_pic || "";
        videoDet.vod_remarks = item.vod_remarks || "";
        videos.push(videoDet);
      });
      backData.data = videos;
      backData.total = data.total;
    }
  } catch (error) {
    backData.error = error.toString();
  }
  return JSON.stringify(backData);
}

async function getVideoDetail(args) {
  let backData = new RepVideoDetail();
  try {
    const ids = args.url;
    if (!ids || ids.trim() === "") {
      backData.error = "视频ID不能为空";
      return JSON.stringify(backData);
    }
    const baseURL = UZUtils.removeTrailingSlash(appConfig.webSite);
    const webUrl = `${baseURL}/api/tvbox/drive/${appConfig.driveType}?ac=detail&ids=${encodeURIComponent(ids)}&token={token}`;
    const pro = await req(webUrl, { headers: { "User-Agent": appConfig.UA } });
    backData.error = pro.error;
    let data = pro.data;
    if (data && data.list && data.list.length > 0) {
      const item = data.list[0];
      let detModel = new VideoDetail();
      detModel.vod_id = item.vod_id || "";
      detModel.vod_name = item.vod_name || "";
      detModel.vod_pic = item.vod_pic || "";
      detModel.vod_content = item.vod_content || "";
      detModel.vod_play_url = item.vod_play_url || "";
      detModel.vod_year = item.vod_year || "";
      detModel.vod_director = item.vod_director || "";
      detModel.vod_actor = item.vod_actor || "";
      detModel.vod_area = item.vod_area || "";
      detModel.vod_play_from = ids;
      detModel.vod_lang = item.vod_lang || "";
      detModel.vod_id = args.url;
      backData.data = detModel;
    }
  } catch (e) {
    backData.error = "获取视频详情失败: " + (e.message || String(e));
  }
  return JSON.stringify(backData);
}

async function getVideoPlayUrl(args) {
  let backData = new RepVideoPlayUrl();
  try {
    const flag = args.flag;
    const play = args.url;
    const baseURL = UZUtils.removeTrailingSlash(appConfig.webSite);
    const url = `${baseURL}/api/tvbox/drive/${appConfig.driveType}?play=${encodeURIComponent(play)}&flag=${encodeURIComponent(flag)}&token={token}`;
    const pro = await req(url, { headers: { "User-Agent": appConfig.UA } });
    let data = pro.data;
    if (data.danmaku && Array.isArray(data.danmaku) && data.danmaku.length > 0) {
      let danMu = [];
      danMu.push({ content: data.danmaku[0].url });
      backData.danMu = danMu;
    }
    backData.data = data.url || "";
  } catch (e) {
    backData.error = "获取播放地址失败: " + (e.message || String(e));
  }
  return JSON.stringify(backData);
}

async function searchVideo(args) {
  let backData = new RepVideoList();
  backData.data = [];
  backData.total = 0;
  try {
    const wd = args.searchWord;
    if (!wd || wd.trim() === "") {
      return JSON.stringify(backData);
    }
    const page = args.page || 1;
    const baseURL = UZUtils.removeTrailingSlash(appConfig.webSite);
    const url = `${baseURL}/api/tvbox/drive/${appConfig.driveType}?wd=${encodeURIComponent(wd)}&pg=${page}&token={token}`;
    const pro = await req(url, { headers: { "User-Agent": appConfig.UA } });
    backData.error = pro.error;
    let data = pro.data;
    if (data.list && Array.isArray(data.list)) {
      let videos = [];
      data.list.forEach((item) => {
        let videoDet = new VideoDetail();
        videoDet.vod_id = item.vod_id || "";
        videoDet.vod_name = item.vod_name || "";
        videoDet.vod_pic = item.vod_pic || "";
        videoDet.vod_remarks = item.vod_remarks || "";
        videos.push(videoDet);
      });
      backData.data = videos;
      backData.total = data.total || videos.length;
    }
    return JSON.stringify(backData);
  } catch (e) {
    backData.error = "搜索失败: " + (e.message || String(e));
  }
  return JSON.stringify(backData);
}

