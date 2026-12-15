# LumiTV Web

LumiTV（流萤）Web 端：影视聚合 + 管理后台。

仓库：https://github.com/m17y/lumitv-web

**服务端是自家完整复刻**（`server/`，Node 20+，源码全开，MIT），不使用闭源的
`lampon/omnibox` 镜像；镜像由 GitHub Actions 构建并发布到 GHCR。

## 两种前端，一个服务端

| 前端 | 路径 | 说明 |
|---|---|---|
| 原版 UI（默认） | `/` | OmniBox / LumiTV React 构建产物，直接跑在复刻服务端上，界面、路由、交互与原版一致 |
| LumiTV Ink | `/lite` | 自研单色主题（白底黑字 / 黑底白字，跟随系统），无构建步骤的 ESM 版本 |

两个前端共用同一套 `/api/*`。服务端默认走 **原版兼容层**（`server/src/compat/`），
按 v1.4.4 实测契约实现 160 条路由；`COMPAT=0` 可退回自研接口。

## 当前状态

| 项 | 值 |
|---|---|
| 服务端 | `server/` — OmniBox v1.4.4 复刻（路由 / 采集站引擎 / 代理 / 直播 / 网盘 / 弹幕） |
| 原版 UI | `server/public/` — React 构建产物，零改动直接可用 |
| 单色 UI | `server/public-lite/` — 纯 ESM + hash 路由 |
| 接口契约 | `server/src/compat/` — 信封、JWT、分页、错误文案按原版对齐 |
| 镜像 | `ghcr.io/m17y/lumitv-web:latest`（amd64 + arm64），Actions 构建 |
| 数据 | `./data/compat.json`（原版 JSON 化的 9 张表） |

## 方式 A：Docker 部署

镜像由 GitHub Actions 构建推送（`.github/workflows/docker-publish.yml`），
`ghcr.io/m17y/lumitv-web:latest` 是 amd64 + arm64 的多架构 manifest，不需要自己 build。

### 三步启动

```bash
cp .env.example .env          # 按需改端口 / 站点名 / 管理口令
docker compose pull
docker compose up -d
```

打开 `http://<宿主机IP>:7023`（原版界面）或 `http://<宿主机IP>:7023/lite`（单色界面）。

首次进入是「安全访问验证」。库里还没有口令时，先设一个：

```bash
curl -X POST http://127.0.0.1:7023/api/settings/security \
  -H 'content-type: application/json' -d '{"password":"你的口令"}'
```

口令至少 6 位；重设口令会让已签发的 token 全部失效，这是原版行为。
设完之后也可以在浏览器里改：`http://<宿主机IP>:7023/admin/security`。

### 镜像标签

| Tag | 何时产生 | 说明 |
|---|---|---|
| `latest` | `main` 每次推送 | 跟随最新代码 |
| `main` | 同上 | 与 latest 同 digest |
| `sha-<短SHA>` | 每次构建 | **不可变**，固定某次提交 |
| `1.4.4` / `1.4` | 推 `v*` tag | 语义化版本 |

长期运行建议钉死版本，免得 `latest` 更新后重启就换了代码：

```bash
# .env
LUMITV_IMAGE=ghcr.io/m17y/lumitv-web:sha-9532d90
```

镜像标签里带 `org.opencontainers.image.revision`，可以直接核对对应哪次提交：

```bash
docker inspect ghcr.io/m17y/lumitv-web:latest \
  --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'
```

### 数据卷：`name:` 这行不能省

```yaml
volumes:
  lumitv-data:
    name: lumitv-data
```

省掉 `name:`，compose 会按项目名生成 `lumitv-web_lumitv-data`，
和 `docker run -v lumitv-data:/app/data` 用的不是同一个卷。
表现是「数据不见了」，实际只是挂到了新卷上。

### 权限：默认命名卷，不用 chown

容器内以 uid 10001 非 root 运行。命名卷由 Docker 管属主，开箱即用。

想直接在宿主机上读写数据文件，改成目录挂载，并先授权：

```bash
mkdir -p data && sudo chown -R 10001:10001 data
# 再把 compose 里 lumitv-data:/app/data 换成 ./data:/app/data
```

目录不可写时，服务端会在启动日志里直接报错，不会静默丢数据。

### 端口：别绑 127.0.0.1

```yaml
ports:
  - "${LUMITV_PORT:-7023}:7023"
```

写成 `127.0.0.1:7023:7023` 只有本机能访问，局域网里的电视 / 手机连不上。

### 常用命令

