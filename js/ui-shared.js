/**
 * R MART Smart Kirana POS — Shared UI Helpers & Modals
 */

import {
  STORE_DEFAULTS,
  el,
  clearNode,
  formatINR,
  round2,
  round3,
  isValidPositiveQty
} from './utils.js';
import { getSetting, getReturnsForBill } from './db.js';
import { downloadBillPDF } from './pdf.js';
import { CameraBarcodeScanner } from './scanner.js';

export function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const toast = el('div', { className: `toast ${type}` }, message);
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3200);
}

/**
 * Promise-based confirmation dialog.
 */
export function showConfirmDialog({ title = 'Confirm Action', message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirmModal');
    const titleEl = document.getElementById('confirmTitle');
    const bodyEl = document.getElementById('confirmBody');
    const footerEl = document.getElementById('confirmFooter');
    const closeBtn = document.getElementById('confirmCloseBtn');

    titleEl.textContent = title;
    clearNode(bodyEl);
    clearNode(footerEl);

    bodyEl.appendChild(el('p', { style: 'margin:0;' }, message));

    const cleanup = (result) => {
      modal.close();
      resolve(result);
    };

    closeBtn.onclick = () => cleanup(false);
    const cancelBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary',
      onClick: () => cleanup(false)
    }, 'Cancel');

    const okBtn = el('button', {
      type: 'button',
      className: danger ? 'btn btn-danger' : 'btn btn-primary',
      onClick: () => cleanup(true)
    }, confirmLabel);

    footerEl.append(cancelBtn, okBtn);
    modal.showModal();
  });
}

/**
 * Weight entry modal for Loose products.
 * Resolves with weight in grams (number) or null if cancelled.
 */
export function openWeightEntryDialog(product, initialGrams = null, { allowNegative = false, maxGramsOverride = null } = {}) {
  return new Promise((resolve) => {
    const modal = document.getElementById('weightModal');
    const titleEl = document.getElementById('weightModalTitle');
    const subtitleEl = document.getElementById('weightPromptSubtitle');
    const chipsEl = document.getElementById('weightPresetChips');
    const valInput = document.getElementById('customWeightValue');
    const unitSelect = document.getElementById('customWeightUnit');
    const previewEl = document.getElementById('weightCalcPreview');
    const addBtn = document.getElementById('weightAddBtn');
    const cancelBtn = document.getElementById('weightCancelBtn');
    const closeBtn = document.getElementById('weightModalClose');

    const totalAvailGrams = maxGramsOverride !== null
      ? maxGramsOverride
      : (product.stockUnit === 'Gram'
          ? round3(product.currentStock)
          : round3(product.currentStock * (product.unitConversionFactor || 1) * 1000));

    titleEl.textContent = product.name;
    subtitleEl.textContent = `Rate: ${formatINR(product.sellingPrice)} per KG | Available: ${product.currentStock} ${product.stockUnit}`;

    let currentGrams = initialGrams || (product.defaultWeightUnit === 'kg' ? 1000 : 250);
    if (!allowNegative && totalAvailGrams > 0 && currentGrams > totalAvailGrams) {
      currentGrams = totalAvailGrams;
    }

    const presets = [
      { label: '100 g', grams: 100 },
      { label: '250 g', grams: 250 },
      { label: '500 g', grams: 500 },
      { label: '750 g', grams: 750 },
      { label: '1 KG', grams: 1000 }
    ];

    const getGramsFromInputs = () => {
      const raw = Number(valInput.value);
      if (!Number.isFinite(raw) || raw <= 0) return 0;
      return unitSelect.value === 'kg' ? round3(raw * 1000) : round3(raw);
    };

    const updatePreview = () => {
      const grams = getGramsFromInputs();
      if (!isValidPositiveQty(grams)) {
        previewEl.className = 'alert alert-warn';
        previewEl.textContent = 'Enter a valid weight greater than zero.';
        addBtn.disabled = true;
        return;
      }
      if (!allowNegative && grams > totalAvailGrams + 0.001) {
        const availLabel = totalAvailGrams >= 1000
          ? `${round3(totalAvailGrams / 1000)} KG`
          : `${Math.round(totalAvailGrams)} g`;
        previewEl.className = 'alert alert-danger';
        previewEl.textContent = `Insufficient stock! Maximum available: ${availLabel}.`;
        addBtn.disabled = true;
        return;
      }
      const price = round2((product.sellingPrice * grams) / 1000);
      const label = grams >= 1000 ? `${round3(grams / 1000)} KG` : `${Math.round(grams)} g`;
      previewEl.className = 'alert alert-success';
      previewEl.textContent = `${label} × ${formatINR(product.sellingPrice)}/KG = ${formatINR(price)}`;
      addBtn.disabled = false;
    };

    clearNode(chipsEl);
    const chipButtons = presets.map((p) => {
      const btn = el('button', {
        type: 'button',
        className: 'chip-btn',
        onClick: () => {
          unitSelect.value = p.grams >= 1000 ? 'kg' : 'g';
          valInput.value = p.grams >= 1000 ? p.grams / 1000 : p.grams;
          chipButtons.forEach((b) => b.classList.remove('selected'));
          btn.classList.add('selected');
          updatePreview();
        }
      }, p.label);
      chipsEl.appendChild(btn);
      return btn;
    });

    if (currentGrams >= 1000 && currentGrams % 1000 === 0) {
      unitSelect.value = 'kg';
      valInput.value = currentGrams / 1000;
    } else {
      unitSelect.value = 'g';
      valInput.value = currentGrams;
    }
    updatePreview();

    valInput.oninput = () => {
      chipButtons.forEach((b) => b.classList.remove('selected'));
      updatePreview();
    };
    unitSelect.onchange = updatePreview;

    const finish = (res) => {
      modal.close();
      resolve(res);
    };

    closeBtn.onclick = () => finish(null);
    cancelBtn.onclick = () => finish(null);
    addBtn.onclick = () => {
      const grams = getGramsFromInputs();
      if (isValidPositiveQty(grams)) finish(grams);
    };

    modal.showModal();
    valInput.focus();
  });
}

