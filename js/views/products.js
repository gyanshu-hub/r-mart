/**
 * R MART Smart Kirana POS — Products & Barcode Label View
 */

import {
  PRODUCT_CATEGORIES,
  STOCK_UNITS,
  el,
  clearNode,
  formatINR
} from '../utils.js';
import {
  getAllProducts,
  addProduct,
  updateProduct,
  generateNextInternalBarcode
} from '../db.js';
import { buildBarcodeLabelCanvas, downloadBarcodeLabelPNG } from '../pdf.js';
import { showToast, openCameraScannerModal } from '../ui-shared.js';

export async function renderProductsView(container, params = {}) {
  clearNode(container);

  let editingProduct = null;
  let searchQuery = '';
  let typeFilter = 'all';

  // Form Card
  const formCard = el('section', { className: 'card' });
  const formTitle = el('h2', { className: 'card-title' }, 'Add New Product');

  const nameInput = el('input', { id: 'prodName', className: 'input', type: 'text', placeholder: 'e.g. Chana Dal or Maggi 70g', required: true });
  const categorySelect = el('select', { id: 'prodCategory', className: 'input' },
    ...PRODUCT_CATEGORIES.map((c) => el('option', { value: c }, c))
  );
  const typeSelect = el('select', { id: 'prodType', className: 'input' },
    el('option', { value: 'packed' }, 'Packed Product (Direct Qty)'),
    el('option', { value: 'loose' }, 'Loose / Open Product (Weight-Based)')
  );
  const priceLabel = el('label', { for: 'prodPrice' }, 'Selling Price (₹)');
  const priceInput = el('input', { id: 'prodPrice', className: 'input', type: 'number', step: '0.01', min: '0', placeholder: 'e.g. 120', required: true });

  const weightUnitField = el('div', { className: 'form-field' },
    el('label', { for: 'prodDefaultWeightUnit' }, 'Default Weight Unit'),
    el('select', { id: 'prodDefaultWeightUnit', className: 'input' },
      el('option', { value: 'g' }, 'Grams (g)'),
      el('option', { value: 'kg' }, 'Kilograms (KG)')
    )
  );
  const weightUnitSelect = weightUnitField.querySelector('select');

  const stockUnitSelect = el('select', { id: 'prodStockUnit', className: 'input' },
    ...STOCK_UNITS.map((u) => el('option', { value: u }, u))
  );
  const convLabel = el('label', { for: 'prodConvFactor' }, 'Selling Units per 1 Stock Unit');
  const convInput = el('input', { id: 'prodConvFactor', className: 'input', type: 'number', step: '0.001', min: '0.001', value: '1' });
  const convHelp = el('span', { className: 'help-text' }, 'Example: If Stock Unit is Bag and 1 Bag = 50 KG, enter 50.');

  const stockInput = el('input', { id: 'prodStock', className: 'input', type: 'number', step: '0.001', min: '0', value: '0' });
  const addStockDeltaInput = el('input', {
    id: 'prodAddStockDelta',
    className: 'input',
    type: 'number',
    step: '0.001',
    min: '0',
    placeholder: 'e.g. 50'
  });
  const addStockDeltaBtn = el('button', {
    type: 'button',
    className: 'btn btn-soft btn-sm',
    onClick: () => {
      const addVal = Number(addStockDeltaInput.value);
      if (!Number.isFinite(addVal) || addVal <= 0) {
        showToast('Enter a positive quantity to add.', 'error');
        return;
      }
      const currentVal = Number(stockInput.value || 0);
      const nextVal = Math.round((currentVal + addVal + Number.EPSILON) * 1000) / 1000;
      stockInput.value = String(nextVal);
      addStockDeltaInput.value = '';
      showToast(`Stock updated to ${nextVal} (click "Update Product" to save).`, 'success');
    }
  }, '+ Add to Stock');
  const addStockField = el('div', { id: 'prodAddStockField', className: 'form-field', style: 'display:none;' },
    el('label', { for: 'prodAddStockDelta' }, 'Add Newly Arrived Stock (+)'),
    el('div', { style: 'display:flex; gap:6px; align-items:center;' },
      addStockDeltaInput,
      addStockDeltaBtn
    )
  );
  const minAlertInput = el('input', { id: 'prodMinAlert', className: 'input', type: 'number', step: '0.001', min: '0', value: '5' });

  const barcodeInput = el('input', { id: 'prodBarcode', className: 'input', type: 'text', placeholder: 'Scan or auto-generate internal barcode' });
  const genBarcodeBtn = el('button', {
    type: 'button',
    className: 'btn btn-soft btn-sm',
    onClick: async () => {
      barcodeInput.value = await generateNextInternalBarcode();
      showToast('Generated unique internal R MART barcode.', 'success');
    }
  }, 'Auto-Generate');

  const scanBarcodeBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    onClick: () => {
      openCameraScannerModal((code) => {
        barcodeInput.value = code;
        showToast(`Barcode scanned: ${code}`, 'success');
      });
    }
  }, 'Scan');

  const activeCheck = el('input', { id: 'prodActive', type: 'checkbox', checked: true, style: 'width:20px; height:20px;' });

  const saveBtn = el('button', { type: 'submit', className: 'btn btn-primary' }, 'Save Product');
  const cancelEditBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    style: 'display:none;',
    onClick: () => resetForm()
  }, 'Cancel Edit');

  const syncTypeUI = () => {
    const isLoose = typeSelect.value === 'loose';
    priceLabel.textContent = isLoose ? 'Selling Price per KG (₹)' : 'Selling Price per Unit (₹)';
    weightUnitField.style.display = isLoose ? 'flex' : 'none';
    if (!editingProduct) {
      stockUnitSelect.value = isLoose ? 'Kilogram' : 'Piece';
      convInput.value = '1';
    }
    convLabel.textContent = isLoose
      ? `KG per 1 ${stockUnitSelect.value}`
      : `Selling Units per 1 ${stockUnitSelect.value}`;
  };

  typeSelect.addEventListener('change', syncTypeUI);
  stockUnitSelect.addEventListener('change', syncTypeUI);

  function resetForm() {
    editingProduct = null;
    formTitle.textContent = 'Add New Product';
    nameInput.value = '';
    categorySelect.value = PRODUCT_CATEGORIES[0];
    typeSelect.value = 'packed';
    priceInput.value = '';
    weightUnitSelect.value = 'g';
    stockUnitSelect.value = 'Piece';
    convInput.value = '1';
    stockInput.value = '0';
    stockInput.disabled = false;
    addStockDeltaInput.value = '';
    addStockField.style.display = 'none';
    minAlertInput.value = '5';
    barcodeInput.value = '';
    activeCheck.checked = true;
    saveBtn.textContent = 'Save Product';
    cancelEditBtn.style.display = 'none';
    syncTypeUI();
  }

  function loadProductIntoForm(prod) {
    editingProduct = prod;
    formTitle.textContent = `Edit Product: ${prod.id}`;
    nameInput.value = prod.name;
    categorySelect.value = prod.category || PRODUCT_CATEGORIES[0];
    typeSelect.value = prod.type;
    priceInput.value = prod.sellingPrice;
    weightUnitSelect.value = prod.defaultWeightUnit || 'g';
    stockUnitSelect.value = prod.stockUnit;
    convInput.value = prod.unitConversionFactor || 1;
    stockInput.value = prod.currentStock;
    stockInput.disabled = false;
    addStockDeltaInput.value = '';
    addStockField.style.display = 'flex';
    minAlertInput.value = prod.minStockAlert;
    barcodeInput.value = prod.barcode;
    activeCheck.checked = prod.active !== false;
    saveBtn.textContent = 'Update Product';
    cancelEditBtn.style.display = 'inline-flex';
    syncTypeUI();
    formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const form = el('form', {
    onSubmit: async (e) => {
      e.preventDefault();
      try {
        if (editingProduct) {
          await updateProduct(editingProduct.id, {
            name: nameInput.value,
            category: categorySelect.value,
            type: typeSelect.value,
            sellingPrice: Number(priceInput.value),
            defaultWeightUnit: weightUnitSelect.value,
            stockUnit: stockUnitSelect.value,
            unitConversionFactor: Number(convInput.value),
            currentStock: Number(stockInput.value || 0),
            minStockAlert: Number(minAlertInput.value),
            barcode: barcodeInput.value,
            active: activeCheck.checked
          });
          showToast('Product updated successfully.', 'success');
        } else {
          await addProduct({
            name: nameInput.value,
            category: categorySelect.value,
            type: typeSelect.value,
            sellingPrice: Number(priceInput.value),
            defaultWeightUnit: weightUnitSelect.value,
            stockUnit: stockUnitSelect.value,
            unitConversionFactor: Number(convInput.value),
            currentStock: Number(stockInput.value || 0),
            minStockAlert: Number(minAlertInput.value || 5),
            barcode: barcodeInput.value,
            active: activeCheck.checked
          });
          showToast('Product saved successfully.', 'success');
        }
        resetForm();
        await renderList();
      } catch (err) {
        showToast(err.message || 'Failed to save product.', 'error');
      }
    }
  },
    el('div', { className: 'form-grid' },
      el('div', { className: 'form-field' },
        el('label', { for: 'prodName' }, 'Product Name *'),
        nameInput
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'prodType' }, 'Product Type *'),
        typeSelect
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'prodCategory' }, 'Category'),
        categorySelect
      ),
      el('div', { className: 'form-field' },
        priceLabel,
        priceInput
      ),
      weightUnitField,
      el('div', { className: 'form-field' },
        el('label', { for: 'prodStockUnit' }, 'Stock Unit'),
        stockUnitSelect
      ),
      el('div', { className: 'form-field' },
        convLabel,
        convInput,
        convHelp
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'prodStock' }, 'Current Stock Quantity'),
        stockInput
      ),
      addStockField,
      el('div', { className: 'form-field' },
        el('label', { for: 'prodMinAlert' }, 'Minimum Stock Alert'),
        minAlertInput
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'prodBarcode' }, 'Barcode (Leave blank to auto-generate)'),
        el('div', { style: 'display:flex; gap:6px; align-items:center;' },
          barcodeInput,
          genBarcodeBtn,
          scanBarcodeBtn
        )
      ),
      el('div', { className: 'form-field', style: 'justify-content:center;' },
        el('label', { style: 'display:flex; align-items:center; gap:8px; cursor:pointer;' },
          activeCheck,
          'Active for Billing'
        )
      )
    ),
    el('div', { className: 'btn-group', style: 'margin-top:14px;' },
      saveBtn,
      cancelEditBtn
    )
  );

  formCard.append(el('div', { className: 'card-header' }, formTitle), form);
  syncTypeUI();

  if (params.prefillBarcode) {
    barcodeInput.value = params.prefillBarcode;
    nameInput.focus();
  }

  // Product List Card
  const listCard = el('section', { className: 'card' });
  const searchInput = el('input', {
    className: 'input',
    type: 'search',
    placeholder: 'Search by product name, ID, category, or barcode...',
    style: 'max-width:340px;',
    onInput: (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderList();
    }
  });
  const filterSelect = el('select', {
    className: 'input',
    style: 'max-width:170px;',
    onChange: (e) => {
      typeFilter = e.target.value;
      renderList();
    }
  },
    el('option', { value: 'all' }, 'All Types'),
    el('option', { value: 'loose' }, 'Loose / Open'),
    el('option', { value: 'packed' }, 'Packed')
  );

  const tableHost = el('div', { className: 'table-wrap' });
  listCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Product Catalogue'),
      el('div', { className: 'btn-group' }, searchInput, filterSelect)
    ),
    tableHost
  );

  function showBarcodeLabelModal(prod) {
    const modal = document.getElementById('confirmModal');
    const titleEl = document.getElementById('confirmTitle');
    const bodyEl = document.getElementById('confirmBody');
    const footerEl = document.getElementById('confirmFooter');
    const closeBtn = document.getElementById('confirmCloseBtn');

    titleEl.textContent = `Barcode Label — ${prod.name}`;
    clearNode(bodyEl);
    clearNode(footerEl);

    const canvas = buildBarcodeLabelCanvas(prod);
    canvas.style.maxWidth = '100%';
    canvas.style.height = 'auto';
    bodyEl.appendChild(el('div', { style: 'text-align:center;' }, canvas));

    closeBtn.onclick = () => modal.close();
    footerEl.append(
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        onClick: () => {
          downloadBarcodeLabelPNG(prod);
          showToast('Barcode label PNG downloaded.', 'success');
        }
      }, 'Download Label PNG'),
      el('button', {
        type: 'button',
        className: 'btn btn-soft',
        onClick: () => {
          const w = window.open('', '_blank', 'width=480,height=340');
          if (!w) {
            showToast('Popup blocked. Please download PNG instead.', 'error');
            return;
          }
          const imgUrl = canvas.toDataURL('image/png');
          w.document.write(`<!DOCTYPE html><html><head><title>${prod.barcode}</title></head><body style="margin:20px;text-align:center;"><img src="${imgUrl}" style="max-width:100%;"/><script>window.onload=function(){window.print();}<\/script></body></html>`);
          w.document.close();
        }
      }, 'Print Label'),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        onClick: () => modal.close()
      }, 'Close')
    );

    modal.showModal();
  }

  async function renderList() {
    clearNode(tableHost);
    const products = await getAllProducts();
    const filtered = products.filter((p) => {
      if (typeFilter !== 'all' && p.type !== typeFilter) return false;
      if (!searchQuery) return true;
      return (
        p.name.toLowerCase().includes(searchQuery) ||
        p.id.toLowerCase().includes(searchQuery) ||
        p.barcode.toLowerCase().includes(searchQuery) ||
        p.category.toLowerCase().includes(searchQuery)
      );
    });

    if (filtered.length === 0) {
      tableHost.appendChild(el('p', { className: 'help-text' }, 'No products found. Add your first product above.'));
      return;
    }

    const table = el('table', {},
      el('thead', {},
        el('tr', {},
          el('th', {}, 'Product'),
          el('th', {}, 'Type'),
          el('th', {}, 'Barcode'),
          el('th', { className: 'text-right' }, 'Price'),
          el('th', { className: 'text-right' }, 'Stock'),
          el('th', {}, 'Status'),
          el('th', {}, 'Actions')
        )
      ),
      el('tbody', {},
        ...filtered.map((p) =>
          el('tr', {},
            el('td', {},
              el('div', { style: 'font-weight:700;' }, p.name),
              el('div', { className: 'help-text' }, `${p.id} • ${p.category}`)
            ),
            el('td', {},
              el('span', { className: p.type === 'loose' ? 'badge badge-amber' : 'badge badge-green' },
                p.type === 'loose' ? 'Loose' : 'Packed'
              )
            ),
            el('td', {}, el('code', {}, p.barcode)),
            el('td', { className: 'text-right' },
              `${formatINR(p.sellingPrice)} / ${p.type === 'loose' ? 'KG' : p.stockUnit}`
            ),
            el('td', { className: 'text-right' },
              el('span', {
                className: p.currentStock <= p.minStockAlert ? 'badge badge-red' : 'badge badge-gray'
              }, `${p.currentStock} ${p.stockUnit}`)
            ),
            el('td', {},
              el('span', { className: p.active !== false ? 'badge badge-green' : 'badge badge-gray' },
                p.active !== false ? 'Active' : 'Inactive'
              )
            ),
            el('td', {},
              el('div', { className: 'btn-group' },
                el('button', {
                  type: 'button',
                  className: 'btn btn-secondary btn-sm',
                  onClick: () => loadProductIntoForm(p)
                }, 'Edit'),
                el('button', {
                  type: 'button',
                  className: 'btn btn-soft btn-sm',
                  onClick: () => showBarcodeLabelModal(p)
                }, 'Label')
              )
            )
          )
        )
      )
    );

    tableHost.appendChild(table);
  }

  container.append(formCard, listCard);
  await renderList();
}
