/**
 * R MART Smart Kirana POS — IndexedDB Persistence Layer
 * Zero-cost, 100% local, atomic transactions, 30-day retention for bills/customers only.
 */

import {
  STORE_DEFAULTS,
  round2,
  round3,
  getISTParts,
  shiftDateKey,
  diffDaysDateKey,
  sanitizeText,
  isValidIndianMobile,
  isValidPrice,
  isValidPositiveQty,
  generateInternalBarcode,
  detectBarcodeFormat,
  uid
} from './utils.js';

const DB_NAME = 'RMartPOSDB';
const DB_VERSION = 1;
const BACKUP_SCHEMA_VERSION = 1;

let dbPromise = null;

/**
 * Open (or return cached) IndexedDB connection.
 */
export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains('products')) {
        const ps = db.createObjectStore('products', { keyPath: 'id' });
        ps.createIndex('barcode', 'barcode', { unique: true });
        ps.createIndex('name', 'name', { unique: false });
        ps.createIndex('category', 'category', { unique: false });
        ps.createIndex('type', 'type', { unique: false });
      }

      if (!db.objectStoreNames.contains('bills')) {
        const bs = db.createObjectStore('bills', { keyPath: 'billId' });
        bs.createIndex('dateKey', 'dateKey', { unique: false });
        bs.createIndex('createdAtMs', 'createdAtMs', { unique: false });
        bs.createIndex('customerId', 'customerId', { unique: false });
        bs.createIndex('customerMobile', 'customerMobile', { unique: false });
        bs.createIndex('paymentMethod', 'paymentMethod', { unique: false });
        bs.createIndex('paymentStatus', 'paymentStatus', { unique: false });
      }

      if (!db.objectStoreNames.contains('returns')) {
        const rs = db.createObjectStore('returns', { keyPath: 'returnId' });
        rs.createIndex('billId', 'billId', { unique: false });
        rs.createIndex('dateKey', 'dateKey', { unique: false });
        rs.createIndex('createdAtMs', 'createdAtMs', { unique: false });
      }

      if (!db.objectStoreNames.contains('customers')) {
        const cs = db.createObjectStore('customers', { keyPath: 'id' });
        cs.createIndex('mobile', 'mobile', { unique: true });
        cs.createIndex('name', 'name', { unique: false });
      }

      if (!db.objectStoreNames.contains('stockMovements')) {
        const sms = db.createObjectStore('stockMovements', { keyPath: 'id' });
        sms.createIndex('productId', 'productId', { unique: false });
        sms.createIndex('dateKey', 'dateKey', { unique: false });
        sms.createIndex('createdAtMs', 'createdAtMs', { unique: false });
      }

      if (!db.objectStoreNames.contains('counters')) {
        db.createObjectStore('counters', { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };

    req.onsuccess = async () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      try {
        await ensureDefaultSettings(db);
        resolve(db);
      } catch (err) {
        reject(err);
      }
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open IndexedDB'));
    };
  });
  return dbPromise;
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

async function ensureDefaultSettings(db) {
  const tx = db.transaction(['settings'], 'readwrite');
  const store = tx.objectStore('settings');

  const defaults = [
    {
      key: 'store',
      storeName: STORE_DEFAULTS.storeName,
      address: STORE_DEFAULTS.address,
      contact: STORE_DEFAULTS.contact,
      currency: STORE_DEFAULTS.currency,
      timezone: STORE_DEFAULTS.timezone,
      dateFormat: STORE_DEFAULTS.dateFormat
    },
    {
      key: 'upi',
      vpa: '9546723997@ybl',
      payeeName: 'Durgawati Devi',
      qrExtractedRaw: 'upi://pay?pa=9546723997@ybl&pn=Durgawati%20Devi'
    },
    {
      key: 'pos',
      allowNegativeStock: false,
      retentionDays: 30,
      pdfFormat: 'a4'
    }
  ];

  for (const item of defaults) {
    const existing = await reqToPromise(store.get(item.key));
    if (!existing) {
      store.put(item);
    } else if (
      item.key === 'upi' &&
      (!existing.vpa || existing.vpa === 'rmart@ybl' || existing.payeeName === 'R MART' || existing.payeeName === 'DURGAWTI DEVI')
    ) {
      store.put(item);
    }
  }
  await txDone(tx);
}

// ==================== SETTINGS ====================

export async function getSetting(key) {
  const db = await openDB();
  const tx = db.transaction(['settings'], 'readonly');
  return reqToPromise(tx.objectStore('settings').get(key));
}

export async function saveSetting(key, value) {
  const db = await openDB();
  const tx = db.transaction(['settings'], 'readwrite');
  tx.objectStore('settings').put({ ...value, key });
  await txDone(tx);
}

