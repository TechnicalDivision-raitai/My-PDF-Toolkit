import * as pdfjsLib from 'pdfjs-dist';
import { GoogleGenAI } from '@google/genai';
import { PdfJsDoc, loadHtmlImage } from './pdfCore';
import {
  GEMINI_OCR_MODEL,
  GeminiOcrError,
  extractInteractionText,
  formatGeminiApiError,
} from './geminiKeyStorage';

export type BuiltInFontKey =
  | 'th-sarabun'
  | 'angsana'
  | 'cordia'
  | 'noto-sans'
  | 'noto-serif'
  | 'prompt'
  | 'kanit'
  | 'sans'
  | 'serif'
  | 'mono';

export type TextFontKey = BuiltInFontKey | `custom:${string}` | 'sarabun';
export type TextAlign = 'left' | 'center' | 'right';

export interface CustomUploadedFont {
  id: string;
  key: `custom:${string}`;
  label: string;
  cssFamily: string;
  dataUrl: string;
}

export const CUSTOM_FONTS_STORAGE_KEY = 'my-pdf-toolkit-custom-fonts-v1';

export const FONT_FAMILY_OPTIONS: Array<{
  key: BuiltInFontKey;
  label: string;
  shortLabel: string;
  css: string;
}> = [
  {
    key: 'th-sarabun',
    label: 'TH Sarabun / Sarabun (ราชการ)',
    shortLabel: 'TH Sarabun / Sarabun',
    css: '"TH Sarabun New", "TH SarabunPSK", "Sarabun", "Noto Sans Thai", sans-serif',
  },
  {
    key: 'angsana',
    label: 'Angsana New / เอกสารทางการ',
    shortLabel: 'Angsana / Serif ไทย',
    css: '"Angsana New", "AngsanaUPC", "Noto Serif Thai", "Sarabun", serif',
  },
  {
    key: 'cordia',
    label: 'Cordia / Browallia New',
    shortLabel: 'Cordia / Browallia',
    css: '"Cordia New", "CordiaUPC", "Browallia New", "BrowalliaUPC", "Sarabun", "Noto Sans Thai", sans-serif',
  },
  {
    key: 'noto-sans',
    label: 'Noto Sans Thai (ทันสมัย)',
    shortLabel: 'Noto Sans Thai',
    css: '"Noto Sans Thai", "Plus Jakarta Sans", sans-serif',
  },
  {
    key: 'noto-serif',
    label: 'Noto Serif Thai (มีหัวคลาสสิก)',
    shortLabel: 'Noto Serif Thai',
    css: '"Noto Serif Thai", Georgia, serif',
  },
  {
    key: 'prompt',
    label: 'Prompt (ไร้หัวอ่านง่าย)',
    shortLabel: 'Prompt',
    css: '"Prompt", "Noto Sans Thai", sans-serif',
  },
  {
    key: 'kanit',
    label: 'Kanit (หัวข้อ / ทันสมัย)',
    shortLabel: 'Kanit',
    css: '"Kanit", "Noto Sans Thai", sans-serif',
  },
  {
    key: 'sans',
    label: 'Arial / Helvetica (Sans-serif)',
    shortLabel: 'Arial / Helvetica',
    css: 'Arial, "Helvetica Neue", "Sarabun", "Noto Sans Thai", sans-serif',
  },
  {
    key: 'serif',
    label: 'Times New Roman / Serif',
    shortLabel: 'Times New Roman',
    css: '"Times New Roman", "Noto Serif Thai", Georgia, serif',
  },
  {
    key: 'mono',
    label: 'Courier / Monospace',
    shortLabel: 'Courier New',
    css: '"IBM Plex Mono", "Courier New", Consolas, monospace',
  },
];

const loadedFontKeys = new Set<string>();

export async function registerCustomFontFace(font: CustomUploadedFont): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  if (loadedFontKeys.has(font.cssFamily)) return;

  const res = await fetch(font.dataUrl);
  const buf = await res.arrayBuffer();
  const face = new FontFace(font.cssFamily, buf);
  await face.load();
  document.fonts.add(face);
  loadedFontKeys.add(font.cssFamily);
}

export function loadSavedCustomFonts(): CustomUploadedFont[] {
  try {
    const raw = localStorage.getItem(CUSTOM_FONTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (f): f is CustomUploadedFont =>
        f &&
        typeof f.id === 'string' &&
        typeof f.key === 'string' &&
        typeof f.label === 'string' &&
        typeof f.cssFamily === 'string' &&
        typeof f.dataUrl === 'string' &&
        f.dataUrl.startsWith('data:'),
    );
  } catch {
    return [];
  }
}

