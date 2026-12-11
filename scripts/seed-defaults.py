#!/usr/bin/env python3
"""LumiTV 默认资源播种脚本

用法:
    python3 scripts/seed-defaults.py http://127.0.0.1:7023 <管理密码>

写入三类默认资源，重复执行不产生重复条目：
  - 影视站资源（CMS 采集接口）
  - 电视直播（IPTV m3u 源）
  - 平台直播（B站/虎牙直播间）
"""
import json
import subprocess
import sys

SITES = [
    ('无尽资源', 'wujin', 'https://api.wujinapi.me/api.php/provide/vod/', 90),
    ('闪电资源', 'shandian', 'https://sdzyapi.com/api.php/provide/vod/', 85),
    ('金鹰资源', 'jinying', 'https://jyzyapi.com/api.php/provide/vod/', 80),
    ('光速资源', 'guangsu', 'https://api.guangsuapi.com/api.php/provide/vod/', 75),
    ('红牛资源', 'hongniu', 'https://www.hongniuzy2.com/api.php/provide/vod/', 70),
    ('豪华资源', 'haohua', 'https://hhzyapi.com/api.php/provide/vod/', 65),
    ('魔都资源', 'modu', 'https://www.mdzyapi.com/api.php/provide/vod/', 60),
    ('天涯资源', 'tianya', 'https://tyyszy.com/api.php/provide/vod/', 55),
    ('360资源', 'zy360', 'https://360zy.com/api.php/provide/vod/', 50),
]

IPTV = [
    ('IPTV-org 中国', 'https://iptv-org.github.io/iptv/countries/cn.m3u', True),
    ('YueChan 直播源', 'https://raw.githubusercontent.com/YueChan/Live/main/IPTV.m3u', False),
    ('Fanmingming IPv6', 'https://raw.githubusercontent.com/fanmingming/live/main/tv/m3u/ipv6.m3u', False),
    ('IPTV-org 全球', 'https://iptv-org.github.io/iptv/index.m3u', False),
]

ROOMS = [
    ('B站 官方直播间', '6', 'bilibili'),
    ('虎牙 赛事直播', '660000', 'huya'),
    ('虎牙 星爷经典', '11342412', 'huya'),
]


class Api:
    def __init__(self, base, password):
        self.base = base.rstrip('/')
        self.tok = ''
        r = self._curl('POST', '/api/auth/login', {'password': password})
        self.tok = (r.get('data') or {}).get('token', '')

    def _curl(self, method, path, body=None):
        cmd = ['curl', '-s', '-m', '30', '-X', method, self.base + path,
               '-H', 'Content-Type: application/json']
        if self.tok:
            cmd += ['-H', 'Authorization: Bearer ' + self.tok]
        if body is not None:
            cmd += ['-d', json.dumps(body, ensure_ascii=False)]
        out = subprocess.run(cmd, capture_output=True, text=True).stdout
        try:
            return json.loads(out)
        except Exception:
            return {'raw': out[:200]}

    def get(self, path):
        return self._curl('GET', path)

    def post(self, path, body):
        return self._curl('POST', path, body)


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 1
    api = Api(sys.argv[1], sys.argv[2])
    if not api.tok:
        print('登录失败，请检查密码')
        return 1

    have_keys = {s.get('key') for s in (api.get('/api/site?pageSize=200').get('data') or {}).get('list', [])}
    print('=== 影视站资源 ===')
    for name, key, url, pri in SITES:
        if key in have_keys:
            print('  跳过(已存在) %s' % name)
            continue
        r = api.post('/api/site', {
            'key': key, 'name': name, 'api': url, 'type': 2, 'isActive': 1,
            'remark': 'LumiTV 内置默认源', 'tags': ['综合', '影视'],
            'priority': pri, 'proxyMode': 'none', 'customProxy': ''})
        print('  %-10s %s' % (name, r.get('message')))

    have_urls = {i.get('url') for i in (api.get('/api/iptv?pageSize=200').get('data') or {}).get('list', [])}
    print('=== 电视直播 ===')
    for name, url, isdef in IPTV:
        if url in have_urls:
            print('  跳过(已存在) %s' % name)
            continue
        r = api.post('/api/iptv', {'name': name, 'url': url, 'type': 'm3u',
                                   'isActive': 1, 'isDefault': 1 if isdef else 0})
        print('  %-18s %s' % (name, r.get('message')))

    have_rooms = {(x.get('platform'), x.get('roomId'))
                  for x in (api.get('/api/live-room?pageSize=200').get('data') or {}).get('list', [])}
    print('=== 平台直播 ===')
    for title, rid, plat in ROOMS:
        if (plat, rid) in have_rooms:
            print('  跳过(已存在) %s' % title)
            continue
        r = api.post('/api/live-room', {
            'title': title, 'roomId': rid, 'platform': plat,
            'remark': 'LumiTV 内置默认', 'isActive': 1, 'cronExpr': ''})
        print('  %-16s %s' % (title, r.get('message')))

    print()
    print('完成：站点 %s / 直播源 %s / 直播间 %s' % (
        (api.get('/api/site').get('data') or {}).get('total', 0),
        (api.get('/api/iptv').get('data') or {}).get('total', 0),
        (api.get('/api/live-room').get('data') or {}).get('total', 0)))
    return 0


if __name__ == '__main__':
    sys.exit(main())