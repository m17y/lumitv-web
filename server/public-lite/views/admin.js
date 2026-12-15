import { api, esc, toast } from '../lib/api.js';
import { empty, loading } from '../lib/ui.js';

export async function renderAdmin({ view, config, setTitle }) {
  setTitle('管理');
  if (!config.authed) {
    renderLogin(view, config);
    return;
  }
  await renderDashboard(view, config);
}

function renderLogin(view, config) {
  view.innerHTML = `
    <div class="panel" style="max-width:440px;margin:48px auto">
      <h2>管理登录</h2>
      <p class="hint">输入管理口令。首次启动时口令会打印在服务端控制台，也可以用环境变量 <code>ADMIN_TOKEN</code> 指定。</p>
      <form id="login-form">
        <div class="field">
          <label>管理口令</label>
          <input type="password" id="login-token" autocomplete="current-password" autofocus />
        </div>
        <button class="btn btn-primary" type="submit">登录</button>
      </form>
    </div>`;

  view.querySelector('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const token = view.querySelector('#login-token').value.trim();
    if (!token) return;
    try {
      await api('/api/login', { method: 'POST', body: { token } });
      config.authed = true;
      toast('登录成功', 'ok');
      await renderDashboard(view, config);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function statusPanel(config, sources, liveSources) {
  const features = [
    ['网盘搜索', config.features.pansou],
    ['TMDB 元数据', config.features.tmdb],
    ['弹幕 API', config.features.danmaku]
  ].map(([label, on]) => `<span class="pill ${on ? 'on' : 'off'}">${label} ${on ? '已配置' : '未配置'}</span>`).join(' ');
  return `
    <div class="panel">
      <h2>站点状态</h2>
      <p class="hint">${esc(config.siteName)} · 源 ${sources.length} 个（可搜索 ${sources.filter((s) => s.searchable && s.enabled).length} 个） · 直播源 ${liveSources.length} 个</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${features}
        <span style="flex:1"></span>
        <button class="btn btn-sm btn-ghost" id="logout">退出登录</button>
      </div>
    </div>`;
}

function sourcesPanel(sources) {
  const rows = sources.map((source) => `
    <tr>
      <td>
        <div style="font-weight:600">${esc(source.name)}</div>
        <div class="type-tag">${esc(source.type)}${source.type === 'cms' ? ` · ${(source.apis || []).length} 个接口` : ''}</div>
      </td>
      <td><span class="pill ${source.enabled ? 'on' : 'off'}">${source.enabled ? '启用' : '停用'}</span></td>
      <td><span class="pill ${source.searchable ? 'on' : 'off'}">${source.searchable ? '可搜索' : '仅首页'}</span></td>
      <td>
        <div class="actions">
          <button class="btn btn-sm" data-action="test" data-id="${source.id}">测试</button>
          <button class="btn btn-sm" data-action="edit" data-id="${source.id}">编辑</button>
          <button class="btn btn-sm btn-ghost" data-action="toggle" data-id="${source.id}">${source.enabled ? '停用' : '启用'}</button>
          <button class="btn btn-sm btn-danger" data-action="delete" data-id="${source.id}">删除</button>
        </div>
      </td>
    </tr>`).join('');

  return `
    <div class="panel">
      <h2>源管理</h2>
      <p class="hint">三种源：<code>cms</code> 苹果CMS 采集站（填接口地址即可）、<code>js</code> 服务端 JS 爬虫、<code>python</code> Python 爬虫。</p>
      ${sources.length ? `
        <table class="table">
          <thead><tr><th>名称 / 类型</th><th>状态</th><th>搜索</th><th>操作</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>` : empty('还没有源', '点击下面按钮添加第一个源。')}
      <div style="margin-top:14px">
        <button class="btn btn-primary btn-sm" id="btn-new-source">＋ 新增源</button>
      </div>
    </div>`;
}

function editorPanel() {
  return `
    <div class="panel" id="editor-panel" style="display:none">
      <h2 id="editor-title">新增源</h2>
      <p class="hint">JS 源需要导出 <code>search / detail</code>（可选 <code>home / resolve</code>），通过 <code>OmniBox</code> 对象请求网络，详见 README。</p>
      <form id="editor-form">
        <input type="hidden" id="editor-id" />
        <div class="form-row">
          <div class="field"><label>名称</label><input id="editor-name" placeholder="例如：某某采集站" /></div>
          <div class="field"><label>类型</label>
            <select id="editor-type">
              <option value="cms">采集站（苹果CMS）</option>
              <option value="js">JS 爬虫</option>
              <option value="python">Python 爬虫</option>
            </select>
          </div>
        </div>
        <div class="field" id="editor-apis-field">
          <label>采集接口（一行一个，可写「名称|接口地址」）</label>
          <textarea id="editor-apis" style="min-height:120px" placeholder="主站|https://example.com/api.php/provide/vod&#10;备站|https://backup.example.com/api.php/provide/vod"></textarea>
        </div>
        <div class="field" id="editor-code-field" style="display:none">
          <label>源代码</label>
          <textarea id="editor-code" spellcheck="false" placeholder="module.exports = { async search(keyword, page, ctx) { ... } }"></textarea>
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <button class="btn btn-primary" type="submit">保存</button>
          <button class="btn btn-ghost" type="button" id="editor-cancel">取消</button>
          <label style="margin-left:auto;font-size:12px;color:var(--muted)">
            <input type="checkbox" id="editor-enabled" checked /> 启用
          </label>
          <label style="font-size:12px;color:var(--muted)">
            <input type="checkbox" id="editor-searchable" checked /> 参与搜索
          </label>
        </div>
      </form>
    </div>`;
}

function githubPanel() {
  return `
    <div class="panel">
      <h2>GitHub 导入</h2>
      <p class="hint">贴一个现成的爬虫源仓库（如 <code>Silent1566/OmniBox-Spider</code>），列出其中的 <code>.js / .py</code> 文件后勾选导入。</p>
      <div class="form-row">
        <div class="field"><label>仓库</label><input id="gh-repo" placeholder="owner/repo 或 https://github.com/owner/repo" /></div>
        <div class="field"><label>分支</label><input id="gh-branch" value="main" /></div>
      </div>
      <button class="btn btn-sm" id="gh-load">加载文件列表</button>
      <div id="gh-files" style="margin-top:12px"></div>
    </div>`;
}

function tvboxPanel() {
  return `
    <div class="panel">
      <h2>TVBox 订阅导入</h2>
      <p class="hint">粘贴 TVBox 订阅 JSON 地址，自动把其中的采集站接口合并成一个 cms 源，并把直播地址导入直播源。</p>
      <form id="tvbox-form">
        <div class="field"><label>订阅地址</label><input id="tvbox-url" placeholder="https://example.com/tvbox.json" /></div>
        <button class="btn btn-primary btn-sm" type="submit">导入</button>
      </form>
    </div>`;
}

function livePanel(liveSources) {
  return `
    <div class="panel">
      <h2>直播源</h2>
      <p class="hint">支持 m3u/m3u8 播放列表或 TVBox 风格的直播 JSON。</p>
      ${liveSources.length ? `
        <table class="table">
          <thead><tr><th>名称</th><th>地址</th><th>操作</th></tr></thead>
          <tbody>
            ${liveSources.map((source) => `
              <tr>
                <td>${esc(source.name)}</td>
                <td style="color:var(--muted);max-width:420px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(source.url)}</td>
                <td><button class="btn btn-sm btn-danger" data-live-delete="${source.id}">删除</button></td>
              </tr>`).join('')}
          </tbody>
        </table>` : empty('还没有直播源', '添加一个 m3u 地址，或在上面用 TVBox 订阅导入。')}
      <form id="live-form" style="margin-top:14px">
        <div class="form-row">
          <div class="field"><label>名称</label><input id="live-name" placeholder="例如：我的直播源" /></div>
          <div class="field"><label>m3u 地址</label><input id="live-url" placeholder="https://example.com/live.m3u" /></div>
        </div>
        <button class="btn btn-primary btn-sm" type="submit">添加直播源</button>
      </form>
    </div>`;
}

async function renderDashboard(view, config) {
  view.innerHTML = loading('加载管理数据…');
  let sources = [];
  let liveSources = [];
  try {
    [{ sources }, { sources: liveSources }] = await Promise.all([
      api('/api/sources'),
      api('/api/live/sources')
    ]);
  } catch (err) {
    if (err.status === 401) {
      config.authed = false;
      renderLogin(view, config);
      return;
    }
    view.innerHTML = empty('加载失败', esc(err.message));
    return;
  }

  view.innerHTML = [
    statusPanel(config, sources, liveSources),
    sourcesPanel(sources),
    editorPanel(),
    githubPanel(),
    tvboxPanel(),
    livePanel(liveSources)
  ].join('');

  const editorPanelNode = view.querySelector('#editor-panel');
  const typeSelect = view.querySelector('#editor-type');
  const apisField = view.querySelector('#editor-apis-field');
  const codeField = view.querySelector('#editor-code-field');

  const syncTypeFields = () => {
    const isCms = typeSelect.value === 'cms';
    apisField.style.display = isCms ? '' : 'none';
    codeField.style.display = isCms ? 'none' : '';
  };
  typeSelect.addEventListener('change', syncTypeFields);

  const openEditor = (source) => {
    editorPanelNode.style.display = '';
    view.querySelector('#editor-title').textContent = source ? `编辑源：${source.name}` : '新增源';
    view.querySelector('#editor-id').value = source?.id || '';
    view.querySelector('#editor-name').value = source?.name || '';
    typeSelect.value = source?.type || 'cms';
    view.querySelector('#editor-apis').value = (source?.apis || []).map((entry) => entry.name ? `${entry.name}|${entry.api}` : entry.api).join('\n');
    view.querySelector('#editor-code').value = source?.code || '';
    view.querySelector('#editor-enabled').checked = source ? source.enabled !== false : true;
    view.querySelector('#editor-searchable').checked = source ? source.searchable !== false : true;
    syncTypeFields();
    editorPanelNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const refresh = () => renderDashboard(view, config);

  view.querySelector('#btn-new-source').addEventListener('click', () => openEditor(null));
  view.querySelector('#editor-cancel').addEventListener('click', () => {
    editorPanelNode.style.display = 'none';
  });
  view.querySelector('#logout').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    config.authed = false;
    toast('已退出登录');
    renderLogin(view, config);
  });

  view.querySelector('#editor-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const id = view.querySelector('#editor-id').value;
    const type = typeSelect.value;
    const apis = view.querySelector('#editor-apis').value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [maybeName, maybeApi] = line.includes('|') ? line.split('|') : ['', line];
        return maybeApi ? { name: maybeName.trim(), api: maybeApi.trim() } : null;
      })
      .filter(Boolean);

    const payload = {
      name: view.querySelector('#editor-name').value.trim(),
      type,
      code: view.querySelector('#editor-code').value,
      apis,
      enabled: view.querySelector('#editor-enabled').checked,
      searchable: view.querySelector('#editor-searchable').checked
    };

    try {
      if (id) await api(`/api/sources/${id}`, { method: 'PATCH', body: payload });
      else await api('/api/sources', { method: 'POST', body: payload });
      toast('已保存', 'ok');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  view.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('click', async () => {
      const id = button.dataset.id;
      const source = sources.find((item) => item.id === id);
      if (!source) return;
      const action = button.dataset.action;

      if (action === 'edit') {
        openEditor(source);
        return;
      }
      if (action === 'delete') {
        if (!confirm(`确定删除源「${source.name}」？`)) return;
        try {
          await api(`/api/sources/${id}`, { method: 'DELETE' });
          toast('已删除', 'ok');
          await refresh();
        } catch (err) {
          toast(err.message, 'error');
        }
        return;
      }
      if (action === 'toggle') {
        try {
          await api(`/api/sources/${id}`, { method: 'PATCH', body: { enabled: !source.enabled } });
          await refresh();
        } catch (err) {
          toast(err.message, 'error');
        }
        return;
      }
      if (action === 'test') {
        const keyword = prompt('用哪个关键词测试？', '庆余年');
        if (!keyword) return;
        button.textContent = '测试中…';
        try {
          const result = await api(`/api/sources/${id}/test`, { method: 'POST', body: { keyword } });
          if (result.ok) toast(`连通正常：${result.count} 条，${result.ms}ms`, 'ok');
          else toast(`测试失败：${result.error || '没有结果'}`, 'error');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          button.textContent = '测试';
        }
      }
    });
  });

  view.querySelector('#gh-load').addEventListener('click', async () => {
    const repo = view.querySelector('#gh-repo').value.trim();
    const branch = view.querySelector('#gh-branch').value.trim() || 'main';
    const host = view.querySelector('#gh-files');
    if (!repo) {
      toast('请填写仓库', 'error');
      return;
    }
    host.innerHTML = loading('正在读取仓库文件树…');
    try {
      const data = await api('/api/sources/import/list', { method: 'POST', body: { repo, branch } });
      host.innerHTML = `
        <p class="hint">${esc(data.owner)}/${esc(data.repo)} · ${data.files.length} 个源文件</p>
        <div class="checklist">
          ${data.files.map((file) => `<label><input type="checkbox" value="${esc(file)}" /> ${esc(file)}</label>`).join('')}
        </div>
        <div style="margin-top:10px"><button class="btn btn-primary btn-sm" id="gh-import">导入所选</button></div>`;
      host.querySelector('#gh-import').addEventListener('click', async () => {
        const files = [...host.querySelectorAll('input[type=checkbox]:checked')].map((node) => node.value);
        if (!files.length) {
          toast('请先勾选文件', 'error');
          return;
        }
        try {
          const result = await api('/api/sources/import/apply', { method: 'POST', body: { repo, branch, files } });
          toast(`导入 ${result.imported.length} 个，跳过 ${result.skipped.length} 个`, 'ok');
          await refresh();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    } catch (err) {
      host.innerHTML = empty('读取失败', esc(err.message));
    }
  });

  view.querySelector('#tvbox-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const url = view.querySelector('#tvbox-url').value.trim();
    if (!url) return;
    try {
      const result = await api('/api/tvbox/import', { method: 'POST', body: { url } });
      toast(`导入完成：接口 ${result.counts.apis} 个 / 直播 ${result.created.liveSources.length} 个`, 'ok');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  view.querySelectorAll('[data-live-delete]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        await api(`/api/live/sources/${button.dataset.liveDelete}`, { method: 'DELETE' });
        toast('已删除', 'ok');
        await refresh();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  view.querySelector('#live-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = view.querySelector('#live-name').value.trim();
    const url = view.querySelector('#live-url').value.trim();
    if (!name || !url) {
      toast('请填写名称与地址', 'error');
      return;
    }
    try {
      await api('/api/live/sources', { method: 'POST', body: { name, url } });
      toast('已添加', 'ok');
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