export async function createCustomFontFromFile(file: File): Promise<CustomUploadedFont> {
  const lower = file.name.toLowerCase();
  if (
    !lower.endsWith('.ttf') &&
    !lower.endsWith('.otf') &&
    !lower.endsWith('.woff') &&
    !lower.endsWith('.woff2')
  ) {
    throw new Error('กรุณาเลือกไฟล์ฟอนต์นามสกุล .ttf, .otf, .woff หรือ .woff2 เท่านั้น');
  }
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('ไฟล์ฟอนต์มีขนาดใหญ่เกินไป (จำกัดไม่เกิน 4 MB ต่อไฟล์)');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์ฟอนต์ได้'));
    reader.readAsDataURL(file);
  });

  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const cleanLabel = file.name.replace(/\.[^/.]+$/, '').trim() || 'Custom Font';
  const font: CustomUploadedFont = {
    id,
    key: `custom:${id}`,
    label: cleanLabel,
    cssFamily: `PdfCustomFont_${id.replace(/[^a-zA-Z0-9_]/g, '_')}`,
    dataUrl,
  };

  await registerCustomFontFace(font);
  return font;
}

export const TEXT_COLOR_PRESETS = [
  '#0f172a',
  '#334155',
  '#dc2626',
  '#ea580c',
  '#ca8a04',
  '#16a34a',
  '#0284c7',
  '#2563eb',
  '#7c3aed',
  '#ffffff',
];

export const TEXT_BG_PRESETS = [
  '#ffffff',
  '#fef08a',
  '#fde68a',
  '#bbf7d0',
  '#bae6fd',
  '#fbcfe8',
  '#e2e8f0',
  '#f1f5f9',
];

export function getFontCss(
  key: TextFontKey,
  customFonts?: CustomUploadedFont[],
): string {
  if (key.startsWith('custom:')) {
    const found = customFonts?.find((f) => f.key === key);
    if (found) {
      return `"${found.cssFamily}", "Sarabun", "Noto Sans Thai", sans-serif`;
    }
  }
  if (key === 'sarabun') {
    return FONT_FAMILY_OPTIONS[0].css;
  }
  return FONT_FAMILY_OPTIONS.find((f) => f.key === key)?.css ?? FONT_FAMILY_OPTIONS[0].css;
}

export interface DetectedTextBlock {
  id: string;
  pageNumber: number;
  origText: string;
  origXPct: number;
  origYPct: number;
  origWPct: number;
  origHPct: number;
  maskColor: string;
  detectedFontRaw?: string;
  status: 'original' | 'edited' | 'deleted';
  text: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  fontFamily: TextFontKey;
  fontSize: number;
  color: string;
  bgColor: string | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  align: TextAlign;
  opacity: number;
}

export type TextDetectGranularity = 'word' | 'phrase';

interface RawPdfTextChunk {
  str: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  baselineY: number;
  fontSize: number;
  estWidth: number;
  fontName: string;
  fontFamilyStr: string;
  realFontName: string;
  objBold: boolean;
  objItalic: boolean;
}

function cleanPdfFontName(raw: string): string {
  if (!raw) return '';
  // Strip 6-letter PDF subset prefix like "BCDEEE+THSarabunPSK"
  return raw.replace(/^[A-Z]{6}\+/, '').trim();
}

