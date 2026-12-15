/** 原版响应信封：{code, message, data, success} */

export function ok(res, data = null, message = 'success') {
  return send(res, 200, { code: 200, message, data, success: true });
}

export function created(res, data = null, message = '创建成功') {
  return send(res, 200, { code: 200, message, data, success: true });
}

export function fail(res, code = 400, message = '参数错误') {
  return send(res, code, { code, message, data: null, success: false });
}

export function send(res, status, payload) {
  if (res.headersSent) return false;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
  return true;
}

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function bail(code, message) {
  throw new ApiError(code, message);
}

/** 原版每个 handler 都先 ShouldBindJSON，body 为空即报错；这里缓存原始文本以复用 */
async function rawBody(req) {
  if (req.__rawBody !== undefined) return req.__rawBody;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024) throw new ApiError(400, '请求体过大');
    chunks.push(chunk);
  }
  req.__rawBody = chunks.length ? Buffer.concat(chunks).toString('utf8').trim() : '';
  return req.__rawBody;
}

export async function readBody(req) {
  const text = await rawBody(req);
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, '参数格式错误');
  }
}

/**
 * 复刻 gin 的绑定行为：body 为空或不合法 JSON 时，用各模块自己的措辞报错。
 * template 里的 %s 会被换成 Go json 解码器的错误文本（空 body 即 EOF）。
 */
export async function assertJsonBody(req, template) {
  const text = await rawBody(req);
  const wrap = (detail) => (template.includes('%s') ? template.replace('%s', detail) : template);
  if (!text) throw new ApiError(400, wrap('EOF'));
  try {
    JSON.parse(text);
  } catch (err) {
    throw new ApiError(400, wrap(goJsonError(text, err)));
  }
}

/** 尽量贴近 encoding/json 的报错文本 */
function goJsonError(text, err) {
  const ch = text[0];
  if (ch === undefined) return 'EOF';
  if (ch === '<') return "invalid character '<' looking for beginning of value";
  if (!/[\{\["0-9tfn\-]/.test(ch)) return "invalid character '" + ch + "' looking for beginning of value";
  return err.message;
}

export function paginate(list, url, defaults = { page: 1, pageSize: 20 }) {
  const page = Math.max(1, Number(url.searchParams.get('page') || defaults.page) || defaults.page);
  const pageSize = Math.max(1, Number(url.searchParams.get('pageSize') || url.searchParams.get('size') || defaults.pageSize) || defaults.pageSize);
  const start = (page - 1) * pageSize;
  return {
    list: list.slice(start, start + pageSize),
    total: list.length,
    page,
    pageSize
  };
}
