/**
 * R MART Smart Kirana POS — Local Backup & Restore
 */

import { el, clearNode, getISTParts } from '../utils.js';
import { exportBackup, restoreBackup } from '../db.js';
import { showToast, showConfirmDialog } from '../ui-shared.js';

export async function renderBackupView(container) {
  clearNode(container);

  function downloadJson(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const exportCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Export Local Backup')),
    el('p', { className: 'help-text' },
      'Backups are saved directly to your device as a JSON file. Nothing is uploaded to any external server.'
    ),
    el('div', { className: 'alert alert-warn' },
      'Privacy Notice: "Full Backup" includes retained 30-day customer names, mobile numbers, and bill history. "Catalogue & Settings Backup" contains no customer personal data.'
    ),
    el('div', { className: 'btn-group' },
      el('button', {
        id: 'exportCatalogBackupBtn',
        type: 'button',
        className: 'btn btn-primary',
        onClick: async () => {
          const data = await exportBackup({ includeTransactions: false });
          const ist = getISTParts();
          downloadJson(data, `RMART-Catalog-Backup-${ist.dateCompact}.json`);
          showToast('Catalogue & Settings backup downloaded.', 'success');
        }
      }, 'Download Catalogue & Settings Backup'),
      el('button', {
        id: 'exportFullBackupBtn',
        type: 'button',
        className: 'btn btn-soft',
        onClick: async () => {
          const data = await exportBackup({ includeTransactions: true });
          const ist = getISTParts();
          downloadJson(data, `RMART-Full-Backup-${ist.dateCompact}.json`);
          showToast('Full backup (with 30-day transactions) downloaded.', 'success');
        }
      }, 'Download Full Backup (Includes Retained Bills)')
    )
  );

  const fileInput = el('input', {
    id: 'restoreBackupFile',
    className: 'input',
    type: 'file',
    accept: '.json,application/json'
  });

  const restoreStatus = el('div', { style: 'margin-top:10px;' });

  const restoreCard = el('section', { className: 'card' },
    el('div', { className: 'card-header' }, el('h2', { className: 'card-title' }, 'Restore from Backup File')),
    el('p', { className: 'help-text' },
      'Restoring validates the backup structure and version, asks for confirmation before overwriting, and automatically enforces the 30-day retention rule on any transaction/customer data.'
    ),
    el('div', { className: 'form-field', style: 'max-width:420px;' },
      el('label', { for: 'restoreBackupFile' }, 'Select R MART Backup (.json)'),
      fileInput
    ),
    el('div', { className: 'btn-group', style: 'margin-top:12px;' },
      el('button', {
        id: 'restoreBackupBtn',
        type: 'button',
        className: 'btn btn-danger',
        onClick: async () => {
          const file = fileInput.files && fileInput.files[0];
          if (!file) {
            showToast('Please select a backup JSON file first.', 'error');
            return;
          }
          try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const count = Array.isArray(parsed?.data?.products) ? parsed.data.products.length : 0;

            const ok = await showConfirmDialog({
              title: 'Confirm Backup Restore',
              message: `This will replace current store data with ${count} products from backup (${parsed.exportedDateIST || 'unknown date'}). Records older than 30 days will be automatically removed. Continue?`,
              confirmLabel: 'Restore Now',
              danger: true
            });
            if (!ok) return;

            const res = await restoreBackup(parsed);
            clearNode(restoreStatus);
            restoreStatus.appendChild(
              el('div', { className: 'alert alert-success' },
                `Restored ${res.productsRestored} products successfully. 30-day retention enforced (${res.cleanup.deletedBills} expired bills removed).`
              )
            );
            showToast('Backup restored successfully.', 'success');
            fileInput.value = '';
          } catch (err) {
            clearNode(restoreStatus);
            restoreStatus.appendChild(
              el('div', { className: 'alert alert-danger' }, err.message || 'Invalid backup file.')
            );
            showToast(err.message || 'Restore failed.', 'error');
          }
        }
      }, 'Validate & Restore Backup')
    ),
    restoreStatus
  );

  container.append(exportCard, restoreCard);
}