function inferFontMeta(
  fontName: string,
  fontFamilyStr: string,
  realFontName: string,
  objBold: boolean,
  objItalic: boolean,
  customFonts?: CustomUploadedFont[],
): {
  fontFamily: TextFontKey;
  bold: boolean;
  italic: boolean;
  detectedFontRaw?: string;
} {
  const cleanedReal = cleanPdfFontName(realFontName);
  const combined = `${cleanedReal} ${fontName} ${fontFamilyStr}`.toLowerCase();
  const bold =
    objBold ||
    combined.includes('bold') ||
    combined.includes('heavy') ||
    combined.includes('black') ||
    combined.includes('semibold') ||
    combined.includes('-bd');
  const italic =
    objItalic ||
    combined.includes('italic') ||
    combined.includes('oblique') ||
    combined.includes('slant');

  // Auto-match uploaded custom fonts if name matches
  if (customFonts && customFonts.length > 0 && cleanedReal) {
    const normReal = cleanedReal.toLowerCase().replace(/[^a-z0-9]/g, '');
    const matchedCustom = customFonts.find((cf) => {
      const normCustom = cf.label.toLowerCase().replace(/[^a-z0-9]/g, '');
      return (
        normCustom.length >= 3 &&
        (normReal.includes(normCustom) || normCustom.includes(normReal))
      );
    });
    if (matchedCustom) {
      return {
        fontFamily: matchedCustom.key,
        bold,
        italic,
        detectedFontRaw: cleanedReal || undefined,
      };
    }
  }

  let fontFamily: TextFontKey = 'th-sarabun';
  if (combined.includes('sarabun') || combined.includes('thsarabun')) {
    fontFamily = 'th-sarabun';
  } else if (combined.includes('angsana') || combined.includes('dillenia')) {
    fontFamily = 'angsana';
  } else if (combined.includes('cordia') || combined.includes('browallia')) {
    fontFamily = 'cordia';
  } else if (combined.includes('kanit')) {
    fontFamily = 'kanit';
  } else if (combined.includes('prompt')) {
    fontFamily = 'prompt';
  } else if (combined.includes('notoserif') || combined.includes('noto serif')) {
    fontFamily = 'noto-serif';
  } else if (combined.includes('notosans') || combined.includes('noto sans')) {
    fontFamily = 'noto-sans';
  } else if (
    combined.includes('courier') ||
    combined.includes('mono') ||
    combined.includes('consolas')
  ) {
    fontFamily = 'mono';
  } else if (
    combined.includes('times') ||
    combined.includes('serif') ||
    combined.includes('garamond')
  ) {
    fontFamily = 'serif';
  } else if (
    combined.includes('arial') ||
    combined.includes('helvetica') ||
    combined.includes('calibri')
  ) {
    fontFamily = 'sans';
  }

  return {
    fontFamily,
    bold,
    italic,
    detectedFontRaw: cleanedReal || undefined,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r: r / 255, g: g / 255, b: b / 255 };
    }
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r: r / 255, g: g / 255, b: b / 255 };
    }
  }
  return { r: 1, g: 1, b: 1 };
}

