import { log } from '../lib/log.js';

/** 极简安全设置页：改访问密码 + 开关访问密码。纯 HTML，不依赖前端构建产物。 */
const HTML = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>安全设置 · LumiTV</title>
<style>
  :root{
    --bg:oklch(0.99 0 0); --fg:oklch(0 0 0); --muted:oklch(0.44 0 0);
    --line:oklch(0.92 0 0); --card:oklch(1 0 0); --accent:oklch(0.94 0 0);
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--fg);
    font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",Arial,sans-serif;
    display:flex;justify-content:center;padding:48px 20px}
  main{width:100%;max-width:520px}
  h1{font-size:20px;margin:0 0 4px}
  .sub{color:var(--muted);font-size:13px;margin-bottom:28px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:22px;margin-bottom:18px}
  .row{display:flex;align-items:center;justify-content:space-between;gap:16px}
  .badge{font-size:12px;border-radius:999px;padding:3px 10px;border:1px solid var(--line);background:var(--accent)}
  .badge.on{background:var(--fg);color:var(--bg);border-color:var(--fg)}
  label{display:block;font-size:13px;color:var(--muted);margin:14px 0 6px}
  input{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:9px;
    background:var(--bg);color:var(--fg);font-size:14px;outline:none}
  input:focus{border-color:var(--fg)}
  button{margin-top:18px;width:100%;padding:11px;border-radius:9px;border:1px solid var(--fg);
    background:var(--fg);color:var(--bg);font-size:14px;cursor:pointer}
  button.ghost{background:transparent;color:var(--fg)}
  button:disabled{opacity:.45;cursor:not-allowed}
  .msg{margin-top:14px;font-size:13px;min-height:18px}
  .ok{color:oklch(0.55 0.16 150)}
  .err{color:oklch(0.58 0.19 25)}
  .hint{color:var(--muted);font-size:12px;margin-top:10px;line-height:1.55}
</style>
</head>
<body>
<main>
  <h1>安全设置</h1>
  <div class="sub">访问密码控制所有用户进入 LumiTV 时的验证。</div>

  <div class="card">
    <div class="row">
      <div>
        <div style="font-weight:600">访问密码</div>
        <div class="hint" id="stateText">加载中…</div>
      </div>
      <span class="badge" id="badge">…</span>
    </div>
    <button class="ghost" id="toggle" disabled>切换</button>
    <div class="msg" id="toggleMsg"></div>
  </div>

  <div class="card">
    <div style="font-weight:600" id="pwTitle">修改访问密码</div>
    <div class="hint">至少 6 位。修改后所有已登录用户需要重新登录。</div>
    <label for="cur">当前密码</label>
    <input id="cur" type="password" autocomplete="current-password" placeholder="未设置密码时留空">
    <label for="np">新密码</label>
    <input id="np" type="password" autocomplete="new-password" placeholder="至少 6 位">
    <label for="np2">确认新密码</label>
    <input id="np2" type="password" autocomplete="new-password">
    <button id="save">保存密码</button>
    <div class="msg" id="pwMsg"></div>
  </div>
</main>
<script>
const $ = (id) => document.getElementById(id);
let state = { enabled: false, hasPassword: false, passwordSet: false };

function paint() {
  const b = $('badge');
  b.textContent = state.enabled ? '已开启' : '已关闭';
  b.className = 'badge' + (state.enabled ? ' on' : '');
  $('stateText').textContent = state.enabled
    ? '进入站点需要输入密码。'
    : (state.passwordSet ? '已关闭：任何人可直接进入（密码已保留，可随时重新开启）。' : '未设置密码：任何人可直接进入。');
  $('toggle').textContent = state.enabled ? '关闭访问密码' : '开启访问密码';
  $('toggle').disabled = false;
  $('pwTitle').textContent = state.passwordSet ? '修改访问密码' : '设置访问密码';
}

function say(el, text, ok) {
  const n = $(el);
  n.textContent = text;
  n.className = 'msg ' + (ok ? 'ok' : 'err');
}

async function load() {
  try {
    const r = await fetch('/api/settings/security', { cache: 'no-store' });
    const j = await r.json();
    state = j.data || state;
  } catch (e) {}
  paint();
}

async function post(body) {
  const r = await fetch('/api/settings/security', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: r.status, body: await r.json() };
}

$('toggle').onclick = async () => {
  const target = !state.enabled;
  const body = { enabled: target };
  const cur = $('cur').value.trim();
  if (cur) body.currentPassword = cur;
  if (!target && !cur) {
    say('toggleMsg', '关闭前请先在上面填一次当前密码', false);
    return;
  }
  $('toggle').disabled = true;
  try {
    const { body: j } = await post(body);
    if (j.code === 200) {
      say('toggleMsg', j.message || '已更新', true);
      await load();
    } else {
      say('toggleMsg', j.message || '操作失败', false);
      $('toggle').disabled = false;
    }
  } catch (e) {
    say('toggleMsg', '请求失败', false);
    $('toggle').disabled = false;
  }
};

$('save').onclick = async () => {
  const cur = $('cur').value.trim();
  const np = $('np').value;
  const np2 = $('np2').value;
  if (np.length < 6) return say('pwMsg', '密码长度至少 6 位', false);
  if (np !== np2) return say('pwMsg', '两次输入的密码不一致', false);
  $('save').disabled = true;
  try {
    const body = { password: np };
    if (cur) body.currentPassword = cur;
    const { body: j } = await post(body);
    if (j.code === 200) {
      say('pwMsg', '密码已保存', true);
      $('cur').value = ''; $('np').value = ''; $('np2').value = '';
      await load();
    } else {
      say('pwMsg', j.message || '保存失败', false);
    }
  } catch (e) {
    say('pwMsg', '请求失败', false);
  } finally {
    $('save').disabled = false;
  }
};

load();
</script>
</body>
</html>`;

export function serveSecurityPage(req, res) {
  const body = Buffer.from(HTML, 'utf8');
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store'
  });
  res.end(body);
  log.debug('安全设置页已返回');
}
