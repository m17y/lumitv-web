# LumiTV Web

LumiTV（流萤）Web 端：影视聚合 + 管理后台，LumiTV Ink 单色主题（白/黑，跟随系统）。

仓库：https://github.com/m17y/lumitv-web

**服务端是自家完整复刻**（`server/`，Node 20+，源码全开，MIT），
不用闭源的 `lampon/omnibox` 镜像；镜像本身由 GitHub Actions 构建发布到 GHCR。

## 当前状态

| 项 | 值 |
|---|---|
| 服务端 | `server/` — OmniBox 完整复刻（路由 / 源引擎 / 代理 / 直播 / 网盘 / 弹幕） |
| 前端 | `server/public/` — 纯 ESM + hash 路由，无构建步骤 |
| 主题 | LumiTV Ink：light 白底黑字 / dark 黑底白字，`prefers-color-scheme` 跟随系统 |
| 镜像 | `ghcr.io/m17y/lumitv-web:latest`（amd64 + arm64），Actions 构建 |
| 数据 | `./data/db.json` + `sources/` |
| `static/` | **存档**：闭源官方镜像的 React 产物，与本服务端 API 不兼容，不参与部署 |

## 部署

```bash
cp .env.example .env                              # 填 ADMIN_TOKEN，按需改端口
mkdir -p data && sudo chown -R 10001:10001 data   # Linux 必做（容器内 uid 10001）；macOS 可跳过
docker compose pull && docker compose up -d
docker compose logs -f lumitv
```

打开 `http://<宿主机IP>:7023`；管理后台 `/#/admin`，用 `ADMIN_TOKEN` 登录
（留空则首次启动自动生成并打印在日志里）。

播种默认资源（幂等）：

```bash
python3 scripts/seed-omnibox.py http://127.0.0.1:7023 '<ADMIN_TOKEN>'
```

| 分类 | 数量 | 内容 |
|---|---|---|
| 影视采集源 | 1 个源 / 9 个接口 | 无尽 / 闪电 / 金鹰 / 光速 / 红牛 / 豪华 / 魔都 / 天涯 / 360 |
| 直播源 | 4 | IPTV-org 中国 / YueChan / Fanmingming IPv6 / IPTV-org 全球 |

复刻没有「平台直播间」（B站/虎牙房间号）概念，原脚本里那 3 条不适用。

### 镜像从哪来

`.github/workflows/docker-publish.yml` 在推 `main` / 打 `v*` tag 时构建多架构镜像并推到
`ghcr.io/m17y/lumitv-web`：`latest`、分支名、`sha-xxxxxxx`、语义化版本标签各一份。
当前已发布 **linux/amd64 + linux/arm64**，包是 public，可以直接 `docker pull`，不用登录。

以后若把包改成私有，拉取前先登录：

```bash
echo $GITHUB_PAT | docker login ghcr.io -u <你的GitHub用户名> --password-stdin
```

### 不用镜像，本地构建

```bash
# 注释掉 compose 里的 image:，启用 build:（context: ./server）
docker compose up -d --build
# 或者直接：
docker build -t lumitv/server:local server
```

### 不用 Docker

```bash
cd server
SITE_NAME=LumiTV ADMIN_TOKEN=你的口令 PORT=7023 node src/server.js
```

## 编排要点

| 项 | 值 | 说明 |
|---|---|---|
| 镜像 | `${LUMITV_IMAGE:-ghcr.io/m17y/lumitv-web:latest}` | 可指向任意 tag / 私有仓库 |
| 端口 | 容器 `7023`，宿主 `${LUMITV_PORT}` | 只改宿主侧 |
| `./data` → `/app/data` | `db.json` + 爬虫源 | 重启、换镜像都不丢 |
| 健康检查 | 镜像内置 `GET /api/health` | Dockerfile 里，compose 不重复声明 |
| 前端 | 镜像内 `/app/public` | 改前端可不重建镜像，挂 `./overlay/public` |

## 常见坑

- **Linux 权限**：容器以 uid 10001 运行，bind mount 的 `./data` 属 root 会写不进去，
  先 `sudo chown -R 10001:10001 data`；或换命名卷（compose 里有注释）。
- **拉不到镜像**：GHCR 包默认私有，`docker login ghcr.io` 或把包设为 public。
- **arm64**：镜像本身多架构，Apple Silicon 原生跑，不需要 `platform: linux/amd64`。
- **升级**：`docker compose pull && docker compose up -d`。
- **换 `SITE_NAME`**：改 `.env` 后 `docker compose up -d`。
- **别挂 `static/`**：那份 React 前端调 `/api/site`、`/api/iptv`、`/api/live-room` 等 50+ 接口，
  本服务端一个都没有，挂上去整站白屏。

## 主题（LumiTV Ink）

`server/public/app.css` 全部走 `:root` 变量：

| | light | dark |
|---|---|---|
| 背景 | `#fff` | `#000` |
| 前景 | `#000` | `#fff` |
| 强调 | 前景色本身 | 前景色本身 |
| 圆角 | `8px`（0.5rem） | `8px` |
| 字体 | Geist → 系统栈 | 同左 |

只有危险操作保留红（`--danger`）、告警保留琥珀（`--warn`）。
想强制某一种：给 `<html>` 加 `data-theme` 或改 `@media (prefers-color-scheme: light)` 那段即可。

## `static/`（存档，未参与部署）

上游 `lampon/omnibox:v1.4.4` 的前端产物，做过品牌与主题改造，留档以便对照/回迁：

1. **品牌替换**：`OmniBox` / `omnibox` → `LumiTV` / `lumitv`（标题、meta、header、PWA manifest、
   爬虫 spider key、localStorage key、更新检查地址）
2. **默认主题**：`ocean-breeze` → `LumiTV Ink` 单色主题（oklch 白/黑 + Geist + 0.5rem 圆角）
3. **Logo**：LumiTV P3 标识（光迹三角形）
4. **调色板并入单色**：硬编码 blue / green / emerald 映射到中性灰阶
5. **缓存指纹**：核心资源改名 `index-lumitv2.*`
6. **图标**：favicon.ico、PWA 192/512、`apple-touch-icon`

## 目录

```
server/                服务端 + 前端（镜像构建真源）
  src/ routes/ sources/ providers/ lib/
  public/  app.css(LumiTV Ink) / app.js / views/
  Dockerfile
.github/workflows/     docker-publish.yml（构建推 GHCR）
static/                存档：闭源官方镜像的前端产物
data/                  运行时数据（对应容器 /app/data）
docker-compose.yml     拉 GHCR 镜像运行（可切本地构建）
.env.example           镜像 / 端口 / 口令 / 可选能力
scripts/
  seed-omnibox.py      播种默认资源（幂等）
  seed-defaults.py     闭源官方镜像的旧播种脚本（留档）
  patch-branding.py    static/ 品牌替换
  apply-theme.py       static/ 主题注入
```

## 合规声明

- `server/` 为作者重写实现，MIT，不含上游任何代码或镜像层。
- `static/` 中原始代码版权归上游作者所有，此处仅保存改造后的产物。
- 影视资源接口由使用者自行配置，本仓库不附带任何片源。
