// cart.js - QR Code Table Ordering & Cart System
import {
    apiFetch, escapeHtml, formatRupees, priceToInt, parseTable, randomId,
    SITE_BASE, TABLE_COUNT,
} from './api.js';

const qrImageUrl = (data, size = 180) =>
    `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(data)}`;

const STATUS_BADGES = {
    pending: ['#ffc107', 'rgba(255,193,7,0.15)', '🕒 Pending'],
    preparing: ['#3498db', 'rgba(52,152,219,0.15)', '👨‍🍳 Preparing'],
    ready_for_waiter: ['#2ed573', 'rgba(46,213,115,0.2)', '🔔 Ready to Serve!'],
    served: ['#95a5a6', 'rgba(255,255,255,0.08)', '✅ Served'],
    bill_requested: ['#95a5a6', 'rgba(255,255,255,0.08)', '✅ Served'],
};

const initCart = () => {
    if (document.getElementById('cart-modal')) return;

    // Table number comes from the QR code (?table=5) or the last valid table used on this device
    const urlParams = new URLSearchParams(window.location.search);
    const tableFromUrl = parseTable(urlParams.get('table'));
    if (tableFromUrl) localStorage.setItem('quickdine_qr_scanned', 'true');

    // sessionStorage is per browser tab, so a second table's QR opened in another tab can't take over this one
    let currentTable = tableFromUrl
        || parseTable(sessionStorage.getItem('quickdine_table'))
        || parseTable(localStorage.getItem('quickdine_table'));
    if (currentTable) {
        sessionStorage.setItem('quickdine_table', String(currentTable));
        localStorage.setItem('quickdine_table', String(currentTable));
    } else {
        localStorage.removeItem('quickdine_table');
    }

    // A scanned QR locks the table (no table picker)
    const isQrScanned = Boolean(tableFromUrl || (currentTable && localStorage.getItem('quickdine_qr_scanned')));

    const tableText = () => (currentTable ? `Table #${currentTable}` : 'Select table');
    const tableUrl = () => `${SITE_BASE}/menu.html?table=${currentTable || 1}`;

    document.body.insertAdjacentHTML('beforeend', `
    <div id="cart-modal" class="modal-overlay hidden" style="z-index: 3000;">
      <div id="cart-modal-content" class="modal-content" style="max-width: 850px; width: 90%; color: white; transition: all 0.3s ease;">
        <div id="cart-modal-body"></div>
      </div>
    </div>

    <div id="qr-modal" class="modal-overlay hidden" style="z-index: 3005;">
      <div class="modal-content" style="max-width: 480px; color: white; text-align: center;">
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 15px; margin-bottom: 20px;">
            <h2 style="margin: 0; font-size: 1.6rem; color: #fff;">📱 Table QR Ordering</h2>
            <button id="close-qr-modal-btn" style="background: none; border: none; color: var(--text-muted); font-size: 1.8rem; cursor: pointer;">&times;</button>
        </div>
        <p style="color: var(--text-muted); font-size: 0.95rem; margin-bottom: 20px;">
            Scan the QR code at your dining table to browse the menu and order directly to your table!
        </p>
        <div style="background: #ffffff; padding: 15px; border-radius: 16px; display: inline-block; box-shadow: 0 10px 30px rgba(0,0,0,0.5); margin-bottom: 20px;">
            <img id="qr-code-img" alt="Table QR Code" style="width: 180px; height: 180px; display: block;" />
            <div id="qr-target-url" style="font-size: 0.75rem; color: #555; margin-top: 8px; word-break: break-all; max-width: 200px; font-weight: 500;"></div>
        </div>
        <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 15px; margin-bottom: 20px;">
            <p style="margin: 0 0 10px 0; font-weight: 600; font-size: 1.1rem; color: var(--primary);">Active Table: <span id="modal-active-table" style="color: #fff;"></span></p>
            <p style="margin: 0; color: var(--text-muted); font-size: 0.85rem;">Select your table below:</p>
            <div id="table-select-grid" style="display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-top: 12px;"></div>
        </div>
        <button id="confirm-table-btn" class="cta-btn primary-btn" style="width: 100%; font-size: 1rem; padding: 12px;">
            Done / Continue Ordering
        </button>
      </div>
    </div>`);

    if (!document.getElementById('header-table-badge')) {
        document.body.insertAdjacentHTML('beforeend', `
        <div id="header-table-badge" style="position: fixed; bottom: 30px; left: 30px; z-index: 2000; display: inline-flex; align-items: center; gap: 8px; background: rgba(20, 22, 32, 0.85); border: 1px solid rgba(255,255,255,0.15); border-radius: 40px; padding: 10px 20px; cursor: ${isQrScanned ? 'default' : 'pointer'}; transition: all 0.3s ease; box-shadow: 0 8px 25px rgba(0,0,0,0.5); backdrop-filter: blur(10px);">
            <span style="width: 10px; height: 10px; background: #2ed573; border-radius: 50%; display: inline-block; box-shadow: 0 0 10px #2ed573;"></span>
            <span id="header-table-name" style="font-size: 1.05rem; font-weight: 600; color: #fff;"></span>
            ${isQrScanned ? '' : '<span style="font-size: 0.95rem; color: var(--primary); font-weight: bold;">QR 📱</span>'}
        </div>`);
    }

    const cartModal = document.getElementById('cart-modal');
    const qrModal = document.getElementById('qr-modal');

    // Each table keeps its own cart, so tables opened on the same device never share or clear each other's items.
    const cartKey = (table) => `quickdine_cart_table_${table || 'none'}`;

    // Cart lines: { menu_id, title, price, quantity }. Old carts without menu_id are discarded.
    const loadCart = (table) => {
        try {
            const saved = JSON.parse(localStorage.getItem(cartKey(table)) || '[]');
            if (Array.isArray(saved)) {
                return saved.filter(i => i && typeof i.menu_id === 'string' && Number.isInteger(i.quantity) && i.quantity > 0);
            }
        } catch (e) {
            console.warn('Discarding unreadable saved cart', e);
        }
        return [];
    };
    let cart = loadCart(currentTable);
    localStorage.removeItem('quickdine_cart'); // old shared cart from before per-table carts
    localStorage.removeItem('quickdine_placed_orders');
    localStorage.removeItem('quickdine_all_orders');

    let isOrderConfirmed = false;
    let isSubmitting = false;
    // Idempotency key for the current cart; reused on retry so the kitchen never gets duplicates
    let pendingRequestId = null;
    let liveOrders = [];
    let liveError = null;
    let refreshSeq = 0;

    const updateTableLabels = () => {
        const text = tableText();
        const headerName = document.getElementById('header-table-name');
        if (headerName) headerName.textContent = text;
        const modalActive = document.getElementById('modal-active-table');
        if (modalActive) modalActive.textContent = text;
        const qrImg = document.getElementById('qr-code-img');
        if (qrImg) qrImg.src = qrImageUrl(tableUrl());
        const qrTarget = document.getElementById('qr-target-url');
        if (qrTarget) qrTarget.textContent = tableUrl();
    };

    const renderTableSelector = () => {
        const grid = document.getElementById('table-select-grid');
        if (!grid) return;
        let html = '';
        for (let i = 1; i <= TABLE_COUNT; i++) {
            const active = i === currentTable;
            html += `<button class="table-btn" data-table="${i}" style="padding: 8px 0; border-radius: 8px; border: 1px solid ${active ? 'var(--primary)' : 'rgba(255,255,255,0.15)'}; background: ${active ? 'var(--primary)' : 'rgba(255,255,255,0.05)'}; color: white; font-weight: 600; font-size: 0.9rem; cursor: pointer; transition: all 0.2s ease;">#${i}</button>`;
        }
        grid.innerHTML = html;
    };

    const switchTable = (newTable) => {
        const table = parseTable(newTable);
        if (!table) return;
        currentTable = table;
        cart = loadCart(table);
        pendingRequestId = null;
        updateHeaderBadge();
        sessionStorage.setItem('quickdine_table', String(table));
        localStorage.setItem('quickdine_table', String(table));
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.set('table', String(table));
        window.history.replaceState({}, '', newUrl);
        liveOrders = [];
        updateTableLabels();
        renderTableSelector();
    };

    const saveCart = () => {
        localStorage.setItem(cartKey(currentTable), JSON.stringify(cart));
        pendingRequestId = null;
        updateHeaderBadge();
    };

    const updateHeaderBadge = () => {
        const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);
        document.querySelectorAll('.header-cart-count').forEach(countEl => {
            countEl.style.display = totalItems > 0 ? 'flex' : 'none';
            countEl.textContent = String(totalItems);
        });
    };

    const statusBadge = (status) => {
        const [color, bg, label] = STATUS_BADGES[status] || STATUS_BADGES.pending;
        return `<span style="color: ${color}; font-weight: 700; font-size: 0.85rem; background: ${bg}; padding: 4px 10px; border-radius: 12px; border: 1px solid ${color}55;">${label}</span>`;
    };

    const fetchLiveOrders = async () => {
        if (!currentTable) {
            liveOrders = [];
            return;
        }
        const seq = ++refreshSeq;
        const table = currentTable;
        try {
            const orders = await apiFetch(`/api/tables/${table}/orders`);
            if (seq !== refreshSeq || table !== currentTable) return; // a newer refresh superseded this one
            liveOrders = Array.isArray(orders) ? orders : [];
            liveError = null;
        } catch (err) {
            if (seq !== refreshSeq) return;
            liveError = err.message;
        }
    };

    // ── Main cart view ──────────────────────────────────────────────────────
    const renderCartView = () => {
        if (isOrderConfirmed) return;
        const body = document.getElementById('cart-modal-body');
        const content = document.getElementById('cart-modal-content');
        const showSplit = liveOrders.length > 0 && cart.length > 0;
        if (content) content.style.maxWidth = showSplit ? '850px' : '500px';

        const liveTotal = liveOrders.reduce((s, o) => s + (Number(o.total_amount) || 0), 0);
        const cartTotal = cart.reduce((s, i) => s + priceToInt(i.price) * i.quantity, 0);
        const billRequested = liveOrders.length > 0 && liveOrders.every(o => o.bill_requested);

        let itemsHtml = '';
        if (cart.length === 0 && liveOrders.length === 0) {
            itemsHtml = '<p style="color: var(--text-muted); text-align: center; font-size: 1.1rem; margin: 40px 0;">Your cart is empty. Scan QR or pick items to order!</p>';
        }

        if (liveOrders.length > 0) {
            itemsHtml += '<div>';
            itemsHtml += '<h3 style="color: #2ed573; margin-top: 0; font-size: 1.05rem; margin-bottom: 12px; border-bottom: 1px solid rgba(46, 213, 115, 0.2); padding-bottom: 5px;">Live Kitchen Status</h3>';
            liveOrders.forEach(order => {
                itemsHtml += `<div style="margin-bottom: 15px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <span style="font-size: 0.85rem; color: var(--text-muted);">Order ${escapeHtml(order.id)} · ${formatRupees(order.total_amount)}</span>
                        ${statusBadge(order.status)}
                    </div>`;
                (order.items || []).forEach(item => {
                    itemsHtml += `
                    <div style="margin-bottom: 8px; background: rgba(255,255,255,0.02); padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05);">
                        <h4 style="margin: 0 0 3px 0; font-size: 1rem; color: #fff;">${escapeHtml(item.title)}</h4>
                        <span style="color: var(--text-muted); font-size: 0.85rem;">Qty: ${escapeHtml(item.quantity)}</span>
                    </div>`;
                });
                itemsHtml += '</div>';
            });
            itemsHtml += '</div>';
        }

        if (cart.length > 0) {
            itemsHtml += `<div><h3 style="color: var(--primary); margin-top: ${showSplit ? '0' : '25px'}; font-size: 1.05rem; margin-bottom: 12px; border-bottom: 1px solid rgba(255, 71, 87, 0.2); padding-bottom: 5px;">New Items to Order</h3>`;
            cart.forEach(item => {
                itemsHtml += `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px; background: rgba(255,255,255,0.03); padding: 15px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.05);">
                    <div>
                        <h4 style="margin: 0 0 5px 0; font-size: 1.05rem;">${escapeHtml(item.title)}</h4>
                        <span style="color: var(--primary); font-weight: bold;">${escapeHtml(item.price)}</span> <span style="color: var(--text-muted);">x ${item.quantity}</span>
                    </div>
                    <button class="remove-item-btn cta-btn secondary-btn" data-menu-id="${escapeHtml(item.menu_id)}" style="padding: 6px 14px; font-size: 0.85rem;">Remove</button>
                </div>`;
            });
            itemsHtml += '</div>';
        }

        let buttonsHtml;
        if (cart.length === 0 && liveOrders.length > 0) {
            buttonsHtml = billRequested
                ? '<button class="cta-btn primary-btn" disabled style="flex: 1; font-size: 1.1rem; opacity: 0.7;">🧾 Bill Requested</button>'
                : `<button id="bring-bill-btn" class="cta-btn primary-btn" style="flex: 1; font-size: 1.1rem; background: #2ed573; border-color: #2ed573; box-shadow: 0 4px 15px rgba(46,213,115,0.4);">Bring the Bill (${formatRupees(liveTotal)})</button>`;
            buttonsHtml += '<button id="close-cart-btn" class="cta-btn secondary-btn" style="flex: 1; font-size: 1.1rem;">Add More Food</button>';
        } else {
            buttonsHtml = `
                <button id="checkout-btn" class="cta-btn primary-btn" style="flex: 1; font-size: 1.1rem;" ${cart.length === 0 || isSubmitting ? 'disabled' : ''}>${isSubmitting ? 'Sending to Kitchen...' : 'Place Table Order'}</button>
                <button id="close-cart-btn" class="cta-btn secondary-btn" style="flex: 1; font-size: 1.1rem;">Add More</button>`;
        }

        const tableBadge = currentTable
            ? `🪑 Table #${currentTable}`
            : '⚠️ No table selected';

        body.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
                <h2 style="color: var(--primary); margin: 0; font-size: 1.8rem;">Your Order</h2>
                <span style="background: rgba(46, 213, 115, 0.15); border: 1px solid #2ed573; color: #2ed573; padding: 4px 12px; border-radius: 20px; font-size: 0.85rem; font-weight: 600;">${tableBadge}</span>
            </div>
            <div id="cart-error" role="alert" style="display: none; background: rgba(255,71,87,0.15); border: 1px solid #ff4757; color: #ff6b81; padding: 10px 14px; border-radius: 10px; margin-bottom: 10px; font-size: 0.9rem;"></div>
            <div id="cart-items" style="margin: 20px 0; max-height: 380px; overflow-y: auto; ${showSplit ? 'display: grid; grid-template-columns: 1fr 1fr; gap: 25px;' : ''}">${itemsHtml}</div>
            <div style="display: flex; justify-content: space-between; font-size: 1.4rem; font-weight: 800; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 15px; margin-bottom: 25px;">
                <span>${cart.length > 0 ? 'New items total:' : 'Table total:'}</span>
                <span style="color: var(--primary);">${formatRupees(cart.length > 0 ? cartTotal : liveTotal)}</span>
            </div>
            <div style="display: flex; gap: 15px;">${buttonsHtml}</div>`;

        if (liveError) showError(`Live status unavailable: ${liveError}`);
        if (!currentTable) showError('Please choose your table (tap the table badge or scan the QR on your table) before ordering.');
    };

    const showError = (message) => {
        const el = document.getElementById('cart-error');
        if (!el) return;
        el.textContent = message;
        el.style.display = 'block';
    };

    const refreshCart = async () => {
        await fetchLiveOrders();
        if (!cartModal.classList.contains('hidden')) renderCartView();
    };

    // ── Actions ─────────────────────────────────────────────────────────────
    const placeOrder = async () => {
        if (cart.length === 0 || isSubmitting) return;
        if (!currentTable) {
            showError('Please choose your table before ordering.');
            if (!isQrScanned) openQRModal();
            return;
        }

        isSubmitting = true;
        renderCartView();
        if (!pendingRequestId) pendingRequestId = randomId();

        const orderTable = currentTable;
        try {
            const order = await apiFetch('/api/orders', {
                method: 'POST',
                body: {
                    table_number: orderTable,
                    items: cart.map(i => ({ menu_id: i.menu_id, quantity: i.quantity })),
                    client_request_id: pendingRequestId,
                },
            });
            cart = [];
            saveCart();
            isSubmitting = false;
            showOrderConfirmation(order);
            fetchLiveOrders();
        } catch (err) {
            isSubmitting = false;
            renderCartView();
            showError(`Order not sent: ${err.message}. Your cart is saved, please try again.`);
        }
    };

    const requestBill = async (btn) => {
        btn.textContent = 'Requesting Bill...';
        btn.disabled = true;
        try {
            const result = await apiFetch(`/api/tables/${currentTable}/bill`, { method: 'POST' });
            localStorage.removeItem('quickdine_qr_scanned');
            const body = document.getElementById('cart-modal-body');
            isOrderConfirmed = true;
            body.innerHTML = `
                <div style="text-align: center; padding: 40px 0;">
                    <div style="font-size: 3.5rem; margin-bottom: 10px;">🧾</div>
                    <h2 style="color: #2ed573; margin: 0 0 10px 0; font-size: 1.8rem; font-weight: 800;">Bill Requested!</h2>
                    <p style="color: #ffffff; font-size: 1.05rem; margin-bottom: 8px;">Our waiter will bring your bill of <strong>${formatRupees(result.total_bill)}</strong> to <strong>Table #${currentTable}</strong> shortly.</p>
                    <p style="color: var(--text-muted); font-size: 0.9rem;">Thank you for dining with us!</p>
                    <button id="reset-session-btn" class="cta-btn primary-btn" style="margin-top: 18px; font-size: 1rem; padding: 10px 22px; background: #3498db; border: none;">Done</button>
                </div>`;
        } catch (err) {
            btn.textContent = 'Bring the Bill';
            btn.disabled = false;
            showError(`Could not request the bill: ${err.message}`);
        }
    };

    const showOrderConfirmation = (order) => {
        isOrderConfirmed = true;
        const body = document.getElementById('cart-modal-body');
        const itemsHtml = (order.items || []).map(item => `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; background: rgba(255,255,255,0.03); padding: 10px 14px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.05);">
                <div>
                    <h4 style="margin: 0 0 2px 0; font-size: 1rem; color: #fff;">${escapeHtml(item.title)}</h4>
                    <span style="color: var(--text-muted); font-size: 0.85rem;">Qty: ${escapeHtml(item.quantity)} × ${escapeHtml(item.price)}</span>
                </div>
                <span style="color: var(--primary); font-weight: 700; font-size: 1rem;">${formatRupees((item.unit_price || priceToInt(item.price)) * item.quantity)}</span>
            </div>`).join('');

        body.innerHTML = `
            <div style="text-align: center; margin-bottom: 18px;">
                <div style="width: 55px; height: 55px; background: rgba(46, 213, 115, 0.15); border: 2px solid #2ed573; color: #2ed573; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1.8rem; margin: 0 auto 12px auto;">✓</div>
                <h2 style="color: #2ed573; margin: 0 0 4px 0; font-size: 1.7rem; font-weight: 800;">Order Sent to Kitchen!</h2>
                <p style="color: var(--text-muted); margin: 0; font-size: 0.9rem;">Order ID: <span style="color: #fff; font-weight: 600;">${escapeHtml(order.id)}</span> • <span style="color: #2ed573; font-weight: 600;">Table #${escapeHtml(order.table_number)}</span></p>
            </div>
            <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 14px; padding: 16px; margin-bottom: 18px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 8px;">
                    <h3 style="margin: 0; font-size: 1.05rem; color: #fff;">Kitchen Receipt Summary</h3>
                    ${statusBadge(order.status)}
                </div>
                <div style="max-height: 220px; overflow-y: auto; padding-right: 4px;">${itemsHtml}</div>
                <div style="display: flex; justify-content: space-between; font-size: 1.25rem; font-weight: 800; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 10px; margin-top: 12px;">
                    <span>Order Total:</span>
                    <span style="color: var(--primary);">${formatRupees(order.total_amount)}</span>
                </div>
            </div>
            <p style="text-align: center; color: var(--text-muted); font-size: 0.88rem; margin-bottom: 18px;">
                ⏱️ Estimated Delivery to <strong>Table #${escapeHtml(order.table_number)}</strong>: <strong style="color: #fff;">15 - 20 mins</strong>. Pay when you ask for the bill.
            </p>
            <button id="confirm-done-btn" class="cta-btn primary-btn" style="width: 100%; font-size: 1.05rem; padding: 12px; background: #2ed573; border: none;">
                Done / Add More Items
            </button>`;
    };

    const closeModal = () => {
        cartModal.classList.add('hidden');
        isOrderConfirmed = false;
    };

    const openCart = (e) => {
        if (e) e.preventDefault();
        isOrderConfirmed = false;
        renderCartView();
        cartModal.classList.remove('hidden');
        refreshCart();
    };

    const openQRModal = () => {
        updateTableLabels();
        renderTableSelector();
        qrModal.classList.remove('hidden');
    };

    // Called by menu pages with a dish from GET /api/menu
    window.addToCart = (dish) => {
        if (!dish || typeof dish.id !== 'string') return;
        const existing = cart.find(item => item.menu_id === dish.id);
        if (existing) existing.quantity = Math.min(existing.quantity + 1, 50);
        else cart.push({ menu_id: dish.id, title: dish.title, price: dish.price, quantity: 1 });
        saveCart();
        isOrderConfirmed = false;
        renderCartView();
        cartModal.classList.remove('hidden');
        refreshCart();
    };

    // ── Event wiring (delegated, so re-renders never stack listeners) ───────
    cartModal.addEventListener('click', (e) => {
        if (e.target === cartModal) return closeModal();
        const target = e.target.closest('button');
        if (!target) return;
        if (target.id === 'close-cart-btn') closeModal();
        else if (target.id === 'checkout-btn') placeOrder();
        else if (target.id === 'bring-bill-btn') requestBill(target);
        else if (target.id === 'confirm-done-btn') { isOrderConfirmed = false; renderCartView(); refreshCart(); }
        else if (target.id === 'reset-session-btn') { closeModal(); window.location.href = 'menu.html'; }
        else if (target.classList.contains('remove-item-btn')) {
            const menuId = target.getAttribute('data-menu-id');
            cart = cart.filter(item => item.menu_id !== menuId);
            saveCart();
            renderCartView();
        }
    });

    document.getElementById('table-select-grid').addEventListener('click', (e) => {
        const btn = e.target.closest('.table-btn');
        if (btn) switchTable(btn.getAttribute('data-table'));
    });

    document.querySelectorAll('.header-cart').forEach(btn => btn.addEventListener('click', openCart));

    const headerTableBadge = document.getElementById('header-table-badge');
    if (headerTableBadge && !isQrScanned) headerTableBadge.addEventListener('click', openQRModal);

    document.getElementById('close-qr-modal-btn').addEventListener('click', () => qrModal.classList.add('hidden'));
    document.getElementById('confirm-table-btn').addEventListener('click', () => {
        qrModal.classList.add('hidden');
        if (!cartModal.classList.contains('hidden')) refreshCart();
    });
    qrModal.addEventListener('click', (e) => {
        if (e.target === qrModal) qrModal.classList.add('hidden');
    });

    updateTableLabels();
    updateHeaderBadge();
    renderCartView();

    // Refresh live kitchen status every 4 seconds while the cart is open
    setInterval(() => {
        if (!cartModal.classList.contains('hidden') && !isOrderConfirmed && !isSubmitting) refreshCart();
    }, 4000);
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCart);
} else {
    initCart();
}