async function createImageSampler(pagePreviewDataUrl?: string) {
  if (!pagePreviewDataUrl) return null;
  try {
    const img = await loadHtmlImage(pagePreviewDataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

    return (xPct: number, yPct: number, wPct: number, hPct: number): string => {
      const w = canvas.width;
      const h = canvas.height;
      const data = imageData.data;

      const x0 = Math.max(0, Math.min(w - 1, Math.round(xPct * w)));
      const y0 = Math.max(0, Math.min(h - 1, Math.round(yPct * h)));
      const x1 = Math.max(x0 + 1, Math.min(w - 1, Math.round((xPct + wPct) * w)));
      const y1 = Math.max(y0 + 1, Math.min(h - 1, Math.round((yPct + hPct) * h)));

      const margin = 2;
      const topY = Math.max(0, y0 - margin);
      const botY = Math.min(h - 1, y1 + margin);
      const leftX = Math.max(0, x0 - margin);
      const rightX = Math.min(w - 1, x1 + margin);

      const candidates: Array<{ r: number; g: number; b: number; lum: number }> = [];
      const samplePoint = (px: number, py: number) => {
        const idx = (py * w + px) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (lum >= 165) {
          candidates.push({ r, g, b, lum });
        }
      };

      for (let i = 0; i <= 4; i++) {
        const sx = Math.round(x0 + ((x1 - x0) * i) / 4);
        samplePoint(sx, topY);
        samplePoint(sx, botY);
      }
      samplePoint(leftX, Math.round((y0 + y1) / 2));
      samplePoint(rightX, Math.round((y0 + y1) / 2));

      if (candidates.length === 0) return '#ffffff';
      candidates.sort((a, b) => b.lum - a.lum);
      const topSlice = candidates.slice(0, Math.min(4, candidates.length));
      const avgR = topSlice.reduce((acc, c) => acc + c.r, 0) / topSlice.length;
      const avgG = topSlice.reduce((acc, c) => acc + c.g, 0) / topSlice.length;
      const avgB = topSlice.reduce((acc, c) => acc + c.b, 0) / topSlice.length;
      if (avgR > 246 && avgG > 246 && avgB > 246) return '#ffffff';
      return rgbToHex(avgR, avgG, avgB);
    };
  } catch {
    return null;
  }
}

/**
 * Extracts and groups embedded PDF text objects from a pdf.js page into editable blocks.
 * Defaults to word/number granularity so editing a single number (e.g. 390 -> 395) keeps surrounding text untouched.
 */
export async function detectPageTextBlocks(
  pdfDoc: PdfJsDoc,
  pageNumber: number,
  pagePreviewDataUrl?: string,
  customFonts?: CustomUploadedFont[],
  granularity: TextDetectGranularity = 'word',
): Promise<DetectedTextBlock[]> {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const pageW = Math.max(1, viewport.width);
  const pageH = Math.max(1, viewport.height);

  const textContent = await page.getTextContent();
  const styles = (textContent.styles ?? {}) as Record<
    string,
    { fontFamily?: string; ascent?: number; descent?: number }
  >;

  const chunks: RawPdfTextChunk[] = [];
  for (const rawItem of textContent.items) {
    if (!('str' in rawItem) || typeof rawItem.str !== 'string') continue;
    if (rawItem.str.trim().length === 0) continue;

    const m = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
    const fontSize = Math.max(
      6,
      Math.min(72, Math.hypot(m[0], m[1]) || Math.hypot(m[2], m[3]) || 11),
    );
    const left = m[4];
    const baselineY = m[5];
    const estWidth = Math.max(
      2,
      typeof rawItem.width === 'number' && rawItem.width > 0
        ? rawItem.width
        : fontSize * 0.45 * rawItem.str.length,
    );
    const estHeight = Math.max(
      fontSize * 1.15,
      typeof rawItem.height === 'number' && rawItem.height > 0
        ? rawItem.height * 1.2
        : fontSize * 1.15,
    );
    const top = baselineY - fontSize * 0.84;
    const fontName = rawItem.fontName ?? '';
    const fontFamilyStr = styles[fontName]?.fontFamily ?? '';
    let realFontName = '';
    let objBold = false;
    let objItalic = false;
    try {
      if (fontName && page.commonObjs?.has(fontName)) {
        const fontObj = page.commonObjs.get(fontName) as
          | {
              name?: string;
              fallbackName?: string;
              bold?: boolean;
              black?: boolean;
              italic?: boolean;
              cssFontInfo?: { fontFamily?: string };
            }
          | undefined;
        if (fontObj) {
          realFontName =
            (typeof fontObj.name === 'string' && fontObj.name) ||
            fontObj.cssFontInfo?.fontFamily ||
            fontObj.fallbackName ||
            '';
          objBold = Boolean(fontObj.bold || fontObj.black);
          objItalic = Boolean(fontObj.italic);
        }
      }
    } catch {
      // ignore unavailable font obj
    }

    chunks.push({
      str: rawItem.str,
      left,
      right: left + estWidth,
      top,
      bottom: top + estHeight,
      baselineY,
      fontSize,
      estWidth,
      fontName,
      fontFamilyStr,
      realFontName,
      objBold,
      objItalic,
    });
  }

  if (chunks.length === 0) return [];

  // Calibrate font size scale per (fontName, rawFontSize) against Canvas 2D measurements
  // so Thai Office fonts (e.g. THSarabunPSK 16pt, Cordia 14pt) render at matching visual size
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  const groupRatios = new Map<string, number[]>();

  if (mCtx) {
    for (const ch of chunks) {
      const trimmed = ch.str.trim();
      if (trimmed.length < 3 || /\s{2,}/.test(trimmed)) continue;
      const meta = inferFontMeta(
        ch.fontName,
        ch.fontFamilyStr,
        ch.realFontName,
        ch.objBold,
        ch.objItalic,
        customFonts,
      );
      const cssStack = getFontCss(meta.fontFamily, customFonts);
      mCtx.font = `${meta.italic ? 'italic ' : ''}${meta.bold ? '700' : '400'} ${ch.fontSize}px ${cssStack}`;
      const canvasW = mCtx.measureText(ch.str).width;
      if (canvasW <= 2 || ch.estWidth <= 2) continue;
      const ratio = ch.estWidth / canvasW;
      if (ratio >= 0.42 && ratio <= 1.38) {
        const key = `${ch.fontName}|${Math.round(ch.fontSize * 2) / 2}`;
        const list = groupRatios.get(key) ?? [];
        list.push(ratio);
        groupRatios.set(key, list);
      }
    }
  }

  const groupScaleMap = new Map<string, number>();
  for (const [key, list] of groupRatios.entries()) {
    list.sort((a, b) => a - b);
    const mid = Math.floor(list.length / 2);
    const median = list.length % 2 === 1 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
    groupScaleMap.set(key, Math.max(0.5, Math.min(1.25, median)));
  }

  // Cluster by baseline Y first so Thai tone marks / minor Y offsets stay on same line
  chunks.sort((a, b) => a.baselineY - b.baselineY || a.left - b.left);

  const lines: RawPdfTextChunk[][] = [];
  for (const ch of chunks) {
    let matchedLine: RawPdfTextChunk[] | null = null;
    for (let i = lines.length - 1; i >= 0; i--) {
      const ref = lines[i][0];
      const tol = Math.max(ref.fontSize, ch.fontSize) * 0.46;
      if (Math.abs(ch.baselineY - ref.baselineY) <= tol) {
        matchedLine = lines[i];
        break;
      }
      if (ch.baselineY - ref.baselineY > 40) break;
    }
    if (matchedLine) {
      matchedLine.push(ch);
    } else {
      lines.push([ch]);
    }
  }

  const sampler = await createImageSampler(pagePreviewDataUrl);
  const blocks: DetectedTextBlock[] = [];
  let blockIdx = 0;
  const maxGapFactor = granularity === 'word' ? 0.16 : 1.35;

  const pushTokenBlock = (params: {
    text: string;
    minLeft: number;
    maxRight: number;
    baselineY: number;
    rawFontSize: number;
    primary: RawPdfTextChunk;
  }) => {
    const cleanText = params.text.replace(/\s+/g, ' ').trim();
    if (!cleanText) return;

    const { primary, minLeft, maxRight, baselineY, rawFontSize } = params;
    const meta = inferFontMeta(
      primary.fontName,
      primary.fontFamilyStr,
      primary.realFontName,
      primary.objBold,
      primary.objItalic,
      customFonts,
    );

    const groupKey = `${primary.fontName}|${Math.round(rawFontSize * 2) / 2}`;
    let scaleRatio = groupScaleMap.get(groupKey);
    if (scaleRatio === undefined && mCtx && cleanText.length >= 2) {
      const cssStack = getFontCss(meta.fontFamily, customFonts);
      mCtx.font = `${meta.italic ? 'italic ' : ''}${meta.bold ? '700' : '400'} ${rawFontSize}px ${cssStack}`;
      const canvasW = mCtx.measureText(cleanText).width;
      const pdfW = maxRight - minLeft;
      if (canvasW > 2 && pdfW > 2) {
        scaleRatio = Math.max(0.5, Math.min(1.25, pdfW / canvasW));
      }
    }
    const fittedFontSize = Math.max(
      6,
      Math.min(72, Math.round(rawFontSize * (scaleRatio ?? 1) * 2) / 2),
    );

    const padLeft = granularity === 'word' ? 0.5 : 1.2;
    const padRight = granularity === 'word' ? 0.5 : 1.5;
    const maskTop = baselineY - Math.max(fittedFontSize * 1.04, rawFontSize * 0.76);
    const maskBottom = baselineY + Math.max(fittedFontSize * 0.28, rawFontSize * 0.22);

    const origXPct = Math.max(0, Math.min(0.985, (minLeft - padLeft) / pageW));
    const origYPct = Math.max(0, Math.min(0.985, maskTop / pageH));
    const origWPct = Math.max(
      0.008,
      Math.min(1 - origXPct, (maxRight - minLeft + padLeft + padRight) / pageW),
    );
    const origHPct = Math.max(0.01, Math.min(1 - origYPct, (maskBottom - maskTop) / pageH));

    // Align replacement text's alphabetic baseline (at ~1.01 * fittedFontSize) to PDF baselineY
    const textXPct = Math.max(0, Math.min(0.985, minLeft / pageW));
    const textYPct = Math.max(0, Math.min(0.985, (baselineY - fittedFontSize * 1.01) / pageH));
    const maskColor = sampler ? sampler(origXPct, origYPct, origWPct, origHPct) : '#ffffff';

    blocks.push({
      id: `det-${pageNumber}-${blockIdx++}`,
      pageNumber,
      origText: cleanText,
      origXPct,
      origYPct,
      origWPct,
      origHPct,
      maskColor,
      detectedFontRaw: meta.detectedFontRaw,
      status: 'original',
      text: cleanText,
      xPct: textXPct,
      yPct: textYPct,
      wPct: origWPct,
      hPct: origHPct,
      fontFamily: meta.fontFamily,
      fontSize: fittedFontSize,
      color: '#0f172a',
      bgColor: null,
      bold: meta.bold,
      italic: meta.italic,
      underline: false,
      strikethrough: false,
      align: 'left',
      opacity: 1,
    });
  };

  for (const line of lines) {
    line.sort((a, b) => a.left - b.left);

    const groups: RawPdfTextChunk[][] = [];
    for (const ch of line) {
      const current = groups[groups.length - 1];
      if (!current) {
        groups.push([ch]);
        continue;
      }
      const prev = current[current.length - 1];
      const avgFont = Math.max(prev.fontSize, ch.fontSize);
      const gap = ch.left - prev.right;
      if (gap <= avgFont * maxGapFactor && gap >= -avgFont * 1.5) {
        current.push(ch);
      } else {
        groups.push([ch]);
      }
    }

    for (const grp of groups) {
      let text = '';
      let minLeft = Infinity;
      let maxRight = -Infinity;
      let fontSum = 0;
      let baselineSum = 0;

      for (let i = 0; i < grp.length; i++) {
        const cur = grp[i];
        if (i === 0) {
          text = cur.str;
        } else {
          const prev = grp[i - 1];
          const gap = cur.left - prev.right;
          const threshold = Math.max(prev.fontSize, cur.fontSize) * 0.18;
          if (
            gap > threshold &&
            !text.endsWith(' ') &&
            !cur.str.startsWith(' ')
          ) {
            text += ' ' + cur.str;
          } else {
            text += cur.str;
          }
        }
        if (cur.left < minLeft) minLeft = cur.left;
        if (cur.right > maxRight) maxRight = cur.right;
        fontSum += cur.fontSize;
        baselineSum += cur.baselineY;
      }

      if (!text.trim()) continue;
      const avgRawFontSize = fontSum / grp.length;
      const avgBaselineY = baselineSum / grp.length;
      const primary = grp[0];

      // In word granularity, split strings containing internal spaces into individual words/numbers
      if (granularity === 'word' && /\S\s+\S/.test(text.trim())) {
        const meta = inferFontMeta(
          primary.fontName,
          primary.fontFamilyStr,
          primary.realFontName,
          primary.objBold,
          primary.objItalic,
          customFonts,
        );
        const cssStack = getFontCss(meta.fontFamily, customFonts);
        const spanW = Math.max(2, maxRight - minLeft);

        if (mCtx) {
          mCtx.font = `${meta.italic ? 'italic ' : ''}${meta.bold ? '700' : '400'} ${avgRawFontSize}px ${cssStack}`;
        }
        const totalMeasuredW = mCtx ? Math.max(1, mCtx.measureText(text).width) : text.length;

        const tokenRegex = /\S+/g;
        let match: RegExpExecArray | null;
        while ((match = tokenRegex.exec(text)) !== null) {
          const token = match[0];
          const startIdx = match.index;
          const endIdx = startIdx + token.length;
          const r0 = mCtx
            ? mCtx.measureText(text.slice(0, startIdx)).width / totalMeasuredW
            : startIdx / Math.max(1, text.length);
          const r1 = mCtx
            ? mCtx.measureText(text.slice(0, endIdx)).width / totalMeasuredW
            : endIdx / Math.max(1, text.length);

          pushTokenBlock({
            text: token,
            minLeft: minLeft + r0 * spanW,
            maxRight: minLeft + Math.max(r0 + 0.005, r1) * spanW,
            baselineY: avgBaselineY,
            rawFontSize: avgRawFontSize,
            primary,
          });
        }
      } else {
        pushTokenBlock({
          text,
          minLeft,
          maxRight,
          baselineY: avgBaselineY,
          rawFontSize: avgRawFontSize,
          primary,
        });
      }
    }
  }

  return blocks;
}

interface RawOcrItem {
  text?: string;
  content?: string;
  box_2d?: number[];
  bbox?: number[];
  bold?: boolean;
}

async function prepareOcrImagePayload(
  pagePreviewDataUrl: string,
): Promise<{ mimeType: string; base64Data: string }> {
  try {
    const img = await loadHtmlImage(pagePreviewDataUrl);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (natW > 0 && natH > 0) {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(natW, natH));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(natW * scale));
      canvas.height = Math.max(1, Math.round(natH * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const jpegUrl = canvas.toDataURL('image/jpeg', 0.9);
        const idx = jpegUrl.indexOf(',');
        if (idx !== -1) {
          return {
            mimeType: 'image/jpeg',
            base64Data: jpegUrl.slice(idx + 1),
          };
        }
      }
    }
  } catch {
    // Fallback to original image data URL
  }
  const base64Data = pagePreviewDataUrl.includes(',')
    ? pagePreviewDataUrl.split(',')[1]
    : pagePreviewDataUrl;
  const mimeType = pagePreviewDataUrl.startsWith('data:image/png')
    ? 'image/png'
    : 'image/jpeg';
  return { mimeType, base64Data };
}