| 操作 | 命令 |
|---|---|
| 看日志 | `docker compose logs -f lumitv` |
| 重启 | `docker compose restart` |
| 升级到新镜像 | `docker compose pull && docker compose up -d` |
| 停止（保留数据） | `docker compose down` |
| 停止并删数据 | `docker compose down -v` |
| 健康检查 | `curl http://127.0.0.1:7023/health` |

镜像内置了 `HEALTHCHECK`（`GET /health`），`docker ps` 里会显示 healthy，
compose 不需要重复声明。

### 备份与恢复

容器以 uid 10001 运行，卷根目录属主是 root，所以备份要加 `--user root`：

```bash
# 备份到当前目录的 lumitv-data.tgz
docker run --rm --user root --entrypoint tar \
  -v lumitv-data:/d -v "$PWD":/b \
  ghcr.io/m17y/lumitv-web:latest czf /b/lumitv-data.tgz -C /d .

# 恢复
docker run --rm --user root --entrypoint tar \
  -v lumitv-data:/d -v "$PWD":/b \
  ghcr.io/m17y/lumitv-web:latest xzf /b/lumitv-data.tgz -C /d
```

卷里是 `compat.json`（原版 9 张表 JSON 化）和 `db.json`，纯文件，直接拷也行。

### 体积

`latest` 约 1.01 GB。构成：`node:20-bookworm-slim` 基础层、`python3`、`ffmpeg`（媒体转封装要用）、
前端产物 `public/` + `public-lite/`。

想瘦身可以换 Alpine 基础镜像，**实测 446 MB**（ffmpeg 和 python3 占大头，不是只换基础镜像就能到 100 MB）。
Dockerfile 要一起改，不只是换 `FROM`：

```dockerfile
FROM node:20-alpine
RUN apk add --no-cache python3 ffmpeg ca-certificates tzdata

# 建用户也要换：Alpine 没有 useradd
RUN mkdir -p /app/data \
 && addgroup -g 10001 -S lumitv \
 && adduser -u 10001 -S -D -G lumitv -h /app -s /sbin/nologin lumitv \
 && chown -R lumitv:lumitv /app
```

换完实测 `/health`、原版 UI、`/lite`、`/admin/security` 都正常，容器内 `python3 3.12` / `ffmpeg 8.0` 可用。

### 从源码构建（镜像没发布 / 离线）

```bash
# 1) 注释掉 compose 里的 image: 行
# 2) 取消 build: 两行注释
# 3) 构建启动
docker compose up -d --build
```

或者直接：

```bash
docker build -t lumitv/server:local server
docker run -d -p 7023:7023 -v lumitv-data:/app/data lumitv/server:local
```

### 和方式 B 互切

Docker 和宿主机原生跑用的是同一份数据格式（卷 ↔ `./data` 目录），可以来回切，
但同一时间只能有一个占 7023 端口：

```bash
./scripts/serve.sh stop        # 停掉原生
docker compose up -d           # 起容器
```

要把宿主机 `./data` 的数据交给容器，先起一个临时容器拷进去：

```bash
docker run --rm --user root \
  -v "$PWD/data:/src:ro" -v lumitv-data:/dst \
  --entrypoint sh ghcr.io/m17y/lumitv-web:latest \
  -c 'cp -a /src/. /dst/ && chown -R 10001:10001 /dst'
```

## 方式 B：宿主机原生跑（不用 Docker）

服务端零依赖（只用 Node 内置模块），装了 Node >= 20.11 就能直接跑：

```bash
./scripts/serve.sh start      # 后台启动，日志 logs/lumitv.log
./scripts/serve.sh status     # 看 PID、本机与局域网地址
./scripts/serve.sh logs       # tail 日志
./scripts/serve.sh restart
./scripts/serve.sh stop
```

默认监听 0.0.0.0:7023，数据在 ./data（compat.json + db.json），
可用 .env 或环境变量覆盖：LUMITV_PORT、LUMITV_HOST、DATA_DIR、SITE_NAME。

需要登录自启、崩溃自动拉起，装成 launchd 服务：

```bash
./scripts/install-service.sh            # 写入 ~/Library/LaunchAgents/com.lumitv.web.plist
./scripts/install-service.sh --remove   # 卸载
```

> launchd 不读 shell 的 PATH，脚本会把当前 node 的绝对路径写进 plist；
> 用 nvm 换 Node 版本后重跑一次 install-service.sh 即可。

原生跑和 Docker 跑共用同一份数据格式，直接拷 data/ 目录即可迁移。

## 主题

