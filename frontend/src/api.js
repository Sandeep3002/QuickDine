// api.js - shared backend client, auth token storage and HTML escaping
import fallbackMenu from './menu-fallback.json';

const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);

// VITE_API_URL points at a separately deployed backend (e.g. the backend Vercel project);
// when unset, requests go to /api on this origin (Vite dev proxy).
const configuredApi = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
export const API_BASE = configuredApi || window.location.origin;

export const TABLE_COUNT = Number(import.meta.env.VITE_TABLE_COUNT) || 10;

// Public URL that table QR codes should point to (set VITE_SITE_URL to your LAN IP for phone testing)
export const SITE_BASE = (import.meta.env.VITE_SITE_URL || '').trim().replace(/\/+$/, '') || window.location.origin;

export const isDev = import.meta.env.DEV || isLocalHost;

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"'`]/g, ch => HTML_ESCAPES[ch]);
}

export function formatRupees(amount) {
    const n = Number(amount);
    return `₹${(Number.isFinite(n) ? n : 0).toLocaleString('en-IN')}`;
}

export function priceToInt(price) {
    const n = parseInt(String(price ?? '').replace(/[^0-9]/g, ''), 10);
    return Number.isFinite(n) ? n : 0;
}

export function statusLabel(status) {
    return String(status ?? '').replaceAll('_', ' ');
}

/** Returns a valid table number (1..TABLE_COUNT) or null. */
export function parseTable(value) {
    const s = String(value ?? '').trim();
    if (!/^\d{1,3}$/.test(s)) return null;
    const n = parseInt(s, 10);
    return n >= 1 && n <= TABLE_COUNT ? n : null;
}

/** Random ID that also works on plain-http LAN pages, where crypto.randomUUID is unavailable. */
export function randomId() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export class ApiError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

// ── Staff tokens ────────────────────────────────────────────────────────────
const tokenKey = role => `quickdine_token_${role}`;

export function getToken(role) {
    try {
        const saved = JSON.parse(localStorage.getItem(tokenKey(role)) || 'null');
        if (saved && saved.token && saved.expires_at * 1000 > Date.now()) return saved.token;
    } catch (e) {
        console.warn('Ignoring corrupt saved token', e);
    }
    localStorage.removeItem(tokenKey(role));
    return null;
}

export function saveToken(role, token, expiresAt) {
    localStorage.setItem(tokenKey(role), JSON.stringify({ token, expires_at: expiresAt }));
}

export function clearToken(role) {
    localStorage.removeItem(tokenKey(role));
}

/**
 * fetch wrapper: JSON in/out, real timeout via AbortController, readable errors.
 * Pass `role` to send that role's bearer token.
 */
export async function apiFetch(path, { method = 'GET', body, role, timeoutMs = 8000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (role) {
        const token = getToken(role);
        if (token) headers['Authorization'] = `Bearer ${token}`;
    }

    let response;
    try {
        response = await fetch(`${API_BASE}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: controller.signal,
        });
    } catch (err) {
        const msg = err.name === 'AbortError' ? 'The server took too long to respond' : 'Cannot reach the server';
        throw new ApiError(msg, 0);
    } finally {
        clearTimeout(timer);
    }

    let data = null;
    const text = await response.text();
    if (text) {
        try { data = JSON.parse(text); } catch (e) { data = null; }
    }

    if (!response.ok) {
        if (response.status === 401 && role) clearToken(role);
        let detail = data && data.detail;
        if (Array.isArray(detail)) detail = detail.map(d => d.msg).join('; ');
        throw new ApiError(typeof detail === 'string' ? detail : `Request failed (${response.status})`, response.status);
    }
    return data;
}

// ── Menu (cached per page load) ─────────────────────────────────────────────
let menuPromise = null;

export function loadMenu() {
    if (!menuPromise) {
        // First request after idle starts a cold serverless function and a MongoDB connection
        menuPromise = apiFetch('/api/menu', { timeoutMs: 20000 }).catch(err => {
            menuPromise = null; // try the API again next time
            // Backend unreachable: show the bundled default menu instead of an error
            console.warn('Menu API unavailable, using bundled menu:', err.message);
            return fallbackMenu;
        });
    }
    return menuPromise;
}
