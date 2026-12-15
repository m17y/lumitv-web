/**
 * 极简 HTML 选择器（够用的 80% 场景，不追求完整 CSS 支持）。
 * 支持：tag、.class、#id、[attr]、[attr=value]，以及空格分隔的后代选择（只取最后一段的匹配）。
 */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(input) {
  return String(input || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (all, code) => {
    if (code[0] === '#') {
      const num = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(num) ? String.fromCodePoint(num) : all;
    }
    return ENTITIES[code.toLowerCase()] ?? all;
  });
}

export function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

function parseAttrs(raw) {
  const attrs = {};
  const re = /([\w:-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(raw || ''))) {
    const name = m[1].toLowerCase();
    const value = m[3] ?? m[4] ?? m[5] ?? '';
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

function parseSimple(selector) {
  const out = { tag: null, classes: [], id: null, attrs: [] };
  const re = /([.#]?[\w-]+|\[[^\]]+\])/g;
  let m;
  while ((m = re.exec(selector))) {
    const token = m[1];
    if (token.startsWith('.')) out.classes.push(token.slice(1));
    else if (token.startsWith('#')) out.id = token.slice(1);
    else if (token.startsWith('[')) {
      const body = token.slice(1, -1);
      const eq = body.indexOf('=');
      if (eq > 0) out.attrs.push([body.slice(0, eq).trim().toLowerCase(), body.slice(eq + 1).replace(/^["']|["']$/g, '')]);
      else out.attrs.push([body.trim().toLowerCase(), null]);
    } else out.tag = token.toLowerCase();
  }
  return out;
}

function matchesSimple(tagName, attrs, simple) {
  if (simple.tag && simple.tag !== tagName) return false;
  if (simple.id && attrs.id !== simple.id) return false;
  if (simple.classes.length) {
    const list = String(attrs.class || '').split(/\s+/);
    if (!simple.classes.every((c) => list.includes(c))) return false;
  }
  for (const [name, value] of simple.attrs) {
    if (!(name in attrs)) return false;
    if (value !== null && attrs[name] !== value) return false;
  }
  return true;
}

const TAG_RE = /<([a-zA-Z][\w:-]*)((?:\s+[^<>]*?)?)\s*\/?>([\s\S]*?)<\/\1\s*>/g;

function* walk(html) {
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(html))) {
    yield { tag: m[1].toLowerCase(), attrs: parseAttrs(m[2]), inner: m[3], raw: m[0] };
  }
}

export function parseHtml(html) {
  const source = String(html || '');
  const select = (selector) => {
    const parts = selector.trim().split(/\s+/);
    const last = parseSimple(parts[parts.length - 1]);
    const out = [];
    for (const node of walk(source)) {
      if (matchesSimple(node.tag, node.attrs, last)) {
        out.push({ tag: node.tag, attrs: node.attrs, html: node.raw, inner: node.inner, text: stripTags(node.inner) });
      }
    }
    return out;
  };
  return {
    raw: source,
    all: select,
    first: (selector) => select(selector)[0] || null,
    text: (selector) => select(selector)[0]?.text ?? '',
    attr: (selector, name) => select(selector)[0]?.attrs?.[String(name).toLowerCase()] ?? '',
    links: (selector = 'a') => select(selector).map((n) => n.attrs.href).filter(Boolean)
  };
}