/**
 * Open Camera Barcode Scanner modal.
 */
export function openCameraScannerModal(onBarcodeDetected, { continuous = false } = {}) {
  const modal = document.getElementById('scannerModal');
  const videoEl = document.getElementById('scannerVideo');
  const statusEl = document.getElementById('scannerStatusAlert');
  const closeBtn = document.getElementById('scannerCloseBtn');
  const doneBtn = document.getElementById('scannerDoneBtn');

  statusEl.className = 'alert alert-info';
  statusEl.textContent = 'Starting rear camera...';

  const scanner = new CameraBarcodeScanner({
    videoEl,
    onStatus: (msg) => {
      statusEl.className = 'alert alert-info';
      statusEl.textContent = msg;
    },
    onError: (msg) => {
      statusEl.className = 'alert alert-warn';
      statusEl.textContent = msg;
    },
    onScan: (code) => {
      statusEl.className = 'alert alert-success';
      statusEl.textContent = `Scanned: ${code}`;
      if (!continuous) {
        scanner.stop();
        modal.close();
      }
      onBarcodeDetected(code);
    }
  });

  const stopAndClose = () => {
    scanner.stop();
    modal.close();
  };

  closeBtn.onclick = stopAndClose;
  doneBtn.onclick = stopAndClose;
  modal.oncancel = stopAndClose;

  modal.showModal();
  scanner.start();
}

/**
 * Build WhatsApp share URL (manual review & send, never auto-sent).
 */