export async function getAllSettings() {
  const db = await openDB();
  const tx = db.transaction(['settings'], 'readonly');
  const rows = await reqToPromise(tx.objectStore('settings').getAll());
  const map = {};
  for (const r of rows) map[r.key] = r;
  return map;
}

// ==================== PRODUCTS ====================

export async function getAllProducts({ activeOnly = false } = {}) {
  const db = await openDB();
  const tx = db.transaction(['products'], 'readonly');
  const all = await reqToPromise(tx.objectStore('products').getAll());
  const filtered = activeOnly ? all.filter((p) => p.active !== false) : all;
  return filtered.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getProductById(id) {
  const db = await openDB();
  const tx = db.transaction(['products'], 'readonly');
  return reqToPromise(tx.objectStore('products').get(id));
}

export async function getProductByBarcode(barcode) {
  const code = sanitizeText(String(barcode || ''), 64);
  if (!code) return null;
  const db = await openDB();
  const tx = db.transaction(['products'], 'readonly');
  const idx = tx.objectStore('products').index('barcode');
  return reqToPromise(idx.get(code));
}

export async function generateNextInternalBarcode() {
  const db = await openDB();
  const tx = db.transaction(['counters', 'products'], 'readwrite');
  const counters = tx.objectStore('counters');
  const products = tx.objectStore('products');
  const barcodeIdx = products.index('barcode');

  let counterRec = await reqToPromise(counters.get('barcodeSeq'));
  let seq = counterRec ? counterRec.seq : 0;
  let candidate = '';

  // Ensure uniqueness even after imports
  for (let i = 0; i < 50; i++) {
    seq += 1;
    candidate = generateInternalBarcode(seq);
    const exists = await reqToPromise(barcodeIdx.get(candidate));
    if (!exists) break;
  }

  counters.put({ key: 'barcodeSeq', seq });
  await txDone(tx);
  return candidate;
}

export async function addProduct(input) {
  const name = sanitizeText(input.name, 100);
  if (!name) throw new Error('Product name is required.');

  const type = input.type === 'loose' ? 'loose' : 'packed';
  const sellingPrice = round2(input.sellingPrice);
  if (!isValidPrice(sellingPrice)) throw new Error('Selling price cannot be negative.');

  const currentStock = round3(input.currentStock ?? 0);
  if (currentStock < 0) throw new Error('Initial stock cannot be negative.');

  const minStockAlert = round3(input.minStockAlert ?? 5);
  if (minStockAlert < 0) throw new Error('Minimum stock alert cannot be negative.');

  const unitConversionFactor = Number(input.unitConversionFactor || 1);
  if (!Number.isFinite(unitConversionFactor) || unitConversionFactor <= 0) {
    throw new Error('Unit conversion factor must be greater than zero.');
  }

  let barcode = sanitizeText(input.barcode || '', 64);
  if (!barcode) {
    barcode = await generateNextInternalBarcode();
  }

  const db = await openDB();
  const tx = db.transaction(['products', 'counters', 'stockMovements'], 'readwrite');
  const productStore = tx.objectStore('products');
  const barcodeIdx = productStore.index('barcode');
  const counterStore = tx.objectStore('counters');
  const movementStore = tx.objectStore('stockMovements');

  const existingBarcode = await reqToPromise(barcodeIdx.get(barcode));
  if (existingBarcode) {
    throw new Error(`Barcode "${barcode}" is already assigned to "${existingBarcode.name}".`);
  }

  const seqRec = await reqToPromise(counterStore.get('productSeq'));
  const nextSeq = (seqRec ? seqRec.seq : 0) + 1;
  counterStore.put({ key: 'productSeq', seq: nextSeq });

  const id = `RM-P-${String(nextSeq).padStart(5, '0')}`;
  const nowIso = new Date().toISOString();
  const ist = getISTParts();

  const product = {
    id,
    name,
    category: sanitizeText(input.category || 'Other', 60) || 'Other',
    type,
    sellingPrice,
    defaultWeightUnit: type === 'loose' ? (input.defaultWeightUnit === 'kg' ? 'kg' : 'g') : null,
    stockUnit: sanitizeText(input.stockUnit || (type === 'loose' ? 'Kilogram' : 'Piece'), 24),
    unitConversionFactor: round3(unitConversionFactor),
    currentStock,
    minStockAlert,
    barcode,
    barcodeFormat: detectBarcodeFormat(barcode),
    active: input.active !== false,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  productStore.add(product);

  if (currentStock > 0) {
    movementStore.add({
      id: uid('MOV'),
      productId: id,
      productName: name,
      type: 'INITIAL',
      delta: currentStock,
      previousStock: 0,
      newStock: currentStock,
      stockUnit: product.stockUnit,
      referenceId: null,
      note: 'Initial stock on product creation',
      dateKey: ist.dateKey,
      dateDisplay: ist.dateDisplay,
      createdAtMs: Date.now()
    });
  }

  await txDone(tx);
  return product;
}

export async function updateProduct(id, updates) {
  const posSettings = await getSetting('pos');
  const allowNegative = Boolean(posSettings?.allowNegativeStock);

  const db = await openDB();
  const tx = db.transaction(['products', 'stockMovements'], 'readwrite');
  const store = tx.objectStore('products');
  const movementStore = tx.objectStore('stockMovements');
  const existing = await reqToPromise(store.get(id));
  if (!existing) throw new Error('Product not found.');

  const name = updates.name !== undefined ? sanitizeText(updates.name, 100) : existing.name;
  if (!name) throw new Error('Product name is required.');

  const sellingPrice = updates.sellingPrice !== undefined ? round2(updates.sellingPrice) : existing.sellingPrice;
  if (!isValidPrice(sellingPrice)) throw new Error('Selling price cannot be negative.');

  const minStockAlert = updates.minStockAlert !== undefined ? round3(updates.minStockAlert) : existing.minStockAlert;
  if (minStockAlert < 0) throw new Error('Minimum stock alert cannot be negative.');

  let currentStock = round3(existing.currentStock);
  if (updates.currentStock !== undefined && updates.currentStock !== null && updates.currentStock !== '') {
    const parsedStock = round3(updates.currentStock);
    if (!Number.isFinite(parsedStock)) throw new Error('Invalid stock quantity.');
    if (parsedStock < 0 && !allowNegative) {
      throw new Error(`Stock cannot be negative (attempted ${parsedStock}).`);
    }
    currentStock = parsedStock;
  }

  const unitConversionFactor = updates.unitConversionFactor !== undefined
    ? round3(updates.unitConversionFactor)
    : existing.unitConversionFactor;
  if (!Number.isFinite(unitConversionFactor) || unitConversionFactor <= 0) {
    throw new Error('Unit conversion factor must be greater than zero.');
  }

  let barcode = updates.barcode !== undefined ? sanitizeText(updates.barcode, 64) : existing.barcode;
  if (!barcode) throw new Error('Barcode cannot be empty.');

  if (barcode !== existing.barcode) {
    const dup = await reqToPromise(store.index('barcode').get(barcode));
    if (dup && dup.id !== id) {
      throw new Error(`Barcode "${barcode}" is already used by "${dup.name}".`);
    }
  }

  const stockUnit = updates.stockUnit !== undefined ? sanitizeText(updates.stockUnit, 24) : existing.stockUnit;
  const updated = {
    ...existing,
    name,
    category: updates.category !== undefined ? sanitizeText(updates.category, 60) : existing.category,
    type: updates.type === 'loose' || updates.type === 'packed' ? updates.type : existing.type,
    sellingPrice,
    defaultWeightUnit: (updates.type || existing.type) === 'loose'
      ? (updates.defaultWeightUnit || existing.defaultWeightUnit || 'g')
      : null,
    stockUnit,
    unitConversionFactor,
    currentStock,
    minStockAlert,
    barcode,
    barcodeFormat: detectBarcodeFormat(barcode),
    active: updates.active !== undefined ? Boolean(updates.active) : existing.active,
    updatedAt: new Date().toISOString()
  };

  store.put(updated);

  const stockDelta = round3(currentStock - round3(existing.currentStock));
  if (stockDelta !== 0) {
    const ist = getISTParts();
    movementStore.add({
      id: uid('MOV'),
      productId: updated.id,
      productName: updated.name,
      type: stockDelta > 0 ? 'ADD_STOCK' : 'ADJUSTMENT',
      delta: stockDelta,
      previousStock: round3(existing.currentStock),
      newStock: currentStock,
      stockUnit: updated.stockUnit,
      referenceId: null,
      note: 'Updated in Products Edit',
      dateKey: ist.dateKey,
      dateDisplay: ist.dateDisplay,
      createdAtMs: Date.now()
    });
  }

  await txDone(tx);
  return updated;
}

export async function deleteProduct(id) {
  const db = await openDB();
  const tx = db.transaction(['products'], 'readwrite');
  tx.objectStore('products').delete(id);
  await txDone(tx);
}

// ==================== INVENTORY & STOCK MOVEMENTS ====================

/**
 * Compute how many `stockUnit`s are deducted for a sale item.
 * - Loose item: weightGrams (e.g., 250g -> 0.250 KG).
 *   If stockUnit is 'Gram', deducts weightGrams.
 *   Otherwise, divides sold KG by unitConversionFactor (e.g. 1 Bag = 50 KG -> 0.250 / 50 = 0.005 Bag; 1 KG = 1 KG -> 0.250 KG).
 * - Packed item: quantity (in selling units).
 *   Divides quantity by unitConversionFactor (e.g. 1 Box = 12 Pieces -> selling 3 Pieces = 0.25 Box; 1 Piece = 1 -> 3).
 */
export function computeStockUnitsForSale(product, { quantity, weightGrams }) {
  const factor = Number(product.unitConversionFactor || 1);
  if (product.type === 'loose') {
    const grams = Number(weightGrams || 0);
    if (product.stockUnit === 'Gram') {
      return round3(grams);
    }
    const kg = grams / 1000;
    return round3(kg / factor);
  }
  return round3(Number(quantity || 0) / factor);
}

export async function adjustStock({ productId, type, delta, newAbsoluteStock, note = '' }) {
  const posSettings = await getSetting('pos');
  const allowNegative = Boolean(posSettings?.allowNegativeStock);

  const db = await openDB();
  const tx = db.transaction(['products', 'stockMovements'], 'readwrite');
  const productStore = tx.objectStore('products');
  const movementStore = tx.objectStore('stockMovements');

  const product = await reqToPromise(productStore.get(productId));
  if (!product) throw new Error('Product not found.');

  const prev = round3(product.currentStock);
  let next;
  let actualDelta;

  if (type === 'ADJUSTMENT' && newAbsoluteStock !== undefined && newAbsoluteStock !== null) {
    next = round3(newAbsoluteStock);
    actualDelta = round3(next - prev);
  } else {
    actualDelta = round3(delta);
    next = round3(prev + actualDelta);
  }

  if (!Number.isFinite(next)) throw new Error('Invalid stock quantity.');
  if (next < 0 && !allowNegative) {
    throw new Error(`Insufficient stock for "${product.name}". Available: ${prev} ${product.stockUnit}.`);
  }

  product.currentStock = next;
  product.updatedAt = new Date().toISOString();
  productStore.put(product);

  const ist = getISTParts();
  movementStore.add({
    id: uid('MOV'),
    productId: product.id,
    productName: product.name,
    type,
    delta: actualDelta,
    previousStock: prev,
    newStock: next,
    stockUnit: product.stockUnit,
    referenceId: null,
    note: sanitizeText(note, 160) || type,
    dateKey: ist.dateKey,
    dateDisplay: ist.dateDisplay,
    createdAtMs: Date.now()
  });

  await txDone(tx);
  return product;
}

export async function getStockMovements(productId = null) {
  const db = await openDB();
  const tx = db.transaction(['stockMovements'], 'readonly');
  const store = tx.objectStore('stockMovements');
  let list;
  if (productId) {
    list = await reqToPromise(store.index('productId').getAll(productId));
  } else {
    list = await reqToPromise(store.getAll());
  }
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

// ==================== ATOMIC BILLING ====================

export async function peekNextBillId(dateInput = Date.now()) {
  const ist = getISTParts(dateInput);
  const db = await openDB();
  const tx = db.transaction(['counters'], 'readonly');
  const rec = await reqToPromise(tx.objectStore('counters').get(`billSeq_${ist.dateCompact}`));
  const next = (rec ? rec.seq : 0) + 1;
  return `RM-${ist.dateCompact}-${String(next).padStart(3, '0')}`;
}

/**
 * Atomically complete a bill:
 * - Generates unique RM-YYYYMMDD-NNN
 * - Validates items, prices, quantities, customer mobile (if provided)
 * - Deducts stock and writes stockMovements
 * - Upserts customer profile by mobile (no duplicates)
 * - Saves bill record
 * If anything fails, IndexedDB aborts the entire transaction.
 */
export async function completeBillAtomic(payload) {
  const {
    items,
    discount = 0,
    customerName = '',
    customerMobile = '',
    paymentMethod,
    paymentStatus,
    cashReceived = null,
    changeReturned = null,
    upiVpa = null,
    upiRef = null,
    allowNegativeOverride = null
  } = payload;

  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Cannot complete an empty bill.');
  }

  const cleanDiscount = round2(discount);
  if (!isValidPrice(cleanDiscount)) {
    throw new Error('Discount cannot be negative.');
  }

  const cleanName = sanitizeText(customerName, 80);
  const cleanMobile = String(customerMobile || '').trim();
  if (cleanMobile && !isValidIndianMobile(cleanMobile)) {
    throw new Error('Mobile number must be exactly 10 digits.');
  }

  if (paymentMethod !== 'Cash' && paymentMethod !== 'UPI') {
    throw new Error('Invalid payment method.');
  }
  if (paymentStatus !== 'Paid' && paymentStatus !== 'Pending') {
    throw new Error('Invalid payment status.');
  }

  const posSettings = await getSetting('pos');
  const allowNegative = allowNegativeOverride !== null
    ? Boolean(allowNegativeOverride)
    : Boolean(posSettings?.allowNegativeStock);

  const nowMs = Date.now();
  const ist = getISTParts(nowMs);

  const db = await openDB();
  const tx = db.transaction(
    ['bills', 'products', 'stockMovements', 'customers', 'counters'],
    'readwrite'
  );

  const billStore = tx.objectStore('bills');
  const productStore = tx.objectStore('products');
  const movementStore = tx.objectStore('stockMovements');
  const customerStore = tx.objectStore('customers');
  const counterStore = tx.objectStore('counters');

  // 1. Generate unique Bill ID
  const seqKey = `billSeq_${ist.dateCompact}`;
  const seqRec = await reqToPromise(counterStore.get(seqKey));
  let seq = (seqRec ? seqRec.seq : 0) + 1;
  let billId = `RM-${ist.dateCompact}-${String(seq).padStart(3, '0')}`;
  while (await reqToPromise(billStore.get(billId))) {
    seq += 1;
    billId = `RM-${ist.dateCompact}-${String(seq).padStart(3, '0')}`;
  }
  counterStore.put({ key: seqKey, seq });

  // 2. Validate items & deduct stock
  const finalizedItems = [];
  let subtotal = 0;

  for (const rawItem of items) {
    const product = await reqToPromise(productStore.get(rawItem.productId));
    if (!product) {
      throw new Error(`Product "${rawItem.name || rawItem.productId}" no longer exists.`);
    }

    const unitPrice = round2(product.sellingPrice);
    if (!isValidPrice(unitPrice)) {
      throw new Error(`Invalid price for "${product.name}".`);
    }

    let quantity;
    let weightGrams = null;
    let unitLabel;
    let itemTotal;

    if (product.type === 'loose') {
      weightGrams = round3(rawItem.weightGrams);
      if (!isValidPositiveQty(weightGrams)) {
        throw new Error(`Weight for "${product.name}" must be greater than zero.`);
      }
      quantity = round3(weightGrams / 1000);
      unitLabel = weightGrams >= 1000
        ? `${round3(weightGrams / 1000)} kg`
        : `${Math.round(weightGrams)} g`;
      itemTotal = round2((unitPrice * weightGrams) / 1000);
    } else {
      quantity = round3(rawItem.quantity);
      if (!isValidPositiveQty(quantity)) {
        throw new Error(`Quantity for "${product.name}" must be greater than zero.`);
      }
      unitLabel = `${quantity} ${product.stockUnit}`;
      itemTotal = round2(unitPrice * quantity);
    }

    const stockToDeduct = computeStockUnitsForSale(product, { quantity, weightGrams });
    const prevStock = round3(product.currentStock);
    const nextStock = round3(prevStock - stockToDeduct);

    if (nextStock < 0 && !allowNegative) {
      throw new Error(
        `Insufficient stock for "${product.name}". Available: ${prevStock} ${product.stockUnit}, Needed: ${stockToDeduct} ${product.stockUnit}.`
      );
    }

    product.currentStock = nextStock;
    product.updatedAt = new Date().toISOString();
    productStore.put(product);

    movementStore.add({
      id: uid('MOV'),
      productId: product.id,
      productName: product.name,
      type: 'SALE',
      delta: -stockToDeduct,
      previousStock: prevStock,
      newStock: nextStock,
      stockUnit: product.stockUnit,
      referenceId: billId,
      note: `Sold in Bill ${billId}`,
      dateKey: ist.dateKey,
      dateDisplay: ist.dateDisplay,
      createdAtMs: nowMs
    });

    subtotal = round2(subtotal + itemTotal);
    finalizedItems.push({
      productId: product.id,
      name: product.name,
      type: product.type,
      barcode: product.barcode,
      stockUnit: product.stockUnit,
      unitConversionFactor: product.unitConversionFactor,
      unitPrice,
      quantity,
      weightGrams,
      unitLabel,
      itemTotal,
      stockDeducted: stockToDeduct
    });
  }

  const grandTotal = round2(Math.max(0, subtotal - cleanDiscount));

  if (paymentMethod === 'Cash') {
    const received = round2(cashReceived);
    if (!Number.isFinite(received) || received < grandTotal) {
      throw new Error(`Cash received (₹${received}) is less than Grand Total (₹${grandTotal}).`);
    }
  }

  // 3. Customer upsert (by unique 10-digit mobile)
  let customerId = null;
  if (cleanMobile) {
    const mobileIdx = customerStore.index('mobile');
    const existingCustomer = await reqToPromise(mobileIdx.get(cleanMobile));
    if (existingCustomer) {
      customerId = existingCustomer.id;
      if (cleanName && existingCustomer.name !== cleanName) {
        existingCustomer.name = cleanName;
      }
      existingCustomer.lastPurchaseMs = nowMs;
      customerStore.put(existingCustomer);
    } else {
      const custSeqRec = await reqToPromise(counterStore.get('customerSeq'));
      const nextCustSeq = (custSeqRec ? custSeqRec.seq : 0) + 1;
      counterStore.put({ key: 'customerSeq', seq: nextCustSeq });
      customerId = `CUST-${String(nextCustSeq).padStart(5, '0')}`;
      customerStore.add({
        id: customerId,
        name: cleanName || 'Customer',
        mobile: cleanMobile,
        createdAtMs: nowMs,
        lastPurchaseMs: nowMs
      });
    }
  }

  // 4. Save immutable bill record
  const billRecord = {
    billId,
    dateKey: ist.dateKey,
    dateDisplay: ist.dateDisplay,
    timeDisplay: ist.timeDisplay,
    createdAtMs: nowMs,
    customerId,
    customerName: cleanName || null,
    customerMobile: cleanMobile || null,
    isGuest: !cleanMobile && !cleanName,
    items: finalizedItems,
    subtotal,
    discount: cleanDiscount,
    grandTotal,
    paymentMethod,
    paymentStatus,
    cashReceived: paymentMethod === 'Cash' ? round2(cashReceived) : null,
    changeReturned: paymentMethod === 'Cash' ? round2(changeReturned) : null,
    upiVpa: paymentMethod === 'UPI' ? sanitizeText(upiVpa || '', 100) : null,
    upiRef: paymentMethod === 'UPI' ? sanitizeText(upiRef || billId, 64) : null,
    upiConfirmedAt: paymentMethod === 'UPI' && paymentStatus === 'Paid' ? new Date(nowMs).toISOString() : null
  };

  billStore.add(billRecord);
  await txDone(tx);
  return billRecord;
}

export async function getAllBills() {
  const db = await openDB();
  const tx = db.transaction(['bills'], 'readonly');
  const list = await reqToPromise(tx.objectStore('bills').getAll());
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function getBillById(billId) {
  const id = sanitizeText(billId, 40).toUpperCase();
  if (!id) return null;
  const db = await openDB();
  const tx = db.transaction(['bills'], 'readonly');
  return reqToPromise(tx.objectStore('bills').get(id));
}

// ==================== RETURNS & REPLACEMENTS ====================

export async function getReturnsForBill(billId) {
  const db = await openDB();
  const tx = db.transaction(['returns'], 'readonly');
  const idx = tx.objectStore('returns').index('billId');
  return reqToPromise(idx.getAll(billId));
}

export async function getAllReturns() {
  const db = await openDB();
  const tx = db.transaction(['returns'], 'readonly');
  const list = await reqToPromise(tx.objectStore('returns').getAll());
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

/**
 * Process a return/replacement atomically without modifying the original bill.
 * `returnItems`: Array of { productId, returnQty } (for loose: returnQty is in KG, e.g. 0.250; for packed: count).
 */
export async function processReturnAtomic({
  billId,
  returnItems,
  action = 'Replacement',
  overrideExpiredPolicy = false,
  notes = ''
}) {
  if (!Array.isArray(returnItems) || returnItems.length === 0) {
    throw new Error('Select at least one item to return.');
  }

  const nowMs = Date.now();
  const ist = getISTParts(nowMs);

  const db = await openDB();
  const tx = db.transaction(
    ['bills', 'returns', 'products', 'stockMovements', 'counters'],
    'readwrite'
  );

  const billStore = tx.objectStore('bills');
  const returnStore = tx.objectStore('returns');
  const productStore = tx.objectStore('products');
  const movementStore = tx.objectStore('stockMovements');
  const counterStore = tx.objectStore('counters');

  const bill = await reqToPromise(billStore.get(billId));
  if (!bill) throw new Error(`Bill "${billId}" not found.`);

  const ageDays = diffDaysDateKey(bill.dateKey, ist.dateKey);
  if (ageDays > 7 && !overrideExpiredPolicy) {
    throw new Error(`Bill is ${ageDays} days old (exceeds 7-day replacement policy). Enable owner override to proceed.`);
  }

  const priorReturns = await reqToPromise(returnStore.index('billId').getAll(billId));
  const alreadyReturnedMap = {};
  for (const r of priorReturns) {
    for (const ri of r.items) {
      alreadyReturnedMap[ri.productId] = round3((alreadyReturnedMap[ri.productId] || 0) + ri.returnedQty);
    }
  }

  const seqKey = `returnSeq_${ist.dateCompact}`;
  const seqRec = await reqToPromise(counterStore.get(seqKey));
  const nextSeq = (seqRec ? seqRec.seq : 0) + 1;
  counterStore.put({ key: seqKey, seq: nextSeq });
  const returnId = `RET-${ist.dateCompact}-${String(nextSeq).padStart(3, '0')}`;

  const processedItems = [];
  let totalRefundAmount = 0;

  for (const reqItem of returnItems) {
    const qty = round3(reqItem.returnQty);
    if (!isValidPositiveQty(qty)) continue;

    const origItem = bill.items.find((i) => i.productId === reqItem.productId);
    if (!origItem) throw new Error(`Product "${reqItem.productId}" was not in bill ${billId}.`);

    const prevReturned = alreadyReturnedMap[origItem.productId] || 0;
    const maxReturnable = round3(origItem.quantity - prevReturned);
    if (qty > maxReturnable + 0.0001) {
      throw new Error(
        `Cannot return ${qty} of "${origItem.name}". Maximum returnable remaining: ${maxReturnable}.`
      );
    }

    const refundAmount = round2(origItem.unitPrice * qty);
    totalRefundAmount = round2(totalRefundAmount + refundAmount);

    // Restore stock if product still exists in catalog
    const product = await reqToPromise(productStore.get(origItem.productId));
    let stockRestored = 0;
    if (product) {
      const weightGrams = origItem.type === 'loose' ? round3(qty * 1000) : null;
      stockRestored = computeStockUnitsForSale(product, { quantity: qty, weightGrams });
      const prevStock = round3(product.currentStock);
      const nextStock = round3(prevStock + stockRestored);
      product.currentStock = nextStock;
      product.updatedAt = new Date().toISOString();
      productStore.put(product);

      movementStore.add({
        id: uid('MOV'),
        productId: product.id,
        productName: product.name,
        type: 'RETURN',
        delta: stockRestored,
        previousStock: prevStock,
        newStock: nextStock,
        stockUnit: product.stockUnit,
        referenceId: returnId,
        note: `Returned from Bill ${billId} (${action})`,
        dateKey: ist.dateKey,
        dateDisplay: ist.dateDisplay,
        createdAtMs: nowMs
      });
    }

    processedItems.push({
      productId: origItem.productId,
      name: origItem.name,
      type: origItem.type,
      returnedQty: qty,
      unitPrice: origItem.unitPrice,
      refundAmount,
      stockRestored
    });
  }

  if (processedItems.length === 0) {
    throw new Error('No valid return quantities entered.');
  }

  const returnRecord = {
    returnId,
    billId,
    dateKey: ist.dateKey,
    dateDisplay: ist.dateDisplay,
    timeDisplay: ist.timeDisplay,
    createdAtMs: nowMs,
    items: processedItems,
    totalRefundAmount,
    action: sanitizeText(action, 40),
    overrideExpiredPolicy: Boolean(overrideExpiredPolicy),
    notes: sanitizeText(notes, 200)
  };

  returnStore.add(returnRecord);
  await txDone(tx);
  return returnRecord;
}

// ==================== CUSTOMERS ====================

export async function getAllCustomers() {
  const db = await openDB();
  const tx = db.transaction(['customers'], 'readonly');
  const list = await reqToPromise(tx.objectStore('customers').getAll());
  return list.sort((a, b) => (b.lastPurchaseMs || 0) - (a.lastPurchaseMs || 0));
}

// ==================== 30-DAY AUTOMATIC DATA RETENTION ====================

/**
 * Deletes bills, returns, stockMovements, and orphaned customers older than 30 days.
 * NEVER deletes or modifies products, currentStock, or settings!
 */
export async function runRetentionCleanup(referenceDateKey = null) {
  const todayKey = referenceDateKey || getISTParts().dateKey;
  const db = await openDB();
  const tx = db.transaction(
    ['bills', 'returns', 'stockMovements', 'customers', 'settings'],
    'readwrite'
  );

  const billStore = tx.objectStore('bills');
  const returnStore = tx.objectStore('returns');
  const movementStore = tx.objectStore('stockMovements');
  const customerStore = tx.objectStore('customers');
  const settingsStore = tx.objectStore('settings');

  const allBills = await reqToPromise(billStore.getAll());
  const retainedCustomerIds = new Set();
  let deletedBills = 0;

  for (const b of allBills) {
    const age = diffDaysDateKey(b.dateKey, todayKey);
    if (age >= 30) {
      billStore.delete(b.billId);
      deletedBills += 1;
    } else if (b.customerId) {
      retainedCustomerIds.add(b.customerId);
    }
  }

  const allReturns = await reqToPromise(returnStore.getAll());
  let deletedReturns = 0;
  for (const r of allReturns) {
    const age = diffDaysDateKey(r.dateKey, todayKey);
    if (age >= 30) {
      returnStore.delete(r.returnId);
      deletedReturns += 1;
    }
  }

  const allMovements = await reqToPromise(movementStore.getAll());
  let deletedMovements = 0;
  for (const m of allMovements) {
    const dKey = m.dateKey || getISTParts(m.createdAtMs).dateKey;
    const age = diffDaysDateKey(dKey, todayKey);
    if (age >= 30) {
      movementStore.delete(m.id);
      deletedMovements += 1;
    }
  }

  const allCustomers = await reqToPromise(customerStore.getAll());
  let deletedCustomers = 0;
  for (const c of allCustomers) {
    const lastKey = getISTParts(c.lastPurchaseMs || c.createdAtMs).dateKey;
    const age = diffDaysDateKey(lastKey, todayKey);
    if (!retainedCustomerIds.has(c.id) && age >= 30) {
      customerStore.delete(c.id);
      deletedCustomers += 1;
    }
  }

  settingsStore.put({
    key: 'lastCleanup',
    dateKey: todayKey,
    timestamp: Date.now(),
    deletedBills,
    deletedReturns,
    deletedMovements,
    deletedCustomers
  });

  await txDone(tx);
  return { deletedBills, deletedReturns, deletedMovements, deletedCustomers, referenceDateKey: todayKey };
}

// ==================== BACKUP & RESTORE ====================

export async function exportBackup({ includeTransactions = false } = {}) {
  await runRetentionCleanup();
  const db = await openDB();
  const stores = includeTransactions
    ? ['products', 'settings', 'counters', 'bills', 'returns', 'customers', 'stockMovements']
    : ['products', 'settings', 'counters'];

  const tx = db.transaction(stores, 'readonly');
  const data = {};
  for (const s of stores) {
    data[s] = await reqToPromise(tx.objectStore(s).getAll());
  }
  await txDone(tx);

  return {
    app: 'R MART Smart Kirana POS',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    exportedDateIST: getISTParts().dateDisplay,
    includesPersonalAndTransactionData: Boolean(includeTransactions),
    data
  };
}

export async function restoreBackup(payload, referenceDateKey = null) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid backup file: not a JSON object.');
  }
  if (payload.app !== 'R MART Smart Kirana POS' || payload.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error('Unsupported or invalid R MART backup format/version.');
  }
  if (!payload.data || !Array.isArray(payload.data.products) || !Array.isArray(payload.data.settings)) {
    throw new Error('Backup file is missing required product or settings data.');
  }

  // Validate products before touching DB
  const seenBarcodes = new Set();
  for (const p of payload.data.products) {
    if (!p.id || !p.name || !p.barcode) {
      throw new Error('Backup contains an invalid product record.');
    }
    if (!isValidPrice(p.sellingPrice)) {
      throw new Error(`Invalid price in backup for product "${p.name}".`);
    }
    if (seenBarcodes.has(p.barcode)) {
      throw new Error(`Duplicate barcode "${p.barcode}" in backup.`);
    }
    seenBarcodes.add(p.barcode);
  }

  const db = await openDB();
  const allStores = ['products', 'settings', 'counters', 'bills', 'returns', 'customers', 'stockMovements'];
  const tx = db.transaction(allStores, 'readwrite');

  // Clear and restore products, settings, counters
  for (const s of ['products', 'settings', 'counters']) {
    const store = tx.objectStore(s);
    store.clear();
    for (const item of payload.data[s] || []) {
      store.put(item);
    }
  }

  // If full backup, restore transaction stores too (retention enforced immediately after)
  if (payload.includesPersonalAndTransactionData) {
    for (const s of ['bills', 'returns', 'customers', 'stockMovements']) {
      if (Array.isArray(payload.data[s])) {
        const store = tx.objectStore(s);
        store.clear();
        for (const item of payload.data[s]) {
          store.put(item);
        }
      }
    }
  }

  await txDone(tx);
  await ensureDefaultSettings(db);
  // Enforce 30-day retention policy on restore
  const cleanup = await runRetentionCleanup(referenceDateKey);
  return {
    productsRestored: payload.data.products.length,
    includedTransactions: Boolean(payload.includesPersonalAndTransactionData),
    cleanup
  };
}
