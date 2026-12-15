import { api, esc, toast } from '../lib/api.js';
import { empty, loading } from '../lib/ui.js';

function copy(text) {
  navigator.clipboard?.writeText(text).then(
    () => toast('已复制链接', 'ok'),
    () => toast('复制失败，请手动选择', 'error')
  );
}

export async function renderPan({ view, config, setTitle }) {
  setTitle('网盘');
  const enabled = config.features?.pansou;

  view.innerHTML = `
    <form class="pan-form" id="pan-form">
      <input id="pan-input" placeholder="搜索网盘资源（夸克 / 阿里 / 百度 / 115 …）" autocomplete="off" ${enabled ? '' : 'disabled'} />
      <button class="btn btn-primary" type="submit" ${enabled ? '' : 'disabled'}>搜索</button>
    </form>
    <div id="pan-results">
      ${enabled ? '' : empty('未配置网盘搜索', '在启动参数里设置 <code>PANSOU_URL</code>（例如 <code>http://pansou:8888</code>），重启后即可在这里搜索网盘资源。')}
    </div>`;

  if (!enabled) return;

  const form = view.querySelector('#pan-form');
  const input = view.querySelector('#pan-input');
  const results = view.querySelector('#pan-results');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const keyword = input.value.trim();
    if (!keyword) return;
    results.innerHTML = loading(`正在搜索「${esc(keyword)}」…`);
    try {
      const data = await api(`/api/pansou?q=${encodeURIComponent(keyword)}`);
      if (!data.groups.length) {
        results.innerHTML = empty('没有找到网盘资源', '换个关键词试试，例如片名 + 年份、或者英文名。');
        return;
      }
      results.innerHTML = data.groups.map((group) => `
        <section class="pan-group">
          <h3>${esc(group.typeLabel || group.type)} <span style="color:var(--muted);font-size:12px">${group.items.length} 条</span></h3>
          ${group.items.map((item) => `
            <div class="pan-item">
              <span class="note" title="${esc(item.note)}">${esc(item.note || item.url)}</span>
              ${item.password ? `<span class="pwd">提取码 ${esc(item.password)}</span>` : ''}
              ${item.datetime ? `<span class="meta">${esc(String(item.datetime).slice(0, 10))}</span>` : ''}
              <a class="btn btn-sm" href="${esc(item.url)}" target="_blank" rel="noopener">打开</a>
              <button class="btn btn-sm btn-ghost" data-copy="${esc(item.password ? item.url + ' 提取码:' + item.password : item.url)}">复制</button>
            </div>`).join('')}
        </section>`).join('');
      results.querySelectorAll('[data-copy]').forEach((button) => {
        button.addEventListener('click', () => copy(button.dataset.copy));
      });
    } catch (err) {
      results.innerHTML = empty('搜索失败', esc(err.message));
    }
  });

  input.focus();
}
