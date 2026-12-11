# LumiTV Web

LumiTV（流萤）Web 端：影视聚合 + 管理后台。

仓库：https://github.com/m17y/lumitv-web

前端界面基于公开镜像 `lampon/omnibox:v1.4.4` 的构建产物，做了品牌替换与默认主题改造；
**本仓库只包含改造层，不含服务端源码。**

## 当前状态

| 项 | 值 |
|---|---|
| 上游版本 | v1.4.4 |
| 前端产物 | `static/`（已改为 LumiTV 品牌） |
| 默认主题 | LumiTV Ink（单色 / Geist） |
| 服务端 | 外部二进制，需自行获取 |
| 版本端点 | `version.json` |

## 改造内容

1. **品牌替换**：`OmniBox` / `omnibox` → `LumiTV` / `lumitv`，全站 0 处残留
   - 页面标题、meta、header 文案、PWA manifest
   - 爬虫 spider key（`lumitv_quark` 等）
   - localStorage key（`lumitv-danmu-config` 等）
   - 更新检查地址指向本仓库 `version.json`
2. **默认主题**：把 `ocean-breeze` 预设替换为 `LumiTV Ink` 单色主题
   - light：背景 `oklch(0.99 0 0)` / 前景 `oklch(0 0 0)` / 主色 `oklch(0 0 0)`
   - dark：背景 `oklch(0 0 0)` / 前景 `oklch(1 0 0)` / 主色 `oklch(1 0 0)`
   - 圆角 `0.5rem`，字体 Geist
3. **Logo**：替换为 LumiTV 的 P3 标识（光迹三角形）
4. **调色板并入单色**：硬编码的 blue / green / emerald 调色板全部映射到中性灰阶，
   避免绿、蓝按钮破坏单色主题（`destructive` 红与 `chart-1` 琥珀保留）
5. **缓存指纹**：核心资源改名为 `index-lumitv2.*`，强制浏览器重新拉取
6. **图标**：favicon.ico（16/32/48/64）、PWA 192/512、`apple-touch-icon` 全部换成 LumiTV 标识

## 内置默认资源

新库是空的，跑一次播种脚本即可（幂等，重复执行不会产生重复条目）：

```bash
python3 scripts/seed-defaults.py http://127.0.0.1:7023 <管理密码>
```

写入内容：

| 分类 | 数量 | 内容 |
|---|---|---|
| 影视站资源 | 9 | 无尽 / 闪电 / 金鹰 / 光速 / 红牛 / 豪华 / 魔都 / 天涯 / 360 |
| 电视直播 | 4 | IPTV-org 中国（默认，164 频道）/ YueChan / Fanmingming IPv6 / IPTV-org 全球 |
| 平台直播 | 3 | B站官方、虎牙赛事、虎牙星爷经典 |

> 第三方源可用性随时可能变化。失效后在后台「批量测速」或删除即可。

## 目录

```
static/            前端构建产物（已改造，可直接托管）
data/              运行时数据（SQLite + 爬虫），对应容器 /app/data
version.json       版本检查端点
scripts/
  patch-branding.py  品牌替换脚本（可重跑）
  apply-theme.py     默认主题注入脚本
```

## 启动

服务端是 Linux 的 Go 二进制，需在 Linux 环境运行（macOS 需虚拟机）。

```bash
chmod +x main
TZ=Asia/Shanghai ./main        # 默认监听 :7023
```

或使用 Docker（用本仓库的 `static/` 覆盖官方镜像的前端）：

```yaml
services:
  lumitv:
    image: lampon/omnibox:v1.4.4
    ports: ["7023:7023"]
    environment: ["TZ=Asia/Shanghai"]
    volumes:
      - ./data:/app/data
      - ./static:/app/static
```

首次访问 `/admin` 会要求设置访问密码。

## 合规声明

- 上游镜像及其构建产物**未附任何开源许可证**，本仓库不主张对其拥有著作权。
- `static/` 中原始代码版权归上游作者所有，此处仅保存改造后的产物用于自建部署。
- 仓库不包含服务端二进制，需自行获取。
- 影视资源接口由使用者自行配置，本仓库不附带任何片源。