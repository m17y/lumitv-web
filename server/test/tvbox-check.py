#!/usr/bin/env python3
"""TVBox / UZ 订阅链路对拍：原版 oracle vs 本实现。

契约差分（contract-diff.py）用的是 Bearer 鉴权，覆盖不到 APK 场景：
APK 只会带 ?token=<tvbox_token>，而且订阅里的站点地址是 /api/tvbox/site/<id>/。
这个脚本专门测这条链路。

  python3 server/test/tvbox-check.py
环境变量：ORACLE / OURS / 密码，默认与 contract-diff.py 一致。
"""
import json
import os
import sys
import urllib.request

ORACLE = os.environ.get('ORACLE', 'http://127.0.0.1:8033').rstrip('/')
OURS = os.environ.get('OURS', 'http://127.0.0.1:7023').rstrip('/')
PW_ORACLE = os.environ.get('PW_ORACLE', 'oracle123')
PW_OURS = os.environ.get('PW_OURS', 'lumitv2026')


def call(base, path, method='GET', body=None, tok=None, timeout=60):
    url = base + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    if body is not None:
        req.add_header('content-type', 'application/json')
    if tok:
        req.add_header('authorization', 'Bearer ' + tok)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:
        return 0, str(e)


def login(base, pw):
    st, txt = call(base, '/api/auth/login', 'POST', {'password': pw})
    try:
        return (json.loads(txt).get('data') or {}).get('token')
    except Exception:
        return None


def tvbox_token(base, tok):
    st, txt = call(base, '/api/settings/tvbox-token', tok=tok)
    try:
        return (json.loads(txt).get('data') or {}).get('token', '')
    except Exception:
        return ''


def shape(v):
    """结构签名。空列表记作 'empty'——两边库里的数据量本来就不一样，
    空 vs 非空属于数据差异，不是结构差异，比对时跳过。"""
    if isinstance(v, dict):
        return {k: shape(x) for k, x in v.items()}
    if isinstance(v, list):
        return [shape(v[0])] if v else 'empty'
    return type(v).__name__


def same_shape(a, b):
    """递归比对结构；任一侧为空列表就放行（数据量差异不算结构差异）。"""
    if a == 'empty' or b == 'empty':
        return True
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a.keys()) != set(b.keys()):
            return False
        return all(same_shape(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        if not a or not b:
            return True
        return same_shape(a[0], b[0])
    return a == b


def main():
    toks = {'oracle': login(ORACLE, PW_ORACLE), 'ours': login(OURS, PW_OURS)}
    if not all(toks.values()):
        print('login failed', {k: bool(v) for k, v in toks.items()})
        return 1
    tv = {n: tvbox_token(b, toks[n]) for n, b in (('oracle', ORACLE), ('ours', OURS))}

    cases = []
    # 订阅本身
    for app in ('tvbox', 'uz'):
        cases.append(('订阅 %s 无token' % app, '/api/%s/subscription' % app))
        cases.append(('订阅 %s 错token' % app, '/api/%s/subscription?token=__BAD__' % app))
        cases.append(('订阅 %s 正确token' % app, '/api/%s/subscription?token=__TV__' % app))
    # 其余带 token 的入口
    for path, label in (
        ('/api/tvbox/live-rooms.m3u', 'tvbox live-rooms 无token'),
        ('/api/tvbox/live-rooms.m3u?token=__TV__', 'tvbox live-rooms 有token'),
        ('/api/uz/live-rooms.m3u', 'uz live-rooms 无token（应放行）'),
        ('/api/uz/iptv/X/Y.m3u', 'uz iptv m3u 无token（应放行）'),
    ):
        cases.append((label, path))

    mism = 0
    for label, tpl in cases:
        row = {}
        for name, base in (('oracle', ORACLE), ('ours', OURS)):
            p = tpl.replace('__TV__', tv[name] or '')
            row[name] = call(base, p)
        (o_st, o_txt), (m_st, m_txt) = row['oracle'], row['ours']
        try:
            o_j = json.loads(o_txt)
        except Exception:
            o_j = {'__raw': o_txt[:60]}
        try:
            m_j = json.loads(m_txt)
        except Exception:
            m_j = {'__raw': m_txt[:60]}
        probs = []
        if o_st != m_st:
            probs.append('HTTP %s!=%s' % (o_st, m_st))
        if o_j.get('code') != m_j.get('code'):
            probs.append('code %s!=%s' % (o_j.get('code'), m_j.get('code')))
        if o_j.get('message') != m_j.get('message'):
            probs.append('msg [%s]!=[%s]' % (str(o_j.get('message'))[:24], str(m_j.get('message'))[:24]))
        # 结构比对（不比对具体数据，两边库内容不同）
        if o_st == 200 and m_st == 200 and '__raw' not in o_j and '__raw' not in m_j:
            if not same_shape(shape(o_j), shape(m_j)):
                probs.append('schema')
        flag = 'OK  ' if not probs else 'DIFF'
        print('%-7s %-34s %s' % (flag, label, '; '.join(probs)))
        if probs:
            mism += 1

    # 站点代理链路
    def site_api(base, name):
        st, txt = call(base, '/api/tvbox/subscription?token=' + (tv[name] or ''))
        try:
            d = json.loads(txt)
        except Exception:
            return None
        for s in d.get('sites') or []:
            if s.get('type') == 4:
                return s['api']
        return None

    apis = {n: site_api(b, n) for n, b in (('oracle', ORACLE), ('ours', OURS))}
    if apis['oracle'] and apis['ours']:
        for label, suffix in (
            ('站点 首页', ''),
            ('站点 分类 pg2', '&t=1&pg=2'),
            ('站点 搜索', '&wd=%E7%88%B1%E6%83%85'),
        ):
            row = {}
            for name in ('oracle', 'ours'):
                st, txt = call(ORACLE if name == 'oracle' else OURS, apis[name] + suffix)
                try:
                    d = json.loads(txt)
                except Exception:
                    d = {'__raw': txt[:60]}
                row[name] = (st, d)
            o_st, o_d = row['oracle']
            m_st, m_d = row['ours']
            probs = []
            if o_st != m_st:
                probs.append('HTTP %s!=%s' % (o_st, m_st))
            if list(o_d.keys()) != list(m_d.keys()):
                probs.append('keys %s!=%s' % (list(o_d.keys()), list(m_d.keys())))
            oz = len(o_d.get('list') or [])
            mz = len(m_d.get('list') or [])
            if oz != mz:
                probs.append('list %s!=%s' % (oz, mz))
            ol = (o_d.get('list') or [{}])[0]
            ml = (m_d.get('list') or [{}])[0]
            if list(ol.keys()) != list(ml.keys()):
                probs.append('item keys 不一致')
            if ol.get('vod_id') != ml.get('vod_id'):
                probs.append('首条 vod_id %s!=%s' % (ol.get('vod_id'), ml.get('vod_id')))
            print('%-7s %-34s %s' % ('OK  ' if not probs else 'DIFF', label, '; '.join(probs)))
            if probs:
                mism += 1
    else:
        print('WARN    拿不到站点 api，跳过站点代理检查')

    print()
    print('cases=%d mismatches=%d' % (len(cases) + 3, mism))
    return 0 if mism == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
