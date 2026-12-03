/**
 * R MART Smart Kirana POS — Main Application Controller & Router
 */

import { el, clearNode, getISTParts } from './utils.js';
import { openDB, runRetentionCleanup } from './db.js';
import { renderDashboardView } from './views/dashboard.js';
import { renderBillingView } from './views/billing.js';
import { renderProductsView } from './views/products.js';
import { renderInventoryView } from './views/inventory.js';
import { renderCustomersView } from './views/customers.js';
import { renderBillsView } from './views/bills.js';
import { renderReportsView } from './views/reports.js';
import { renderSettingsView } from './views/settings.js';
import { renderBackupView } from './views/backup.js';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: '📊', bottom: true },
  { id: 'billing', label: 'New Billing', icon: '🧾', bottom: true },
  { id: 'products', label: 'Products', icon: '📦', bottom: true },
  { id: 'inventory', label: 'Inventory', icon: '🏬', bottom: true },
  { id: 'customers', label: 'Customers', icon: '👥', bottom: false },
  { id: 'bills', label: 'Bill History', icon: '🗂️', bottom: false },
  { id: 'reports', label: 'Sales Reports', icon: '📈', bottom: false },
  { id: 'settings', label: 'Settings', icon: '⚙️', bottom: false },
  { id: 'backup', label: 'Backup & Restore', icon: '💾', bottom: false }
];

const RETENTION_BEFORE_VIEWS = new Set(['bills', 'customers', 'reports', 'dashboard']);

let currentView = 'dashboard';

async function navigate(viewId, params = {}) {
  const target = NAV_ITEMS.find((n) => n.id === viewId) ? viewId : 'dashboard';
  currentView = target;

  const viewContainer = document.getElementById('viewContainer');
  if (typeof viewContainer._cleanup === 'function') {
    viewContainer._cleanup();
    viewContainer._cleanup = null;
  }

  // Close mobile sidebar if open
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarBackdrop').classList.remove('open');

  // Update active nav states
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === target);
  });

  const navMeta = NAV_ITEMS.find((n) => n.id === target);
  document.getElementById('pageTitle').textContent = navMeta ? navMeta.label : 'R MART';

  // Enforce 30-day retention before opening history, customers, reports, or dashboard
  if (RETENTION_BEFORE_VIEWS.has(target)) {
    await runRetentionCleanup();
  }

  switch (target) {
    case 'dashboard':
      await renderDashboardView(viewContainer, params, navigate);
      break;
    case 'billing':
      await renderBillingView(viewContainer, params, navigate);
      break;
    case 'products':
      await renderProductsView(viewContainer, params, navigate);
      break;
    case 'inventory':
      await renderInventoryView(viewContainer, params, navigate);
      break;
    case 'customers':
      await renderCustomersView(viewContainer, params, navigate);
      break;
    case 'bills':
      await renderBillsView(viewContainer, params, navigate);
      break;
    case 'reports':
      await renderReportsView(viewContainer, params, navigate);
      break;
    case 'settings':
      await renderSettingsView(viewContainer, params, navigate);
      break;
    case 'backup':
      await renderBackupView(viewContainer, params, navigate);
      break;
  }
}

function setupNavigation() {
  const navList = document.getElementById('navList');
  const bottomNav = document.getElementById('bottomNav');
  clearNode(navList);
  clearNode(bottomNav);

  for (const item of NAV_ITEMS) {
    const btn = el('button', {
      type: 'button',
      className: 'nav-btn',
      dataset: { nav: item.id },
      onClick: () => navigate(item.id)
    }, el('span', {}, item.icon), el('span', {}, item.label));
    navList.appendChild(el('li', {}, btn));

    if (item.bottom) {
      const bBtn = el('button', {
        type: 'button',
        className: 'bottom-nav-btn',
        dataset: { nav: item.id },
        onClick: () => navigate(item.id)
      }, el('span', { style: 'font-size:1.1rem;' }, item.icon), el('span', {}, item.label));
      bottomNav.appendChild(bBtn);
    }
  }

  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  const toggleBtn = document.getElementById('menuToggleBtn');

  toggleBtn.addEventListener('click', () => {
    sidebar.classList.toggle('open');
    backdrop.classList.toggle('open');
  });
  backdrop.addEventListener('click', () => {
    sidebar.classList.remove('open');
    backdrop.classList.remove('open');
  });
}

function setupStatusIndicators() {
  const istEl = document.getElementById('istDateBadge');
  const netEl = document.getElementById('networkStatusPill');

  const updateIST = () => {
    const ist = getISTParts();
    istEl.textContent = `IST: ${ist.dateDisplay} ${ist.timeDisplay}`;
  };
  updateIST();
  setInterval(updateIST, 30000);

  const updateNet = () => {
    const online = navigator.onLine;
    netEl.textContent = online ? 'Online' : 'Offline Mode';
    netEl.classList.toggle('offline', !online);
  };
  updateNet();
  window.addEventListener('online', updateNet);
  window.addEventListener('offline', updateNet);
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service Worker registration failed:', err);
      });
    });
  }
}

async function bootstrap() {
  setupNavigation();
  setupStatusIndicators();
  registerServiceWorker();

  try {
    await openDB();
    await runRetentionCleanup();
    await navigate('dashboard');
  } catch (err) {
    const vc = document.getElementById('viewContainer');
    clearNode(vc);
    vc.appendChild(
      el('div', { className: 'alert alert-danger' },
        `Database initialization failed: ${err?.message || 'Unknown error'}`
      )
    );
  }
}

bootstrap();