主 UI 默认使用 **LumiTV Ink（黑白单色）**，主题列表里其余 7 个是原版内置主题
（Amber Minimal / Amethyst Haze / Candyland / Northern Lights / Ocean Breeze / Sunset Horizon / Violet Bloom），
可在「设置 → 主题颜色」随时切回去。

默认值落在两处，改主题时两边都要动：

- `public/assets/index-lumitv2.js` 里 `getThemeSettings()` 的 fallback：`colorScheme:"lumi-ink"`
- 数据库 `setting.theme_settings` 的存量值（老数据不会自动跟随 fallback）

LumiTV Ink 的调色板变量随主题一起下发（`applyTheme` 把变量写到 `:root` 内联样式），
所以只在选中时生效，不会污染其他主题；CSS 文件与原版镜像逐字节一致。

/lite 是独立的单色前端（public-lite），和这套主题系统无关。

### 访问密码：改密 / 开关

浏览器打开 `/admin/security`（登录后也可直接访问，纯 HTML 页面，不依赖前端构建产物）：

- 切换「开启 / 关闭访问密码」
- 修改访问密码（至少 6 位）

关闭后所有用户直接进站，不需要口令；密码仍保留在库里，随时可以再打开。
服务器上没有浏览器时用命令行：

```bash
./scripts/passwd.sh status                 # 看开关状态
./scripts/passwd.sh off 当前密码            # 关闭访问密码
./scripts/passwd.sh on                     # 再次开启
./scripts/passwd.sh set 新密码 当前密码      # 改密码（首次设置省略当前密码）
```

接口层：`POST /api/settings/security`

| 请求体 | 作用 |
|---|---|
| `{"password":"新口令"}` | 设置/修改密码并开启（原版行为） |
| `{"enabled":false}` | 关闭访问密码 |
| `{"enabled":true}` | 打开（要求已有密码或同时给 `password`） |

已有密码且开启时，改密/关闭必须带 `currentPassword` 或有效 Bearer token，否则 401——
否则局域网里任何人都能把密码改掉。

### 首次启动的访问密码

全新安装（数据目录为空）时，服务会自动生成一个管理口令打印在日志里：

```
  ★ 已生成管理口令：xxxxxxxxxxx
```

同时这个口令会被**直接设为初始访问密码**，所以可以立刻用它登录：

```bash
curl -X POST http://127.0.0.1:7023/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"password":"日志里的那个口令"}'
```

想自己指定，启动时传环境变量即可（`docker-compose.yml` 里已有 `ADMIN_TOKEN` 一行）：

```yaml
environment:
  ADMIN_TOKEN: 你的密码
```

登录后到 `/admin/security` 修改密码，或关闭访问密码。**已有的密码不会被覆盖**——
只有「还没设过密码」时才会写入。
### 默认影视站资源

首次启动会自动写入 9 个公开的苹果CMS（MacCMS V10）采集接口，都是 2026-12 实测可用的：

| 站点 | 接口 |
|---|---|
| 金鹰资源 | `https://jyzyapi.com/api.php/provide/vod/` |
| 红牛资源 | `https://www.hongniuzy2.com/api.php/provide/vod/` |
| 天涯资源 | `https://tyyszy.com/api.php/provide/vod/` |
| 最大资源 | `https://api.zuidapi.com/api.php/provide/vod/` |
| 魔都资源 | `https://www.mdzyapi.com/api.php/provide/vod/` |
| 360资源 | `https://360zy.com/api.php/provide/vod/` |
| 光速资源 | `https://api.guangsuapi.com/api.php/provide/vod/` |
| 闪电资源 | `https://sdzyapi.com/api.php/provide/vod/` |
| 豪华资源 | `https://hhzyapi.com/api.php/provide/vod/` |

播种只在**第一次**启动时执行一次，之后完全由你自己管——删光了也不会被塞回来。
想重新播种，把 `data/compat.json` 里 `key` 为 `defaults_seeded` 的那条设置删掉，重启即可。

这些是第三方公开接口，可用性不受本项目控制，挂了在后台「影视站」里删掉或换掉就行。
### TVBox / UZ 订阅（APK 端）

订阅地址在管理后台「设置 → TVBox 订阅令牌」里生成，形如：

```
http://<你的域名或IP>:7023/api/tvbox/subscription?token=<tvbox_token>
```

这条链路**只认 `?token=`，不认 Bearer**——APK 端不会带 Authorization 头。
鉴权语义与原版一致：

| 情况 | 响应 |
|---|---|
| 不带 / 空的 token | `401 缺少访问令牌` |
| token 与设置不一致 | `401 访问令牌无效` |
| 正确 | `200`，返回 `{lives, parses, sites, spider}` |

