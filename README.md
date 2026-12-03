# R MART — Smart Kirana Billing & Inventory Management System

A lightweight, offline-first **Progressive Web App (PWA)** built for **R MART (Rakesh Kirana Store, Dumari Bazar, Contact: 9546723997)**.

Designed for zero recurring cost, fast daily billing on low-end Android smartphones (**Realme C11**) and **Windows** desktops, with 100% local **IndexedDB** storage.

---

## Features Implemented

- **Zero-Cost, Offline-First PWA**: HTML5, CSS3, ES6 JavaScript, IndexedDB (`RMartPOSDB`), Service Worker (`sw.js`), and locally bundled open-source libraries (`JsBarcode`, `qrcode-generator`, `jsQR`, `@zxing/library`, `jsPDF`). No Firebase, no Supabase, no external backend.
- **Dashboard**: Live IST (`Asia/Kolkata`) date, Today / Yesterday / Last 7 Days / Last 30 Days / Custom Date Range filters, Net Sales, Cash Sales, UPI Sales, Low Stock Alerts, Quick Billing button, Recent Transactions.
- **Products & Barcode Labels**:
  - **Loose / Open Products** (e.g., Chana Dal, Sugar, Rice): price per KG, auto-generated unique internal barcode (`RM26...`), downloadable/printable PNG barcode labels.
  - **Packed Products** (e.g., Maggi, Biscuits, Oil): manufacturer barcode or internal barcode, direct quantity billing without weight prompt.
- **Barcode Scanning**:
  - Rear camera scanning (`BarcodeDetector` + ZXing fallback) with duplicate-scan cooldown and permission guidance.
  - USB/Bluetooth HID keyboard barcode scanner support.
  - Manual search fallback + `"Product Not Found. Would you like to add this product?"` prompt.
- **Inventory Management**: Add Stock, Reduce Stock, Stock Adjustment, Unit Conversions (e.g. `1 Bag = 50 KG`), Low Stock Alerts, Product-wise Stock Movement History.
- **Billing & Payments**:
  - **Cash Calculator** with ₹10, ₹20, ₹50, ₹100, ₹200, ₹500, ₹2000 quick chips and automatic change calculation.
  - **Dynamic UPI QR** with QR-image VPA extraction (PhonePe/GPay/Paytm) or manual VPA setup, and mandatory manual `"Confirm UPI Payment"` verification.
- **Bill History, PDF & WhatsApp**:
  - Unique sequential IDs (`RM-YYYYMMDD-001`), PDF download (A4 & 80mm Receipt) with `"7 Days Replacement Policy – Terms & Conditions Apply."`, and WhatsApp bill preparation.
- **Returns & Replacements**: 7-day policy enforcement (with owner override), partial return validation, automatic stock restoration, original bill immutability.
- **Automatic 30-Day Data Retention**: Automatically deletes bills, returns, stock movement logs, and orphaned customer profiles older than 30 days on startup and before opening history/customers/reports — **never** touches product catalogue, prices, barcodes, current stock, or settings.
- **Backup & Restore**: Local JSON export (Catalogue-only or Full) and validated restore with 30-day retention enforcement.

---

## Running Locally on Windows

1. Open PowerShell in `r-mart-pos/`.
2. Run:
   ```powershell
   .\serve.ps1 -Port 8080
   ```
3. Open `http://127.0.0.1:8080/` in Chrome or Edge.
4. To run the automated 24-test suite, open `http://127.0.0.1:8080/tests/test-suite.html`.

---

## Free HTTPS Deployment (GitHub Pages or Netlify)

Camera scanning and PWA installation on Android require **HTTPS**. Both GitHub Pages and Netlify provide free HTTPS hosting:

### Option A: Netlify Drop (Fastest, No Git Required)
1. Go to [https://app.netlify.com/drop](https://app.netlify.com/drop) and sign in (free tier).
2. Drag and drop the `r-mart-pos` folder onto the upload area.
3. Netlify publishes your app immediately on an `https://...netlify.app` URL.

### Option B: GitHub Pages
1. Create a GitHub repository and upload the contents of `r-mart-pos/` to the `main` branch.
2. Go to **Settings → Pages → Source: Deploy from a branch (`main` / `/root`)**.
3. Your app will be live at `https://<username>.github.io/<repo-name>/`.

---

## Installing on Realme C11 (Android)

1. Open **Google Chrome** on your Realme C11 and visit your HTTPS URL.
2. Tap the **⋮ (Menu)** button → **Add to Home screen** → **Install**.
3. Open **R MART** from your home screen like a native app.
4. When you tap **Scan Camera** for the first time, tap **Allow** on the camera permission prompt.
5. After the first load, the app works **100% offline** for daily billing, inventory, PDF generation, and Dynamic UPI QR!
