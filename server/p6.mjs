import fs from 'node:fs';
let s = fs.readFileSync('src/compat/index.js', 'utf8');
const anchor = "on('GET', /^\\/api\\/danmu\\/(search\\/anime|search\\/episodes|bangumi\\/[^/]+|comment\\/[^/]+)$/, async (req, res, url) => {";
if (!s.includes(anchor)) { console.log('danmu anchor missing'); process.exit(1); }
const block = [
  "// 原版先校验参数，再转发到弹幕服务",
  "on('GET', /^\\/api\\/danmu\\/comment\\/([^/]+)$/, async (req, res, url, p) => {",
  "  if (!p[0]) throw new ApiError(400, '无效的commentId');",
  "  const result = await forwardDanmaku('/comment/' + p[0] + (url.search || ''));",
  "  return ok(res, result, '获取弹幕成功');",
  "});",
  "on('GET', /^\\/api\\/danmu\\/search\\/episodes$/, async (req, res, url) => {",
  "  if (!url.searchParams.get('anime')) throw new ApiError(400, '缺少anime参数');",
  "  const result = await forwardDanmaku('/search/episodes' + (url.search || ''));",
  "  return ok(res, result, '搜索剧集成功');",
  "});",
  anchor
].join('\n');
s = s.replace(anchor, block);
fs.writeFileSync('src/compat/index.js', s);
console.log('danmu routes fixed');