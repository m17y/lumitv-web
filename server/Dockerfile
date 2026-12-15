# syntax=docker/dockerfile:1
#
# LumiTV Web 服务端运行镜像（OmniBox 完整复刻，源码全开）
# 构建上下文 = 本目录 server/：
#   docker build -t lumitv/server:local server
#
# public/vendor/hls.min.js 已随仓库提交，镜像构建过程不需要联网。

FROM node:20-bookworm-slim

# Python 源需要 python3；媒体转封装/探测需要 ffmpeg
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip ffmpeg ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production PORT=7023 HOST=0.0.0.0 DATA_DIR=/app/data TZ=Asia/Shanghai

WORKDIR /app

COPY package.json ./
COPY src ./src
# public     = 原版前端构建产物（OmniBox / LumiTV 皮肤，默认根路径）
# public-lite = 自研单色轻前端（挂在 /lite）
COPY public ./public
COPY public-lite ./public-lite
COPY spiders ./spiders
COPY scripts ./scripts

RUN mkdir -p /app/data \
 && useradd --system --uid 10001 --home /app --shell /usr/sbin/nologin lumitv \
 && chown -R lumitv:lumitv /app
USER lumitv

VOLUME ["/app/data"]
EXPOSE 7023

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||7023)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
