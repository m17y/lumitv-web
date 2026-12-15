"""
示例源：Python 版爬虫。

放在 data/sources/<源 id>.py，由 scripts/py_runner.py 调用：
    python3 py_runner.py <源文件> <方法名> <JSON 参数数组>

约定：模块里必须有 Spider 类（或同名的模块级函数），方法返回可 JSON 序列化的对象。
打印到 stdout 的内容不会被解析，异常请直接 raise，Runner 会把 traceback 转成错误信息。

只依赖标准库，镜像里没有装 requests / bs4。
"""

import json
import urllib.parse
import urllib.request

API = "https://example.com/api.php/provide/vod"
UA = "Mozilla/5.0 (compatible; OmniBox/1.0)"


def _get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=12) as resp:
        return json.loads(resp.read().decode("utf-8", "ignore"))


def _to_item(raw):
    return {
        "id": str(raw.get("vod_id", "")),
        "title": raw.get("vod_name", ""),
        "poster": raw.get("vod_pic", ""),
        "year": raw.get("vod_year", ""),
        "remarks": raw.get("vod_remarks", ""),
    }


class Spider:
    def search(self, keyword, page=1):
        query = urllib.parse.urlencode({"ac": "detail", "wd": keyword, "pg": page})
        data = _get_json(f"{API}?{query}")
        return [_to_item(item) for item in data.get("list", [])]

    def detail(self, video_id):
        query = urllib.parse.urlencode({"ac": "detail", "ids": video_id})
        data = _get_json(f"{API}?{query}")
        items = data.get("list", [])
        if not items:
            raise RuntimeError("接口没有返回这部影片")
        raw = items[0]

        routes = []
        froms = str(raw.get("vod_play_from", "")).split("$$$")
        urls = str(raw.get("vod_play_url", "")).split("$$$")
        for index, name in enumerate(froms):
            episodes = []
            for segment in str(urls[index] if index < len(urls) else "").split("#"):
                if "$" not in segment:
                    continue
                ep_name, ep_url = segment.split("$", 1)
                if ep_url:
                    episodes.append({"name": ep_name, "url": ep_url})
            if episodes:
                routes.append({"name": name, "episodes": episodes})

        detail = _to_item(raw)
        detail.update(
            {
                "area": raw.get("vod_area", ""),
                "type": raw.get("type_name", ""),
                "actor": raw.get("vod_actor", ""),
                "director": raw.get("vod_director", ""),
                "desc": raw.get("vod_content", ""),
                "routes": routes,
            }
        )
        return detail

    def home(self):
        data = _get_json(f"{API}?ac=detail&pg=1")
        return [{"title": "最新更新", "items": [_to_item(item) for item in data.get("list", [])[:24]]}]