export function buildWhatsAppBillUrl(bill) {
  if (!bill.customerMobile) return null;
  const lines = [
    `*${STORE_DEFAULTS.storeName}*`,
    STORE_DEFAULTS.address,
    `Contact: ${STORE_DEFAULTS.contact}`,
    `-------------------------`,
    `Bill ID: *${bill.billId}*`,
    `Date: ${bill.dateDisplay} ${bill.timeDisplay}`,
    bill.customerName ? `Customer: ${bill.customerName}` : null,
    `-------------------------`,
    ...bill.items.map(
      (i) => `• ${i.name} (${i.unitLabel}) - ₹${round2(i.itemTotal).toFixed(2)}`
    ),
    `-------------------------`,
    round2(bill.discount) > 0 ? `Discount: -₹${round2(bill.discount).toFixed(2)}` : null,
    `*Grand Total: ₹${round2(bill.grandTotal).toFixed(2)}*`,
    `Payment: ${bill.paymentMethod} (${bill.paymentStatus})`,
    ``,
    STORE_DEFAULTS.policyFooter
  ].filter(Boolean);

  const phone = `91${bill.customerMobile}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

/**
 * Show full Bill Receipt / History Detail modal with PDF download & WhatsApp share.
 */
export async function openBillDetailModal(bill, { onStartReturn = null } = {}) {
  const modal = document.getElementById('billDetailModal');
  const titleEl = document.getElementById('billDetailTitle');
  const bodyEl = document.getElementById('billDetailBody');
  const footerEl = document.getElementById('billDetailFooter');
  const closeBtn = document.getElementById('billDetailCloseBtn');

  titleEl.textContent = `Bill ${bill.billId}`;
  clearNode(bodyEl);
  clearNode(footerEl);

  const returns = await getReturnsForBill(bill.billId);
  const posSettings = await getSetting('pos');

  // Store Header
  bodyEl.appendChild(
    el('div', { style: 'text-align:center; margin-bottom:12px;' },
      el('div', { style: 'font-weight:800; font-size:1.15rem; color:var(--primary);' }, STORE_DEFAULTS.storeName),
      el('div', { className: 'help-text' }, STORE_DEFAULTS.address),
      el('div', { className: 'help-text' }, `Contact: ${STORE_DEFAULTS.contact}`)
    )
  );

  // Bill Metadata
  bodyEl.appendChild(
    el('div', { className: 'alert alert-info', style: 'margin-bottom:12px;' },
      el('div', {}, el('strong', {}, 'Bill ID: '), bill.billId),
      el('div', {}, el('strong', {}, 'Date & Time: '), `${bill.dateDisplay} at ${bill.timeDisplay}`),
      el('div', {}, el('strong', {}, 'Customer: '), bill.customerName || (bill.customerMobile ? 'Customer' : 'Walk-in / Guest')),
      bill.customerMobile ? el('div', {}, el('strong', {}, 'Mobile: '), bill.customerMobile) : null,
      el('div', {}, el('strong', {}, 'Payment: '), `${bill.paymentMethod} — ${bill.paymentStatus}`)
    )
  );

  // Items Table
  const table = el('table', {},
    el('thead', {},
      el('tr', {},
        el('th', {}, 'Product'),
        el('th', { className: 'text-right' }, 'Qty/Wt'),
        el('th', { className: 'text-right' }, 'Rate'),
        el('th', { className: 'text-right' }, 'Total')
      )
    ),
    el('tbody', {},
      ...bill.items.map((item) =>
        el('tr', {},
          el('td', {}, item.name),
          el('td', { className: 'text-right' }, item.unitLabel || String(item.quantity)),
          el('td', { className: 'text-right' }, formatINR(item.unitPrice)),
          el('td', { className: 'text-right' }, formatINR(item.itemTotal))
        )
      )
    )
  );
  bodyEl.appendChild(el('div', { className: 'table-wrap' }, table));

  // Totals
  const totalsBox = el('div', { style: 'margin-top:12px; text-align:right;' },
    el('div', {}, `Subtotal: ${formatINR(bill.subtotal)}`),
    round2(bill.discount) > 0 ? el('div', {}, `Discount: -${formatINR(bill.discount)}`) : null,
    el('div', { style: 'font-size:1.15rem; font-weight:800; color:var(--primary); margin-top:4px;' },
      `Grand Total: ${formatINR(bill.grandTotal)}`
    ),
    bill.paymentMethod === 'Cash' && bill.cashReceived !== null
      ? el('div', { className: 'help-text', style: 'margin-top:4px;' },
          `Cash Received: ${formatINR(bill.cashReceived)} | Change Returned: ${formatINR(bill.changeReturned || 0)}`
        )
      : null
  );
  bodyEl.appendChild(totalsBox);

  // Return history if any
  if (returns.length > 0) {
    bodyEl.appendChild(
      el('div', { className: 'alert alert-warn', style: 'margin-top:12px;' },
        el('strong', {}, `Returns Recorded (${returns.length}):`),
        ...returns.map((r) =>
          el('div', { style: 'margin-top:4px; font-size:0.86rem;' },
            `${r.returnId} (${r.dateDisplay}) — ${r.action}: ${formatINR(r.totalRefundAmount)}`
          )
        )
      )
    );
  }

  bodyEl.appendChild(
    el('p', { className: 'help-text', style: 'text-align:center; margin-top:14px; font-style:italic;' },
      STORE_DEFAULTS.policyFooter
    )
  );

  // Footer Actions
  const pdfBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    onClick: () => {
      try {
        downloadBillPDF(bill, posSettings?.pdfFormat || 'a4');
        showToast('Bill PDF downloaded.', 'success');
      } catch (err) {
        showToast(err.message || 'Failed to generate PDF.', 'error');
      }
    }
  }, 'Download Bill PDF');

  const waUrl = buildWhatsAppBillUrl(bill);
  const waBtn = waUrl
    ? el('a', {
        href: waUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        className: 'btn btn-soft'
      }, 'Send Bill on WhatsApp')
    : el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        disabled: true,
        title: 'Customer mobile number not provided'
      }, 'Send Bill on WhatsApp');

  footerEl.append(pdfBtn, waBtn);

  if (onStartReturn) {
    footerEl.appendChild(
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        onClick: () => {
          modal.close();
          onStartReturn(bill);
        }
      }, 'Return / Replace')
    );
  }

  const doneBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    onClick: () => modal.close()
  }, 'Close');
  footerEl.appendChild(doneBtn);

  closeBtn.onclick = () => modal.close();
  modal.showModal();
}
