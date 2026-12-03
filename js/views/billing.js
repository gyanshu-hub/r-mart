/**
 * R MART Smart Kirana POS — New Billing, Scanner, Cart & Payments View
 */

import {
  el,
  clearNode,
  round2,
  round3,
  formatINR,
  isValidIndianMobile,
  isValidPrice,
  isValidPositiveQty,
  buildDynamicUpiUri,
  isValidUpiVpa
} from '../utils.js';
import {
  getAllProducts,
  getProductById,
  getProductByBarcode,
  getSetting,
  peekNextBillId,
  completeBillAtomic
} from '../db.js';
import { attachHidScannerListener, renderQRCodeToElement } from '../scanner.js';
import {
  showToast,
  showConfirmDialog,
  openWeightEntryDialog,
  openCameraScannerModal,
  openBillDetailModal
} from '../ui-shared.js';

export async function renderBillingView(container, _params = {}, navigate = () => {}) {
  clearNode(container);

  let cart = []; // { product, quantity, weightGrams, unitLabel, itemTotal }
  let discount = 0;
  let isSubmitting = false;

  const posSettings = await getSetting('pos');
  let allowNegativeStock = Boolean(posSettings?.allowNegativeStock);

  function getMaxSellableQty(product) {
    const factor = Number(product.unitConversionFactor || 1);
    if (product.type === 'loose') {
      return product.stockUnit === 'Gram'
        ? round3(Math.max(0, product.currentStock) / 1000)
        : round3(Math.max(0, product.currentStock) * factor);
    }
    return round3(Math.max(0, product.currentStock) * factor);
  }

  const leftCol = el('div');
  const rightCol = el('div');
  const layout = el('div', { className: 'billing-layout' }, leftCol, rightCol);
  container.appendChild(layout);

  // ==================== SCANNER & SEARCH CARD ====================
  const scannerCard = el('section', { className: 'card' });
  const barcodeInput = el('input', {
    id: 'billingBarcodeInput',
    className: 'input',
    type: 'text',
    placeholder: 'Scan barcode or search product by name / ID...',
    autocomplete: 'off'
  });

  const scanBtn = el('button', {
    id: 'billingCameraScanBtn',
    type: 'button',
    className: 'btn btn-primary',
    onClick: () => {
      openCameraScannerModal((code) => {
        handleBarcodeScanned(code);
      });
    }
  }, 'Scan Camera');

  const searchResultsBox = el('div', { style: 'margin-top:10px;' });

  const hidIndicator = el('div', { className: 'help-text', style: 'margin-top:8px;' },
    'USB/Bluetooth barcode scanner ready. You can scan anytime or search manually below.'
  );

  scannerCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Scan or Search Product'),
      el('span', { className: 'badge badge-green' }, 'Scanner Ready')
    ),
    el('div', { style: 'display:flex; gap:8px; flex-wrap:wrap;' },
      el('div', { style: 'flex:1; min-width:200px;' }, barcodeInput),
      scanBtn
    ),
    hidIndicator,
    searchResultsBox
  );

  leftCol.appendChild(scannerCard);

  // ==================== CART CARD ====================
  const cartCard = el('section', { className: 'card' });
  const cartBody = el('div');
  cartCard.append(
    el('div', { className: 'card-header' },
      el('h2', { className: 'card-title' }, 'Current Bill Cart'),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        onClick: async () => {
          if (cart.length === 0) return;
          const ok = await showConfirmDialog({
            title: 'Clear Cart',
            message: 'Remove all items from the current bill?',
            confirmLabel: 'Clear',
            danger: true
          });
          if (ok) {
            cart = [];
            discount = 0;
            renderCart();
          }
        }
      }, 'Clear Cart')
    ),
    cartBody
  );
  leftCol.appendChild(cartCard);

  // ==================== CUSTOMER & CHECKOUT CARD ====================
  const checkoutCard = el('section', { className: 'card' });
  const custNameInput = el('input', {
    id: 'billCustName',
    className: 'input',
    type: 'text',
    placeholder: 'Optional (e.g. Ramesh Kumar)'
  });
  const custMobileInput = el('input', {
    id: 'billCustMobile',
    className: 'input',
    type: 'tel',
    inputMode: 'numeric',
    maxLength: 10,
    placeholder: 'Optional 10-digit mobile'
  });
  const mobileErrEl = el('div', { className: 'error-text', style: 'display:none;' });

  custMobileInput.addEventListener('input', () => {
    const val = custMobileInput.value.trim();
    if (val && !isValidIndianMobile(val)) {
      custMobileInput.classList.add('input-error');
      mobileErrEl.style.display = 'block';
      mobileErrEl.textContent = 'Mobile number must be exactly 10 digits (numbers only).';
    } else {
      custMobileInput.classList.remove('input-error');
      mobileErrEl.style.display = 'none';
    }
  });

  const discountInput = el('input', {
    id: 'billDiscountInput',
    className: 'input',
    type: 'number',
    step: '0.01',
    min: '0',
    value: '0',
    onInput: () => {
      const val = Number(discountInput.value);
      discount = isValidPrice(val) ? round2(val) : 0;
      renderTotals();
    }
  });

  const totalsBox = el('div', { className: 'alert alert-success', style: 'margin-top:12px;' });

  const payCashBtn = el('button', {
    id: 'payCashBtn',
    type: 'button',
    className: 'btn btn-primary',
    style: 'flex:1;',
    onClick: () => startPayment('Cash')
  }, 'Pay Cash');

  const payUpiBtn = el('button', {
    id: 'payUpiBtn',
    type: 'button',
    className: 'btn btn-soft',
    style: 'flex:1;',
    onClick: () => startPayment('UPI')
  }, 'Pay UPI QR');

  checkoutCard.append(
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Customer & Payment')),
    el('div', { className: 'form-grid' },
      el('div', { className: 'form-field' },
        el('label', { for: 'billCustName' }, 'Customer Name (Optional)'),
        custNameInput
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'billCustMobile' }, 'Mobile Number (Optional, 10 digits)'),
        custMobileInput,
        mobileErrEl
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'billDiscountInput' }, 'Owner Discount (₹)'),
        discountInput
      )
    ),
    totalsBox,
    el('div', { className: 'btn-group', style: 'margin-top:12px;' }, payCashBtn, payUpiBtn)
  );
  rightCol.appendChild(checkoutCard);

  // ==================== PRODUCT ADDING LOGIC ====================
  async function addProductToCart(productInput) {
    const product = (await getProductById(productInput.id)) || productInput;
    if (product.active === false) {
      showToast(`"${product.name}" is inactive. Activate it in Products first.`, 'error');
      return;
    }

    const pos = await getSetting('pos');
    allowNegativeStock = Boolean(pos?.allowNegativeStock);
    const maxQty = getMaxSellableQty(product);

    if (!allowNegativeStock && maxQty <= 0) {
      showToast(`Out of stock: "${product.name}" has 0 available in inventory.`, 'error');
      return;
    }

    if (product.type === 'loose') {
      const usedKg = cart
        .filter((c) => c.product.id === product.id)
        .reduce((s, c) => s + c.quantity, 0);
      const remainingGrams = round3(Math.max(0, (maxQty - usedKg) * 1000));
      if (!allowNegativeStock && remainingGrams <= 0) {
        showToast(`Maximum available stock (${maxQty} KG) for "${product.name}" is already in the cart.`, 'error');
        return;
      }

      const grams = await openWeightEntryDialog(product, null, {
        allowNegative: allowNegativeStock,
        maxGramsOverride: allowNegativeStock ? null : remainingGrams
      });
      if (!grams) return;
      const qtyKg = round3(grams / 1000);
      const unitLabel = grams >= 1000 ? `${qtyKg} kg` : `${Math.round(grams)} g`;
      const itemTotal = round2((product.sellingPrice * grams) / 1000);

      cart.push({
        product,
        quantity: qtyKg,
        weightGrams: grams,
        unitLabel,
        itemTotal
      });
      showToast(`Added ${product.name} (${unitLabel})`, 'success');
    } else {
      // Packed product: direct add, increment if already in cart, capped at available stock
      const existing = cart.find((c) => c.product.id === product.id);
      if (existing) {
        existing.product = product;
        const nextQty = round3(existing.quantity + 1);
        if (!allowNegativeStock && nextQty > maxQty) {
          showToast(`Cannot add more "${product.name}". Maximum available stock is ${maxQty} ${product.stockUnit}.`, 'error');
          return;
        }
        existing.quantity = nextQty;
        existing.unitLabel = `${existing.quantity} ${product.stockUnit}`;
        existing.itemTotal = round2(product.sellingPrice * existing.quantity);
      } else {
        const initQty = !allowNegativeStock && maxQty < 1 ? maxQty : 1;
        cart.push({
          product,
          quantity: initQty,
          weightGrams: null,
          unitLabel: `${initQty} ${product.stockUnit}`,
          itemTotal: round2(product.sellingPrice * initQty)
        });
      }
      showToast(`Added ${product.name}`, 'success');
    }

    renderCart();
  }

  async function handleBarcodeScanned(rawCode) {
    const code = String(rawCode || '').trim();
    if (!code) return;
    const product = await getProductByBarcode(code);
    if (product) {
      barcodeInput.value = '';
      clearNode(searchResultsBox);
      await addProductToCart(product);
    } else {
      const addNow = await showConfirmDialog({
        title: 'Product Not Found',
        message: `Product Not Found for barcode "${code}". Would you like to add this product?`,
        confirmLabel: 'Add Product'
      });
      if (addNow) {
        navigate('products', { prefillBarcode: code });
      }
    }
  }

  // Manual search / Enter barcode
  let cachedActiveProducts = await getAllProducts({ activeOnly: true });

  const renderSearchResults = (query) => {
    clearNode(searchResultsBox);
    const q = query.trim().toLowerCase();
    if (!q) return;

    const matches = cachedActiveProducts
      .filter((p) =>
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      )
      .slice(0, 6);

    if (matches.length === 0) {
      searchResultsBox.appendChild(
        el('div', { className: 'help-text' }, 'No matching active products. Press Enter if scanning an unknown barcode.')
      );
      return;
    }

    searchResultsBox.appendChild(
      el('div', { className: 'quick-chips' },
        ...matches.map((p) =>
          el('button', {
            type: 'button',
            className: 'chip-btn',
            onClick: () => {
              barcodeInput.value = '';
              clearNode(searchResultsBox);
              addProductToCart(p);
            }
          }, `${p.name} (${formatINR(p.sellingPrice)}${p.type === 'loose' ? '/KG' : ''})`)
        )
      )
    );
  };

  barcodeInput.addEventListener('input', () => renderSearchResults(barcodeInput.value));
  barcodeInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = barcodeInput.value.trim();
      if (!val) return;
      await handleBarcodeScanned(val);
    }
  });

  // Attach global USB/Bluetooth HID scanner listener while on billing view
  const detachHid = attachHidScannerListener((code) => {
    if (document.body.contains(barcodeInput)) {
      handleBarcodeScanned(code);
    }
  });
  container._cleanup = () => detachHid();

  // ==================== CART & TOTALS RENDERING ====================
  function computeTotals() {
    const subtotal = round2(cart.reduce((sum, item) => sum + item.itemTotal, 0));
    const appliedDiscount = round2(Math.min(subtotal, Math.max(0, discount)));
    const grandTotal = round2(Math.max(0, subtotal - appliedDiscount));
    return { subtotal, appliedDiscount, grandTotal };
  }

  function renderTotals() {
    const { subtotal, appliedDiscount, grandTotal } = computeTotals();
    clearNode(totalsBox);
    totalsBox.append(
      el('div', { style: 'display:flex; justify-content:space-between;' },
        el('span', {}, `Items (${cart.length}):`),
        el('strong', {}, formatINR(subtotal))
      ),
      appliedDiscount > 0
        ? el('div', { style: 'display:flex; justify-content:space-between;' },
            el('span', {}, 'Discount:'),
            el('strong', {}, `- ${formatINR(appliedDiscount)}`)
          )
        : null,
      el('div', { style: 'display:flex; justify-content:space-between; font-size:1.25rem; margin-top:6px; border-top:1px solid #bbf7d0; padding-top:6px;' },
        el('strong', {}, 'Grand Total:'),
        el('strong', { style: 'color:var(--primary-hover);' }, formatINR(grandTotal))
      )
    );
    const empty = cart.length === 0 || grandTotal <= 0;
    payCashBtn.disabled = empty;
    payUpiBtn.disabled = empty;
  }

  function renderCart() {
    clearNode(cartBody);
    if (cart.length === 0) {
      cartBody.appendChild(el('p', { className: 'help-text', style: 'margin:0;' }, 'Cart is empty. Scan a barcode or search a product to begin billing.'));
      renderTotals();
      return;
    }

    const table = el('table', {},
      el('thead', {},
        el('tr', {},
          el('th', {}, 'Product'),
          el('th', {}, 'Qty / Weight'),
          el('th', { className: 'text-right' }, 'Rate'),
          el('th', { className: 'text-right' }, 'Total'),
          el('th', {}, '')
        )
      ),
      el('tbody', {},
        ...cart.map((item, idx) => {
          const p = item.product;
          const maxQty = getMaxSellableQty(p);
          const qtyControl = p.type === 'loose'
            ? el('button', {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                onClick: async () => {
                  const fresh = (await getProductById(p.id)) || p;
                  item.product = fresh;
                  const otherKg = cart
                    .filter((c, i) => i !== idx && c.product.id === fresh.id)
                    .reduce((s, c) => s + c.quantity, 0);
                  const maxGrams = round3(Math.max(0, (getMaxSellableQty(fresh) - otherKg) * 1000));
                  const newGrams = await openWeightEntryDialog(fresh, item.weightGrams, {
                    allowNegative: allowNegativeStock,
                    maxGramsOverride: allowNegativeStock ? null : maxGrams
                  });
                  if (!newGrams) return;
                  item.weightGrams = newGrams;
                  item.quantity = round3(newGrams / 1000);
                  item.unitLabel = newGrams >= 1000 ? `${item.quantity} kg` : `${Math.round(newGrams)} g`;
                  item.itemTotal = round2((fresh.sellingPrice * newGrams) / 1000);
                  renderCart();
                }
              }, `${item.unitLabel} ✎`)
            : el('div', { style: 'display:flex; align-items:center; gap:4px;' },
                el('button', {
                  type: 'button',
                  className: 'btn btn-secondary btn-sm',
                  onClick: () => {
                    if (item.quantity <= 1) {
                      cart.splice(idx, 1);
                    } else {
                      item.quantity = round3(item.quantity - 1);
                      item.unitLabel = `${item.quantity} ${p.stockUnit}`;
                      item.itemTotal = round2(p.sellingPrice * item.quantity);
                    }
                    renderCart();
                  }
                }, '−'),
                el('input', {
                  className: 'input',
                  type: 'number',
                  min: '1',
                  max: allowNegativeStock ? undefined : String(maxQty),
                  step: '1',
                  value: String(item.quantity),
                  style: 'width:68px; min-height:36px; padding:4px 6px; text-align:center;',
                  onChange: (e) => {
                    const q = Number(e.target.value);
                    if (!isValidPositiveQty(q)) {
                      e.target.value = String(item.quantity);
                      return;
                    }
                    if (!allowNegativeStock && q > maxQty) {
                      showToast(`Only ${maxQty} ${p.stockUnit} available in inventory for "${p.name}".`, 'error');
                      item.quantity = maxQty;
                      e.target.value = String(maxQty);
                    } else {
                      item.quantity = round3(q);
                    }
                    item.unitLabel = `${item.quantity} ${p.stockUnit}`;
                    item.itemTotal = round2(p.sellingPrice * item.quantity);
                    renderCart();
                  }
                }),
                el('button', {
                  type: 'button',
                  className: 'btn btn-secondary btn-sm',
                  disabled: !allowNegativeStock && item.quantity >= maxQty,
                  onClick: () => {
                    if (!allowNegativeStock && item.quantity + 1 > maxQty) {
                      showToast(`Maximum available stock for "${p.name}" is ${maxQty} ${p.stockUnit}.`, 'error');
                      return;
                    }
                    item.quantity = round3(item.quantity + 1);
                    item.unitLabel = `${item.quantity} ${p.stockUnit}`;
                    item.itemTotal = round2(p.sellingPrice * item.quantity);
                    renderCart();
                  }
                }, '+')
              );

          return el('tr', {},
            el('td', {},
              el('div', { style: 'font-weight:700;' }, p.name),
              el('div', { className: 'help-text' }, `${p.barcode} • Available: ${maxQty} ${p.type === 'loose' ? 'KG' : p.stockUnit}`)
            ),
            el('td', {}, qtyControl),
            el('td', { className: 'text-right' }, formatINR(p.sellingPrice)),
            el('td', { className: 'text-right', style: 'font-weight:700;' }, formatINR(item.itemTotal)),
            el('td', {},
              el('button', {
                type: 'button',
                className: 'btn btn-secondary btn-sm',
                style: 'color:var(--danger);',
                ariaLabel: `Remove ${p.name}`,
                onClick: () => {
                  cart.splice(idx, 1);
                  renderCart();
                }
              }, '✕')
            )
          );
        })
      )
    );

    cartBody.appendChild(el('div', { className: 'table-wrap' }, table));
    renderTotals();
  }

  // ==================== PAYMENT FLOWS ====================
  async function verifyCartStockRealTime() {
    const pos = await getSetting('pos');
    allowNegativeStock = Boolean(pos?.allowNegativeStock);
    if (allowNegativeStock) return true;

    const requestedByProduct = new Map();
    for (const item of cart) {
      const pid = item.product.id;
      requestedByProduct.set(pid, round3((requestedByProduct.get(pid) || 0) + item.quantity));
    }

    for (const [pid, reqQty] of requestedByProduct.entries()) {
      const fresh = await getProductById(pid);
      if (!fresh) {
        showToast('A product in the cart no longer exists.', 'error');
        return false;
      }
      for (const c of cart) {
        if (c.product.id === pid) c.product = fresh;
      }
      const maxQty = getMaxSellableQty(fresh);
      if (maxQty <= 0) {
        renderCart();
        showToast(`"${fresh.name}" is out of stock (0 available). Please remove it to proceed.`, 'error');
        return false;
      }
      if (reqQty > maxQty + 0.0001) {
        renderCart();
        showToast(`Insufficient stock for "${fresh.name}": requested ${reqQty}, available ${maxQty}.`, 'error');
        return false;
      }
    }
    return true;
  }

  async function startPayment(method) {
    if (isSubmitting || cart.length === 0) return;

    const mobile = custMobileInput.value.trim();
    if (mobile && !isValidIndianMobile(mobile)) {
      custMobileInput.classList.add('input-error');
      mobileErrEl.style.display = 'block';
      mobileErrEl.textContent = 'Mobile number must be exactly 10 digits (numbers only).';
      showToast('Please enter a valid 10-digit mobile number or leave it blank.', 'error');
      custMobileInput.focus();
      return;
    }

    const stockOk = await verifyCartStockRealTime();
    if (!stockOk) return;

    const { grandTotal, appliedDiscount } = computeTotals();
    if (grandTotal <= 0) {
      showToast('Bill total must be greater than ₹0.', 'error');
      return;
    }

    if (method === 'Cash') {
      openCashPaymentModal(grandTotal, appliedDiscount);
    } else {
      await openUpiPaymentModal(grandTotal, appliedDiscount);
    }
  }

  function openCashPaymentModal(grandTotal, appliedDiscount) {
    const modal = document.getElementById('paymentModal');
    const titleEl = document.getElementById('paymentModalTitle');
    const bodyEl = document.getElementById('paymentModalBody');
    const footerEl = document.getElementById('paymentModalFooter');
    const closeBtn = document.getElementById('paymentCloseBtn');

    titleEl.textContent = 'Cash Payment Calculator';
    clearNode(bodyEl);
    clearNode(footerEl);

    const cashInput = el('input', {
      id: 'cashReceivedInput',
      className: 'input',
      type: 'number',
      step: '1',
      min: '0',
      placeholder: `Enter cash received (min ${grandTotal})`,
      value: String(grandTotal)
    });

    const summaryBox = el('div', { className: 'alert alert-success', style: 'margin-top:12px;' });
    const completeCashBtn = el('button', {
      id: 'completeCashBillBtn',
      type: 'button',
      className: 'btn btn-primary'
    }, 'Complete Cash Bill');

    const updateCashCalc = () => {
      const received = round2(cashInput.value);
      const diff = round2(received - grandTotal);
      clearNode(summaryBox);
      if (!Number.isFinite(received) || received < grandTotal) {
        const remaining = round2(grandTotal - (Number.isFinite(received) ? received : 0));
        summaryBox.className = 'alert alert-warn';
        summaryBox.append(
          el('div', {}, `Bill Amount: ${formatINR(grandTotal)}`),
          el('div', { style: 'font-weight:800; margin-top:4px;' }, `Remaining Balance Needed: ${formatINR(remaining)}`)
        );
        completeCashBtn.disabled = true;
      } else {
        summaryBox.className = 'alert alert-success';
        summaryBox.append(
          el('div', {}, `Bill Amount: ${formatINR(grandTotal)}`),
          el('div', {}, `Cash Received: ${formatINR(received)}`),
          el('div', { style: 'font-weight:800; font-size:1.15rem; margin-top:4px;' }, `Return Change: ${formatINR(diff)}`)
        );
        completeCashBtn.disabled = false;
      }
    };

    const quickAmounts = [10, 20, 50, 100, 200, 500, 2000];
    const quickChips = el('div', { className: 'quick-chips', style: 'margin-top:10px;' },
      el('button', {
        type: 'button',
        className: 'chip-btn',
        onClick: () => {
          cashInput.value = String(grandTotal);
          updateCashCalc();
        }
      }, 'Exact'),
      ...quickAmounts.map((amt) =>
        el('button', {
          type: 'button',
          className: 'chip-btn',
          onClick: () => {
            cashInput.value = String(amt);
            updateCashCalc();
          }
        }, `₹${amt}`)
      )
    );

    cashInput.addEventListener('input', updateCashCalc);
    updateCashCalc();

    completeCashBtn.onclick = async () => {
      if (isSubmitting) return;
      const received = round2(cashInput.value);
      if (received < grandTotal) return;
      const change = round2(received - grandTotal);
      await finalizeBill({
        paymentMethod: 'Cash',
        paymentStatus: 'Paid',
        cashReceived: received,
        changeReturned: change,
        appliedDiscount,
        modal
      });
    };

    closeBtn.onclick = () => modal.close();
    bodyEl.append(
      el('div', { style: 'font-size:1.1rem; font-weight:700; margin-bottom:10px;' }, `Grand Total: ${formatINR(grandTotal)}`),
      el('div', { className: 'form-field' },
        el('label', { for: 'cashReceivedInput' }, 'Cash Received from Customer (₹)'),
        cashInput
      ),
      quickChips,
      summaryBox
    );

    footerEl.append(
      el('button', { type: 'button', className: 'btn btn-secondary', onClick: () => modal.close() }, 'Cancel'),
      completeCashBtn
    );

    modal.showModal();
    cashInput.select();
  }

  async function openUpiPaymentModal(grandTotal, appliedDiscount) {
    const upiSetting = await getSetting('upi');
    const modal = document.getElementById('paymentModal');
    const titleEl = document.getElementById('paymentModalTitle');
    const bodyEl = document.getElementById('paymentModalBody');
    const footerEl = document.getElementById('paymentModalFooter');
    const closeBtn = document.getElementById('paymentCloseBtn');

    titleEl.textContent = 'Dynamic UPI QR Payment';
    clearNode(bodyEl);
    clearNode(footerEl);

    if (!upiSetting || !isValidUpiVpa(upiSetting.vpa)) {
      bodyEl.append(
        el('div', { className: 'alert alert-warn' },
          'UPI ID (VPA) is not configured yet. Please upload your PhonePe/UPI QR or enter your UPI ID in Settings.'
        )
      );
      footerEl.append(
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: () => modal.close() }, 'Close'),
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => {
            modal.close();
            navigate('settings');
          }
        }, 'Go to UPI Settings')
      );
      closeBtn.onclick = () => modal.close();
      modal.showModal();
      return;
    }

    const payeeName = upiSetting.payeeName && upiSetting.payeeName !== 'R MART'
      ? upiSetting.payeeName
      : 'Durgawati Devi';

    const previewBillRef = await peekNextBillId();
    const upiUri = buildDynamicUpiUri({
      vpa: upiSetting.vpa,
      payeeName,
      amount: grandTotal,
      billRef: previewBillRef
    });

    const qrBox = el('div', { className: 'qr-preview-box' });
    const renderDynamicQr = () => {
      try {
        renderQRCodeToElement(qrBox, upiUri, 5);
      } catch (err) {
        qrBox.textContent = err.message;
      }
    };
    const renderStaticPhonePeQr = () => {
      clearNode(qrBox);
      qrBox.appendChild(
        el('img', {
          src: './assets/durgawati-devi-upi-qr.jpg',
          alt: 'PhonePe QR - Durgawati Devi',
          style: 'max-width:250px; width:100%; height:auto; border-radius:8px;'
        })
      );
    };

    renderDynamicQr();

    const modeDynamicBtn = el('button', {
      type: 'button',
      className: 'chip-btn selected',
      onClick: () => {
        modeDynamicBtn.classList.add('selected');
        modeStaticBtn.classList.remove('selected');
        renderDynamicQr();
      }
    }, 'Dynamic QR (Exact ₹)');

    const modeStaticBtn = el('button', {
      type: 'button',
      className: 'chip-btn',
      onClick: () => {
        modeStaticBtn.classList.add('selected');
        modeDynamicBtn.classList.remove('selected');
        renderStaticPhonePeQr();
      }
    }, 'PhonePe QR (Durgawati Devi)');

    const confirmUpiBtn = el('button', {
      id: 'confirmUpiPaymentBtn',
      type: 'button',
      className: 'btn btn-primary',
      onClick: async () => {
        if (isSubmitting) return;
        await finalizeBill({
          paymentMethod: 'UPI',
          paymentStatus: 'Paid',
          upiVpa: upiSetting.vpa,
          upiRef: previewBillRef,
          appliedDiscount,
          modal
        });
      }
    }, 'Confirm UPI Payment');

    closeBtn.onclick = () => modal.close();
    bodyEl.append(
      el('div', { style: 'text-align:center; margin-bottom:10px;' },
        el('div', { style: 'font-size:1.25rem; font-weight:800; color:var(--primary);' }, `Pay ${formatINR(grandTotal)}`),
        el('div', { className: 'help-text' }, `Payee: ${payeeName} (${upiSetting.vpa})`),
        el('div', { className: 'help-text' }, `Ref: ${previewBillRef}`)
      ),
      el('div', { className: 'quick-chips', style: 'justify-content:center; margin-bottom:10px;' },
        modeDynamicBtn,
        modeStaticBtn
      ),
      qrBox,
      el('div', { className: 'alert alert-warn', style: 'margin-top:12px; margin-bottom:0;' },
        'Ask customer to scan & pay the exact amount. Check your PhonePe / Bank app, then tap "Confirm UPI Payment" below.'
      )
    );

    footerEl.append(
      el('button', { type: 'button', className: 'btn btn-secondary', onClick: () => modal.close() }, 'Cancel'),
      el('a', { href: upiUri, className: 'btn btn-soft' }, 'Open UPI App'),
      confirmUpiBtn
    );

    modal.showModal();
  }

  async function finalizeBill({
    paymentMethod,
    paymentStatus,
    cashReceived = null,
    changeReturned = null,
    upiVpa = null,
    upiRef = null,
    appliedDiscount = 0,
    modal
  }) {
    if (isSubmitting) return;
    isSubmitting = true;
    try {
      const bill = await completeBillAtomic({
        items: cart.map((c) => ({
          productId: c.product.id,
          name: c.product.name,
          quantity: c.quantity,
          weightGrams: c.weightGrams
        })),
        discount: appliedDiscount,
        customerName: custNameInput.value,
        customerMobile: custMobileInput.value,
        paymentMethod,
        paymentStatus,
        cashReceived,
        changeReturned,
        upiVpa,
        upiRef
      });

      modal.close();
      cart = [];
      discount = 0;
      discountInput.value = '0';
      custNameInput.value = '';
      custMobileInput.value = '';
      cachedActiveProducts = await getAllProducts({ activeOnly: true });
      renderCart();

      showToast(`Bill ${bill.billId} saved (${paymentMethod} - ${paymentStatus})`, 'success');
      await openBillDetailModal(bill);
    } catch (err) {
      showToast(err.message || 'Failed to save bill.', 'error');
    } finally {
      isSubmitting = false;
    }
  }

  renderCart();
}
