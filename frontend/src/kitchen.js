// kitchen.js - kitchen dashboard (requires kitchen login)
import { escapeHtml, statusLabel } from './api.js';
import { staffFetch } from './staff-auth.js';

const ROLE = 'kitchen';
const TITLE = 'Kitchen Login';

const NEXT_ACTION = {
    pending: { status: 'preparing', label: 'Start Preparing', style: '' },
    preparing: { status: 'ready_for_waiter', label: 'Ready for Waiter', style: 'background: #28a745; box-shadow: none;' },
    ready_for_waiter: { status: 'served', label: 'Mark as Served', style: '', secondary: true },
};

const BADGE_CLASS = { pending: 'status-pending', preparing: 'status-preparing', ready_for_waiter: 'status-ready' };

const container = document.getElementById('orders-container');
const busy = new Set(); // order IDs with a status update in flight
const seenPaid = new Set(); // paid order IDs already announced
let firstLoad = true;
let polling = false;

const RECENT_PAID_LIMIT = 8;

// Owner settled a table: orders turn 'paid'; group them per table for the kitchen's cleared list
function groupPaidByTable(paidOrders) {
    const groups = new Map();
    paidOrders
        .slice()
        .sort((a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at)))
        .forEach(order => {
            // One settle call marks all of a table's orders paid within the same second
            const key = `${order.table_number}|${String(order.updated_at || '').slice(0, 19)}`;
            if (!groups.has(key)) groups.set(key, { table: order.table_number, time: order.updated_at || order.created_at, orders: [] });
            groups.get(key).orders.push(order);
        });
    return [...groups.values()].slice(0, RECENT_PAID_LIMIT);
}

function showToast(message) {
    let host = document.getElementById('kitchen-toasts');
    if (!host) {
        host = document.createElement('div');
        host.id = 'kitchen-toasts';
        host.style.cssText = 'position: fixed; top: 90px; right: 20px; z-index: 4000; display: flex; flex-direction: column; gap: 10px;';
        document.body.appendChild(host);
    }
    const toast = document.createElement('div');
    toast.style.cssText = 'background: rgba(46, 213, 115, 0.95); color: #0b0d12; font-weight: 700; padding: 12px 18px; border-radius: 12px; box-shadow: 0 8px 25px rgba(0,0,0,0.4);';
    toast.textContent = message;
    host.appendChild(toast);
    setTimeout(() => toast.remove(), 6000);
}

function renderPaid(paidOrders) {
    const groups = groupPaidByTable(paidOrders);
    let html = '<h2 style="color: white; width: 100%; grid-column: 1 / -1; margin-top: 30px;">Paid &amp; Cleared Tables</h2>';
    if (groups.length === 0) {
        return html + '<p style="color: var(--text-muted); grid-column: 1 / -1;">No tables have been settled yet.</p>';
    }
    groups.forEach(group => {
        const items = group.orders.flatMap(o => o.items || []).map(item => `
            <li style="color: #bbb;"><span style="font-weight: bold;">${escapeHtml(item.quantity)}x</span> ${escapeHtml(item.title)}</li>`).join('');
        html += `
            <div class="order-card" style="opacity: 0.85; border-color: rgba(46, 213, 115, 0.4);">
                <div class="order-header">
                    <div>
                        <h3 style="margin: 0; color: white;">Table #${escapeHtml(group.table)}</h3>
                        <small style="color: var(--text-muted);">${escapeHtml(group.orders.length)} order(s) · ${escapeHtml(new Date(group.time).toLocaleTimeString())}</small>
                    </div>
                    <span class="status-badge" style="background: rgba(46, 213, 115, 0.2); color: #2ed573; border: 1px solid #2ed573;">PAID · TABLE CLEARED</span>
                </div>
                <ul class="item-list">${items}</ul>
            </div>`;
    });
    return html;
}

function renderOrders(orders, errorMessage, paidOrders = []) {
    let html = '<h2 style="color: white; width: 100%; grid-column: 1 / -1;">Active Orders</h2>';
    if (errorMessage) {
        html += `<p role="alert" style="grid-column: 1 / -1; color: #ff6b81;">${escapeHtml(errorMessage)}</p>`;
    }
    if (orders.length === 0 && !errorMessage) {
        html += '<p style="color: var(--text-muted);">No active orders at the moment.</p>';
    }

    orders.forEach(order => {
        const action = NEXT_ACTION[order.status];
        const items = (order.items || []).map(item => `
            <li style="color: #eee;">
                <span style="font-weight: bold; color: var(--primary);">${escapeHtml(item.quantity)}x</span> ${escapeHtml(item.title)}
                ${item.note ? `<div style="color: #ffc107; font-size: 0.85rem;">Note: ${escapeHtml(item.note)}</div>` : ''}
            </li>`).join('');

        html += `
            <div class="order-card">
                <div class="order-header">
                    <div>
                        <h3 style="margin: 0; color: white;">Table #${escapeHtml(order.table_number)}</h3>
                        <small style="color: var(--text-muted);">${escapeHtml(order.id)} · ${escapeHtml(new Date(order.created_at).toLocaleTimeString())}</small>
                    </div>
                    <span class="status-badge ${BADGE_CLASS[order.status] || 'status-pending'}">${escapeHtml(statusLabel(order.status).toUpperCase())}</span>
                </div>
                <ul class="item-list">${items}</ul>
                ${order.special_instructions ? `<p style="color: #ffc107; margin-top: 10px;">Kitchen note: ${escapeHtml(order.special_instructions)}</p>` : ''}
                <div class="actions">
                    ${action ? `<button class="cta-btn ${action.secondary ? 'secondary-btn' : 'primary-btn'} status-action-btn" data-order-id="${escapeHtml(order.id)}" data-status="${action.status}" style="font-size: 0.9rem; padding: 8px 15px; ${action.style}" ${busy.has(order.id) ? 'disabled' : ''}>${action.label}</button>` : ''}
                </div>
            </div>`;
    });
    container.innerHTML = html + renderPaid(paidOrders);
}

async function fetchOrders() {
    if (polling) return; // never overlap polls
    polling = true;
    try {
        const all = await staffFetch(ROLE, TITLE, '/api/orders?status=pending,preparing,ready_for_waiter,paid');
        const orders = all.filter(o => o.status !== 'paid');
        const paid = all.filter(o => o.status === 'paid');
        orders.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))); // oldest first

        const newlyPaidTables = new Set();
        paid.forEach(o => {
            if (!seenPaid.has(o.id) && !firstLoad) newlyPaidTables.add(o.table_number);
            seenPaid.add(o.id);
        });
        newlyPaidTables.forEach(t => showToast(`Table ${t} has paid – table cleared`));
        firstLoad = false;

        renderOrders(orders, null, paid);
    } catch (err) {
        renderOrders([], `Could not load orders: ${err.message}`);
    } finally {
        polling = false;
    }
}

async function updateStatus(btn) {
    const orderId = btn.getAttribute('data-order-id');
    const status = btn.getAttribute('data-status');
    busy.add(orderId);
    btn.disabled = true;
    try {
        await staffFetch(ROLE, TITLE, `/api/orders/${encodeURIComponent(orderId)}/status`, {
            method: 'PUT',
            body: { status },
        });
    } catch (err) {
        alert(`Could not update order ${orderId}: ${err.message}`);
    } finally {
        busy.delete(orderId);
        fetchOrders();
    }
}

container.addEventListener('click', (e) => {
    const btn = e.target.closest('.status-action-btn');
    if (btn && !btn.disabled) updateStatus(btn);
});

fetchOrders();
setInterval(fetchOrders, 3000);