function parseOcrItemsFromText(rawText: string): RawOcrItem[] {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();
  if (!cleaned) return [];

  const extractArray = (parsed: unknown): RawOcrItem[] | null => {
    if (Array.isArray(parsed)) return parsed as RawOcrItem[];
    if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>;
      for (const k of ['blocks', 'items', 'text_blocks', 'results', 'data']) {
        if (Array.isArray(rec[k])) return rec[k] as RawOcrItem[];
      }
    }
    return null;
  };

  try {
    const direct = extractArray(JSON.parse(cleaned));
    if (direct) return direct;
  } catch {
    // Try extracting substring or recovering complete objects from truncated JSON
  }

  const objStart = cleaned.indexOf('{');
  const objEnd = cleaned.lastIndexOf('}');
  if (objStart !== -1 && objEnd > objStart) {
    try {
      const directObj = extractArray(JSON.parse(cleaned.slice(objStart, objEnd + 1)));
      if (directObj) return directObj;
    } catch {
      // continue to array/object recovery
    }
  }

  const arrStart = cleaned.indexOf('[');
  const arrEnd = cleaned.lastIndexOf(']');
  if (arrStart !== -1 && arrEnd > arrStart) {
    try {
      const directArr = extractArray(JSON.parse(cleaned.slice(arrStart, arrEnd + 1)));
      if (directArr) return directArr;
    } catch {
      // continue to balanced-brace recovery
    }
  }

  // Balanced-brace recovery if output hit token limit before closing ']'
  const scanFrom = arrStart !== -1 ? arrStart + 1 : 0;
  const recovered: RawOcrItem[] = [];
  let depth = 0;
  let inStr = false;
  let escaped = false;
  let itemStart = -1;

  for (let i = scanFrom; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === '{') {
      if (depth === 0) itemStart = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && itemStart !== -1) {
        try {
          const item = JSON.parse(cleaned.slice(itemStart, i + 1)) as RawOcrItem;
          if (item && typeof item === 'object') recovered.push(item);
        } catch {
          // ignore malformed object
        }
        itemStart = -1;
      }
    }
  }

  return recovered;
}

