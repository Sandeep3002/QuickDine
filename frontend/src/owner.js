// owner.js - owner dashboard (requires owner login)
import { escapeHtml, formatRupees, statusLabel } from './api.js';
import { staffFetch } from './staff-auth.js';

const ROLE = 'owner';
const TITLE = 'Owner Login';
const CANCELLABLE = new Set(['pending', 'preparing', 'ready_for_waiter']);
const KNOWN_STATUSES = new Set(['pending', 'preparing', 'ready_for_waiter', 'served', 'bill_requested', 'paid', 'cancelled']);

const api = (path, options) => staffFetch(ROLE, TITLE, path, options);

const tablesEl = document.getElementById('tables');
const modal = document.getElementById('detail-modal');
const modalTitle = document.getElementById('modal-title');
const modalBody = document.getElementById('modal-body');

let prevNeedsBill = {};
let firstLoad = true;
let loading = false;
let openTable = null;

/* ========== Toast + chime ========== */
function playChime() {
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.6);
        osc.onended = () => ctx.close();
    } catch (e) {
        console.warn('Chime blocked by browser', e);
    }
}

function showToast(message) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = 'toast';
    const icon = document.createElement('span');
    icon.textContent = '🔔';
    const text = document.createElement('span');
    text.textContent = message;
    toast.append(icon, text);
    container.appendChild(toast);
    playChime();
    setTimeout(() => {
        toast.classList.add('hide');
        setTimeout(() => toast.remove(), 300);
    }, 6000);
}

/* ========== Tables grid ========== */
function renderTables(tables, errorMessage) {
    let totalOccupied = 0, totalOrders = 0, totalRevenue = 0;
    const needsBill = {};
    let html = errorMessage
        ? `<p role="alert" style="grid-column: 1 / -1; color: #ff6b81;">${escapeHtml(errorMessage)}</p>`
        : '';

    tables.forEach(t => {
        const occupied = Boolean(t.is_occupied);
        if (occupied) totalOccupied++;
        totalOrders += Number(t.active_order_count) || 0;
        totalRevenue += Number(t.total_unpaid_amount) || 0;
        const table = escapeHtml(t.table_number);

        html += `
        <div class="table-card ${occupied ? 'occupied' : 'free'}">
          <div class="table-card-header">
            <span class="table-name">🪑 Table ${table}</span>
            <div>
              ${t.needs_bill ? '<span class="status-pill" style="background: rgba(255, 107, 107, 0.2); color: #ff6b6b; border: 1px solid rgba(255, 107, 107, 0.4); margin-right: 5px; animation: pulse 1s infinite;">🧾 BILL REQUESTED</span>' : ''}
              <span class="status-pill ${occupied ? 'busy' : 'free-pill'}">${occupied ? 'Occupied' : 'Free'}</span>
            </div>
          </div>
          <div class="table-info">
            <span>Active orders: <b>${escapeHtml(t.active_order_count)}</b></span>
            <span class="amount">${formatRupees(t.total_unpaid_amount)}</span>
          </div>
          ${occupied ? `<button class="detail-btn" data-table="${table}">View Orders</button>` : ''}
        </div>`;

        if (t.needs_bill) {
            needsBill[t.table_number] = true;
            if (!prevNeedsBill[t.table_number] && !firstLoad) showToast(`Table ${t.table_number} is asking for the bill!`);
        }
    });

    tablesEl.innerHTML = html;
    prevNeedsBill = needsBill;
    firstLoad = false;

    document.getElementById('stat-occupied').textContent = String(totalOccupied);
    document.getElementById('stat-orders').textContent = String(totalOrders);
    document.getElementById('stat-revenue').textContent = formatRupees(totalRevenue);
}

async function loadTables() {
    if (loading) return; // never overlap polls
    loading = true;
    try {
        const tables = await api('/api/tables');
        renderTables(Array.isArray(tables) ? tables : []);
        if (openTable !== null) await renderTableDetail(openTable, { quiet: true });
    } catch (err) {
        renderTables([], `Could not load tables: ${err.message}`);
    } finally {
        loading = false;
    }
}