`sites` 里每个采集站是 `type: 4`，`api` 指向 `…/api/tvbox/site/<站点id>/?token=…`。
那个地址是 TVBox 格式的采集站代理：

| 请求 | 返回 |
|---|---|
| 无参数 / `t=` / `pg=` | `{class, list}`（**忽略 `t`**，只认 `pg`，与原版一致） |
| `wd=<关键词>` | `{list, pagecount, total}` |
| `ac=detail&ids=<id>` | `{list}` |

`spider` 指向 `/Omnibox.jar;md5;<常量>`，jar 与原版逐字节相同。

网盘相关站点（移动云盘、综合网盘、网盘推送）按需求不输出。

对拍脚本（覆盖上面全部路径，含 token 语义）：

```bash
python3 server/test/tvbox-check.py     # cases=13 mismatches=0
```
## 接口契约

复刻层按原版镜像的实测行为实现，几个容易踩的点：

- 统一信封 `{code, message, data, success}`；出错时 `code` 等于 HTTP 状态码，`message` 是中文原文
- 分页 `{list,total,page,pageSize}`，`page` 从 1 起，`pageSize` 默认 20
- 鉴权是 HS256 JWT，claim 里带 `password_hash`，所以改密码即刻踢掉旧 token
- 四套鉴权并存：Bearer JWT、免鉴权前缀、`?token=`（tvbox/uz/js-drive）、HTTP Basic `omnibox:<tvbox_token>`（catvod）
- 若干接口是**裸透传**，不套信封：`/api/proxy/*`、`/api/iptv/proxy`、`/api/torrent/:sid/:idx`、`/api/catvod/*`、`*.m3u`
- `GET /api/site-media/:id/:action` 只接受 `type=2`（苹果CMS JSON）采集站，其余返回 `400 不支持的采集站类型`
- 采集站上游的真实调用：`home ?ac=list&pg=N`、`category ?ac=videolist&pg=N&t=tid`、`search ?ac=list&pg=1&wd=kw`（page 被忽略）、`detail ?ac=detail&ids=id`
- `class[].type_pid` 输出字符串 `"<nil>"`（原版 `fmt.Sprint(nil)` 的产物），前端靠它判断顶级分类
- `DELETE /api/live-room` 的 ids 走 **query**，放 body 里原版不认

## 目录

```
server/
  src/compat/        原版兼容层（envelope / jwt / store / auth / cms / routes/*）
  src/routes/        自研接口（COMPAT=0 或兼容层未覆盖时兜底）
  src/lib/           http / db / static / log
  public/            原版前端构建产物（默认根路径）
  public-lite/       单色主题前端（/lite）
scripts/             部署与运维脚本（serve.sh / install-service.sh / passwd.sh）
data/                运行期数据（compat.json + db.json，不入库）
docker-compose.yml   部署编排（拉 GHCR 镜像，本地 build 已注释）
.github/workflows/   Actions：构建并推送 GHCR（amd64 + arm64）
```

## 已知边界

- 115 / UC / Quark / 百度 / 阿里 的扫码登录、网盘刮削、PT 下载、pansou 这些**依赖账号或第三方服务**的功能，
  只复刻了请求/响应形状，没有真账号时返回原版同款错误文案
- `/api/live/:platform/:room_id` 是 302 跳转到真实流地址，能否播取决于上游平台
- 原版 UI 的封面/海报走豆瓣图片代理，豆瓣会按 IP 限流，失败时是原版同款 `403 图片请求失败`

## 契约差分验证

`server/test/contract-diff.py` 把原版镜像（默认 `127.0.0.1:8033`）和本实现（默认 `127.0.0.1:7091`）
跑同一批请求，逐条比对 **HTTP 状态码 / 信封 code / message / data 结构**：

```bash
# 先起一个原版镜像当 oracle，再起本地服务
python3 server/test/contract-diff.py
```

用例来自原版前端真实会打的 120 条路径（`front-paths.txt`）展开成 175 个 method+path 组合。
**网盘相关路径按约定排除**（`/api/*-qr/`、`/api/cloud-*`、`/api/drive*`、`/api/pan115/`、`/api/pancheck/`、`/api/setting/pansou`），
脚本会打印排除条数。

当前结果：`cases=175 mismatches=0`（排除 40 条网盘用例，纳入 135 条）。

腾讯视频 banner 那条是把原版二进制的请求体逐字节还原后才对齐的——它需要
`page_bypass_params`、`ams_cookies`、`PostmanRuntime` UA 才拿得到数据，缺一个就返回空列表。
