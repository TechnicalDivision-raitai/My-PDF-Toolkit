import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { requestPdfPassword } from './pdfPasswordBridge';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

export type PdfJsDoc = pdfjsLib.PDFDocumentProxy;

export class PdfPasswordCancelledError extends Error {
  constructor(message = 'ยกเลิกการใส่รหัสผ่านไฟล์ PDF') {
    super(message);
    this.name = 'PdfPasswordCancelledError';
  }
}

export async function readFileAsBytes(file: File): Promise<Uint8Array> {
  const buffer = await file.arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Always slices the Uint8Array before passing to pdf.js because pdf.js
 * transfers/detaches the underlying ArrayBuffer to its Web Worker.
 * Supports password-protected PDFs via an interactive password prompt.
 */
export async function loadPdfJsDocument(
  bytes: Uint8Array,
  options?: { fileName?: string; password?: string },
): Promise<PdfJsDoc> {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const loadingTask = pdfjsLib.getDocument({
    data: bytes.slice(),
    password: options?.password,
    cMapUrl: `${origin}/pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${origin}/pdfjs/standard_fonts/`,
    wasmUrl: `${origin}/pdfjs/wasm/`,
    iccUrl: `${origin}/pdfjs/iccs/`,
    useSystemFonts: true,
    disableWorkerRendering: true,
  });

  let cancelledByUser = false;

  loadingTask.onPassword = (
    updatePassword: (password: string) => void,
    reason: number,
  ) => {
    const isIncorrectRetry = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
    void requestPdfPassword({
      fileName: options?.fileName,
      isIncorrectRetry,
    }).then((entered) => {
      if (entered === null) {
        cancelledByUser = true;
        void loadingTask.destroy();
        return;
      }
      updatePassword(entered);
    });
  };

  try {
    return await loadingTask.promise;
  } catch (err) {
    if (cancelledByUser) {
      throw new PdfPasswordCancelledError();
    }
    throw err;
  }
}

export async function closePdfJsDocument(doc: PdfJsDoc | null | undefined): Promise<void> {
  if (!doc) return;
  try {
    await doc.cleanup();
    const maybeDestroy = doc as unknown as { destroy?: () => Promise<void> };
    if (typeof maybeDestroy.destroy === 'function') {
      await maybeDestroy.destroy();
    }
  } catch {
    // ignore cleanup errors
  }
}

export async function loadPdfLibDocument(bytes: Uint8Array): Promise<PDFDocument> {
  return await PDFDocument.load(bytes.slice(), { ignoreEncryption: true });
}

export async function renderPdfJsPageToDataUrl(
  pdfDoc: PdfJsDoc,
  pageNumber: number,
  scale = 0.6,
  mimeType: 'image/png' | 'image/jpeg' = 'image/jpeg',
  quality = 0.88,
  rotationOffset = 0,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const page = await pdfDoc.getPage(pageNumber);
  const rotation = (page.rotate + rotationOffset) % 360;
  const viewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement('canvas');

  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  await page.render({
    canvas,
    viewport,
    background: '#ffffff',
  }).promise;

  const dataUrl = canvas.toDataURL(mimeType, quality);
  return {
    dataUrl,
    width: canvas.width,
    height: canvas.height,
  };
}

export async function renderPdfJsPageToCanvas(
  pdfDoc: PdfJsDoc,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.5,
  rotationOffset = 0,
): Promise<{ width: number; height: number }> {
  const page = await pdfDoc.getPage(pageNumber);
  const rotation = (page.rotate + rotationOffset) % 360;
  const viewport = page.getViewport({ scale, rotation });

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = Math.max(1, Math.floor(viewport.width));
  tempCanvas.height = Math.max(1, Math.floor(viewport.height));

  await page.render({
    canvas: tempCanvas,
    viewport,
    background: '#ffffff',
  }).promise;

  canvas.width = tempCanvas.width;
  canvas.height = tempCanvas.height;
  const targetCtx = canvas.getContext('2d');
  if (!targetCtx) throw new Error('ไม่สามารถสร้าง Canvas Context ได้');
  targetCtx.drawImage(tempCanvas, 0, 0);

  return { width: canvas.width, height: canvas.height };
}

/**
 * Parses range expression like "1-3, 5, 7-9" into an array of page-number groups (1-based).
 */
export function parseSplitGroups(input: string, maxPages: number): number[][] {
  const parts = input
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new Error('กรุณาระบุช่วงหน้าที่ต้องการแยก เช่น 1-3, 4-6');
  }

  const groups: number[][] = [];
  for (const part of parts) {
    if (part.includes('-')) {
      const [rawStart, rawEnd] = part.split('-').map((v) => v.trim());
      const start = Number(rawStart);
      const end = Number(rawEnd);
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 1 ||
        end < 1 ||
        start > maxPages ||
        end > maxPages ||
        start > end
      ) {
        throw new Error(`ช่วงหน้า "${part}" ไม่ถูกต้อง (เอกสารมี ${maxPages} หน้า)`);
      }
      const range: number[] = [];
      for (let p = start; p <= end; p++) range.push(p);
      groups.push(range);
    } else {
      const page = Number(part);
      if (!Number.isInteger(page) || page < 1 || page > maxPages) {
        throw new Error(`หมายเลขหน้า "${part}" ไม่ถูกต้อง (เอกสารมี ${maxPages} หน้า)`);
      }
      groups.push([page]);
    }
  }
  return groups;
}

