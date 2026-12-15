// ignore
//@name:[网盘] 综合网盘
//@version:1
//@webSite:http://localhost:7023/
//@remark:LumiTV 综合网盘资源（聚合所有已授权网盘）
//@type:101
//@order: A
// ignore
const appConfig = {
  _webSite: "http://localhost:7023/",
  /**
   * 网站主页，uz 调用每个函数前都会进行赋值操作
   * 如果不想被改变 请自定义一个变量
   */
  get webSite() {
    return this._webSite;
  },
  set webSite(value) {
    this._webSite = value;
  },

  _uzTag: "",
  /**
   * 扩展标识，初次加载时，uz 会自动赋值，请勿修改
   * 用于读取环境变量
   */
  get uzTag() {
    return this._uzTag;
  },
  set uzTag(value) {
    this._uzTag = value;
  },

  UA: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  cookie: "",
  driveType: "comprehensive",
};

async function getClassList(args) {
  const webUrl = args.url;
  appConfig.webSite = UZUtils.removeTrailingSlash(webUrl);
  let backData = new RepVideoClassList();
  try {
    backData.error = null;
    backData.data = [
      {
        type_id: "history",
        type_name: "播放历史",
        hasSubclass: false,
      },
      {
        type_id: "favorite",
        type_name: "我的收藏",
        hasSubclass: false,
      },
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
    const webUrl = `${baseURL}/api/tvbox/drive/${
      appConfig.driveType
    }?t=${encodeURIComponent(categoryType)}&ac=detail&pg=${page}&token={token}`;

    const pro = await req(webUrl, {
      headers: { "User-Agent": appConfig.UA },
    });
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
    const webUrl = `${baseURL}/api/tvbox/drive/${
      appConfig.driveType
    }?ac=detail&ids=${encodeURIComponent(ids)}&token={token}`;

    const pro = await req(webUrl, {
      headers: { "User-Agent": appConfig.UA },
    });
    backData.error = pro.error;
    let data = pro.data;

    // 处理数据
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
    const url = `${baseURL}/api/tvbox/drive/${
      appConfig.driveType
    }?play=${encodeURIComponent(play)}&flag=${encodeURIComponent(flag)}&token={token}`;

    const pro = await req(url, {
      headers: { "User-Agent": appConfig.UA },
    });
    let data = pro.data;
    
    // 处理弹幕
    if (
      data.danmaku &&
      Array.isArray(data.danmaku) &&
      data.danmaku.length > 0
    ) {
      let danMu = [];
      danMu.push({ content: data.danmaku[0].url });
      backData.danMu = danMu;
    }
    
    // 处理播放地址：支持新格式（数组）和旧格式（字符串）
    if (Array.isArray(data.url) && data.url.length > 0) {
      // 新格式：url 是数组，格式为 [name1, url1, name2, url2, ...]
      let urls = [];
      let headers = {};
      
      // 转换 header 为 headers 格式
      if (data.header && typeof data.header === 'object') {
        Object.keys(data.header).forEach(key => {
          // 将 header 的 key 转换为标准格式（首字母大写，其余小写）
          let headerKey = key.charAt(0).toUpperCase() + key.slice(1).toLowerCase();
          // 特殊处理：Referer, User-Agent, Cookie 等
          if (key.toLowerCase() === 'user-agent') {
            headerKey = 'User-Agent';
          } else if (key.toLowerCase() === 'referer') {
            headerKey = 'Referer';
          } else if (key.toLowerCase() === 'cookie') {
            headerKey = 'Cookie';
          }
          headers[headerKey] = data.header[key];
        });
      }
      
      // 解析 url 数组，成对处理（name, url）
      for (let i = 0; i < data.url.length; i += 2) {
        if (i + 1 < data.url.length) {
          let name = data.url[i];
          let url = data.url[i + 1];
          
          // 跳过非 URL 的文本标签（如 "本地代理RAW", "服务端代理RAW" 等）
          if (url && typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
            urls.push({
              name: name || `线路${Math.floor(i / 2) + 1}`,
              url: url,
              headers: Object.keys(headers).length > 0 ? headers : undefined,
              priority: Math.floor(i / 2) + 1,
              isSniffer: false,
              timeOut: 12,
              retry: 1
            });
          }
        }
      }
      
      // 如果有解析到 URL，转换为目标格式
      if (urls.length > 0) {
        backData.data = JSON.stringify({
          urls: urls,
          error: ""
        });
      } else {
        backData.error = "未找到有效的播放地址";
      }
    } else if (typeof data.url === 'string' && data.url) {
      // 旧格式：url 是字符串，保持向后兼容
      backData.data = data.url;
    } else {
      backData.error = "播放地址格式不正确";
    }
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
    const url = `${baseURL}/api/tvbox/drive/${
      appConfig.driveType
    }?wd=${encodeURIComponent(wd)}&pg=${page}&token={token}`;

    const pro = await req(url, {
      headers: { "User-Agent": appConfig.UA },
    });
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

