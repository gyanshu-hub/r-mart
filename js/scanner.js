/**
 * R MART Smart Kirana POS — Barcode & QR Scanner + Dynamic UPI QR Renderer
 * Supports:
 * 1. Phone rear camera (BarcodeDetector API + ZXing fallback)
 * 2. External USB/Bluetooth HID keyboard barcode scanners
 * 3. QR image decoding via jsQR (for UPI QR setup)
 * 4. Local Dynamic UPI QR rendering via qrcode-generator
 */

export class CameraBarcodeScanner {
  constructor({ videoEl, onScan, onError, onStatus }) {
    this.videoEl = videoEl;
    this.onScan = onScan;
    this.onError = onError;
    this.onStatus = onStatus;
    this.stream = null;
    this.running = false;
    this.rafId = null;
    this.zxingReader = null;
    this.lastCode = '';
    this.lastTime = 0;
    this.cooldownMs = 1500;
  }

  _emitScan(rawCode) {
    const code = String(rawCode || '').trim();
    if (!code) return;
    const now = Date.now();
    if (code === this.lastCode && now - this.lastTime < this.cooldownMs) {
      return; // Prevent duplicate rapid-fire scans
    }
    this.lastCode = code;
    this.lastTime = now;
    this.onScan(code);
  }

  async start() {
    if (this.running) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.onError('Camera API unavailable. Use HTTPS or localhost, or use USB/manual search.');
      return;
    }

    this.onStatus('Requesting rear camera permission...');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });

      this.videoEl.srcObject = this.stream;
      this.videoEl.setAttribute('playsinline', 'true');
      await this.videoEl.play();
      this.running = true;
      this.onStatus('Camera active — point at barcode');

      // Prefer native BarcodeDetector on Android Chrome for low-end speed
      if ('BarcodeDetector' in window) {
        try {
          const formats = await window.BarcodeDetector.getSupportedFormats();
          if (formats && formats.length > 0) {
            const detector = new window.BarcodeDetector({ formats });
            this._loopNative(detector);
            return;
          }
        } catch {
          // Fall through to ZXing
        }
      }

      // ZXing fallback (works on all browsers)
      if (window.ZXing && window.ZXing.BrowserMultiFormatReader) {
        this.zxingReader = new window.ZXing.BrowserMultiFormatReader();
        this._loopZXing();
      } else {
        this.onError('Barcode decoder library not loaded.');
        this.stop();
      }
    } catch (err) {
      const msg = err && err.name === 'NotAllowedError'
        ? 'Camera permission denied. Please allow camera access in browser site settings, or use USB scanner / manual search.'
        : `Unable to start camera: ${err?.message || 'Unknown error'}`;
      this.onError(msg);
      this.stop();
    }
  }

  _loopNative(detector) {
    if (!this.running) return;
    const scanFrame = async () => {
      if (!this.running) return;
      try {
        if (this.videoEl.readyState >= 2) {
          const barcodes = await detector.detect(this.videoEl);
          if (barcodes && barcodes.length > 0) {
            this._emitScan(barcodes[0].rawValue);
          }
        }
      } catch {
        // Ignore transient frame decode errors
      }
      if (this.running) {
        this.rafId = requestAnimationFrame(scanFrame);
      }
    };
    this.rafId = requestAnimationFrame(scanFrame);
  }

  _loopZXing() {
    if (!this.running || !this.zxingReader) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const tick = () => {
      if (!this.running) return;
      try {
        if (this.videoEl.readyState >= 2 && this.videoEl.videoWidth > 0) {
          canvas.width = this.videoEl.videoWidth;
          canvas.height = this.videoEl.videoHeight;
          ctx.drawImage(this.videoEl, 0, 0, canvas.width, canvas.height);
          const luminanceSource = new window.ZXing.HTMLCanvasElementLuminanceSource(canvas);
          const binaryBitmap = new window.ZXing.BinaryBitmap(
            new window.ZXing.HybridBinarizer(luminanceSource)
          );
          try {
            const result = this.zxingReader.decodeBitmap(binaryBitmap);
            if (result && result.getText) {
              this._emitScan(result.getText());
            }
          } catch {
            // NotFoundException on frames without a barcode is expected
          }
        }
      } catch {
        // Ignore transient canvas errors
      }
      if (this.running) {
        setTimeout(() => {
          if (this.running) this.rafId = requestAnimationFrame(tick);
        }, 120);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.zxingReader && typeof this.zxingReader.reset === 'function') {
      try {
        this.zxingReader.reset();
      } catch {
        // Ignore
      }
      this.zxingReader = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
  }
}

/**
 * Global USB/Bluetooth HID keyboard barcode scanner listener.
 * Captures rapid scanner keystrokes ending in Enter when focus is not inside a text input.
 */
export function attachHidScannerListener(onBarcode) {
  let buffer = '';
  let lastKeyTime = 0;

  const handler = (e) => {
    const active = document.activeElement;
    const isTypingInInput = active && (
      active.tagName === 'INPUT' ||
      active.tagName === 'TEXTAREA' ||
      active.tagName === 'SELECT'
    );
    if (isTypingInInput) return;

    const now = Date.now();
    if (now - lastKeyTime > 120) {
      buffer = '';
    }
    lastKeyTime = now;

    if (e.key === 'Enter') {
      if (buffer.length >= 4) {
        const code = buffer.trim();
        buffer = '';
        e.preventDefault();
        onBarcode(code);
      } else {
        buffer = '';
      }
      return;
    }

    if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      buffer += e.key;
    }
  };

  document.addEventListener('keydown', handler);
  return () => document.removeEventListener('keydown', handler);
}

/**
 * Decode a QR code from an uploaded image File/Blob using jsQR.
 */
export function decodeQRFromImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!window.jsQR) {
      reject(new Error('QR decoder library not loaded.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const maxDim = 1200;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = window.jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth'
        });
        URL.revokeObjectURL(url);
        if (code && code.data) {
          resolve(code.data);
        } else {
          reject(new Error('No QR code could be decoded from this image. Please enter your UPI ID manually.'));
        }
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load the selected image.'));
    };
    img.src = url;
  });
}

/**
 * Render a local Dynamic UPI QR code onto a container element using qrcode-generator.
 */
export function renderQRCodeToElement(container, text, cellSize = 6) {
  if (!window.qrcode) {
    throw new Error('QR generator library not loaded.');
  }
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();

  const count = qr.getModuleCount();
  const margin = 4;
  const size = (count + margin * 2) * cellSize;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.style.maxWidth = '100%';
  canvas.style.height = 'auto';
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#111827';

  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect((c + margin) * cellSize, (r + margin) * cellSize, cellSize, cellSize);
      }
    }
  }

  while (container.firstChild) container.removeChild(container.firstChild);
  container.appendChild(canvas);
}
