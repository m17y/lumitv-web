/** 带容量上限与 TTL 的简单缓存 */
export class TtlCache {
  #map = new Map();
  #ttl;
  #max;

  constructor({ ttl = 10 * 60 * 1000, max = 500 } = {}) {
    this.#ttl = ttl;
    this.#max = max;
  }

  get(key) {
    const entry = this.#map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expire) {
      this.#map.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key, value, ttl = this.#ttl) {
    if (this.#map.size >= this.#max) {
      const oldest = this.#map.keys().next().value;
      if (oldest !== undefined) this.#map.delete(oldest);
    }
    this.#map.set(key, { value, expire: Date.now() + ttl });
    return value;
  }

  delete(key) {
    this.#map.delete(key);
  }

  clear() {
    this.#map.clear();
  }
}

export const detailCache = new TtlCache({ ttl: 10 * 60 * 1000, max: 300 });
export const searchCache = new TtlCache({ ttl: 60 * 1000, max: 200 });