/**
 * Renders any Unicode / Thai text onto a crisp high-DPI transparent PNG
 * so pdf-lib can embed Thai text reliably without WinAnsi encoding errors.
 */
export async function renderTextToPng(options: {
  text: string;
  fontSize: number;
  color: string;
  opacity?: number;
  bold?: boolean;
  fontFamily?: string;
}): Promise<{ pngBytes: Uint8Array; ptWidth: number; ptHeight: number }> {
  const {
    text,
    fontSize,
    color,
    opacity = 1,
    bold = false,
    fontFamily = '"Noto Sans Thai", "Plus Jakarta Sans", sans-serif',
  } = options;

  const dpr = 3;
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับข้อความได้');

  const lines = text.split('\n');
  const fontSpec = `${bold ? '700' : '500'} ${fontSize * dpr}px ${fontFamily}`;
  mCtx.font = fontSpec;

  const lineHeightPx = fontSize * 1.35 * dpr;
  let maxWidthPx = 10;
  for (const line of lines) {
    const metrics = mCtx.measureText(line || ' ');
    maxWidthPx = Math.max(maxWidthPx, metrics.width);
  }

  const padX = Math.ceil(fontSize * 0.4 * dpr);
  const padY = Math.ceil(fontSize * 0.35 * dpr);
  const widthPx = Math.ceil(maxWidthPx + padX * 2);
  const heightPx = Math.ceil(lines.length * lineHeightPx + padY * 2);

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับข้อความได้');

  ctx.globalAlpha = opacity;
  ctx.font = fontSpec;
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';

  lines.forEach((line, idx) => {
    ctx.fillText(line, padX, padY + idx * lineHeightPx);
  });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('แปลงข้อความเป็นรูปภาพไม่สำเร็จ'));
    }, 'image/png');
  });

  const arrayBuffer = await blob.arrayBuffer();
  return {
    pngBytes: new Uint8Array(arrayBuffer),
    ptWidth: widthPx / dpr,
    ptHeight: heightPx / dpr,
  };
}

export async function dataUrlToUint8Array(dataUrl: string): Promise<Uint8Array> {
  const res = await fetch(dataUrl);
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

export async function imageFileToPngOrJpgBytes(
  file: File,
): Promise<{ bytes: Uint8Array; type: 'png' | 'jpg'; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(url);
    if (file.type === 'image/jpeg' || file.type === 'image/jpg') {
      const bytes = await readFileAsBytes(file);
      return { bytes, type: 'jpg', width: img.naturalWidth, height: img.naturalHeight };
    }
    if (file.type === 'image/png') {
      const bytes = await readFileAsBytes(file);
      return { bytes, type: 'png', width: img.naturalWidth, height: img.naturalHeight };
    }
    // Convert WebP/BMP/GIF/etc. to PNG via canvas
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('ไม่สามารถประมวลผลรูปภาพได้');
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('แปลงรูปภาพไม่สำเร็จ'))), 'image/png');
    });
    const buf = await blob.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      type: 'png',
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('ไม่สามารถโหลดไฟล์รูปภาพได้'));
    img.src = src;
  });
}

export function getVisualPageSize(page: PDFPage): { width: number; height: number; rotation: number } {
  const box = page.getCropBox();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  if (rotation === 90 || rotation === 270) {
    return { width: box.height, height: box.width, rotation };
  }
  return { width: box.width, height: box.height, rotation };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function stripExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '');
}

export interface WritableFileHandle {
  kind?: string;
  name?: string;
  getFile: () => Promise<File>;
  createWritable?: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export interface OpenedFileEntry {
  file: File;
  handle?: WritableFileHandle;
}

interface SavePickerFileType {
  description?: string;
  accept: Record<string, string[]>;
}

interface FilePickerWindow {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: SavePickerFileType[];
  }) => Promise<WritableFileHandle[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    excludeAcceptAllOption?: boolean;
    types?: SavePickerFileType[];
  }) => Promise<WritableFileHandle>;
}

function isCrossOriginIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.self === window.top) return false;
    void window.top?.location.href;
    return false;
  } catch {
    return true;
  }
}

