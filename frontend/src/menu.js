// menu.js - full menu page, loaded from GET /api/menu
import { escapeHtml, loadMenu } from './api.js';

const CATEGORY_LABELS = { indian: '🇮🇳 Indian', chinese: '🥢 Chinese', western: '🍝 Western' };

export function dishCardHtml(dish, i, delayStep = 0.05) {
    const label = CATEGORY_LABELS[dish.category] || dish.category;
    const available = dish.is_available !== false;
    return `
        <div class="card animate-up" style="animation-delay: ${delayStep * (i % 6)}s">
            <div style="overflow: hidden; position: relative;">
                <img src="${escapeHtml(dish.img)}" alt="${escapeHtml(dish.title)}" class="card-img" />
                <span style="position: absolute; top: 12px; right: 12px; background: rgba(15, 16, 20, 0.85); backdrop-filter: blur(5px); color: #fff; padding: 4px 12px; border-radius: 20px; font-size: 0.8rem; font-weight: 600; text-transform: capitalize; border: 1px solid rgba(255,255,255,0.1);">
                    ${escapeHtml(label)}
                </span>
            </div>
            <div class="card-content">
                <h3 class="card-title">${escapeHtml(dish.title)}</h3>
                <p class="card-desc">${escapeHtml(dish.desc)}</p>
                <div class="card-footer">
                    <span class="price">${escapeHtml(dish.price)}</span>
                    <button class="cta-btn primary-btn add-to-order-btn" data-menu-id="${escapeHtml(dish.id)}" ${available ? '' : 'disabled'}>${available ? 'Add to Cart' : 'Unavailable'}</button>
                </div>
            </div>
        </div>`;
}

/** Wires "Add to Cart" buttons inside container (delegated, attached once). */
export function attachAddToCart(container, getDishes) {
    container.addEventListener('click', (e) => {
        const btn = e.target.closest('.add-to-order-btn');
        if (!btn || btn.disabled || btn.textContent !== 'Add to Cart') return;
        const dish = getDishes().find(d => d.id === btn.getAttribute('data-menu-id'));
        if (!dish) return;
        if (window.addToCart) window.addToCart(dish);

        btn.textContent = 'Added ✓';
        btn.style.background = '#2ed573';
        btn.style.boxShadow = '0 4px 15px rgba(46, 213, 115, 0.4)';
        btn.style.transform = 'scale(0.95)';
        setTimeout(() => { btn.style.transform = 'scale(1)'; }, 150);
        setTimeout(() => {
            btn.textContent = 'Add to Cart';
            btn.style.background = '';
            btn.style.boxShadow = '';
        }, 2000);
    });
}

export function showMenuError(container, err, retry) {
    container.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 40px 0;">
            <p style="margin-bottom: 15px;">Could not load the menu: ${escapeHtml(err.message)}</p>
            <button class="cta-btn primary-btn menu-retry-btn">Try again</button>
        </div>`;
    container.querySelector('.menu-retry-btn').addEventListener('click', retry, { once: true });
}

const initMenuPage = () => {
    const menuContainer = document.getElementById('full-menu-container');
    if (!menuContainer) return;

    let allDishes = [];
    let currentCategory = 'all';

    const renderMenu = () => {
        const dishes = currentCategory === 'all'
            ? allDishes
            : allDishes.filter(d => d.category === currentCategory);
        menuContainer.innerHTML = dishes.length
            ? dishes.map((d, i) => dishCardHtml(d, i)).join('')
            : '<p style="grid-column: 1 / -1; text-align: center; color: var(--text-muted);">No dishes in this category yet.</p>';
    };

    const load = async () => {
        menuContainer.innerHTML = '<p style="grid-column: 1 / -1; text-align: center; color: var(--text-muted);">Loading menu…</p>';
        try {
            allDishes = await loadMenu();
            renderMenu();
        } catch (err) {
            showMenuError(menuContainer, err, load);
        }
    };

    attachAddToCart(menuContainer, () => allDishes);

    const filterButtons = document.querySelectorAll('.filter-btn');
    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            filterButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentCategory = btn.getAttribute('data-category') || 'all';
            if (allDishes.length) renderMenu();
        });
    });

    load();
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMenuPage);
} else {
    initMenuPage();
}
