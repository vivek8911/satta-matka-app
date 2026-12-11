// Thin fetch wrapper for the backend API. The token is kept in localStorage;
// the backend re-checks the account on every request.
const TOKEN_KEY = 'matka_token';

// Where the API lives. Empty on the website (same origin, /api is proxied). The Android app
// is built with VITE_API_BASE set to the live site, e.g. https://your-site.netlify.app
export const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '');
export const IS_NATIVE_APP = Boolean(window.Capacitor?.isNativePlatform?.());
// Public address of the website (for share links). Falls back to the API base, then this page.
export const SITE_URL = (import.meta.env.VITE_SITE_URL || API_BASE || window.location.origin).replace(/\/+$/, '');
// Turns a server path such as /api/banners/x/image into a full URL when needed.
export const assetUrl = (u) => (typeof u === 'string' && u.startsWith('/api/') ? `${API_BASE}${u}` : u);
const USER_KEY = 'matka_user';

export const session = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  get user() {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY));
    } catch {
      return null;
    }
  },
  save(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function api(path, { method = 'GET', body, query } = {}) {
  const url = new URL(`${API_BASE}/api${path}`, window.location.origin);
  Object.entries(query || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '' && value !== 'all') {
      url.searchParams.set(key, value);
    }
  });

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = `Bearer ${session.token}`;

  let response;
  try {
    response = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError('Cannot reach the server. Is the backend running?', 0);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  // Expired/invalid session: drop it and go back to login.
  if (response.status === 401 && session.token && !path.endsWith('/login')) {
    session.clear();
    window.location.assign('/login');
  }

  if (!response.ok) {
    const message = data?.errors?.[0]?.message || data?.message || `Request failed (${response.status})`;
    throw new ApiError(message, response.status, data);
  }
  return data;
}

// Uploads a file as the raw request body (used for the banner image).
export async function apiUpload(path, file, method = 'PUT') {
  let response;
  try {
    response = await fetch(`${API_BASE}/api${path}`, {
      method,
      headers: { 'Content-Type': file.type || 'application/octet-stream', Authorization: `Bearer ${session.token}`, Accept: 'application/json' },
      body: file,
    });
  } catch {
    throw new ApiError('Cannot reach the server. Is the backend running?', 0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.message || `Upload failed (${response.status})`, response.status, data);
  return data;
}

// Fetches a protected binary resource and returns an object URL for it.
export async function apiObjectUrl(path) {
  const response = await fetch(`${API_BASE}/api${path}`, { headers: { Authorization: `Bearer ${session.token}` } });
  if (!response.ok) throw new ApiError(`Could not load image (${response.status})`, response.status);
  return URL.createObjectURL(await response.blob());
}
