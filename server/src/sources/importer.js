import { getJSON, getText } from '../lib/http.js';
import { createSource, listSources } from './registry.js';

const SUPPORTED = /\.(js|py)$/i;
const MAX_FILES = 80;

export function parseGithubInput(input) {
  const cleaned = String(input || '').trim().replace(/\.git$/, '').replace(/\/$/, '');
  const match = cleaned.match(/(?:github\.com\/)?([\w.-]+)\/([\w.-]+)(?:\/(?:tree|blob)\/[^/]+)?/i);
  if (!match) throw Object.assign(new Error('请填写 owner/repo 或 GitHub 仓库地址'), { status: 400 });
  return { owner: match[1], repo: match[2] };
}

async function listFilesViaJsdelivr(owner, repo, branch) {
  const meta = await getJSON(`https://data.jsdelivr.com/v1/packages/gh/${owner}/${repo}@${branch}`, { timeout: 12000 });
  const files = (meta.files || [])
    .filter((file) => file.type === 'file' && SUPPORTED.test(file.name))
    .map((file) => file.name.replace(/^\//, ''));
  return files.sort();
}

async function listFilesViaGithub(owner, repo, branch) {
  const data = await getJSON(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`,
    { headers: { accept: 'application/vnd.github+json' }, timeout: 15000 }
  );
  const files = (data.tree || [])
    .filter((node) => node.type === 'blob' && SUPPORTED.test(node.path))
    .map((node) => node.path);
  return files.sort();
}

export async function listRepoFiles(input, branch = 'main') {
  const { owner, repo } = parseGithubInput(input);
  let files;
  let viajsdelivr = true;
  try {
    files = await listFilesViaJsdelivr(owner, repo, branch);
  } catch {
    viajsdelivr = false;
    files = await listFilesViaGithub(owner, repo, branch);
  }
  if (!files.length) throw Object.assign(new Error('仓库里没有 .js / .py 源文件'), { status: 404 });
  return { owner, repo, branch, viajsdelivr, files: files.slice(0, MAX_FILES) };
}

export async function fetchRepoFile(owner, repo, branch, filePath) {
  const encoded = filePath.split('/').map(encodeURIComponent).join('/');
  const cdn = `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${encoded}`;
  try {
    return await getText(cdn, { timeout: 15000 });
  } catch {
    return getText(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${encoded}`, { timeout: 15000 });
  }
}

/** 从 GitHub 仓库批量导入源（同名源会被跳过，避免重复导入） */
export async function importFromRepo(input, paths, branch = 'main') {
  const { owner, repo } = parseGithubInput(input);
  const wanted = Array.isArray(paths) ? paths.filter((p) => SUPPORTED.test(p)) : [];
  if (!wanted.length) throw Object.assign(new Error('请选择要导入的源文件'), { status: 400 });

  const existing = new Set(listSources({ withCode: false }).map((source) => source.name));
  const imported = [];
  const skipped = [];

  for (const filePath of wanted) {
    const baseName = filePath.split('/').pop().replace(/\.(js|py)$/i, '');
    if (existing.has(baseName)) {
      skipped.push({ path: filePath, reason: '同名源已存在' });
      continue;
    }
    const code = await fetchRepoFile(owner, repo, branch, filePath);
    const source = createSource({
      name: baseName,
      type: /\.py$/i.test(filePath) ? 'python' : 'js',
      code,
      enabled: true,
      searchable: true,
      config: { importFrom: `${owner}/${repo}`, importPath: filePath }
    });
    existing.add(baseName);
    imported.push({ id: source.id, name: source.name, type: source.type, path: filePath });
  }
  return { imported, skipped, total: imported.length };
}
