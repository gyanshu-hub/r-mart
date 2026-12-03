/**
 * R MART Smart Kirana POS — Bill History & Return/Replacement Management
 */

import {
  el,
  clearNode,
  round2,
  round3,
  formatINR,
  getISTParts,
  diffDaysDateKey
} from '../utils.js';
import {
  getAllBills,
  getBillById,
  getReturnsForBill,
  getAllReturns,
  processReturnAtomic
} from '../db.js';
import { showToast, openBillDetailModal } from '../ui-shared.js';

export async function renderBillsView(container) {
  clearNode(container);

  let searchQuery = '';
  let dateFilter = '';

  // Return / Replacement Card
  const returnCard = el('section', { className: 'card' });
  const returnBillInput = el('input', {
    id: 'returnBillIdInput',
    className: 'input',
    type: 'text',
    placeholder: 'Enter Bill ID (e.g. RM-20261203-001)'
  });
  const returnFormHost = el('div', { style: 'margin-top:12px;' });

  async function loadBillForReturn(billIdRaw) {
    clearNode(returnFormHost);
    const id = String(billIdRaw || '').trim().toUpperCase();
    if (!id) return;

    const bill = await getBillById(id);
    if (!bill) {
      returnFormHost.appendChild(
        el('div', { className: 'alert alert-danger' }, `Bill "${id}" not found in retained records.`)
      );
      return;
    }

    const todayKey = getISTParts().dateKey;
    const ageDays = diffDaysDateKey(bill.dateKey, todayKey);
    const isExpired = ageDays > 7;

    const priorReturns = await getReturnsForBill(bill.billId);
    const alreadyReturned = {};
    for (const r of priorReturns) {
      for (const ri of r.items) {
        alreadyReturned[ri.productId] = round3((alreadyReturned[ri.productId] || 0) + ri.returnedQty);
      }
    }

    const overrideCheckbox = el('input', {
      id: 'returnOverridePolicy',
      type: 'checkbox',
      style: 'width:18px; height:18px;'
    });

    if (isExpired) {
      returnFormHost.appendChild(
        el('div', { className: 'alert alert-warn' },
          el('div', {}, `This bill is ${ageDays} days old (past the 7-day replacement policy).`),
          el('label', { style: 'display:flex; align-items:center; gap:8px; margin-top:6px; font-weight:700; cursor:pointer;' },
            overrideCheckbox,
            'Owner Override: Allow return beyond 7 days'
          )
        )
      );
    }

    const qtyInputs = [];
    const previewRefundEl = el('div', { className: 'alert alert-info', style: 'margin-top:10px;' }, 'Refund / Replacement Value: ₹0.00');

    const updateRefundPreview = () => {
      let total = 0;
      for (const row of qtyInputs) {
        const val = Number(row.input.value || 0);
        if (val > 0) {
          total = round2(total + round2(row.item.unitPrice * val));
        }
      }
      previewRefundEl.textContent = `Eligible Return / Replacement Value: ${formatINR(total)}`;
    };

    const itemsTable = el('table', {},
      el('thead', {},
        el('tr', {},
          el('th', {}, 'Product'),
          el('th', { className: 'text-right' }, 'Sold'),
          el('th', { className: 'text-right' }, 'Returned'),
          el('th', { className: 'text-right' }, 'Return Qty'),
          el('th', { className: 'text-right' }, 'Rate')
        )
      ),
      el('tbody', {},
        ...bill.items.map((item) => {
          const prevRet = alreadyReturned[item.productId] || 0;
          const remaining = round3(Math.max(0, item.quantity - prevRet));
          const input = el('input', {
            className: 'input',
            type: 'number',
            min: '0',
            max: String(remaining),
            step: item.type === 'loose' ? '0.001' : '1',
            value: '0',
            disabled: remaining <= 0,
            style: 'width:100px; min-height:36px; text-align:right;',
            onInput: updateRefundPreview
          });
          qtyInputs.push({ item, input, remaining });

          return el('tr', {},
            el('td', {},
              el('div', { style: 'font-weight:700;' }, item.name),
              el('div', { className: 'help-text' }, item.type === 'loose' ? 'Enter in KG (e.g. 0.250 for 250g)' : `Max: ${remaining}`)
            ),
            el('td', { className: 'text-right' }, `${item.quantity} (${item.unitLabel})`),
            el('td', { className: 'text-right' }, String(prevRet)),
            el('td', { className: 'text-right' }, input),
            el('td', { className: 'text-right' }, formatINR(item.unitPrice))
          );
        })
      )
    );

    const actionSelect = el('select', { className: 'input', style: 'max-width:220px;' },
      el('option', { value: 'Replacement' }, 'Item Replacement'),
      el('option', { value: 'Cash Settlement' }, 'Manual Cash Settlement'),
      el('option', { value: 'UPI Settlement' }, 'Manual UPI Settlement'),
      el('option', { value: 'Store Credit' }, 'Store Credit')
    );

    const notesInput = el('input', {
      className: 'input',
      type: 'text',
      placeholder: 'Return reason / note (optional)'
    });

    const submitReturnBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: async () => {
        const returnItems = [];
        for (const row of qtyInputs) {
          const q = round3(row.input.value);
          if (q > 0) {
            if (q > row.remaining + 0.0001) {
              showToast(`Cannot return ${q} of "${row.item.name}". Max returnable: ${row.remaining}.`, 'error');
              return;
            }
            returnItems.push({ productId: row.item.productId, returnQty: q });
          }
        }
        if (returnItems.length === 0) {
          showToast('Enter a return quantity greater than zero.', 'error');
          return;
        }
        try {
          const rec = await processReturnAtomic({
            billId: bill.billId,
            returnItems,
            action: actionSelect.value,
            overrideExpiredPolicy: overrideCheckbox.checked,
            notes: notesInput.value
          });
          showToast(`Return ${rec.returnId} saved & stock restored.`, 'success');
          clearNode(returnFormHost);
          returnBillInput.value = '';
          await renderBillsList();
          await renderReturnsList();
        } catch (err) {
          showToast(err.message || 'Return failed.', 'error');
        }
      }
    }, 'Save Return / Replacement');

    returnFormHost.append(
      el('div', { className: 'table-wrap' }, itemsTable),
      previewRefundEl,
      el('div', { className: 'btn-group', style: 'margin-top:10px;' },
        actionSelect,
        el('div', { style: 'flex:1; min-width:180px;' }, notesInput),
        submitReturnBtn
      )
    );
  }

  returnCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Return & Replacement (7-Day Policy)')
    ),
    el('div', { style: 'display:flex; gap:8px; flex-wrap:wrap;' },
      el('div', { style: 'flex:1; min-width:220px;' }, returnBillInput),
      el('button', {
        id: 'findReturnBillBtn',
        type: 'button',
        className: 'btn btn-primary',
        onClick: () => loadBillForReturn(returnBillInput.value)
      }, 'Find Bill')
    ),
    returnFormHost
  );

  // Bill History Card
  const historyCard = el('section', { className: 'card' });
  const searchInput = el('input', {
    id: 'billHistorySearch',
    className: 'input',
    type: 'search',
    placeholder: 'Search Bill ID, Customer Name, or Mobile...',
    style: 'max-width:300px;',
    onInput: (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderBillsList();
    }
  });
  const dateInput = el('input', {
    type: 'date',
    className: 'input',
    style: 'max-width:170px;',
    onChange: (e) => {
      dateFilter = e.target.value;
      renderBillsList();
    }
  });
  const billsHost = el('div', { className: 'table-wrap' });
  historyCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Bill History (Last 30 Days)'),
      el('div', { className: 'btn-group' }, searchInput, dateInput)
    ),
    billsHost
  );

  // Recent Returns Card
  const returnsHistoryCard = el('section', { className: 'card' });
  const returnsHost = el('div', { className: 'table-wrap' });
  returnsHistoryCard.append(
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Recorded Returns & Replacements')),
    returnsHost
  );

  async function renderBillsList() {
    clearNode(billsHost);
    const bills = await getAllBills();
    const filtered = bills.filter((b) => {
      if (dateFilter && b.dateKey !== dateFilter) return false;
      if (!searchQuery) return true;
      return (
        b.billId.toLowerCase().includes(searchQuery) ||
        (b.customerName || '').toLowerCase().includes(searchQuery) ||
        (b.customerMobile || '').includes(searchQuery) ||
        b.dateDisplay.includes(searchQuery)
      );
    });

    if (filtered.length === 0) {
      billsHost.appendChild(el('p', { className: 'help-text' }, 'No matching bills found.'));
      return;
    }

    const table = el('table', {},
      el('thead', {},
        el('tr', {},
          el('th', {}, 'Bill ID'),
          el('th', {}, 'Date & Time'),
          el('th', {}, 'Customer'),
          el('th', {}, 'Payment'),
          el('th', { className: 'text-right' }, 'Total'),
          el('th', {}, 'Actions')
        )
      ),
      el('tbody', {},
        ...filtered.map((b) =>
          el('tr', {},
            el('td', {},
              el('button', {
                type: 'button',
                className: 'btn btn-soft btn-sm',
                onClick: () => openBillDetailModal(b, {
                  onStartReturn: (selectedBill) => {
                    returnBillInput.value = selectedBill.billId;
                    loadBillForReturn(selectedBill.billId);
                    returnCard.scrollIntoView({ behavior: 'smooth' });
                  }
                })
              }, b.billId)
            ),
            el('td', {}, `${b.dateDisplay} ${b.timeDisplay}`),
            el('td', {}, b.customerName || b.customerMobile || 'Walk-in / Guest'),
            el('td', {},
              el('span', { className: b.paymentStatus === 'Paid' ? 'badge badge-green' : 'badge badge-amber' },
                `${b.paymentMethod} (${b.paymentStatus})`
              )
            ),
            el('td', { className: 'text-right', style: 'font-weight:700;' }, formatINR(b.grandTotal)),
            el('td', {},
              el('button', {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                onClick: () => {
                  returnBillInput.value = b.billId;
                  loadBillForReturn(b.billId);
                  returnCard.scrollIntoView({ behavior: 'smooth' });
                }
              }, 'Return')
            )
          )
        )
      )
    );
    billsHost.appendChild(table);
  }

  async function renderReturnsList() {
    clearNode(returnsHost);
    const list = await getAllReturns();
    if (list.length === 0) {
      returnsHost.appendChild(el('p', { className: 'help-text' }, 'No returns recorded in the last 30 days.'));
      return;
    }
    const table = el('table', {},
      el('thead', {},
        el('tr', {},
          el('th', {}, 'Return ID'),
          el('th', {}, 'Bill ID'),
          el('th', {}, 'Date'),
          el('th', {}, 'Action'),
          el('th', { className: 'text-right' }, 'Amount')
        )
      ),
      el('tbody', {},
        ...list.map((r) =>
          el('tr', {},
            el('td', { style: 'font-weight:700;' }, r.returnId),
            el('td', {}, r.billId),
            el('td', {}, r.dateDisplay),
            el('td', {}, r.action),
            el('td', { className: 'text-right', style: 'font-weight:700;' }, formatINR(r.totalRefundAmount))
          )
        )
      )
    );
    returnsHost.appendChild(table);
  }

  container.append(returnCard, historyCard, returnsHistoryCard);
  await Promise.all([renderBillsList(), renderReturnsList()]);
}
