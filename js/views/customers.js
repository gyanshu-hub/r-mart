/**
 * R MART Smart Kirana POS — Customers & Purchase History (30-Day Retained)
 */

import { el, clearNode, round2, formatINR } from '../utils.js';
import { getAllCustomers, getAllBills } from '../db.js';
import { openBillDetailModal } from '../ui-shared.js';

export async function renderCustomersView(container) {
  clearNode(container);

  let searchQuery = '';
  let selectedCustomerId = null;

  const listCard = el('section', { className: 'card' });
  const detailCard = el('section', { className: 'card', style: 'display:none;' });

  const searchInput = el('input', {
    className: 'input',
    type: 'search',
    placeholder: 'Search by Customer ID, Name, or Mobile...',
    style: 'max-width:340px;',
    onInput: (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderList();
    }
  });

  const listHost = el('div', { className: 'table-wrap' });
  listCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Customers (Retained 30-Day Profiles)'),
      searchInput
    ),
    listHost
  );

  container.append(listCard, detailCard);

  const [customers, bills] = await Promise.all([getAllCustomers(), getAllBills()]);

  const billsByCustomer = new Map();
  for (const b of bills) {
    if (!b.customerId) continue;
    if (!billsByCustomer.has(b.customerId)) billsByCustomer.set(b.customerId, []);
    billsByCustomer.get(b.customerId).push(b);
  }

  function showCustomerDetail(cust) {
    selectedCustomerId = cust.id;
    detailCard.style.display = 'block';
    clearNode(detailCard);

    const custBills = billsByCustomer.get(cust.id) || [];
    const totalSpent = round2(
      custBills.filter((b) => b.paymentStatus === 'Paid').reduce((s, b) => s + b.grandTotal, 0)
    );

    detailCard.append(
      el('div', { className: 'card-header' },
        el('div', {},
          el('h2', { className: 'card-title' }, `${cust.name} (${cust.id})`),
          el('div', { className: 'help-text' }, `Mobile: ${cust.mobile} | Total Retained Purchases: ${formatINR(totalSpent)}`)
        ),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          onClick: () => {
            selectedCustomerId = null;
            detailCard.style.display = 'none';
          }
        }, 'Close')
      )
    );

    if (custBills.length === 0) {
      detailCard.appendChild(el('p', { className: 'help-text' }, 'No retained bills in the last 30 days.'));
      return;
    }

    detailCard.appendChild(
      el('div', { className: 'table-wrap' },
        el('table', {},
          el('thead', {},
            el('tr', {},
              el('th', {}, 'Bill ID'),
              el('th', {}, 'Date & Time'),
              el('th', {}, 'Items'),
              el('th', {}, 'Payment'),
              el('th', { className: 'text-right' }, 'Amount')
            )
          ),
          el('tbody', {},
            ...custBills.map((b) =>
              el('tr', {},
                el('td', {},
                  el('button', {
                    type: 'button',
                    className: 'btn btn-soft btn-sm',
                    onClick: () => openBillDetailModal(b)
                  }, b.billId)
                ),
                el('td', {}, `${b.dateDisplay} ${b.timeDisplay}`),
                el('td', {}, b.items.map((i) => `${i.name} (${i.unitLabel})`).join(', ')),
                el('td', {}, `${b.paymentMethod} (${b.paymentStatus})`),
                el('td', { className: 'text-right', style: 'font-weight:700;' }, formatINR(b.grandTotal))
              )
            )
          )
        )
      )
    );
    detailCard.scrollIntoView({ behavior: 'smooth' });
  }

  function renderList() {
    clearNode(listHost);
    const filtered = customers.filter((c) => {
      if (!searchQuery) return true;
      return (
        c.id.toLowerCase().includes(searchQuery) ||
        c.name.toLowerCase().includes(searchQuery) ||
        c.mobile.includes(searchQuery)
      );
    });

    if (filtered.length === 0) {
      listHost.appendChild(el('p', { className: 'help-text' }, 'No customer profiles found. Customer details are optional during billing.'));
      return;
    }

    listHost.appendChild(
      el('table', {},
        el('thead', {},
          el('tr', {},
            el('th', {}, 'Customer ID'),
            el('th', {}, 'Name'),
            el('th', {}, 'Mobile'),
            el('th', { className: 'text-right' }, 'Bills'),
            el('th', { className: 'text-right' }, 'Total Purchases'),
            el('th', {}, 'History')
          )
        ),
        el('tbody', {},
          ...filtered.map((c) => {
            const custBills = billsByCustomer.get(c.id) || [];
            const total = round2(
              custBills.filter((b) => b.paymentStatus === 'Paid').reduce((s, b) => s + b.grandTotal, 0)
            );
            return el('tr', {},
              el('td', {}, el('code', {}, c.id)),
              el('td', { style: 'font-weight:700;' }, c.name),
              el('td', {}, c.mobile),
              el('td', { className: 'text-right' }, String(custBills.length)),
              el('td', { className: 'text-right', style: 'font-weight:700;' }, formatINR(total)),
              el('td', {},
                el('button', {
                  type: 'button',
                  className: 'btn btn-soft btn-sm',
                  onClick: () => showCustomerDetail(c)
                }, selectedCustomerId === c.id ? 'Viewing' : 'View Bills')
              )
            );
          })
        )
      )
    );
  }

  renderList();
}
