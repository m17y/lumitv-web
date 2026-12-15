import json, os, re, urllib.request, urllib.error, sys

ORACLE = os.environ.get('ORACLE', 'http://127.0.0.1:8033')
OURS   = os.environ.get('OURS', 'http://127.0.0.1:7091')

def call(base, m, path, body=None, tok=None, raw=False, timeout=45):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data, method=m)
    if body is not None: req.add_header('Content-Type', 'application/json')
    if tok: req.add_header('Authorization', 'Bearer ' + tok)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            txt = r.read().decode('utf-8', 'replace')
            return r.status, (txt if raw else safe(txt))
    except urllib.error.HTTPError as e:
        txt = e.read().decode('utf-8', 'replace')
        return e.code, (txt if raw else safe(txt))
    except Exception as e:
        return 0, {'__err': str(e)[:60]}

def safe(t):
    try: return json.loads(t)
    except Exception: return {'__raw': t[:100]}

def schema(v, d=0):
    if d > 3: return '...'
    if isinstance(v, dict): return {k: schema(x, d+1) for k, x in sorted(v.items())}
    if isinstance(v, list): return [schema(v[0], d+1)] if v else []
    if v is None: return 'null'
    if isinstance(v, bool): return 'bool'
    if isinstance(v, (int, float)): return 'num'
    return 'str'

def login(base, pw):
    st, j = call(base, 'POST', '/api/auth/login', {'password': pw})
    if isinstance(j, dict) and (j.get('data') or {}).get('token'):
        return j['data']['token']
    call(base, 'POST', '/api/settings/security', {'password': pw})
    st, j = call(base, 'POST', '/api/auth/login', {'password': pw})
    return (j.get('data') or {}).get('token') if isinstance(j, dict) else None

def seed(base, tok):
    fx = {}
    # 清掉历史夹具，保证每次跑的都是新建的、id 可用的
    st, j = call(base, 'GET', '/api/site', tok=tok)
    old_ids = [x['id'] for x in ((j.get('data') or {}).get('list') or [])]
    if old_ids:
        call(base, 'DELETE', '/api/site', {'ids': old_ids}, tok)
    st, j = call(base, 'GET', '/api/favorite', tok=tok)
    fav_ids = [x['id'] for x in ((j.get('data') or {}).get('list') or [])]
    for fid in fav_ids:
        call(base, 'DELETE', '/api/favorite/' + str(fid), tok=tok)
    st, j = call(base, 'GET', '/api/play-history', tok=tok)
    hist_ids = [x['id'] for x in ((j.get('data') or {}).get('list') or [])]
    for hid in hist_ids:
        call(base, 'DELETE', '/api/play-history/' + str(hid), tok=tok)
    st, j = call(base, 'POST', '/api/site', {'key': 'wujin', 'name': '无尽资源', 'api': 'https://api.wujinapi.me/api.php/provide/vod/', 'type': 2, 'tags': ['动作'], 'remark': '', 'priority': 0, 'proxyMode': 'none', 'customProxy': ''}, tok)
    fx['site'] = (j.get('data') or {}).get('id')
    st, j = call(base, 'POST', '/api/iptv', {'name': 'cn', 'url': 'https://iptv-org.github.io/iptv/countries/cn.m3u', 'type': 'm3u'}, tok)
    fx['iptv'] = (j.get('data') or {}).get('id')
    st, j = call(base, 'POST', '/api/live-room', {'title': 'B站官方', 'roomId': '6', 'platform': 'bilibili', 'remark': '', 'isActive': 1, 'cronExpr': ''}, tok)
    fx['room'] = (j.get('data') or {}).get('id')
    st, j = call(base, 'POST', '/api/analyze', {'key': 'jx1', 'name': '解析1', 'url': 'https://jx.example.com/jx.php?url=', 'type': 0}, tok)
    fx['analyze'] = (j.get('data') or {}).get('id')
    st, j = call(base, 'POST', '/api/favorite', {'title': '收藏A', 'resourceId': 'vod_1_wujin', 'resourceType': 'site', 'source': 'wujin', 'rating': 8.5, 'extraInfo': '{}'}, tok)
    fx['fav'] = (j.get('data') or {}).get('id')
    st, j = call(base, 'POST', '/api/play-history', {'vodId': 'vod_1', 'title': '剧A', 'episode': '第1集', 'source': 'wujin', 'timestamp': 1700000000000}, tok)
    fx['hist'] = (j.get('data') or {}).get('id')
    return fx

