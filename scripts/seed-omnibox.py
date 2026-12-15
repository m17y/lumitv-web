#!/usr/bin/env python3
"""LumiTV Web 默认资源播种（自建复刻服务端 /api 契约）

用法:
    python3 scripts/seed-omnibox.py http://127.0.0.1:7023 <管理口令>

写入内容:
  - 影视采集源 1 个：一个 CMS 源挂 9 个采集站接口（无尽/闪电/金鹰/光速/红牛/豪华/魔都/天涯/360）
  - 直播源 4 个：IPTV-org 中国（默认）/ YueChan / Fanmingming IPv6 / IPTV-org 全球

幂等：同名源、同 URL 直播源已存在则跳过，重复执行不会产生重复条目。

注意：这是给 ../omnibox 复刻服务端用的；官方闭源镜像的接口契约不同，
      那条路径请用 scripts/seed-defaults.py。
"""
import json
import os
import subprocess
import sys
import tempfile

SITE_NAME = '影视采集（9 站）'

APIS = [
    ('无尽资源', 'https://api.wujinapi.me/api.php/provide/vod/'),
    ('闪电资源', 'https://sdzyapi.com/api.php/provide/vod/'),
    ('金鹰资源', 'https://jyzyapi.com/api.php/provide/vod/'),
    ('光速资源', 'https://api.guangsuapi.com/api.php/provide/vod/'),
    ('红牛资源', 'https://www.hongniuzy2.com/api.php/provide/vod/'),
    ('豪华资源', 'https://hhzyapi.com/api.php/provide/vod/'),
    ('魔都资源', 'https://www.mdzyapi.com/api.php/provide/vod/'),
    ('天涯资源', 'https://tyyszy.com/api.php/provide/vod/'),
    ('360资源', 'https://360zy.com/api.php/provide/vod/'),
]

IPTV = [
    ('IPTV-org 中国', 'https://iptv-org.github.io/iptv/countries/cn.m3u'),
    ('YueChan 直播源', 'https://raw.githubusercontent.com/YueChan/Live/main/IPTV.m3u'),
    ('Fanmingming IPv6', 'https://raw.githubusercontent.com/fanmingming/live/main/tv/m3u/ipv6.m3u'),
    ('IPTV-org 全球', 'https://iptv-org.github.io/iptv/index.m3u'),
]


class Api:
    """curl + cookie 罐：复刻服务端用 ob_session Cookie 鉴权，不是 Bearer。"""

    def __init__(self, base, password):
        self.base = base.rstrip('/')
        self.jar = os.path.join(tempfile.mkdtemp(prefix='lumitv-seed-'), 'cookies.txt')
        r = self.call('POST', '/api/login', {'token': password})
        if not r.get('ok'):
            raise SystemExit('登录失败：%s' % (r.get('error') or r.get('message') or r))

    def call(self, method, path, body=None):
        cmd = ['curl', '-s', '-m', '30', '-X', method, self.base + path,
               '-c', self.jar, '-b', self.jar,
               '-H', 'Content-Type: application/json']
        if body is not None:
            cmd += ['-d', json.dumps(body, ensure_ascii=False)]
        out = subprocess.run(cmd, capture_output=True, text=True).stdout
        try:
            return json.loads(out)
        except Exception:
            return {'raw': out[:300]}

    def get(self, path):
        return self.call('GET', path)

    def post(self, path, body):
        return self.call('POST', path, body)


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        raise SystemExit(1)
    api = Api(sys.argv[1], sys.argv[2])

    # 1) 影视采集源
    existing = (api.get('/api/sources').get('sources') or [])
    if any(s.get('name') == SITE_NAME for s in existing):
        print('影视采集源已存在，跳过')
    else:
        r = api.post('/api/sources', {
            'name': SITE_NAME,
            'type': 'cms',
            'apis': [{'name': name, 'api': url} for name, url in APIS],
        })
        src = r.get('source') or {}
        if not src.get('id'):
            print('影视采集源写入失败：%s' % r)
        else:
            print('影视采集源 +1（%d 个接口）' % len(APIS))

    # 2) 直播源
    have = {s.get('url') for s in (api.get('/api/live/sources').get('sources') or [])}
    added = 0
    for name, url in IPTV:
        if url in have:
            continue
        r = api.post('/api/live/sources', {'name': name, 'url': url})
        if (r.get('source') or {}).get('id'):
            added += 1
            print('直播源 +1  %s' % name)
        else:
            print('直播源写入失败 %s：%s' % (name, r))
    if not added:
        print('直播源均已存在，跳过')

    # 3) 回读
    sources = api.get('/api/sources').get('sources') or []
    lives = api.get('/api/live/sources').get('sources') or []
    print('\n当前：源 %d 个 / 直播源 %d 个' % (len(sources), len(lives)))
    print('管理后台：%s/#/admin' % api.base)


if __name__ == '__main__':
    main()
