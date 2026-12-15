import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { log } from './log.js';

const DEFAULTS = () => ({
  version: 1,
  settings: {},
  sources: [],
  liveSources: []
});

/**
 * 极简持久化：整体读入内存，写盘做原子替换 + 200ms 去抖。
 * 单进程自托管场景足够（源配置几 KB 量级）。
 */
export class Store {
  #file;
  #data;
  #timer = null;

  constructor(file) {
    this.#file = file;
    this.#data = this.#load();
  }

  #load() {
    try {
      const raw = fs.readFileSync(this.#file, 'utf8');
      const parsed = JSON.parse(raw);
      return { ...DEFAULTS(), ...parsed, settings: parsed.settings || {}, sources: parsed.sources || [], liveSources: parsed.liveSources || [] };
    } catch (err) {
      if (err.code !== 'ENOENT') log.warn('读取数据文件失败，使用空库:', err.message);
      return DEFAULTS();
    }
  }

  get data() {
    return this.#data;
  }

  get sources() {
    return this.#data.sources;
  }

  get liveSources() {
    return this.#data.liveSources;
  }

  get settings() {
    return this.#data.settings;
  }

  save() {
    if (this.#timer) return;
    this.#timer = setTimeout(() => this.flush(), 200);
    if (typeof this.#timer.unref === 'function') this.#timer.unref();
  }

  flush() {
    if (this.#timer) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    const tmp = `${this.#file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(this.#data, null, 2));
      fs.renameSync(tmp, this.#file);
    } catch (err) {
      log.error('写盘失败:', err.message);
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    }
  }
}

export const db = new Store(path.join(config.dataDir, 'db.json'));

export function newId(prefix = 'src') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
