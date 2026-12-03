/**
 * R MART Smart Kirana POS — Core Utilities
 * Timezone: Asia/Kolkata | Currency: INR (₹) | Date Format: DD-MM-YYYY
 */

export const STORE_DEFAULTS = Object.freeze({
  storeName: 'R MART',
  address: 'Rakesh Kirana Store, Dumari Bazar',
  contact: '9546723997',
  currency: 'INR',
  currencySymbol: '₹',
  timezone: 'Asia/Kolkata',
  dateFormat: 'DD-MM-YYYY',
  policyFooter: '7 Days Replacement Policy – Terms & Conditions Apply.'
});

export const PRODUCT_CATEGORIES = Object.freeze([
  'Pulses & Grains',
  'Sugar, Salt & Spices',
  'Cooking Oil & Ghee',
  'Snacks & Biscuits',
  'Beverages & Tea',
  'Dairy & Bakery',
  'Personal Care',
  'Household & Cleaning',
  'Packaged Foods',
  'Other'
]);

export const STOCK_UNITS = Object.freeze([
  'Kilogram',
  'Gram',
  'Bag',
  'Piece',
  'Packet',
  'Box',
  'Litre'
]);

/**
 * Decimal-safe rounding to 2 decimal places (currency).
 */
export function round2(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Decimal-safe rounding to 3 decimal places (weights in KG / stock).
 */
export function round3(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

/**
 * Format INR currency safely.
 */
export function formatINR(amount) {
  const n = round2(amount);
  return '₹' + n.toLocaleString('en-IN', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  });
}

/**
 * Format INR strictly with 2 decimals for PDFs and receipts.
 */
export function formatINRFixed(amount) {
  const n = round2(amount);
  return 'Rs. ' + n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

/**
 * Get IST date parts for any epoch ms or Date.
 */
export function getISTParts(dateInput = Date.now()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
  const parts = {};
  for (const p of formatter.formatToParts(d)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const yyyy = parts.year;
  const mm = parts.month;
  const dd = parts.day;
  const dayPeriod = (parts.dayPeriod || '').toUpperCase();
  return {
    yyyy,
    mm,
    dd,
    dateKey: `${yyyy}-${mm}-${dd}`,
    dateCompact: `${yyyy}${mm}${dd}`,
    dateDisplay: `${dd}-${mm}-${yyyy}`,
    timeDisplay: `${parts.hour}:${parts.minute} ${dayPeriod}`.trim()
  };
}

/**
 * Convert a YYYY-MM-DD IST date string to DD-MM-YYYY.
 */
export function formatDateKeyToDisplay(dateKey) {
  if (!dateKey || typeof dateKey !== 'string') return '';
  const m = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateKey;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * Shift a YYYY-MM-DD dateKey by deltaDays (negative for past).
 */
export function shiftDateKey(dateKey, deltaDays) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d + deltaDays);
  const dt = new Date(utc);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Compute days between two YYYY-MM-DD dateKeys (end - start).
 */
export function diffDaysDateKey(startKey, endKey) {
  const [y1, m1, d1] = startKey.split('-').map(Number);
  const [y2, m2, d2] = endKey.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.floor((t2 - t1) / 86400000);
}

/**
 * Sanitize user text input (strips control chars, trims).
 */
export function sanitizeText(value, maxLen = 120) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Strict 10-digit Indian mobile number validator.
 * Rejects 9 digits, 11 digits, letters, spaces, special chars.
 */
export function isValidIndianMobile(mobile) {
  if (typeof mobile !== 'string') return false;
  return /^\d{10}$/.test(mobile);
}

/**
 * Validate positive price (>= 0).
 */
export function isValidPrice(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0;
}

/**
 * Validate positive quantity (> 0).
 */
export function isValidPositiveQty(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0;
}

/**
 * Generate internal barcode in dedicated R MART namespace (RM26 + 8 digits).
 * Never collides with EAN-13 / UPC manufacturer barcodes.
 */
export function generateInternalBarcode(seqNumber) {
  return `RM26${String(seqNumber).padStart(8, '0')}`;
}

/**
 * Detect barcode format for JsBarcode rendering.
 */
export function detectBarcodeFormat(code) {
  const s = String(code || '').trim();
  if (/^\d{13}$/.test(s)) return 'EAN13';
  if (/^\d{8}$/.test(s)) return 'EAN8';
  if (/^\d{12}$/.test(s)) return 'UPC';
  return 'CODE128';
}

/**
 * Parse a UPI QR payload string (upi://pay?pa=...&pn=...) safely.
 */
export function parseUpiUri(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith('upi://pay')) return null;
  try {
    const qIndex = trimmed.indexOf('?');
    if (qIndex === -1) return null;
    const params = new URLSearchParams(trimmed.slice(qIndex + 1));
    const pa = sanitizeText(params.get('pa') || '', 100);
    const pn = sanitizeText(params.get('pn') || '', 100);
    if (!pa || !isValidUpiVpa(pa)) return null;
    return { vpa: pa, payeeName: pn || 'Durgawati Devi', raw: trimmed };
  } catch {
    return null;
  }
}

/**
 * Validate UPI VPA format (e.g. name@bank).
 */
export function isValidUpiVpa(vpa) {
  if (typeof vpa !== 'string') return false;
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/.test(vpa.trim());
}

/**
 * Build a dynamic UPI payment URI with exact amount and bill reference.
 */
export function buildDynamicUpiUri({ vpa, payeeName, amount, billRef }) {
  const pa = encodeURIComponent(vpa.trim());
  const pn = encodeURIComponent((payeeName || 'Durgawati Devi').trim());
  const am = round2(amount).toFixed(2);
  const tr = encodeURIComponent(billRef || '');
  const tn = encodeURIComponent(`Bill ${billRef || ''}`.trim());
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tr=${tr}&tn=${tn}`;
}

/**
 * Safe DOM element builder — prevents XSS by never using innerHTML for data.
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  if (attrs && typeof attrs === 'object') {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'className') {
        node.className = v;
      } else if (k === 'dataset' && typeof v === 'object') {
        for (const [dk, dv] of Object.entries(v)) {
          node.dataset[dk] = dv;
        }
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v === true) {
        node.setAttribute(k, '');
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
  return node;
}

/**
 * Clear an element's children safely.
 */
export function clearNode(node) {
  while (node && node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/**
 * Generate a unique ID using crypto.randomUUID with fallback.
 */
export function uid(prefix = '') {
  const raw = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().slice(0, 8).toUpperCase()
    : Math.random().toString(36).slice(2, 10).toUpperCase();
  return prefix ? `${prefix}-${raw}` : raw;
}
