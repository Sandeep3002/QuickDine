// qrcodes.js - printable QR cards, one per table
import { SITE_BASE, TABLE_COUNT } from './api.js';

const grid = document.getElementById('qr-grid');

for (let i = 1; i <= TABLE_COUNT; i++) {
    const targetUrl = `${SITE_BASE}/menu.html?table=${i}`;

    const card = document.createElement('div');
    card.className = 'qr-card';

    const title = document.createElement('h2');
    title.textContent = `Table #${i}`;

    const img = document.createElement('img');
    img.className = 'qr-img';
    img.alt = `Table ${i} QR Code`;
    img.src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(targetUrl)}`;

    const url = document.createElement('div');
    url.className = 'qr-url';
    url.textContent = targetUrl;

    card.append(title, img, url);
    grid.appendChild(card);
}
