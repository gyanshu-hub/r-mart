/**
 * R MART Smart Kirana POS — Inventory & Stock Management View
 */

import { el, clearNode, round3, isValidPositiveQty } from '../utils.js';
import { getAllProducts, adjustStock, getStockMovements } from '../db.js';
import { showToast, showConfirmDialog } from '../ui-shared.js';

export async function renderInventoryView(container) {
  clearNode(container);

  let selectedProductId = '';
  let searchQuery = '';

  const lowStockCard = el('section', { className: 'card' });
  const adjustCard = el('section', { className: 'card' });
  const stockListCard = el('section', { className: 'card' });
  const movementsCard = el('section', { className: 'card' });

  // Stock Adjustment Form
  const prodSelect = el('select', { id: 'invProdSelect', className: 'input' });
  const actionSelect = el('select', { id: 'invActionSelect', className: 'input' },
    el('option', { value: 'ADD_STOCK' }, 'Add Stock (+)'),
    el('option', { value: 'MANUAL_REDUCE' }, 'Reduce Stock Manually (-)'),
    el('option', { value: 'ADJUSTMENT' }, 'Set Exact Stock (Adjustment)')
  );
  const qtyInput = el('input', { id: 'invQtyInput', className: 'input', type: 'number', step: '0.001', min: '0', placeholder: 'Quantity in stock unit', required: true });
  const noteInput = el('input', { id: 'invNoteInput', className: 'input', type: 'text', placeholder: 'Reason / Supplier note (optional)' });
  const currentStockHint = el('div', { className: 'help-text', style: 'margin-top:6px;' });

  const refreshHint = async () => {
    const products = await getAllProducts();
    const p = products.find((x) => x.id === prodSelect.value);
    if (!p) {
      currentStockHint.textContent = '';
      return;
    }
    const equiv = p.unitConversionFactor > 1
      ? ` (= ${round3(p.currentStock * p.unitConversionFactor)} ${p.type === 'loose' ? 'KG' : 'units'})`
      : '';
    currentStockHint.textContent = `Current Stock: ${p.currentStock} ${p.stockUnit}${equiv} | Min Alert: ${p.minStockAlert} ${p.stockUnit}`;
  };

  prodSelect.addEventListener('change', refreshHint);

  const adjustForm = el('form', {
    onSubmit: async (e) => {
      e.preventDefault();
      const pid = prodSelect.value;
      const action = actionSelect.value;
      const qty = Number(qtyInput.value);
      const note = noteInput.value;

      if (!pid) {
        showToast('Please select a product.', 'error');
        return;
      }

      if (action === 'ADJUSTMENT') {
        if (!Number.isFinite(qty) || qty < 0) {
          showToast('Adjusted stock cannot be negative.', 'error');
          return;
        }
      } else if (!isValidPositiveQty(qty)) {
        showToast('Quantity must be greater than zero.', 'error');
        return;
      }

      const products = await getAllProducts();
      const prod = products.find((x) => x.id === pid);
      if (!prod) return;

      if (action === 'MANUAL_REDUCE' || action === 'ADJUSTMENT') {
        const ok = await showConfirmDialog({
          title: 'Confirm Stock Change',
          message: action === 'ADJUSTMENT'
            ? `Set "${prod.name}" stock from ${prod.currentStock} to ${qty} ${prod.stockUnit}?`
            : `Reduce "${prod.name}" stock by ${qty} ${prod.stockUnit}?`,
          confirmLabel: 'Confirm',
          danger: action === 'MANUAL_REDUCE'
        });
        if (!ok) return;
      }

      try {
        await adjustStock({
          productId: pid,
          type: action,
          delta: action === 'ADD_STOCK' ? qty : action === 'MANUAL_REDUCE' ? -qty : 0,
          newAbsoluteStock: action === 'ADJUSTMENT' ? qty : undefined,
          note
        });
        qtyInput.value = '';
        noteInput.value = '';
        showToast('Inventory updated successfully.', 'success');
        await renderAll();
      } catch (err) {
        showToast(err.message || 'Stock update failed.', 'error');
      }
    }
  },
    el('div', { className: 'form-grid' },
      el('div', { className: 'form-field' },
        el('label', { for: 'invProdSelect' }, 'Select Product'),
        prodSelect
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'invActionSelect' }, 'Operation'),
        actionSelect
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'invQtyInput' }, 'Quantity (in Product Stock Unit)'),
        qtyInput
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'invNoteInput' }, 'Note / Reference'),
        noteInput
      )
    ),
    currentStockHint,
    el('div', { className: 'btn-group', style: 'margin-top:12px;' },
      el('button', { type: 'submit', className: 'btn btn-primary' }, 'Update Stock')
    )
  );

  adjustCard.append(
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Stock In / Out / Adjustment')),
    adjustForm
  );

  const searchInput = el('input', {
    className: 'input',
    type: 'search',
    placeholder: 'Search inventory by name or barcode...',
    style: 'max-width:300px;',
    onInput: (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderStockTable();
    }
  });
  const stockTableHost = el('div', { className: 'table-wrap' });
  stockListCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Current Inventory'),
      searchInput
    ),
    stockTableHost
  );

  const historyFilterSelect = el('select', {
    className: 'input',
    style: 'max-width:260px;',
    onChange: (e) => {
      selectedProductId = e.target.value;
      renderMovements();
    }
  });
  const movementsHost = el('div', { className: 'table-wrap' });
  movementsCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Stock Movement History'),
      historyFilterSelect
    ),
    movementsHost
  );

  let cachedProducts = [];

  async function renderLowStock() {
    clearNode(lowStockCard);
    const low = cachedProducts.filter((p) => p.active !== false && p.currentStock <= p.minStockAlert);
    lowStockCard.appendChild(
      el('div', { className: 'card-header' },
        el('h2', { className: 'card-title' }, `Low Stock Alerts (${low.length})`)
      )
    );
    if (low.length === 0) {
      lowStockCard.appendChild(el('p', { className: 'help-text', style: 'margin:0;' }, 'All active products have healthy stock levels.'));
      return;
    }
    lowStockCard.appendChild(
      el('div', { className: 'quick-chips' },
        ...low.map((p) =>
          el('button', {
            type: 'button',
            className: 'chip-btn',
            style: 'border-color:#fca5a5; background:var(--danger-bg); color:var(--danger);',
            onClick: () => {
              prodSelect.value = p.id;
              actionSelect.value = 'ADD_STOCK';
              refreshHint();
              qtyInput.focus();
            }
          }, `${p.name}: ${p.currentStock} ${p.stockUnit} (Min ${p.minStockAlert})`)
        )
      )
    );
  }

  function renderStockTable() {
    clearNode(stockTableHost);
    const list = cachedProducts.filter((p) => {
      if (!searchQuery) return true;
      return (
        p.name.toLowerCase().includes(searchQuery) ||
        p.barcode.toLowerCase().includes(searchQuery) ||
        p.id.toLowerCase().includes(searchQuery)
      );
    });

    if (list.length === 0) {
      stockTableHost.appendChild(el('p', { className: 'help-text' }, 'No products in inventory.'));
      return;
    }

    const table = el('table', {},
      el('thead', {},
        el('tr', {},
          el('th', {}, 'Product'),
          el('th', { className: 'text-right' }, 'Current Stock'),
          el('th', { className: 'text-right' }, 'Converted Equiv.'),
          el('th', { className: 'text-right' }, 'Min Alert'),
          el('th', {}, 'Actions')
        )
      ),
      el('tbody', {},
        ...list.map((p) => {
          const isLow = p.currentStock <= p.minStockAlert;
          const equiv = p.unitConversionFactor > 1
            ? `${round3(p.currentStock * p.unitConversionFactor)} ${p.type === 'loose' ? 'KG' : 'units'}`
            : '—';
          return el('tr', {},
            el('td', {},
              el('div', { style: 'font-weight:700;' }, p.name),
              el('div', { className: 'help-text' }, `${p.id} • 1 ${p.stockUnit} = ${p.unitConversionFactor} ${p.type === 'loose' ? 'KG' : 'unit'}`)
            ),
            el('td', { className: 'text-right' },
              el('span', { className: isLow ? 'badge badge-red' : 'badge badge-green' },
                `${p.currentStock} ${p.stockUnit}`
              )
            ),
            el('td', { className: 'text-right' }, equiv),
            el('td', { className: 'text-right' }, `${p.minStockAlert} ${p.stockUnit}`),
            el('td', {},
              el('div', { className: 'btn-group' },
                el('button', {
                  type: 'button',
                  className: 'btn btn-soft btn-sm',
                  onClick: () => {
                    prodSelect.value = p.id;
                    actionSelect.value = 'ADD_STOCK';
                    refreshHint();
                    qtyInput.focus();
                    adjustCard.scrollIntoView({ behavior: 'smooth' });
                  }
                }, '+ Add'),
                el('button', {
                  type: 'button',
                  className: 'btn btn-secondary btn-sm',
                  onClick: () => {
                    selectedProductId = p.id;
                    historyFilterSelect.value = p.id;
                    renderMovements();
                    movementsCard.scrollIntoView({ behavior: 'smooth' });
                  }
                }, 'History')
              )
            )
          );
        })
      )
    );
    stockTableHost.appendChild(table);
  }

  async function renderMovements() {
    clearNode(movementsHost);
    const list = await getStockMovements(selectedProductId || null);
    const sliced = list.slice(0, 100);
    if (sliced.length === 0) {
      movementsHost.appendChild(el('p', { className: 'help-text' }, 'No stock movements recorded yet.'));
      return;
    }

    const table = el('table', {},
      el('thead', {},
        el('tr', {},
          el('th', {}, 'Date'),
          el('th', {}, 'Product'),
          el('th', {}, 'Type'),
          el('th', { className: 'text-right' }, 'Change'),
          el('th', { className: 'text-right' }, 'New Stock'),
          el('th', {}, 'Note')
        )
      ),
      el('tbody', {},
        ...sliced.map((m) =>
          el('tr', {},
            el('td', {}, m.dateDisplay),
            el('td', {}, m.productName),
            el('td', {}, el('span', { className: 'badge badge-gray' }, m.type)),
            el('td', {
              className: 'text-right',
              style: `font-weight:700; color:${m.delta >= 0 ? 'var(--primary)' : 'var(--danger)'};`
            }, `${m.delta >= 0 ? '+' : ''}${m.delta} ${m.stockUnit}`),
            el('td', { className: 'text-right' }, `${m.newStock} ${m.stockUnit}`),
            el('td', {}, m.note || '—')
          )
        )
      )
    );
    movementsHost.appendChild(table);
  }

  async function renderAll() {
    cachedProducts = await getAllProducts();
    const prevProd = prodSelect.value;
    clearNode(prodSelect);
    clearNode(historyFilterSelect);

    historyFilterSelect.appendChild(el('option', { value: '' }, 'All Products'));
    for (const p of cachedProducts) {
      prodSelect.appendChild(el('option', { value: p.id }, `${p.name} (${p.currentStock} ${p.stockUnit})`));
      historyFilterSelect.appendChild(el('option', { value: p.id }, p.name));
    }
    if (prevProd && cachedProducts.some((p) => p.id === prevProd)) {
      prodSelect.value = prevProd;
    }
    historyFilterSelect.value = selectedProductId;

    await refreshHint();
    await renderLowStock();
    renderStockTable();
    await renderMovements();
  }

  container.append(lowStockCard, adjustCard, stockListCard, movementsCard);
  await renderAll();
}
