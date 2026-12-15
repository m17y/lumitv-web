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

export async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024) throw new ApiError(400, '请求体过大');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, '参数格式错误');
  }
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
