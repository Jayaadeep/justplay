import axios from 'axios';

const origin = import.meta.env.VITE_API_ORIGIN || '';
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const http = axios.create({
  baseURL: origin + '/api/v1',
  withCredentials: true,
  headers: { 'X-Time-Zone': timeZone },
  timeout: 12000,
});

let refresh;
http.interceptors.response.use(undefined, async (error) => {
  const request = error.config;
  if (
    error.response?.status !== 401 ||
    !request ||
    request._retried ||
    request.url.startsWith('/auth/')
  ) {
    throw error;
  }
  refresh ||= http.post('/auth/refresh').finally(() => {
    refresh = null;
  });
  try {
    await refresh;
  } catch {
    throw error;
  }
  return http({ ...request, _retried: true });
});

export async function api(path, { method = 'GET', body, params, signal } = {}) {
  return (await http.request({ url: path, method, data: body, params, signal })).data.data;
}

export function errorText(error) {
  return (
    error.response?.data?.error?.message ||
    (error.request && !error.response
      ? 'Couldn’t reach Just Play. Check your connection.'
      : error.message) ||
    'Something went wrong. Try again.'
  );
}

export function internalPath(value, fallback = '/') {
  if (!value?.startsWith('/')) return fallback;
  try {
    const origin = window.location.origin;
    const url = new URL(value, origin);
    if (url.origin !== origin || url.pathname.startsWith('//')) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

export const idOf = (item) => (typeof item === 'string' ? item : item?._id);
export const matchPath = (match) =>
  '/match/' +
  idOf(match) +
  (match.shareToken ? '?token=' + encodeURIComponent(match.shareToken) : '');

/** Generate a UUID v4 that also works on non-HTTPS LAN origins where crypto.randomUUID is unavailable. */
export function createUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
