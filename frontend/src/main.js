// QuickDine Main Javascript (home page)
import { loadMenu } from './api.js';
import { attachAddToCart, dishCardHtml, showMenuError } from './menu.js';

// Menu IDs featured on the home page (see backend INITIAL_MENU)
const SIGNATURE_IDS = ['menu-4', 'menu-13', 'menu-14', 'menu-15'];

const initHome = () => {
    const featuresSection = document.querySelector('.features');

    if (featuresSection) {
        featuresSection.innerHTML = `
            <h2 class="section-title animate-up">Signature Dishes</h2>
            <div class="cards-container"></div>`;
        const container = featuresSection.querySelector('.cards-container');
        let dishes = [];

        attachAddToCart(container, () => dishes);

        const load = async () => {
            try {
                const menu = await loadMenu();
                dishes = SIGNATURE_IDS.map(id => menu.find(d => d.id === id)).filter(Boolean);
                if (dishes.length === 0) dishes = menu.slice(0, 4);
                container.innerHTML = dishes.map((d, i) => dishCardHtml(d, i + 1, 0.2)).join('');
            } catch (err) {
                showMenuError(container, err, load);
            }
        };
        load();
    }

    const viewMenuBtn = document.getElementById('view-menu-btn');
    if (viewMenuBtn) viewMenuBtn.addEventListener('click', () => { window.location.href = '/menu.html'; });

    const bookTableBtn = document.getElementById('book-table-btn');
    if (bookTableBtn) bookTableBtn.addEventListener('click', () => { window.location.href = '/reservations.html'; });
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHome);
} else {
    initHome();
}
