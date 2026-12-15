#!/usr/bin/env node
/**
 * 把前端需要的第三方库下载到 public/vendor/。
 * 只在需要升级 hls.js 时手动跑一次，产物已随仓库提交，因此运行时零依赖。
 *
 *   npm run vendor
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'public/vendor');

const ASSETS = [
  {
    name: 'hls.js',
    url: 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js',
    file: 'hls.min.js',
    minBytes: 200000
  }
];

async function download(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`下载失败 ${res.status}: ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

await fs.mkdir(OUT_DIR, { recursive: true });

for (const asset of ASSETS) {
  process.stdout.write(`下载 ${asset.name} … `);
  const buffer = await download(asset.url);
  if (buffer.length < asset.minBytes) {
    throw new Error(`${asset.name} 体积异常（${buffer.length} 字节），可能拿到的是错误页`);
  }
  await fs.writeFile(path.join(OUT_DIR, asset.file), buffer);
  console.log(`${(buffer.length / 1024).toFixed(0)} KB → public/vendor/${asset.file}`);
}
