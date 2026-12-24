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
let polling = false;

function renderOrders(orders, errorMessage) {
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
    container.innerHTML = html;
}

async function fetchOrders() {
    if (polling) return; // never overlap polls
    polling = true;
    try {
        const orders = await staffFetch(ROLE, TITLE, '/api/orders?status=pending,preparing,ready_for_waiter');
        orders.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))); // oldest first
        renderOrders(orders);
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