export function canUseNativeFilePicker(): boolean {
  if (typeof window === 'undefined') return false;
  const pickerWin = window as FilePickerWindow;
  return typeof pickerWin.showOpenFilePicker === 'function' && !isCrossOriginIframe();
}

/**
 * Opens PDF file(s) using the File System Access API so the returned handles
 * allow overwriting the original file directly later (Save without Save As).
 * Returns:
 *  - `OpenedFileEntry[]` when user selected files via native picker
 *  - `[]` when user cancelled the picker
 *  - `null` when API is unavailable/blocked (caller should fall back to <input type="file">)
 */
export async function openPdfFilesWithHandles(multiple = true): Promise<OpenedFileEntry[] | null> {
  if (!canUseNativeFilePicker()) {
    return null;
  }
  const pickerWin = window as FilePickerWindow;

  try {
    const handles = await pickerWin.showOpenFilePicker!({
      multiple,
      types: [{ description: 'เอกสาร PDF (*.pdf)', accept: { 'application/pdf': ['.pdf'] } }],
    });
    const entries: OpenedFileEntry[] = [];
    for (const handle of handles) {
      const file = await handle.getFile();
      entries.push({ file, handle });
    }
    return entries;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return [];
    }
    return null;
  }
}

/**
 * Writes updated bytes directly back to an existing file handle (Save / overwrite in place).
 * Returns:
 *  - `'saved'` if overwritten successfully
 *  - `'cancelled'` if user denied permission or aborted
 *  - `'unsupported'` if the handle does not support direct writing
 */
export async function overwriteFileWithHandle(
  handle: WritableFileHandle | undefined,
  data: Uint8Array | Blob,
  mimeType = 'application/pdf',
): Promise<'saved' | 'cancelled' | 'unsupported'> {
  if (!handle || typeof handle.createWritable !== 'function') {
    return 'unsupported';
  }

  try {
    if (typeof handle.queryPermission === 'function') {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted') {
        if (typeof handle.requestPermission !== 'function') {
          return 'unsupported';
        }
        const requested = await handle.requestPermission({ mode: 'readwrite' });
        if (requested !== 'granted') {
          return 'cancelled';
        }
      }
    }

    const blob = data instanceof Blob ? data : new Blob([data.slice().buffer], { type: mimeType });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return 'saved';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}

function getSaveFileTypes(filename: string, mimeType: string): SavePickerFileType[] {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    return [{ description: 'เอกสาร PDF (*.pdf)', accept: { 'application/pdf': ['.pdf'] } }];
  }
  if (
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return [
      {
        description: 'เอกสาร Microsoft Word (*.docx)',
        accept: {
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
        },
      },
    ];
  }
  if (lower.endsWith('.zip') || mimeType === 'application/zip') {
    return [{ description: 'ไฟล์บีบอัด ZIP (*.zip)', accept: { 'application/zip': ['.zip'] } }];
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || mimeType === 'image/jpeg') {
    return [{ description: 'รูปภาพ JPEG (*.jpg)', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } }];
  }
  if (lower.endsWith('.png') || mimeType === 'image/png') {
    return [{ description: 'รูปภาพ PNG (*.png)', accept: { 'image/png': ['.png'] } }];
  }
  return [];
}

/**
 * Prompts the user to choose a save location & filename using the native Save As dialog
 * (File System Access API) when available, falling back to browser download when restricted
 * (e.g. inside a cross-origin preview iframe or unsupported browser).
 * Returns `{ saved: true, savedName, handle? }` when saved/downloaded, or `{ saved: false }` if cancelled.
 */
export async function triggerSaveAs(
  data: Uint8Array | Blob,
  filename: string,
  mimeType = 'application/pdf',
): Promise<{ saved: boolean; savedName?: string; handle?: WritableFileHandle }> {
  const blob = data instanceof Blob ? data : new Blob([data.slice().buffer], { type: mimeType });
  const safeName = (filename || 'document.pdf').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');

  const pickerWin = (typeof window !== 'undefined' ? window : null) as FilePickerWindow | null;
  if (pickerWin && typeof pickerWin.showSaveFilePicker === 'function' && !isCrossOriginIframe()) {
    const types = getSaveFileTypes(safeName, mimeType);
    try {
      const handle = await pickerWin.showSaveFilePicker({
        suggestedName: safeName,
        ...(types.length > 0 ? { types } : {}),
      });
      if (typeof handle.createWritable !== 'function') {
        throw new Error('Save handle does not support createWritable');
      }
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { saved: true, savedName: handle.name || safeName, handle };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { saved: false };
      }
      // Fall back to standard browser download when cross-origin iframe or browser blocks picker
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { saved: true, savedName: safeName };
}

export async function triggerDownload(
  data: Uint8Array | Blob,
  filename: string,
  mimeType = 'application/pdf',
): Promise<boolean> {
  const result = await triggerSaveAs(data, filename, mimeType);
  return result.saved;
}
