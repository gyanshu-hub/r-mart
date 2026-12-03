/**
 * R MART Smart Kirana POS — Settings (UPI Setup, POS Options, 30-Day Retention)
 */

import {
  STORE_DEFAULTS,
  el,
  clearNode,
  sanitizeText,
  parseUpiUri,
  isValidUpiVpa,
  buildDynamicUpiUri
} from '../utils.js';
import { getAllSettings, saveSetting, runRetentionCleanup } from '../db.js';
import { decodeQRFromImageFile, renderQRCodeToElement } from '../scanner.js';
import { showToast } from '../ui-shared.js';

export async function renderSettingsView(container) {
  clearNode(container);

  const settings = await getAllSettings();
  const upi = settings.upi || { vpa: '9546723997@ybl', payeeName: 'Durgawati Devi', qrExtractedRaw: '' };
  const pos = settings.pos || { allowNegativeStock: false, retentionDays: 30, pdfFormat: 'a4' };
  const lastCleanup = settings.lastCleanup || null;

  // 1. Store Info Card
  const storeCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Store Information')),
    el('div', { className: 'form-grid' },
      el('div', {}, el('strong', {}, 'Store Name: '), STORE_DEFAULTS.storeName),
      el('div', {}, el('strong', {}, 'Address: '), STORE_DEFAULTS.address),
      el('div', {}, el('strong', {}, 'Contact: '), STORE_DEFAULTS.contact),
      el('div', {}, el('strong', {}, 'Currency / Timezone: '), 'INR (₹) • Asia/Kolkata • DD-MM-YYYY')
    )
  );

  // 2. UPI Configuration Card
  const vpaInput = el('input', {
    id: 'settingsUpiVpa',
    className: 'input',
    type: 'text',
    value: upi.vpa || '',
    placeholder: 'e.g. yourname@ybl or 9546723997@paytm'
  });
  const payeeInput = el('input', {
    id: 'settingsUpiName',
    className: 'input',
    type: 'text',
    value: upi.payeeName || 'Durgawati Devi',
    placeholder: 'Payee Name'
  });
  const qrFileInput = el('input', {
    id: 'settingsQrUpload',
    className: 'input',
    type: 'file',
    accept: 'image/*'
  });
  const qrStatusEl = el('div', { className: 'help-text', style: 'margin-top:6px;' },
    'Upload your PhonePe / GPay / Paytm QR image to automatically extract your UPI ID, or enter it manually below.'
  );
  const previewBox = el('div', { className: 'qr-preview-box', style: 'margin-top:12px; display:none;' });

  function updateUpiPreview() {
    const vpa = vpaInput.value.trim();
    const payeeName = payeeInput.value.trim() || 'Durgawati Devi';
    if (isValidUpiVpa(vpa)) {
      previewBox.style.display = 'flex';
      const uri = buildDynamicUpiUri({ vpa, payeeName, amount: 100, billRef: 'TEST-100' });
      const qrHolder = el('div');
      renderQRCodeToElement(qrHolder, uri, 4);
      clearNode(previewBox);
      previewBox.append(
        qrHolder,
        el('div', { className: 'help-text', style: 'margin-top:6px;' }, `Sample ₹100 Dynamic QR for ${payeeName} (${vpa})`)
      );
    } else {
      previewBox.style.display = 'none';
    }
  }

  qrFileInput.addEventListener('change', async () => {
    const file = qrFileInput.files && qrFileInput.files[0];
    if (!file) return;
    qrStatusEl.textContent = 'Reading QR code from image...';
    try {
      const raw = await decodeQRFromImageFile(file);
      const parsed = parseUpiUri(raw);
      if (parsed) {
        vpaInput.value = parsed.vpa;
        payeeInput.value = parsed.payeeName || 'Durgawati Devi';
        qrStatusEl.textContent = `Extracted UPI ID: ${parsed.vpa} (${parsed.payeeName})`;
        showToast(`UPI ID extracted: ${parsed.vpa}`, 'success');
        updateUpiPreview();
      } else {
        qrStatusEl.textContent = 'QR decoded, but it is not a standard upi://pay QR. Please enter your UPI ID manually.';
        showToast('Could not find UPI VPA in QR image. Enter manually.', 'error');
      }
    } catch (err) {
      qrStatusEl.textContent = err.message;
      showToast(err.message, 'error');
    }
  });

  vpaInput.addEventListener('input', updateUpiPreview);
  payeeInput.addEventListener('input', updateUpiPreview);

  const upiCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Dynamic UPI Payment Setup')),
    el('div', { className: 'form-field', style: 'margin-bottom:12px;' },
      el('label', { for: 'settingsQrUpload' }, 'Extract UPI Details from Your QR Image (Optional)'),
      qrFileInput,
      qrStatusEl
    ),
    el('div', { className: 'form-grid' },
      el('div', { className: 'form-field' },
        el('label', { for: 'settingsUpiVpa' }, 'UPI ID / VPA *'),
        vpaInput
      ),
      el('div', { className: 'form-field' },
        el('label', { for: 'settingsUpiName' }, 'Payee Name'),
        payeeInput
      )
    ),
    previewBox,
    el('div', { className: 'btn-group', style: 'margin-top:12px;' },
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        onClick: async () => {
          const vpa = vpaInput.value.trim();
          const payeeName = sanitizeText(payeeInput.value, 80) || STORE_DEFAULTS.storeName;
          if (vpa && !isValidUpiVpa(vpa)) {
            showToast('Invalid UPI ID format (expected format like name@bank).', 'error');
            return;
          }
          await saveSetting('upi', { vpa, payeeName, qrExtractedRaw: '' });
          showToast(vpa ? 'UPI settings saved.' : 'UPI ID cleared.', 'success');
          updateUpiPreview();
        }
      }, 'Save UPI Settings')
    )
  );
  updateUpiPreview();

  // 3. POS & PDF Preferences Card
  const negStockCheck = el('input', {
    id: 'settingsAllowNegStock',
    type: 'checkbox',
    checked: Boolean(pos.allowNegativeStock),
    style: 'width:20px; height:20px;'
  });
  const pdfSelect = el('select', { id: 'settingsPdfFormat', className: 'input', style: 'max-width:260px;' },
    el('option', { value: 'a4' }, 'A4 Standard Bill PDF'),
    el('option', { value: 'receipt' }, 'Compact 80mm Receipt PDF')
  );
  pdfSelect.value = pos.pdfFormat === 'receipt' ? 'receipt' : 'a4';

  const posCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'POS & Bill PDF Preferences')),
    el('div', { className: 'form-grid' },
      el('div', { className: 'form-field' },
        el('label', { for: 'settingsPdfFormat' }, 'Default Bill PDF Format'),
        pdfSelect
      ),
      el('div', { className: 'form-field', style: 'justify-content:center;' },
        el('label', { style: 'display:flex; align-items:center; gap:8px; cursor:pointer;' },
          negStockCheck,
          'Allow Negative Stock Override During Billing'
        )
      )
    ),
    el('div', { className: 'btn-group', style: 'margin-top:12px;' },
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        onClick: async () => {
          await saveSetting('pos', {
            allowNegativeStock: negStockCheck.checked,
            retentionDays: 30,
            pdfFormat: pdfSelect.value
          });
          showToast('POS preferences saved.', 'success');
        }
      }, 'Save Preferences')
    )
  );

  // 4. 30-Day Data Retention Card
  const cleanupInfoEl = el('div', { className: 'help-text', style: 'margin-top:8px;' },
    lastCleanup
      ? `Last retention check: ${lastCleanup.dateKey} (Removed: ${lastCleanup.deletedBills} bills, ${lastCleanup.deletedCustomers} customers, ${lastCleanup.deletedReturns} returns)`
      : 'Retention check runs automatically on startup and before reports/history.'
  );

  const retentionCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Automatic 30-Day Data Retention')),
    el('div', { className: 'alert alert-info', style: 'margin-bottom:10px;' },
      'Detailed customer and billing records are automatically retained for 30 days. Product and current inventory data remain saved.'
    ),
    cleanupInfoEl,
    el('div', { className: 'btn-group', style: 'margin-top:12px;' },
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        onClick: async () => {
          const res = await runRetentionCleanup();
          cleanupInfoEl.textContent = `Cleaned for ${res.referenceDateKey}: ${res.deletedBills} old bills, ${res.deletedCustomers} old customers, ${res.deletedReturns} old returns removed. Products & inventory untouched.`;
          showToast('30-day retention cleanup completed.', 'success');
        }
      }, 'Run 30-Day Cleanup Now')
    )
  );

  container.append(storeCard, upiCard, posCard, retentionCard);
}
