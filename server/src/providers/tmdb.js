import { getJSON } from '../lib/http.js';
import { config } from '../config.js';

const IMAGE_BASE = 'https://image.tmdb.org/t/p';
let genresCache = null;

export function tmdbEnabled() {
  return Boolean(config.tmdbKey);
}

function image(path, size = 'w500') {
  return path ? `${IMAGE_BASE}/${size}${path}` : '';
}

async function tmdb(path, params = {}) {
  if (!tmdbEnabled()) throw Object.assign(new Error('未配置 TMDB_API_KEY'), { status: 400 });
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  url.searchParams.set('api_key', config.tmdbKey);
  url.searchParams.set('language', config.tmdbLang);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  return getJSON(url.toString(), { timeout: 12000 });
}

export async function loadGenres() {
  if (genresCache) return genresCache;
  const [movie, tv] = await Promise.all([
    tmdb('/genre/movie/list').catch(() => ({ genres: [] })),
    tmdb('/genre/tv/list').catch(() => ({ genres: [] }))
  ]);
  const map = new Map();
  for (const genre of [...(movie.genres || []), ...(tv.genres || [])]) map.set(genre.id, genre.name);
  genresCache = map;
  return map;
}

function normalize(raw, mediaType) {
  const type = mediaType || raw.media_type || 'movie';
  const title = raw.title || raw.name || raw.original_title || raw.original_name || '';
  const date = raw.release_date || raw.first_air_date || '';
  return {
    tmdbId: raw.id,
    mediaType: type === 'tv' ? 'tv' : 'movie',
    title,
    poster: image(raw.poster_path, 'w500'),
    backdrop: image(raw.backdrop_path, 'w780'),
    year: date ? String(date).slice(0, 4) : '',
    overview: raw.overview || '',
    vote: raw.vote_average ? Number(raw.vote_average).toFixed(1) : ''
  };
}

export async function tmdbTrending(window = 'week') {
  const data = await tmdb(`/trending/all/${window}`);
  return (data.results || [])
    .filter((item) => item.media_type !== 'person')
    .map((item) => normalize(item))
    .filter((item) => item.title && item.poster);
}

export async function tmdbSearch(keyword, page = 1) {
  const data = await tmdb('/search/multi', { query: keyword, page });
  return (data.results || [])
    .filter((item) => item.media_type === 'movie' || item.media_type === 'tv')
    .map((item) => normalize(item))
    .filter((item) => item.title && item.poster);
}

export async function tmdbDetail(mediaType, id) {
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  const raw = await tmdb(`/${type}/${id}`);
  const genres = await loadGenres().catch(() => new Map());
  return {
    ...normalize(raw, type),
    runtime: raw.runtime || (raw.episode_run_time || [])[0] || 0,
    genres: (raw.genres || []).map((genre) => genre.name || genres.get(genre.id)).filter(Boolean),
    seasons: (raw.seasons || []).length,
    episodes: raw.number_of_episodes || 0,
    status: raw.status || '',
    tagline: raw.tagline || ''
  };
}
