/**
 * R MART Smart Kirana POS — Offline PDF Bill & Barcode Label Generator
 * Uses locally bundled jsPDF & JsBarcode.
 */

import { STORE_DEFAULTS, formatINRFixed, round2 } from './utils.js';

/**
 * Download a bill as a printer-friendly PDF (A4 or Compact 80mm Receipt).
 */
export function downloadBillPDF(bill, format = 'a4') {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    throw new Error('PDF library not loaded.');
  }
  const { jsPDF } = window.jspdf;
  const isCompact = format === 'receipt';

  if (isCompact) {
    generateCompactReceiptPDF(jsPDF, bill);
  } else {
    generateA4BillPDF(jsPDF, bill);
  }
}

function generateA4BillPDF(jsPDF, bill) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = 14;
  let y = 16;

  // Store Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(21, 128, 61);
  doc.text(STORE_DEFAULTS.storeName, pageW / 2, y, { align: 'center' });
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(55, 65, 81);
  doc.text(STORE_DEFAULTS.address, pageW / 2, y, { align: 'center' });
  y += 5;
  doc.text(`Contact: ${STORE_DEFAULTS.contact}`, pageW / 2, y, { align: 'center' });
  y += 6;

  doc.setDrawColor(209, 213, 219);
  doc.line(margin, y, pageW - margin, y);
  y += 7;

  // Bill Metadata
  doc.setFontSize(10);
  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.text(`Bill ID: ${bill.billId}`, margin, y);
  doc.setFont('helvetica', 'normal');
  doc.text(`Date: ${bill.dateDisplay}  |  Time: ${bill.timeDisplay}`, pageW - margin, y, { align: 'right' });
  y += 6;

  if (bill.customerName || bill.customerMobile) {
    const custParts = [];
    if (bill.customerName) custParts.push(`Customer: ${bill.customerName}`);
    if (bill.customerMobile) custParts.push(`Mobile: ${bill.customerMobile}`);
    doc.text(custParts.join('   |   '), margin, y);
    y += 6;
  } else {
    doc.text('Customer: Walk-in / Guest', margin, y);
    y += 6;
  }

  y += 2;

  // Table Header
  doc.setFillColor(240, 253, 244);
  doc.rect(margin, y, pageW - margin * 2, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('#', margin + 2, y + 5.5);
  doc.text('Product', margin + 10, y + 5.5);
  doc.text('Qty / Wt', margin + 105, y + 5.5, { align: 'right' });
  doc.text('Rate', margin + 138, y + 5.5, { align: 'right' });
  doc.text('Total', pageW - margin - 2, y + 5.5, { align: 'right' });
  y += 10;

  // Table Rows
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  bill.items.forEach((item, idx) => {
    if (y > 260) {
      doc.addPage();
      y = 18;
    }
    const nameLines = doc.splitTextToSize(item.name, 78);
    doc.text(String(idx + 1), margin + 2, y);
    doc.text(nameLines, margin + 10, y);
    doc.text(item.unitLabel || String(item.quantity), margin + 105, y, { align: 'right' });
    doc.text(formatINRFixed(item.unitPrice), margin + 138, y, { align: 'right' });
    doc.text(formatINRFixed(item.itemTotal), pageW - margin - 2, y, { align: 'right' });

    y += Math.max(6, nameLines.length * 5);
    doc.setDrawColor(243, 244, 246);
    doc.line(margin, y - 1.5, pageW - margin, y - 1.5);
  });

  y += 4;
  doc.setDrawColor(209, 213, 219);
  doc.line(margin, y, pageW - margin, y);
  y += 7;

  // Totals
  doc.setFontSize(10);
  doc.text('Subtotal:', margin + 125, y);
  doc.text(formatINRFixed(bill.subtotal), pageW - margin - 2, y, { align: 'right' });
  y += 6;

  if (round2(bill.discount) > 0) {
    doc.text('Discount:', margin + 125, y);
    doc.text('- ' + formatINRFixed(bill.discount), pageW - margin - 2, y, { align: 'right' });
    y += 6;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(21, 128, 61);
  doc.text('Grand Total:', margin + 125, y);
  doc.text(formatINRFixed(bill.grandTotal), pageW - margin - 2, y, { align: 'right' });
  y += 8;

  // Payment Info
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(17, 24, 39);
  doc.text(`Payment Method: ${bill.paymentMethod}   |   Status: ${bill.paymentStatus}`, margin, y);
  y += 5;

  if (bill.paymentMethod === 'Cash' && bill.cashReceived !== null) {
    doc.text(
      `Cash Received: ${formatINRFixed(bill.cashReceived)}   |   Change Returned: ${formatINRFixed(bill.changeReturned || 0)}`,
      margin,
      y
    );
    y += 6;
  }

  // Footer Policy on every bill
  y = Math.max(y + 12, 272);
  doc.setDrawColor(209, 213, 219);
  doc.line(margin, y - 5, pageW - margin, y - 5);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.setTextColor(75, 85, 99);
  doc.text(STORE_DEFAULTS.policyFooter, pageW / 2, y, { align: 'center' });

  doc.save(`${bill.billId}.pdf`);
}

function generateCompactReceiptPDF(jsPDF, bill) {
  const estHeight = Math.max(130, 88 + bill.items.length * 10);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, estHeight] });
  const w = 80;
  const m = 5;
  let y = 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(STORE_DEFAULTS.storeName, w / 2, y, { align: 'center' });
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(STORE_DEFAULTS.address, w / 2, y, { align: 'center' });
  y += 4;
  doc.text(`Contact: ${STORE_DEFAULTS.contact}`, w / 2, y, { align: 'center' });
  y += 4;
  doc.text('------------------------------------------', w / 2, y, { align: 'center' });
  y += 4;

  doc.setFont('helvetica', 'bold');
  doc.text(`Bill: ${bill.billId}`, m, y);
  y += 4;
  doc.setFont('helvetica', 'normal');
  doc.text(`${bill.dateDisplay}  ${bill.timeDisplay}`, m, y);
  y += 4;

  if (bill.customerName || bill.customerMobile) {
    doc.text(`Cust: ${bill.customerName || 'Guest'} ${bill.customerMobile || ''}`.trim(), m, y);
    y += 4;
  }

  doc.text('------------------------------------------', w / 2, y, { align: 'center' });
  y += 4;

  doc.setFont('helvetica', 'bold');
  doc.text('Item', m, y);
  doc.text('Total', w - m, y, { align: 'right' });
  y += 4;
  doc.setFont('helvetica', 'normal');

  for (const item of bill.items) {
    const lines = doc.splitTextToSize(item.name, 46);
    doc.text(lines, m, y);
    doc.text(formatINRFixed(item.itemTotal), w - m, y, { align: 'right' });
    y += lines.length * 3.6;
    doc.setFontSize(7);
    doc.text(`  ${item.unitLabel} x ${formatINRFixed(item.unitPrice)}`, m, y);
    doc.setFontSize(7.5);
    y += 4;
  }

  doc.text('------------------------------------------', w / 2, y, { align: 'center' });
  y += 4;

  if (round2(bill.discount) > 0) {
    doc.text('Subtotal:', m, y);
    doc.text(formatINRFixed(bill.subtotal), w - m, y, { align: 'right' });
    y += 4;
    doc.text('Discount:', m, y);
    doc.text('-' + formatINRFixed(bill.discount), w - m, y, { align: 'right' });
    y += 4;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('GRAND TOTAL:', m, y);
  doc.text(formatINRFixed(bill.grandTotal), w - m, y, { align: 'right' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(`Pay: ${bill.paymentMethod} (${bill.paymentStatus})`, m, y);
  y += 4;
  if (bill.paymentMethod === 'Cash' && bill.cashReceived !== null) {
    doc.text(`Cash: ${formatINRFixed(bill.cashReceived)} | Ret: ${formatINRFixed(bill.changeReturned || 0)}`, m, y);
    y += 4;
  }

  y += 3;
  doc.text('------------------------------------------', w / 2, y, { align: 'center' });
  y += 4;
  doc.setFontSize(6.8);
  const policyLines = doc.splitTextToSize(STORE_DEFAULTS.policyFooter, w - m * 2);
  doc.text(policyLines, w / 2, y, { align: 'center' });

  doc.save(`${bill.billId}-receipt.pdf`);
}

/**
 * Generate a printable/downloadable PNG barcode label for a product.
 */
export function buildBarcodeLabelCanvas(product) {
  if (!window.JsBarcode) throw new Error('JsBarcode library not loaded.');
  const canvas = document.createElement('canvas');
  canvas.width = 420;
  canvas.height = 220;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#d1d5db';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

  // Store & Product Name
  ctx.fillStyle = '#15803d';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(STORE_DEFAULTS.storeName, canvas.width / 2, 28);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 18px sans-serif';
  const title = product.name.length > 28 ? product.name.slice(0, 27) + '…' : product.name;
  ctx.fillText(title, canvas.width / 2, 54);

  const priceText = product.type === 'loose'
    ? `₹${round2(product.sellingPrice)} / KG`
    : `₹${round2(product.sellingPrice)} / ${product.stockUnit}`;
  ctx.fillStyle = '#374151';
  ctx.font = '14px sans-serif';
  ctx.fillText(priceText, canvas.width / 2, 76);

  // Render barcode onto temporary canvas
  const bcCanvas = document.createElement('canvas');
  try {
    window.JsBarcode(bcCanvas, product.barcode, {
      format: product.barcodeFormat || 'CODE128',
      width: 2,
      height: 76,
      displayValue: true,
      fontSize: 15,
      margin: 6,
      background: '#ffffff',
      lineColor: '#000000'
    });
  } catch {
    // Fallback to CODE128 if EAN check digit is non-standard
    window.JsBarcode(bcCanvas, product.barcode, {
      format: 'CODE128',
      width: 2,
      height: 76,
      displayValue: true,
      fontSize: 15,
      margin: 6,
      background: '#ffffff',
      lineColor: '#000000'
    });
  }

  const drawX = Math.max(12, (canvas.width - bcCanvas.width) / 2);
  ctx.drawImage(bcCanvas, drawX, 88, Math.min(bcCanvas.width, canvas.width - 24), 118);

  return canvas;
}

export function downloadBarcodeLabelPNG(product) {
  const canvas = buildBarcodeLabelCanvas(product);
  const link = document.createElement('a');
  link.download = `${product.barcode}-${product.name.replace(/[^a-z0-9]+/gi, '_')}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
