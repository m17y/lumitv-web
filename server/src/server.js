import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

// 采集站/直播源多在只有 A 记录的主机上，IPv6 优先会先卡几秒再回落
dns.setDefaultResultOrder('ipv4first');
import { config, applySettings } from './config.js';
import { db } from './lib/db.js';
import { ensureAdminToken } from './lib/auth.js';
import { handleApi } from './routes/api.js';
import { handleProxy } from './routes/proxy.js';
import { serveSecurityPage } from './routes/security-page.js';
import { handleCompat } from './compat/index.js';
import { syncLegacyFromCompat } from './compat/lite-sync.js';
import { serveStatic } from './lib/static.js';
import { log } from './lib/log.js';

applySettings(db.settings);
ensureAdminToken();

/** COMPAT=0 可关闭原版兼容接口（退回自带轻前端） */
const COMPAT = process.env.COMPAT !== '0';

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  } catch {
    return sendJson(res, 400, { error: '非法请求地址' });
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': req.headers.origin || '*',
      'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'access-control-allow-headers': 'content-type,authorization',
      'access-control-allow-credentials': 'true'
    });
    res.end();
    return;
  }

  try {
    if (url.pathname === '/health' || url.pathname === '/api/health') {
      return sendJson(res, 200, { status: 'ok', time: new Date().toISOString() });
    }
    if (url.pathname === '/api/proxy') {
      await handleProxy(req, res, url);
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      // /lite 走自研接口，先把 compat 数据投影过去，两个界面共用一份源
      if (COMPAT) syncLegacyFromCompat();
      if (COMPAT && (await handleCompat(req, res, url))) return;
      const handled = await handleApi(req, res, url);
      if (!handled) sendJson(res, 404, { code: 404, message: '接口不存在', data: null, success: false });
      return;
    }
    // 自建的安全设置页（改密码 / 开关访问密码），不走 React 前端
    if (url.pathname === '/admin/security' || url.pathname === '/admin/security/') {
      return serveSecurityPage(req, res);
    }
    serveStatic(req, res, url.pathname);
  } catch (err) {
    log.error(`处理请求失败 ${req.method} ${url.pathname}:`, err?.stack || err?.message || err);
    if (!res.headersSent) sendJson(res, 500, { code: 500, message: '服务器内部错误', data: null, success: false });
    else res.end();
  }
});

server.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  log.debug('clientError:', err.message);
});

/** 数据目录不可写时及时告警：否则会出现「改完重启就丢」的诡异现象 */
function checkDataDirWritable() {
  const probe = path.join(config.dataDir, `.write-probe-${process.pid}`);
  try {
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch (err) {
    log.error(`数据目录不可写：${config.dataDir}（${err.code || err.message}）`);
    log.error('容器内以 uid 10001 运行，宿主机目录需要可写，例如：sudo chown -R 10001:10001 ./data');
    log.error('或者改用命名卷：docker run -v lumitv-data:/app/data ...');
    return false;
  }
}

server.listen(config.port, config.host, () => {
  const shownHost = config.host === '0.0.0.0' ? 'localhost' : config.host;
  log.info(`${config.siteName} 已启动 → http://${shownHost}:${config.port}`);
  log.info(`接口模式：${COMPAT ? '原版兼容（/api/*）' : '自带'}；数据目录 ${config.dataDir}`);

  // 首次启动写入默认影视站资源（只做一次，之后由用户自己管）
  if (COMPAT) {
    import('./compat/seed.js')
      .then(({ ensureDefaultSites, ensureInitialPassword }) => {
        // 把启动时打印的管理口令落成安全密码，避免「口令印出来却登录不了」
        if (ensureInitialPassword(config.adminToken)) {
          log.info('已将管理口令设为初始访问密码（可在 /admin/security 修改）');
        }
        const added = ensureDefaultSites();
        if (added > 0) log.info(`已添加 ${added} 个默认影视站资源`);
      })
      .catch((err) => log.error('默认资源播种失败:', err?.message || err));
  }
  checkDataDirWritable();
});

function shutdown(signal) {
  log.info(`收到 ${signal}，正在退出…`);
  db.flush();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => log.error('未处理的 Promise 拒绝:', reason));
process.on('uncaughtException', (err) => log.error('未捕获异常:', err));
