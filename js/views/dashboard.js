/**
 * R MART Smart Kirana POS — Live Dashboard View
 */

import {
  el,
  clearNode,
  round2,
  formatINR,
  getISTParts,
  shiftDateKey
} from '../utils.js';
import { getAllBills, getAllReturns, getAllProducts } from '../db.js';
import { openBillDetailModal } from '../ui-shared.js';

export async function renderDashboardView(container, _params = {}, navigate = () => {}) {
  clearNode(container);

  const todayIST = getISTParts();
  let filterMode = 'today'; // today | yesterday | 7d | 30d | custom
  let customStart = todayIST.dateKey;
  let customEnd = todayIST.dateKey;

  // Filter Bar + Quick Billing CTA
  const filterSelect = el('select', {
    id: 'dashDateFilter',
    className: 'input',
    style: 'max-width:190px;',
    onChange: () => {
      filterMode = filterSelect.value;
      customRangeWrap.style.display = filterMode === 'custom' ? 'flex' : 'none';
      renderData();
    }
  },
    el('option', { value: 'today' }, 'Today'),
    el('option', { value: 'yesterday' }, 'Yesterday'),
    el('option', { value: '7d' }, 'Last 7 Days'),
    el('option', { value: '30d' }, 'Last 30 Days'),
    el('option', { value: 'custom' }, 'Custom Date Range')
  );

  const startInput = el('input', {
    type: 'date',
    className: 'input',
    value: customStart,
    onChange: () => {
      customStart = startInput.value || todayIST.dateKey;
      renderData();
    }
  });
  const endInput = el('input', {
    type: 'date',
    className: 'input',
    value: customEnd,
    onChange: () => {
      customEnd = endInput.value || todayIST.dateKey;
      renderData();
    }
  });
  const customRangeWrap = el('div', { style: 'display:none; gap:8px; align-items:center; flex-wrap:wrap;' },
    startInput,
    el('span', {}, 'to'),
    endInput
  );

  const topBar = el('section', { className: 'card' },
    el('div', { className: 'card-header', style: 'margin-bottom:0;' },
      el('div', {},
        el('div', { style: 'font-weight:800; font-size:1.1rem;' }, `Today (IST): ${todayIST.dateDisplay}`),
        el('div', { className: 'help-text' }, 'R MART — Rakesh Kirana Store, Dumari Bazar')
      ),
      el('div', { className: 'btn-group' },
        filterSelect,
        customRangeWrap,
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => navigate('billing')
        }, '+ Quick Billing')
      )
    )
  );

  const kpiGrid = el('div', { className: 'grid-kpi' });
  const twoCol = el('div', { className: 'grid-2' });
  const recentCard = el('section', { className: 'card' });
  const alertCard = el('section', { className: 'card' });
  twoCol.append(recentCard, alertCard);

  container.append(topBar, kpiGrid, twoCol);

  function getRangeBounds() {
    const t = todayIST.dateKey;
    if (filterMode === 'today') return [t, t];
    if (filterMode === 'yesterday') {
      const y = shiftDateKey(t, -1);
      return [y, y];
    }
    if (filterMode === '7d') return [shiftDateKey(t, -6), t];
    if (filterMode === '30d') return [shiftDateKey(t, -29), t];
    const s = customStart <= customEnd ? customStart : customEnd;
    const e = customStart <= customEnd ? customEnd : customStart;
    return [s, e];
  }

  async function renderData() {
    const [bills, returns, products] = await Promise.all([
      getAllBills(),
      getAllReturns(),
      getAllProducts()
    ]);

    const [startKey, endKey] = getRangeBounds();
    const inRangeBills = bills.filter(
      (b) => b.paymentStatus === 'Paid' && b.dateKey >= startKey && b.dateKey <= endKey
    );
    const inRangeReturns = returns.filter((r) => r.dateKey >= startKey && r.dateKey <= endKey);

    const grossSales = round2(inRangeBills.reduce((s, b) => s + b.grandTotal, 0));
    const totalReturns = round2(inRangeReturns.reduce((s, r) => s + r.totalRefundAmount, 0));
    const netSales = round2(Math.max(0, grossSales - totalReturns));

    const cashSales = round2(
      inRangeBills.filter((b) => b.paymentMethod === 'Cash').reduce((s, b) => s + b.grandTotal, 0)
    );
    const upiSales = round2(
      inRangeBills.filter((b) => b.paymentMethod === 'UPI').reduce((s, b) => s + b.grandTotal, 0)
    );

    const activeProducts = products.filter((p) => p.active !== false);
    const lowStockProducts = activeProducts.filter((p) => p.currentStock <= p.minStockAlert);

    clearNode(kpiGrid);
    const kpis = [
      { label: filterMode === 'today' ? "Today's Total Sales (Net)" : 'Filtered Net Sales', value: formatINR(netSales), cls: 'accent' },
      { label: 'Total Bills', value: String(inRangeBills.length), cls: '' },
      { label: 'Cash Sales (Gross)', value: formatINR(cashSales), cls: '' },
      { label: 'UPI Sales (Gross)', value: formatINR(upiSales), cls: '' },
      { label: 'Total Products', value: String(activeProducts.length), cls: '' },
      { label: 'Low Stock Products', value: String(lowStockProducts.length), cls: lowStockProducts.length > 0 ? 'warn' : '' }
    ];
    for (const k of kpis) {
      kpiGrid.appendChild(
        el('div', { className: `kpi-card ${k.cls}` },
          el('div', { className: 'kpi-label' }, k.label),
          el('div', { className: 'kpi-value' }, k.value)
        )
      );
    }

    // Recent Transactions
    clearNode(recentCard);
    recentCard.appendChild(
      el('div', { className: 'card-header' },
        el('h2', { className: 'card-title' }, 'Recent Transactions'),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          onClick: () => navigate('bills')
        }, 'View All')
      )
    );
    const recent = inRangeBills.slice(0, 8);
    if (recent.length === 0) {
      recentCard.appendChild(el('p', { className: 'help-text' }, 'No paid transactions in selected date range.'));
    } else {
      recentCard.appendChild(
        el('div', { className: 'table-wrap' },
          el('table', {},
            el('thead', {},
              el('tr', {},
                el('th', {}, 'Bill ID'),
                el('th', {}, 'Time'),
                el('th', {}, 'Pay'),
                el('th', { className: 'text-right' }, 'Amount')
              )
            ),
            el('tbody', {},
              ...recent.map((b) =>
                el('tr', {},
                  el('td', {},
                    el('button', {
                      type: 'button',
                      className: 'btn btn-soft btn-sm',
                      onClick: () => openBillDetailModal(b)
                    }, b.billId)
                  ),
                  el('td', {}, `${b.dateDisplay} ${b.timeDisplay}`),
                  el('td', {}, el('span', { className: 'badge badge-green' }, b.paymentMethod)),
                  el('td', { className: 'text-right', style: 'font-weight:700;' }, formatINR(b.grandTotal))
                )
              )
            )
          )
        )
      );
    }

    // Inventory Alerts
    clearNode(alertCard);
    alertCard.appendChild(
      el('div', { className: 'card-header' },
        el('h2', { className: 'card-title' }, 'Inventory Alerts'),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          onClick: () => navigate('inventory')
        }, 'Manage Stock')
      )
    );
    if (lowStockProducts.length === 0) {
      alertCard.appendChild(el('p', { className: 'help-text' }, 'No low-stock alerts right now.'));
    } else {
      alertCard.appendChild(
        el('div', { className: 'table-wrap' },
          el('table', {},
            el('thead', {},
              el('tr', {},
                el('th', {}, 'Product'),
                el('th', { className: 'text-right' }, 'Current'),
                el('th', { className: 'text-right' }, 'Min Alert')
              )
            ),
            el('tbody', {},
              ...lowStockProducts.slice(0, 8).map((p) =>
                el('tr', {},
                  el('td', { style: 'font-weight:600;' }, p.name),
                  el('td', { className: 'text-right' },
                    el('span', { className: 'badge badge-red' }, `${p.currentStock} ${p.stockUnit}`)
                  ),
                  el('td', { className: 'text-right' }, `${p.minStockAlert} ${p.stockUnit}`)
                )
              )
            )
          )
        )
      );
    }
  }

  await renderData();
}
