/**
 * R MART Smart Kirana POS — Daily, Weekly & Monthly Sales Reports
 */

import {
  el,
  clearNode,
  round2,
  round3,
  formatINR,
  getISTParts,
  shiftDateKey,
  formatDateKeyToDisplay
} from '../utils.js';
import { getAllBills, getAllReturns } from '../db.js';

export async function renderReportsView(container) {
  clearNode(container);

  const todayKey = getISTParts().dateKey;
  const weekStartKey = shiftDateKey(todayKey, -6);
  const monthStartKey = shiftDateKey(todayKey, -29);

  const [bills, returns] = await Promise.all([getAllBills(), getAllReturns()]);
  const paidBills = bills.filter((b) => b.paymentStatus === 'Paid');

  function calcPeriodStats(startKey, endKey) {
    const pBills = paidBills.filter((b) => b.dateKey >= startKey && b.dateKey <= endKey);
    const pReturns = returns.filter((r) => r.dateKey >= startKey && r.dateKey <= endKey);
    const gross = round2(pBills.reduce((s, b) => s + b.grandTotal, 0));
    const retAmt = round2(pReturns.reduce((s, r) => s + r.totalRefundAmount, 0));
    const cash = round2(pBills.filter((b) => b.paymentMethod === 'Cash').reduce((s, b) => s + b.grandTotal, 0));
    const upi = round2(pBills.filter((b) => b.paymentMethod === 'UPI').reduce((s, b) => s + b.grandTotal, 0));
    return {
      billCount: pBills.length,
      gross,
      retAmt,
      net: round2(Math.max(0, gross - retAmt)),
      cash,
      upi
    };
  }

  const todayStats = calcPeriodStats(todayKey, todayKey);
  const weekStats = calcPeriodStats(weekStartKey, todayKey);
  const monthStats = calcPeriodStats(monthStartKey, todayKey);

  // Summary KPIs
  const kpiGrid = el('div', { className: 'grid-kpi' },
    el('div', { className: 'kpi-card accent' },
      el('div', { className: 'kpi-label' }, "Today's Net Sales"),
      el('div', { className: 'kpi-value' }, formatINR(todayStats.net)),
      el('div', { className: 'help-text' }, `${todayStats.billCount} Bills | Returns: ${formatINR(todayStats.retAmt)}`)
    ),
    el('div', { className: 'kpi-card' },
      el('div', { className: 'kpi-label' }, "Today's Cash Sales"),
      el('div', { className: 'kpi-value' }, formatINR(todayStats.cash))
    ),
    el('div', { className: 'kpi-card' },
      el('div', { className: 'kpi-label' }, "Today's UPI Sales"),
      el('div', { className: 'kpi-value' }, formatINR(todayStats.upi))
    ),
    el('div', { className: 'kpi-card' },
      el('div', { className: 'kpi-label' }, 'Weekly Sales (7 Days Net)'),
      el('div', { className: 'kpi-value' }, formatINR(weekStats.net)),
      el('div', { className: 'help-text' }, `${weekStats.billCount} Bills`)
    ),
    el('div', { className: 'kpi-card' },
      el('div', { className: 'kpi-label' }, 'Monthly Sales (30 Days Net)'),
      el('div', { className: 'kpi-value' }, formatINR(monthStats.net)),
      el('div', { className: 'help-text' }, `${monthStats.billCount} Bills`)
    )
  );

  // Date-wise Sales Aggregation
  const dateMap = new Map();
  for (const b of paidBills) {
    if (!dateMap.has(b.dateKey)) {
      dateMap.set(b.dateKey, { dateKey: b.dateKey, bills: 0, cash: 0, upi: 0, gross: 0, returns: 0 });
    }
    const row = dateMap.get(b.dateKey);
    row.bills += 1;
    row.gross = round2(row.gross + b.grandTotal);
    if (b.paymentMethod === 'Cash') row.cash = round2(row.cash + b.grandTotal);
    if (b.paymentMethod === 'UPI') row.upi = round2(row.upi + b.grandTotal);
  }
  for (const r of returns) {
    if (!dateMap.has(r.dateKey)) {
      dateMap.set(r.dateKey, { dateKey: r.dateKey, bills: 0, cash: 0, upi: 0, gross: 0, returns: 0 });
    }
    const row = dateMap.get(r.dateKey);
    row.returns = round2(row.returns + r.totalRefundAmount);
  }
  const dateRows = Array.from(dateMap.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  const dateWiseCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Date-wise Sales (Last 30 Days)')),
    dateRows.length === 0
      ? el('p', { className: 'help-text' }, 'No confirmed sales recorded yet.')
      : el('div', { className: 'table-wrap' },
          el('table', {},
            el('thead', {},
              el('tr', {},
                el('th', {}, 'Date'),
                el('th', { className: 'text-right' }, 'Bills'),
                el('th', { className: 'text-right' }, 'Cash'),
                el('th', { className: 'text-right' }, 'UPI'),
                el('th', { className: 'text-right' }, 'Returns'),
                el('th', { className: 'text-right' }, 'Net Sales')
              )
            ),
            el('tbody', {},
              ...dateRows.map((d) =>
                el('tr', {},
                  el('td', { style: 'font-weight:700;' }, formatDateKeyToDisplay(d.dateKey)),
                  el('td', { className: 'text-right' }, String(d.bills)),
                  el('td', { className: 'text-right' }, formatINR(d.cash)),
                  el('td', { className: 'text-right' }, formatINR(d.upi)),
                  el('td', { className: 'text-right' }, formatINR(d.returns)),
                  el('td', { className: 'text-right', style: 'font-weight:700; color:var(--primary);' },
                    formatINR(Math.max(0, round2(d.gross - d.returns)))
                  )
                )
              )
            )
          )
        )
  );

  // Product-wise Sales Aggregation (reflecting returns)
  const prodMap = new Map();
  for (const b of paidBills) {
    for (const item of b.items) {
      if (!prodMap.has(item.productId)) {
        prodMap.set(item.productId, {
          name: item.name,
          type: item.type,
          qtySold: 0,
          qtyReturned: 0,
          grossRevenue: 0,
          returnAmount: 0
        });
      }
      const p = prodMap.get(item.productId);
      p.qtySold = round3(p.qtySold + item.quantity);
      p.grossRevenue = round2(p.grossRevenue + item.itemTotal);
    }
  }
  for (const r of returns) {
    for (const ri of r.items) {
      if (!prodMap.has(ri.productId)) continue;
      const p = prodMap.get(ri.productId);
      p.qtyReturned = round3(p.qtyReturned + ri.returnedQty);
      p.returnAmount = round2(p.returnAmount + ri.refundAmount);
    }
  }
  const prodRows = Array.from(prodMap.values()).sort(
    (a, b) => (b.grossRevenue - b.returnAmount) - (a.grossRevenue - a.returnAmount)
  );

  const productWiseCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Product-wise Sales (Net of Returns)')),
    prodRows.length === 0
      ? el('p', { className: 'help-text' }, 'No product sales recorded yet.')
      : el('div', { className: 'table-wrap' },
          el('table', {},
            el('thead', {},
              el('tr', {},
                el('th', {}, 'Product'),
                el('th', { className: 'text-right' }, 'Sold Qty'),
                el('th', { className: 'text-right' }, 'Returned'),
                el('th', { className: 'text-right' }, 'Net Qty'),
                el('th', { className: 'text-right' }, 'Net Revenue')
              )
            ),
            el('tbody', {},
              ...prodRows.map((p) => {
                const netQty = round3(Math.max(0, p.qtySold - p.qtyReturned));
                const netRev = round2(Math.max(0, p.grossRevenue - p.returnAmount));
                const unitSuffix = p.type === 'loose' ? ' KG' : '';
                return el('tr', {},
                  el('td', { style: 'font-weight:700;' }, p.name),
                  el('td', { className: 'text-right' }, `${p.qtySold}${unitSuffix}`),
                  el('td', { className: 'text-right' }, `${p.qtyReturned}${unitSuffix}`),
                  el('td', { className: 'text-right', style: 'font-weight:700;' }, `${netQty}${unitSuffix}`),
                  el('td', { className: 'text-right', style: 'font-weight:700; color:var(--primary);' }, formatINR(netRev))
                );
              })
            )
          )
        )
  );

  container.append(kpiGrid, dateWiseCard, productWiseCard);
}
