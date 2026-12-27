import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const svgPath = path.join(rootDir, 'assets', 'icon.svg');
const pngPath = path.join(rootDir, 'assets', 'icon.png');
const icoPath = path.join(rootDir, 'assets', 'icon.ico');
const publicDir = path.join(rootDir, 'public');
const publicSvgPath = path.join(publicDir, 'icon.svg');

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

/**
 * Build a 100% Windows Shell-compatible 32-bit BGRA DIB (BITMAPINFOHEADER + bottom-up XOR + AND mask)
 * for ICO frames < 256px. Windows Explorer rejects PNG-compressed small ICO entries in .lnk shortcuts!
 */
function encodeBmpDibFrame(size, rgbaBuffer) {
  const headerSize = 40;
  const xorSize = size * size * 4;
  const andRowStride = Math.ceil(size / 32) * 4;
  const andSize = andRowStride * size;
  const dib = Buffer.alloc(headerSize + xorSize + andSize);

  // BITMAPINFOHEADER
  dib.writeUInt32LE(headerSize, 0);      // biSize
  dib.writeInt32LE(size, 4);             // biWidth
  dib.writeInt32LE(size * 2, 8);         // biHeight (XOR + AND)
  dib.writeUInt16LE(1, 12);              // biPlanes
  dib.writeUInt16LE(32, 14);             // biBitCount
  dib.writeUInt32LE(0, 16);              // biCompression = BI_RGB
  dib.writeUInt32LE(xorSize + andSize, 20); // biSizeImage
  dib.writeInt32LE(0, 24);
  dib.writeInt32LE(0, 28);
  dib.writeUInt32LE(0, 32);
  dib.writeUInt32LE(0, 36);

  // XOR mask: bottom-up BGRA pixels
  let dst = headerSize;
  for (let y = size - 1; y >= 0; y -= 1) {
    for (let x = 0; x < size; x += 1) {
      const src = (y * size + x) * 4;
      dib[dst] = rgbaBuffer[src + 2];     // B
      dib[dst + 1] = rgbaBuffer[src + 1]; // G
      dib[dst + 2] = rgbaBuffer[src];     // R
      dib[dst + 3] = rgbaBuffer[src + 3]; // A
      dst += 4;
    }
  }

  // AND mask: bottom-up 1-bit transparency mask (1 = fully transparent)
  const andBase = headerSize + xorSize;
  for (let y = size - 1; y >= 0; y -= 1) {
    const rowOffset = andBase + (size - 1 - y) * andRowStride;
    for (let x = 0; x < size; x += 1) {
      const alpha = rgbaBuffer[(y * size + x) * 4 + 3];
      if (alpha === 0) {
        dib[rowOffset + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  return dib;
}

function packIco(frames) {
  const count = frames.length;
  const headerSize = 6;
  const dirEntrySize = 16;
  let offset = headerSize + count * dirEntrySize;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  const dataBuffers = [];

  for (const { size, payload } of frames) {
    const entry = Buffer.alloc(dirEntrySize);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(payload.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    dataBuffers.push(payload);
    offset += payload.length;
  }

  return Buffer.concat([header, ...dirEntries, ...dataBuffers]);
}

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  try {
    const svgText = fs.readFileSync(svgPath, 'utf8');
    fs.mkdirSync(publicDir, { recursive: true });
    fs.writeFileSync(publicSvgPath, svgText, 'utf8');

    const win = new BrowserWindow({
      width: 512,
      height: 512,
      show: false,
      webPreferences: {
        offscreen: true,
        sandbox: false,
      },
    });

    await win.loadURL('data:text/html;charset=utf-8,<html><body style="margin:0;background:transparent"></body></html>');

    const svgB64 = Buffer.from(svgText, 'utf8').toString('base64');

    const renderFrame = async (size) => {
      const result = await win.webContents.executeJavaScript(`
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas');
            c.width = ${size};
            c.height = ${size};
            const ctx = c.getContext('2d');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.clearRect(0, 0, ${size}, ${size});
            ctx.drawImage(img, 0, 0, ${size}, ${size});
            const pngB64 = c.toDataURL('image/png').split(',')[1];
            const rgba = Array.from(ctx.getImageData(0, 0, ${size}, ${size}).data);
            resolve({ pngB64, rgba });
          };
          img.onerror = (e) => reject(String(e));
          img.src = 'data:image/svg+xml;base64,${svgB64}';
        })
      `);
      return {
        png: Buffer.from(result.pngB64, 'base64'),
        rgba: Buffer.from(result.rgba),
      };
    };

    const master512 = await renderFrame(512);
    fs.writeFileSync(pngPath, master512.png);

    const frames = [];
    for (const size of ICO_SIZES) {
      const { png, rgba } = await renderFrame(size);
      // Use native 32-bit DIB/BMP for < 256px (required by Windows Explorer .lnk icons), PNG for 256px
      const payload = size >= 256 ? png : encodeBmpDibFrame(size, rgba);
      frames.push({ size, payload });
    }
    fs.writeFileSync(icoPath, packIco(frames));

    console.log(`[build-icon] Wrote ${pngPath} and Windows-native DIB/PNG ${icoPath} (${frames.length} resolutions)`);
    app.exit(0);
  } catch (err) {
    console.error('[build-icon] Failed:', err);
    app.exit(1);
  }
});