/**
 * Optional AI OCR bounding-box detection for scanned/image-only PDF pages using the user's Gemini API Key.
 */
export async function detectScannedTextBlocksWithGemini(options: {
  apiKey: string;
  pagePreviewDataUrl: string;
  pageNumber: number;
  pagePtWidth: number;
  pagePtHeight: number;
}): Promise<DetectedTextBlock[]> {
  const { apiKey, pagePreviewDataUrl, pageNumber, pagePtHeight } = options;
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new GeminiOcrError('ยังไม่ได้ตั้งค่า Gemini API Key กรุณาตั้งค่าคีย์ก่อนใช้งาน', true);
  }

  const { mimeType, base64Data } = await prepareOcrImagePayload(pagePreviewDataUrl);

  const prompt =
    'Read every line or distinct text field in this scanned document page (including Thai text, Thai numerals, Arabic numerals, and English). Return a JSON object with a "blocks" array. Each item must have: "text" (exact string read), "box_2d" ([ymin, xmin, ymax, xmax] normalized from 0 to 1000 relative to image height and width), and "bold" (boolean).';

  try {
    const ai = new GoogleGenAI({ apiKey: trimmed });
    const interaction = await ai.interactions.create({
      model: GEMINI_OCR_MODEL,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: base64Data,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            blocks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  box_2d: {
                    type: 'array',
                    items: { type: 'number' },
                  },
                  bold: { type: 'boolean' },
                },
                required: ['text', 'box_2d'],
              },
            },
          },
          required: ['blocks'],
        },
      },
      store: false,
    });

    const textOut = extractInteractionText(
      interaction as Parameters<typeof extractInteractionText>[0],
    );

    if (!textOut.trim()) {
      throw new GeminiOcrError(
        'AI OCR ไม่ส่งผลลัพธ์ข้อความกลับมา กรุณาลองกดสแกนใหม่อีกครั้ง',
        false,
      );
    }

    const parsed = parseOcrItemsFromText(textOut);
    if (parsed.length === 0) {
      throw new GeminiOcrError(
        'ไม่สามารถแปลงผลลัพธ์ตำแหน่งข้อความจาก AI OCR ได้ กรุณาลองสแกนใหม่อีกครั้ง',
        false,
      );
    }

    const sampler = await createImageSampler(pagePreviewDataUrl);
    const blocks: DetectedTextBlock[] = [];

    parsed.forEach((item, idx) => {
      const txt =
        typeof item.text === 'string'
          ? item.text.trim()
          : typeof item.content === 'string'
            ? item.content.trim()
            : '';
      const rawBox = Array.isArray(item.box_2d)
        ? item.box_2d
        : Array.isArray(item.bbox)
          ? item.bbox
          : null;
      if (!txt || !rawBox || rawBox.length < 4) return;

      let [ymin, xmin, ymax, xmax] = rawBox.map((n) => Number(n) || 0);
      // Handle normalized 0..1 coordinates if returned instead of 0..1000
      if (Math.max(ymin, xmin, ymax, xmax) <= 1.05 && Math.max(ymax, xmax) > 0) {
        ymin *= 1000;
        xmin *= 1000;
        ymax *= 1000;
        xmax *= 1000;
      }
      if (ymin > ymax) [ymin, ymax] = [ymax, ymin];
      if (xmin > xmax) [xmin, xmax] = [xmax, xmin];

      const xPct = Math.max(0, Math.min(0.985, xmin / 1000));
      const yPct = Math.max(0, Math.min(0.985, ymin / 1000));
      const wPct = Math.max(0.012, Math.min(1 - xPct, (xmax - xmin) / 1000));
      const hPct = Math.max(0.01, Math.min(1 - yPct, (ymax - ymin) / 1000));
      const estPtH = hPct * Math.max(100, pagePtHeight);
      const fontSize = Math.max(7, Math.min(48, Math.round(estPtH * 0.72 * 2) / 2));
      const maskColor = sampler ? sampler(xPct, yPct, wPct, hPct) : '#ffffff';

      blocks.push({
        id: `ocr-${pageNumber}-${idx}-${Date.now()}`,
        pageNumber,
        origText: txt,
        origXPct: xPct,
        origYPct: yPct,
        origWPct: wPct,
        origHPct: hPct,
        maskColor,
        status: 'original',
        text: txt,
        xPct,
        yPct,
        wPct,
        hPct,
        fontFamily: 'th-sarabun',
        fontSize,
        color: '#0f172a',
        bgColor: null,
        bold: Boolean(item.bold),
        italic: false,
        underline: false,
        strikethrough: false,
        align: 'left',
        opacity: 1,
      });
    });

    return blocks;
  } catch (err) {
    if (err instanceof GeminiOcrError) throw err;
    throw formatGeminiApiError(err);
  }
}

