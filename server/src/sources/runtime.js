import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { config, ROOT_DIR } from '../config.js';
import { getJSON, getText, request } from '../lib/http.js';
import { parseHtml, stripTags, decodeEntities } from '../lib/mini-html.js';
import { TtlCache } from '../lib/cache.js';
import { parsePlayUrls, cmsSearch, cmsDetail, cmsHome } from '../providers/cms.js';
import { createLogger } from '../lib/log.js';

const execFileAsync = promisify(execFile);
const sourceLog = createLogger('source');
const sandboxCache = new TtlCache({ ttl: 5 * 60 * 1000, max: 1000 });
const PY_RUNNER = path.join(ROOT_DIR, 'scripts', 'py_runner.py');

function withTimeout(promise, ms, label) {
  let timer;
  const guard = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} 超时（${ms}ms）`)), ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

function pyFile(id) {
  return path.join(config.dataDir, 'sources', `${id}.py`);
}

export function writePythonSource(source) {
  const dir = path.join(config.dataDir, 'sources');
  fs.mkdirSync(dir, { recursive: true });
  const file = pyFile(source.id);
  fs.writeFileSync(file, String(source.code || ''), 'utf8');
  return file;
}

function buildSandbox(source, collectedLogs) {
  const api = {
    fetch: async (url, options = {}) => {
      const res = await request(url, {
        method: options.method || 'GET',
        headers: options.headers || {},
        body: options.body,
        timeout: options.timeout || config.fetchTimeout
      });
      const text = await res.text();
      return {
        status: res.status,
        ok: res.ok,
        headers: Object.fromEntries(res.headers.entries()),
        text,
        json: () => JSON.parse(text)
      };
    },
    get: async (url, options = {}) => getText(url, options),
    json: async (url, options = {}) => getJSON(url, options),
    html: (text) => parseHtml(text),
    stripTags,
    decodeEntities,
    log: (...args) => collectedLogs.push(args.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(' ')),
    config: source.config && typeof source.config === 'object' ? source.config : {},
    source: { id: source.id, name: source.name },
    cache: {
      get: (key) => sandboxCache.get(`${source.id}:${key}`),
      set: (key, value) => sandboxCache.set(`${source.id}:${key}`, value)
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(Number(ms) || 0, 3000)))
  };

  const sandbox = {
    module: { exports: {} },
    exports: {},
    OmniBox: api,
    defineSource: (definition) => definition,
    console: {
      log: (...a) => api.log(...a),
      info: (...a) => api.log(...a),
      warn: (...a) => api.log('[warn]', ...a),
      error: (...a) => api.log('[error]', ...a)
    },
    URL,
    URLSearchParams,
    Buffer,
    TextDecoder,
    setTimeout,
    clearTimeout,
    JSON,
    Math,
    Date
  };
  sandbox.exports = sandbox.module.exports;
  return sandbox;
}

async function runJs(source, method, args, timeoutMs) {
  const collectedLogs = [];
  const sandbox = buildSandbox(source, collectedLogs);
  vm.createContext(sandbox);
  try {
    new vm.Script(String(source.code || ''), { filename: `source-${source.id}.js` }).runInContext(sandbox, { timeout: 5000 });
  } catch (err) {
    throw new Error(`源加载失败：${err.message}`);
  }
  const exported = sandbox.module.exports;
  const definition = (exported && (exported.default || exported)) || sandbox.__source;
  const fn = definition && definition[method];
  if (typeof fn !== 'function') throw new Error(`源缺少 ${method}() 方法`);
  try {
    const result = await withTimeout(Promise.resolve().then(() => fn.apply(definition, args)), timeoutMs, `${source.name}.${method}`);
    return { result, logs: collectedLogs };
  } catch (err) {
    if (collectedLogs.length) sourceLog.debug(`[${source.name}] 日志：`, collectedLogs.join(' | '));
    throw err;
  }
}

async function runPython(source, method, args, timeoutMs) {
  const file = pyFile(source.id);
  if (!fs.existsSync(file)) writePythonSource(source);
  const { stdout } = await execFileAsync(
    'python3',
    [PY_RUNNER, file, method, JSON.stringify(args)],
    { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }
  );
  const raw = String(stdout || '').trim();
  if (!raw) throw new Error('Python 源没有输出');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Python 源输出不是 JSON：${raw.slice(0, 200)}`);
  }
  if (parsed && parsed.error) throw new Error(String(parsed.error).split('\n').slice(-3).join(' '));
  return { result: parsed, logs: [] };
}

export function normalizeItem(source, raw = {}) {
  const str = (value) => (value === undefined || value === null ? '' : String(value).trim());
  return {
    source: source.id,
    sourceName: source.name,
    id: str(raw.id ?? raw.vod_id ?? raw.vid ?? raw.url),
    title: str(raw.title ?? raw.name ?? raw.vod_name),
    poster: str(raw.poster ?? raw.pic ?? raw.vod_pic ?? raw.cover),
    year: str(raw.year ?? raw.vod_year),
    area: str(raw.area ?? raw.vod_area),
    type: str(raw.type ?? raw.type_name ?? raw.vod_class),
    remarks: str(raw.remarks ?? raw.note ?? raw.remark ?? raw.vod_remarks)
  };
}

export function normalizeDetail(source, raw = {}) {
  const item = normalizeItem(source, raw);
  let routes = [];
  if (Array.isArray(raw.routes) && raw.routes.length) {
    routes = raw.routes.map((route, index) => ({
      name: String(route.name || `线路${index + 1}`),
      episodes: (route.episodes || []).map((ep, epIndex) => ({
        name: String(ep.name || `第${epIndex + 1}集`),
        url: String(ep.url || '')
      })).filter((ep) => ep.url)
    })).filter((route) => route.episodes.length);
  } else if (Array.isArray(raw.episodes) && raw.episodes.length) {
    routes = [{
      name: '默认线路',
      episodes: raw.episodes.map((ep, index) => ({
        name: String(ep.name || `第${index + 1}集`),
        url: String(ep.url || '')
      })).filter((ep) => ep.url)
    }];
  } else if (raw.playFrom || raw.playUrl) {
    routes = parsePlayUrls(raw.playFrom || raw.vod_play_from, raw.playUrl || raw.vod_play_url);
  }
  return {
    ...item,
    actor: String(raw.actor || raw.vod_actor || ''),
    director: String(raw.director || raw.vod_director || ''),
    desc: String(raw.desc || raw.content || raw.vod_content || '').replace(/<[^>]*>/g, '').trim(),
    remarks: String(raw.remarks || raw.vod_remarks || item.remarks || ''),
    routes
  };
}

/** 调用任意类型的源：js / python / cms */
export async function invoke(source, method, args = [], { timeoutMs = config.searchTimeout } = {}) {
  if (!source) throw new Error('源不存在');
  if (source.type === 'cms') {
    const apis = Array.isArray(source.config?.apis) ? source.config.apis : [];
    if (!apis.length) throw new Error('该采集站源未配置接口地址');
    if (method === 'search') return cmsSearch(apis, args[0] || '', args[1] || 1);
    if (method === 'detail') return cmsDetail(apis, args[0]);
    if (method === 'home') return cmsHome(apis, 24);
    throw new Error(`采集站源不支持 ${method}`);
  }
  if (source.type === 'python') return (await runPython(source, method, args, timeoutMs)).result;
  if (source.type === 'js') return (await runJs(source, method, args, timeoutMs)).result;
  throw new Error(`未知源类型：${source.type}`);
}