/* ========== Table detail modal ========== */
async function renderTableDetail(tableNumber, { quiet = false } = {}) {
    let data;
    try {
        data = await api(`/api/tables/${encodeURIComponent(tableNumber)}`);
    } catch (err) {
        if (!quiet) modalBody.innerHTML = `<div class="empty-msg">Could not load orders: ${escapeHtml(err.message)}</div>`;
        return;
    }
    if (openTable !== tableNumber) return; // modal was closed or switched meanwhile

    modalTitle.textContent = `Table ${data.table_number} – Orders`;
    const orders = data.orders || [];

    if (orders.length === 0) {
        modalBody.innerHTML = '<div class="empty-msg">No unpaid orders for this table.</div>';
        return;
    }

    let html = '';
    orders.forEach(order => {
        const statusClass = KNOWN_STATUSES.has(order.status) ? order.status : 'pending';
        const items = (order.items || []).map(it => `
            <div class="order-item-row">
              <span>${escapeHtml(it.quantity)}× ${escapeHtml(it.title)}</span>
              <span>${escapeHtml(it.price)}</span>
            </div>`).join('');
        html += `
          <div class="order-card">
            <div class="order-card-header">
              <span class="order-id">Order ${escapeHtml(order.id)}</span>
              <span class="order-status-pill ${statusClass}">${escapeHtml(statusLabel(order.status))}${order.bill_requested ? ' · bill requested' : ''}</span>
            </div>
            ${items}
            <div class="order-item-row" style="border-top:1px solid rgba(255,255,255,0.06); padding-top:6px; margin-top:4px;">
              <span style="font-weight:600;">Subtotal</span>
              <span style="font-weight:600; color:#ffa502;">${formatRupees(order.total_amount)}</span>
            </div>
            <div class="order-time">Placed at: ${escapeHtml(new Date(order.created_at).toLocaleTimeString())}
              ${CANCELLABLE.has(order.status) ? `<button class="cancel-order-btn" data-order-id="${escapeHtml(order.id)}" style="float:right; background:none; border:1px solid #ff6b6b; color:#ff6b6b; border-radius:6px; padding:2px 10px; cursor:pointer;">Cancel order</button>` : ''}
            </div>
          </div>`;
    });

    html += `
      <div class="modal-total" style="flex-direction: column;">
        <div style="display:flex; justify-content:space-between; width:100%; align-items:center; margin-bottom:12px;">
          <span>Total Bill</span>
          <span class="total-amount">${formatRupees(data.total_bill)}</span>
        </div>
        <button id="clear-table-btn" style="width:100%; padding:12px; background:linear-gradient(135deg, #2ed573, #27c261); color:#fff; border:none; border-radius:8px; font-weight:800; font-size:1.05rem; cursor:pointer;">
          💰 Mark Paid & Clear Table ${escapeHtml(data.table_number)}
        </button>
        <div id="modal-error" role="alert" style="color:#ff6b81; margin-top:8px; font-size:0.9rem;"></div>
      </div>`;

    modalBody.innerHTML = html;
}

function showTableDetail(tableNumber) {
    openTable = String(tableNumber);
    modalTitle.textContent = `Table ${openTable} – Orders`;
    modalBody.innerHTML = '<div class="empty-msg">Loading…</div>';
    modal.style.display = 'flex';
    renderTableDetail(openTable);
}

function closeModal() {
    modal.style.display = 'none';
    openTable = null;
}

function modalError(message) {
    const el = document.getElementById('modal-error');
    if (el) el.textContent = message;
    else alert(message);
}

async function settleTable(btn) {
    const table = openTable;
    btn.textContent = 'Clearing Table...';
    btn.disabled = true;
    try {
        await api(`/api/tables/${encodeURIComponent(table)}/settle`, { method: 'POST' });
        closeModal();
        await loadTables();
    } catch (err) {
        btn.textContent = `💰 Mark Paid & Clear Table ${table}`;
        btn.disabled = false;
        modalError(`Could not clear table: ${err.message}`);
    }
}

async function cancelOrder(btn) {
    const orderId = btn.getAttribute('data-order-id');
    if (!confirm(`Cancel order ${orderId}?`)) return;
    btn.disabled = true;
    try {
        await api(`/api/orders/${encodeURIComponent(orderId)}/status`, { method: 'PUT', body: { status: 'cancelled' } });
        await renderTableDetail(openTable);
        loadTables();
    } catch (err) {
        btn.disabled = false;
        modalError(`Could not cancel order: ${err.message}`);
    }
}

/* ========== Events ========== */
tablesEl.addEventListener('click', e => {
    const btn = e.target.closest('.detail-btn');
    if (btn) showTableDetail(btn.dataset.table);
});

modalBody.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    if (btn.id === 'clear-table-btn') settleTable(btn);
    else if (btn.classList.contains('cancel-order-btn')) cancelOrder(btn);
});

document.querySelector('.close-modal').addEventListener('click', closeModal);
modal.addEventListener('click', e => {
    if (e.target === modal) closeModal();
});

loadTables();
setInterval(loadTables, 4000);