/**
 * Renders rich styled text (font family, bold, italic, underline, strikethrough, bgColor, align, opacity)
 * onto a crisp 3x-DPI PNG for embedding into pdf-lib.
 */
export async function renderRichTextToPng(options: {
  text: string;
  fontSize: number;
  fontFamily?: TextFontKey;
  customFonts?: CustomUploadedFont[];
  color: string;
  bgColor?: string | null;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  align?: TextAlign;
  opacity?: number;
  minPtWidth?: number;
}): Promise<{ pngBytes: Uint8Array; ptWidth: number; ptHeight: number }> {
  const {
    text,
    fontSize,
    fontFamily = 'th-sarabun',
    customFonts,
    color,
    bgColor = null,
    bold = false,
    italic = false,
    underline = false,
    strikethrough = false,
    align = 'left',
    opacity = 1,
    minPtWidth = 0,
  } = options;

  const dpr = 3;
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับข้อความได้');

  const lines = (text || ' ').split('\n');
  const cssStack = getFontCss(fontFamily, customFonts);
  const fontSpec = `${italic ? 'italic ' : ''}${bold ? '700' : '400'} ${fontSize * dpr}px ${cssStack}`;
  mCtx.font = fontSpec;

  const lineHeightPx = fontSize * 1.32 * dpr;
  const baselineOffsetPx = fontSize * 1.01 * dpr;
  const bottomDescenderPx = fontSize * 0.34 * dpr;
  let maxWidthPx = 4;
  const lineWidths = lines.map((line) => {
    const w = mCtx.measureText(line || ' ').width;
    if (w > maxWidthPx) maxWidthPx = w;
    return w;
  });

  const padX = bgColor ? Math.ceil(fontSize * 0.16 * dpr) : Math.ceil(fontSize * 0.03 * dpr);
  const widthPx = Math.max(
    Math.ceil(maxWidthPx + padX * 2),
    Math.ceil(minPtWidth * dpr),
  );
  const heightPx = Math.ceil(
    baselineOffsetPx + (lines.length - 1) * lineHeightPx + bottomDescenderPx,
  );

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, widthPx);
  canvas.height = Math.max(1, heightPx);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับข้อความได้');

  ctx.globalAlpha = Math.min(1, Math.max(0.05, opacity));

  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  ctx.font = fontSpec;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.textBaseline = 'alphabetic';
  const decorLineW = Math.max(1 * dpr, fontSize * dpr * 0.065);

  lines.forEach((line, idx) => {
    const lw = lineWidths[idx] ?? 0;
    const drawY = baselineOffsetPx + idx * lineHeightPx;
    let drawX = padX;
    if (align === 'center') {
      drawX = Math.max(padX, (canvas.width - lw) / 2);
    } else if (align === 'right') {
      drawX = Math.max(padX, canvas.width - padX - lw);
    }

    ctx.fillText(line, drawX, drawY);

    if (underline && line.length > 0) {
      const uy = drawY + fontSize * dpr * 0.14;
      ctx.lineWidth = decorLineW;
      ctx.beginPath();
      ctx.moveTo(drawX, uy);
      ctx.lineTo(drawX + lw, uy);
      ctx.stroke();
    }

    if (strikethrough && line.length > 0) {
      const sy = drawY - fontSize * dpr * 0.30;
      ctx.lineWidth = decorLineW;
      ctx.beginPath();
      ctx.moveTo(drawX, sy);
      ctx.lineTo(drawX + lw, sy);
      ctx.stroke();
    }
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
    ptWidth: canvas.width / dpr,
    ptHeight: canvas.height / dpr,
  };
}
