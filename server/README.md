# server/ — LumiTV Web 服务端

OmniBox 完整复刻的实现（Node 20+，源码全开，MIT），加上 LumiTV Ink 单色主题前端。
**这是镜像构建的唯一真源**：`docker-compose.yml` 与 GitHub Actions 都从这里构建。

```
src/        HTTP 入口、路由、源引擎、代理（server.js / routes / sources / providers / lib）
public/     前端（纯 ESM + hash 路由，无构建步骤）；vendor/hls.min.js 已提交，构建不联网
spiders/    示例爬虫源（JS / Python 两种）
scripts/    py_runner.py（Python 源执行器）、vendor.mjs（升级 hls.js 用）
Dockerfile  运行镜像：node:20-bookworm-slim + python3 + ffmpeg，uid 10001
```

## 本地跑

```bash
SITE_NAME=LumiTV ADMIN_TOKEN=你的口令 PORT=7023 node src/server.js
```

## 镜像

```bash
docker build -t lumitv/server:local server
```

推 `main` 时 `.github/workflows/docker-publish.yml` 会构建并推送 `ghcr.io/m17y/lumitv-web`
（linux/amd64 + linux/arm64）。

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` / `HOST` | `7023` / `0.0.0.0` | 监听地址 |
| `SITE_NAME` | `LumiTV`（compose 给） | 站点名，前端标题/品牌读它 |
| `ADMIN_TOKEN` | 自动生成并打印 | 管理口令 |
| `DATA_DIR` | `/app/data` | 数据目录（`db.json` + `sources/`） |
| `TMDB_API_KEY` / `TMDB_LANG` | 空 / `zh-CN` | TMDB 元数据 |
| `PANSOU_URL` | 空 | 网盘搜索后端 |
| `DANMAKU_API_URL` | 空 | 弹幕服务 |
| `FETCH_TIMEOUT` | `12000` | 上游请求超时（ms） |

## 边界

- 本目录代码是重写实现，不含上游闭源镜像的任何代码或层。
- 仓库根 `static/` 是另一条历史路径（闭源官方镜像的 React 前端），与本服务端 API 不兼容，不参与部署。
- 更早的原型副本在仓库外 `../omnibox`（含 e2e 测试与上游对照文档）。要改服务端请改这里，两边别各自演进。