def fill(tpl, fx):
    m = re.search(r'\$\{([^}]+)\}', tpl)
    if not m: return tpl
    low = tpl.lower()
    if 'site-media' in low: key = 'site'
    elif '/iptv' in low: key = 'iptv'
    elif 'live-room' in low or 'live/stream' in low: key = 'room'
    elif 'analyze' in low: key = 'analyze'
    elif 'favorite' in low: key = 'fav'
    elif 'play-history' in low: key = 'hist'
    else: key = 'site'
    return fill(tpl.replace(m.group(0), str(fx.get(key) or '1'), 1), fx)

# 明确不做网盘相关能力：这些路径不计入契约差分
OUT_OF_SCOPE = [
    r'/api/(quark-uc-qr|uc-token-qr|ali-qr|ali-open-qr|baidu-qr)/',
    r'/api/cloud-auth',
    r'/api/cloud-drive/',
    r'/api/drive-manage',
    r'/api/drive/',
    r'/api/pan115/',
    r'/api/pancheck/',
    r'/api/setting/pansou',
]

def out_of_scope(path):
    return any(re.search(p, path) for p in OUT_OF_SCOPE)

def main():
    HERE = os.path.dirname(os.path.abspath(__file__))
    routes = json.load(open(os.path.join(HERE, 'routes.json'), encoding='utf-8'))
    pats = [(m, re.compile('^' + re.sub(r':[A-Za-z_]+', '[^/]+', p) + '$')) for m, p, h in routes]
    front = [l.strip() for l in open(os.path.join(HERE, 'front-paths.txt'), encoding='utf-8') if l.strip()]
    toks, fx = {}, {}
    for name, base, pw in (('oracle', ORACLE, 'oracle123'), ('ours', OURS, 'test1234')):
        toks[name] = login(base, pw)
        fx[name] = seed(base, toks[name])
    if not toks['oracle'] or not toks['ours']:
        print('login failed', {k: bool(v) for k, v in toks.items()}); return
    cases, skipped = [], []
    for tpl in front:
        path = fill(tpl, {'site': 'X', 'iptv': 'X', 'room': 'X', 'analyze': 'X', 'fav': 'X', 'hist': 'X'})
        hits = [(m, p) for m, p in pats if p.match(path)]
        if not hits:
            skipped.append(tpl); continue
        for m, p in hits:
            cases.append((m, tpl))
    in_scope = [(m, t) for m, t in cases if not out_of_scope(t)]
    n_scope = len({(m, t) for m, t in in_scope})
    n_out = len({(m, t) for m, t in cases}) - n_scope
    print('frontend paths:', len(front), 'matched:', len(cases), 'skipped:', len(skipped))
    print('in-scope cases:', n_scope, '| out-of-scope (网盘):', n_out)
    seen, mism = set(), 0
    for m, tpl in cases:
        key = (m, tpl)
        if key in seen: continue
        seen.add(key)
        if out_of_scope(tpl):
            continue
        body = {'ids': []} if m == 'DELETE' and 'ids' not in tpl else None
        row = {}
        for name, base in (('oracle', ORACLE), ('ours', OURS)):
            p = fill(tpl, fx[name])
            row[name] = call(base, m, p, body, toks[name])
        o_st, o_j = row['oracle']; m_st, m_j = row['ours']
        o_code = o_j.get('code') if isinstance(o_j, dict) else None
        m_code = m_j.get('code') if isinstance(m_j, dict) else None
        o_msg = (o_j.get('message') if isinstance(o_j, dict) else None)
        m_msg = (m_j.get('message') if isinstance(m_j, dict) else None)
        o_data = o_j.get('data') if isinstance(o_j, dict) else None
        m_data = m_j.get('data') if isinstance(m_j, dict) else None
        if isinstance(o_j, dict) and 'ok' in o_j: o_data = o_j.get('data'); m_data = m_j.get('data')
        so, sm = schema(o_data), schema(m_data)
        probs = []
        if o_st != m_st: probs.append('HTTP %s!=%s' % (o_st, m_st))
        if o_code != m_code: probs.append('code %s!=%s' % (o_code, m_code))
        if o_msg != m_msg: probs.append('msg [%s]!=[%s]' % (str(o_msg)[:40], str(m_msg)[:40]))
        if so != sm: probs.append('schema')
        if probs:
            mism += 1
            print()
            print('=== %s %s :: %s' % (m, tpl, '; '.join(probs)))
            if so != sm:
                print('  O:', json.dumps(so, ensure_ascii=False)[:300])
                print('  M:', json.dumps(sm, ensure_ascii=False)[:300])
    print()
    print('cases=%d mismatches=%d' % (len(seen), mism))
    if skipped:
        print('NOT IN ROUTE TABLE:', json.dumps(skipped, ensure_ascii=False))

main()