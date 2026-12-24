// staff-auth.js - login gate for the kitchen and owner dashboards
import { apiFetch, clearToken, getToken, saveToken } from './api.js';

const OVERLAY_STYLE = 'position:fixed;inset:0;background:#0f1117;display:flex;align-items:center;justify-content:center;z-index:10000;font-family:inherit;';
const BOX_STYLE = 'background:#1a1d2e;border:1px solid rgba(255,255,255,0.1);border-radius:16px;padding:2rem;width:min(360px,92%);color:#fff;display:flex;flex-direction:column;gap:12px;';
const INPUT_STYLE = 'padding:12px;border-radius:8px;border:1px solid rgba(255,255,255,0.15);background:rgba(255,255,255,0.05);color:#fff;font-size:1rem;';
const BUTTON_STYLE = 'padding:12px;border:none;border-radius:8px;background:linear-gradient(135deg,#ff6b6b,#ee5a24);color:#fff;font-weight:700;font-size:1rem;cursor:pointer;';

function buildLoginForm(role, title) {
    const overlay = document.createElement('div');
    overlay.style.cssText = OVERLAY_STYLE;

    const form = document.createElement('form');
    form.style.cssText = BOX_STYLE;

    const heading = document.createElement('h2');
    heading.textContent = title;
    heading.style.margin = '0 0 4px 0';

    const hint = document.createElement('p');
    hint.textContent = `Enter the ${role} password to continue.`;
    hint.style.cssText = 'margin:0;color:#aaa;font-size:0.9rem;';

    const input = document.createElement('input');
    input.type = 'password';
    input.autocomplete = 'current-password';
    input.required = true;
    input.placeholder = 'Password';
    input.style.cssText = INPUT_STYLE;

    const error = document.createElement('div');
    error.setAttribute('role', 'alert');
    error.style.cssText = 'color:#ff6b81;font-size:0.9rem;min-height:1.2em;';

    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.textContent = 'Log in';
    submit.style.cssText = BUTTON_STYLE;

    form.append(heading, hint, input, error, submit);
    overlay.appendChild(form);
    return { overlay, form, input, error, submit };
}

/**
 * Resolves once the user holds a valid token for `role`.
 * Shows a password form when needed.
 */
const pendingLogins = {};

export function ensureLoggedIn(role, title) {
    if (getToken(role)) return Promise.resolve();
    // Several polls may hit a 401 at once; show only one login form
    if (pendingLogins[role]) return pendingLogins[role];

    pendingLogins[role] = new Promise(resolve => {
        const { overlay, form, input, error, submit } = buildLoginForm(role, title);
        document.body.appendChild(overlay);
        input.focus();

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            submit.disabled = true;
            submit.textContent = 'Checking…';
            error.textContent = '';
            try {
                const res = await apiFetch('/api/auth/login', {
                    method: 'POST',
                    body: { role, password: input.value },
                });
                saveToken(role, res.access_token, res.expires_at);
                overlay.remove();
                delete pendingLogins[role];
                resolve();
            } catch (err) {
                error.textContent = err.message;
                submit.disabled = false;
                submit.textContent = 'Log in';
                input.select();
            }
        });
    });
    return pendingLogins[role];
}

/** Adds a "Log out" button to `container`. */
export function addLogoutButton(container, role) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Log out';
    btn.style.cssText = 'margin-left:12px;padding:6px 14px;border-radius:20px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:#ccc;cursor:pointer;font-size:0.85rem;';
    btn.addEventListener('click', () => {
        clearToken(role);
        window.location.reload();
    });
    container.appendChild(btn);
}

/** Wraps a staff API call: on 401 asks the user to log in again and retries once. */
export async function staffFetch(role, title, path, options = {}) {
    try {
        return await apiFetch(path, { ...options, role });
    } catch (err) {
        if (err.status !== 401) throw err;
        await ensureLoggedIn(role, title);
        return apiFetch(path, { ...options, role });
    }
}
