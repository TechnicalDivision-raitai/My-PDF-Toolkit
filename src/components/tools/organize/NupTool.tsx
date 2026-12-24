import { useEffect, useRef, useState } from 'react';
import { degrees, PageSizes, PDFDocument, rgb } from 'pdf-lib';
import { Grid2x2, Minus, Plus, Trash2, Upload } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  formatFileSize,
  loadPdfJsDocument,
  loadPdfLibDocument,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  stripExtension,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { useInitialFile } from '../../../hooks/useInitialFile';

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

interface SourcePdfItem {
  id: string;
  file: File;
  bytes: Uint8Array;
  numPages: number;
  firstPageWidth: number;
  firstPageHeight: number;
  thumbs: string[];
}

const PRESET_COUNTS = [2, 3, 4, 6, 8, 9, 12, 16];
const MAX_PER_SHEET = 36;
const MAX_GRID_DIM = 12;

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function computeBestAutoGrid(
  count: number,
  sheetW: number,
  sheetH: number,
  marginPt: number,
  gapPt: number,
  sampleW: number,
  sampleH: number,
): { cols: number; rows: number } {
  const safeCount = clampInt(count, 1, MAX_PER_SHEET);
  const safeSampleW = sampleW > 0 ? sampleW : PageSizes.A4[0];
  const safeSampleH = sampleH > 0 ? sampleH : PageSizes.A4[1];

  let bestCols = 1;
  let bestRows = safeCount;
  let bestScore = -1;
  let bestEmpty = Infinity;

  for (let cols = 1; cols <= safeCount; cols++) {
    const rows = Math.ceil(safeCount / cols);
    const cellW = (sheetW - marginPt * 2 - gapPt * Math.max(0, cols - 1)) / cols;
    const cellH = (sheetH - marginPt * 2 - gapPt * Math.max(0, rows - 1)) / rows;
    if (cellW <= 1 || cellH <= 1) continue;

    const scale = Math.min(cellW / safeSampleW, cellH / safeSampleH);
    const emptySlots = cols * rows - safeCount;
    // Maximize drawn page scale; prefer fewer empty slots on close ties
    const isBetter =
      scale > bestScore * 1.005 ||
      (Math.abs(scale - bestScore) <= bestScore * 0.005 && emptySlots < bestEmpty);

    if (isBetter) {
      bestScore = scale;
      bestCols = cols;
      bestRows = rows;
      bestEmpty = emptySlots;
    }
  }

  return { cols: bestCols, rows: bestRows };
}

export function NupTool({ tool, onBack, initialFile }: Props) {
  const [sources, setSources] = useState<SourcePdfItem[]>([]);
  const [layoutMode, setLayoutMode] = useState<'auto' | 'grid'>('auto');
  const [perSheetInput, setPerSheetInput] = useState(2);
  const [manualCols, setManualCols] = useState(2);
  const [manualRows, setManualRows] = useState(1);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('landscape');
  const [marginMm, setMarginMm] = useState(8);
  const [gapMm, setGapMm] = useState(4);
  const [drawBorder, setDrawBorder] = useState(true);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);

  const addFileInputRef = useRef<HTMLInputElement>(null);

  const totalPages = sources.reduce((sum, s) => sum + s.numPages, 0);
  const effectivePerSheet =
    layoutMode === 'grid'
      ? clampInt(manualCols * manualRows, 1, MAX_GRID_DIM * MAX_GRID_DIM)
      : clampInt(perSheetInput, 1, MAX_PER_SHEET);

  const [sheetW, sheetH] =
    orientation === 'landscape'
      ? [PageSizes.A4[1], PageSizes.A4[0]]
      : PageSizes.A4;
  const marginPt = marginMm * 2.83464567;
  const gapPt = gapMm * 2.83464567;

  const firstSampleW = sources[0]?.firstPageWidth ?? PageSizes.A4[0];
  const firstSampleH = sources[0]?.firstPageHeight ?? PageSizes.A4[1];

  const activeGrid =
    layoutMode === 'grid'
      ? { cols: clampInt(manualCols, 1, MAX_GRID_DIM), rows: clampInt(manualRows, 1, MAX_GRID_DIM) }
      : computeBestAutoGrid(
          effectivePerSheet,
          sheetW,
          sheetH,
          marginPt,
          gapPt,
          firstSampleW,
          firstSampleH,
        );

  const flatThumbs = sources.flatMap((s) => s.thumbs);
  const totalOutSheets = totalPages > 0 ? Math.ceil(totalPages / effectivePerSheet) : 0;

  // Lazily render additional preview thumbnails when user increases perSheet beyond what's cached
  useEffect(() => {
    if (sources.length === 0) return;
    const needed = Math.min(effectivePerSheet, totalPages);
    const haveEnough = (() => {
      let remaining = needed;
      for (const s of sources) {
        if (remaining <= 0) break;
        const wantFromSource = Math.min(remaining, s.numPages);
        if (s.thumbs.length < wantFromSource) return false;
        remaining -= wantFromSource;
      }
      return true;
    })();
    if (haveEnough) return;

    let cancelled = false;
    const loadMissingThumbs = async () => {
      const updated = [...sources];
      let remaining = needed;
      let changed = false;

      for (let i = 0; i < updated.length; i++) {
        if (cancelled || remaining <= 0) break;
        const item = updated[i];
        const want = Math.min(remaining, item.numPages);
        remaining -= want;
        if (item.thumbs.length >= want) continue;

        try {
          const pdfJsDoc = await loadPdfJsDocument(item.bytes);
          const nextThumbs = [...item.thumbs];
          for (let p = item.thumbs.length + 1; p <= want; p++) {
            if (cancelled) break;
            const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, p, 0.28);
            nextThumbs.push(dataUrl);
          }
          await closePdfJsDocument(pdfJsDoc);
          if (!cancelled && nextThumbs.length > item.thumbs.length) {
            updated[i] = { ...item, thumbs: nextThumbs };
            changed = true;
          }
        } catch {
          // Keep existing thumbs on failure
        }
      }

      if (!cancelled && changed) {
        setSources(updated);
      }
    };

    void loadMissingThumbs();
    return () => {
      cancelled = true;
    };
  }, [effectivePerSheet, sources, totalPages]);

  const appendFiles = async (files: File[]) => {
    const pdfFiles = files.filter(
      (f) => f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf',
    );
    if (pdfFiles.length === 0) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(15);
    setProgressLabel(`กำลังอ่านไฟล์ PDF (${pdfFiles.length} ไฟล์)...`);

    try {
      const added: SourcePdfItem[] = [];
      for (let i = 0; i < pdfFiles.length; i++) {
        const f = pdfFiles[i];
        const data = await readFileAsBytes(f);
        const pdfJsDoc = await loadPdfJsDocument(data);
        const firstPage = await pdfJsDoc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        const total = pdfJsDoc.numPages;

        const initialThumbLimit = Math.min(total, Math.max(4, effectivePerSheet));
        const thumbs: string[] = [];
        for (let p = 1; p <= initialThumbLimit; p++) {
          const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, p, 0.28);
          thumbs.push(dataUrl);
        }
        await closePdfJsDocument(pdfJsDoc);

        added.push({
          id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
          file: f,
          bytes: data,
          numPages: total,
          firstPageWidth: vp.width,
          firstPageHeight: vp.height,
          thumbs,
        });
        setProgress(15 + ((i + 1) / pdfFiles.length) * 80);
      }

      setSources((prev) => [...prev, ...added]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, appendFiles);

  const handleSelectPreset = (count: number) => {
    setLayoutMode('auto');
    setPerSheetInput(count);
    if (count === 2) {
      setOrientation('landscape');
    } else if (count === 4 || count === 6 || count === 9 || count === 12) {
      setOrientation('portrait');
    }
    setResult(null);
  };

  const handleRemoveSource = (id: string) => {
    setSources((prev) => prev.filter((s) => s.id !== id));
    setResult(null);
  };

  const handleCombine = async () => {
    if (sources.length === 0) return;
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(8);
    setProgressLabel(`กำลังจัดวาง ${effectivePerSheet} หน้าต่อแผ่น A4 (${activeGrid.cols}×${activeGrid.rows})...`);

    try {
      const outDoc = await PDFDocument.create();
      const loadedSources = [];
      for (const item of sources) {
        const doc = await loadPdfLibDocument(item.bytes);
        loadedSources.push({ doc, pages: doc.getPages() });
      }

      const allPages = loadedSources.flatMap((entry) => entry.pages);
      const { cols, rows } = activeGrid;
      const cellW = (sheetW - marginPt * 2 - gapPt * Math.max(0, cols - 1)) / cols;
      const cellH = (sheetH - marginPt * 2 - gapPt * Math.max(0, rows - 1)) / rows;

      if (cellW <= 5 || cellH <= 5) {
        setError('พื้นที่ช่องย่อยเล็กเกินไป กรุณาลดระยะขอบ ระยะห่าง หรือจำนวนหน้าต่อแผ่น');
        return;
      }

      const sheetCount = Math.ceil(allPages.length / effectivePerSheet);

      for (let sheet = 0; sheet < sheetCount; sheet++) {
        const outPage = outDoc.addPage([sheetW, sheetH]);

        for (let slot = 0; slot < effectivePerSheet; slot++) {
          const srcIdx = sheet * effectivePerSheet + slot;
          if (srcIdx >= allPages.length) break;

          const srcPage = allPages[srcIdx];
          const media = srcPage.getMediaBox();
          const crop = srcPage.getCropBox();
          const left = Math.max(media.x, crop.x);
          const bottom = Math.max(media.y, crop.y);
          const right = Math.min(media.x + media.width, crop.x + crop.width);
          const top = Math.min(media.y + media.height, crop.y + crop.height);
          const boundingBox =
            right > left && top > bottom
              ? { left, bottom, right, top }
              : {
                  left: media.x,
                  bottom: media.y,
                  right: media.x + media.width,
                  top: media.y + media.height,
                };

          const embedded = await outDoc.embedPage(srcPage, boundingBox);
          const rawRot = ((srcPage.getRotation().angle % 360) + 360) % 360;
          const rot = (Math.round(rawRot / 90) * 90) % 360;
          const isQuarterTurn = rot === 90 || rot === 270;

          const visW = isQuarterTurn ? embedded.height : embedded.width;
          const visH = isQuarterTurn ? embedded.width : embedded.height;

          const col = slot % cols;
          const rowFromTop = Math.floor(slot / cols);

          const cellX = marginPt + col * (cellW + gapPt);
          const cellY = sheetH - marginPt - (rowFromTop + 1) * cellH - rowFromTop * gapPt;

          const scale = Math.min(cellW / visW, cellH / visH);
          const drawVisW = visW * scale;
          const drawVisH = visH * scale;
          const drawRawW = embedded.width * scale;
          const drawRawH = embedded.height * scale;

          const drawX = cellX + (cellW - drawVisW) / 2;
          const drawY = cellY + (cellH - drawVisH) / 2;

          // Match PDF viewer /Rotate (clockwise) using pdf-lib counter-clockwise rotate around anchor
          if (rot === 90) {
            outPage.drawPage(embedded, {
              x: drawX,
              y: drawY + drawVisH,
              width: drawRawW,
              height: drawRawH,
              rotate: degrees(-90),
            });
          } else if (rot === 180) {
            outPage.drawPage(embedded, {
              x: drawX + drawVisW,
              y: drawY + drawVisH,
              width: drawRawW,
              height: drawRawH,
              rotate: degrees(180),
            });
          } else if (rot === 270) {
            outPage.drawPage(embedded, {
              x: drawX + drawVisW,
              y: drawY,
              width: drawRawW,
              height: drawRawH,
              rotate: degrees(90),
            });
          } else {
            outPage.drawPage(embedded, {
              x: drawX,
              y: drawY,
              width: drawRawW,
              height: drawRawH,
            });
          }

          if (drawBorder) {
            outPage.drawRectangle({
              x: drawX,
              y: drawY,
              width: drawVisW,
              height: drawVisH,
              borderWidth: 0.6,
              borderColor: rgb(0.75, 0.78, 0.82),
            });
          }
        }
        setProgress(10 + ((sheet + 1) / sheetCount) * 85);
      }

      const outBytes = await outDoc.save();
      const baseName =
        sources.length === 1
          ? stripExtension(sources[0].file.name)
          : `${stripExtension(sources[0].file.name)}_plus${sources.length - 1}`;

      setProgress(100);
      setResult({
        data: outBytes,
        filename: `${baseName}_${effectivePerSheet}up_${cols}x${rows}_A4.pdf`,
        mimeType: 'application/pdf',
        summary: `จัดวาง ${allPages.length} หน้า (จาก ${sources.length} ไฟล์) ลงกระดาษ A4 จำนวน ${sheetCount} แผ่น (${cols}×${rows})`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถรวมหน้าได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const previewPaddingPx = Math.max(0, Math.round(marginMm * 1.1));
  const previewGapPx = Math.max(0, Math.round(gapMm * 1.1));

  return (
    <ToolWorkspaceLayout
      tool={tool}
      onBack={onBack}
      isProcessing={isProcessing}
      progress={progress}
      progressLabel={progressLabel}
      error={error}
      onDismissError={() => setError(null)}
      result={result}
      onReset={
        sources.length > 0
          ? () => {
              setSources([]);
              setResult(null);
              setError(null);
            }
          : undefined
      }
    >
      {sources.length === 0 ? (
        <FileDropzone
          accept=".pdf,application/pdf"
          multiple
          category={tool.category}
          title="วางไฟล์ PDF เพื่อรวมหลายหน้าในกระดาษ A4 แผ่นเดียว (เลือกได้หลายไฟล์)"
          subtitle="สามารถกำหนดจำนวนหน้าต่อแผ่นได้เอง หรือจัดวางเป็นตารางคอลัมน์ × แถว เหมาะสำหรับไฟล์ที่ตัดหน้าแล้ว"
          onFilesSelected={appendFiles}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Live Layout Preview + File List */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h2 className="text-sm font-semibold text-slate-900">
                  ตัวอย่างการจัดวางแผ่นที่ 1 ({activeGrid.cols} × {activeGrid.rows})
                </h2>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {totalPages} หน้า ({sources.length} ไฟล์) → {totalOutSheets} แผ่น A4
                </span>
              </div>

              <div className="bg-slate-100 rounded-xl p-6 flex items-center justify-center border border-slate-200">
                <div
                  className={`bg-white shadow-sm border border-slate-300 grid transition-all ${
                    orientation === 'landscape'
                      ? 'w-full max-w-[460px] aspect-[297/210]'
                      : 'w-full max-w-[330px] aspect-[210/297]'
                  }`}
                  style={{
                    padding: `${previewPaddingPx}px`,
                    gap: `${previewGapPx}px`,
                    gridTemplateColumns: `repeat(${activeGrid.cols}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${activeGrid.rows}, minmax(0, 1fr))`,
                  }}
                >
                  {Array.from({ length: effectivePerSheet }).map((_, idx) => {
                    const thumb = flatThumbs[idx];
                    const hasPage = idx < totalPages;
                    return (
                      <div
                        key={idx}
                        className={`flex items-center justify-center overflow-hidden bg-slate-50 min-h-0 min-w-0 ${
                          drawBorder ? 'border border-slate-300' : ''
                        }`}
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={`หน้า ${idx + 1}`}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400">
                            {hasPage ? idx + 1 : 'ว่าง'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Loaded PDF Files List (Add more PDFs to place together) */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-semibold text-slate-900">
                  ไฟล์ต้นฉบับที่นำมาจัดวาง ({sources.length} ไฟล์ · {totalPages} หน้า)
                </h3>
                <div>
                  <input
                    ref={addFileInputRef}
                    type="file"
                    accept=".pdf,application/pdf"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      e.target.value = '';
                      if (files.length > 0) void appendFiles(files);
                    }}
                  />
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => addFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>เพิ่มไฟล์ PDF</span>
                  </button>
                </div>
              </div>

              <ul className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                {sources.map((item, idx) => (
                  <li
                    key={item.id}
                    className="py-2 flex items-center justify-between gap-3 text-xs sm:text-sm"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-400 w-5 shrink-0 text-right">
                        {idx + 1}.
                      </span>
                      <span className="font-medium text-slate-800 truncate">{item.file.name}</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {item.numPages} หน้า · {formatFileSize(item.file.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveSource(item.id)}
                        title="นำไฟล์นี้ออก"
                        className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Settings */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">ตั้งค่าการจัดวางหน้า (N-up)</h2>

            {/* Layout Mode Toggle: Auto count vs Manual cols × rows */}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                รูปแบบการกำหนดจำนวนหน้า
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setLayoutMode('auto');
                    setResult(null);
                  }}
                  className={`py-2 px-3 text-xs sm:text-sm font-medium rounded-md cursor-pointer ${
                    layoutMode === 'auto' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  กำหนดจำนวนหน้าเอง
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLayoutMode('grid');
                    setManualCols(activeGrid.cols);
                    setManualRows(activeGrid.rows);
                    setResult(null);
                  }}
                  className={`py-2 px-3 text-xs sm:text-sm font-medium rounded-md cursor-pointer ${
                    layoutMode === 'grid' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  กำหนดคอลัมน์ × แถว
                </button>
              </div>
            </div>

            {layoutMode === 'auto' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="nup-custom-count"
                    className="text-sm font-medium text-slate-700"
                  >
                    จำนวนหน้าต่อ 1 แผ่น A4
                  </label>
                  <div className="inline-flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white">
                    <button
                      type="button"
                      onClick={() => {
                        setPerSheetInput((v) => clampInt(v - 1, 1, MAX_PER_SHEET));
                        setResult(null);
                      }}
                      className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      aria-label="ลดจำนวนหน้าต่อแผ่น"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      id="nup-custom-count"
                      type="number"
                      min={1}
                      max={MAX_PER_SHEET}
                      value={perSheetInput}
                      onChange={(e) => {
                        const raw = parseInt(e.target.value, 10);
                        setPerSheetInput(clampInt(Number.isNaN(raw) ? 1 : raw, 1, MAX_PER_SHEET));
                        setResult(null);
                      }}
                      className="w-14 py-1 text-center font-mono text-sm font-semibold text-slate-900 focus:outline-none tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setPerSheetInput((v) => clampInt(v + 1, 1, MAX_PER_SHEET));
                        setResult(null);
                      }}
                      className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      aria-label="เพิ่มจำนวนหน้าต่อแผ่น"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {PRESET_COUNTS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => handleSelectPreset(count)}
                      className={`py-1.5 px-2 text-xs font-mono font-semibold rounded-lg border transition-colors cursor-pointer ${
                        perSheetInput === count
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-orange-50 hover:border-orange-300'
                      }`}
                    >
                      {count} หน้า
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">
                  ระบบจัดตารางให้อัตโนมัติเป็น{' '}
                  <strong className="text-slate-700 font-mono">
                    {activeGrid.cols} คอลัมน์ × {activeGrid.rows} แถว
                  </strong>{' '}
                  ตามสัดส่วนหน้าแรกของเอกสาร
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="nup-cols"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      จำนวนคอลัมน์ (แนวนอน)
                    </label>
                    <input
                      id="nup-cols"
                      type="number"
                      min={1}
                      max={MAX_GRID_DIM}
                      value={manualCols}
                      onChange={(e) => {
                        const raw = parseInt(e.target.value, 10);
                        setManualCols(clampInt(Number.isNaN(raw) ? 1 : raw, 1, MAX_GRID_DIM));
                        setResult(null);
                      }}
                      className="w-full px-3 py-2 font-mono text-sm font-semibold text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="nup-rows"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      จำนวนแถว (แนวตั้ง)
                    </label>
                    <input
                      id="nup-rows"
                      type="number"
                      min={1}
                      max={MAX_GRID_DIM}
                      value={manualRows}
                      onChange={(e) => {
                        const raw = parseInt(e.target.value, 10);
                        setManualRows(clampInt(Number.isNaN(raw) ? 1 : raw, 1, MAX_GRID_DIM));
                        setResult(null);
                      }}
                      className="w-full px-3 py-2 font-mono text-sm font-semibold text-slate-900 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  รวม{' '}
                  <strong className="text-slate-700 font-mono">{effectivePerSheet} หน้า / แผ่น</strong>{' '}
                  (เหมาะสำหรับไฟล์ที่ตัดขอบแล้ว เช่น 1×3 เรียงซ้อนแนวตั้ง หรือ 3×1 เรียงข้างกัน)
                </p>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                แนวกระดาษ A4
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setOrientation('portrait');
                    setResult(null);
                  }}
                  className={`py-2 px-3 text-sm font-medium rounded-md cursor-pointer ${
                    orientation === 'portrait'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  แนวตั้ง (Portrait)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOrientation('landscape');
                    setResult(null);
                  }}
                  className={`py-2 px-3 text-sm font-medium rounded-md cursor-pointer ${
                    orientation === 'landscape'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  แนวนอน (Landscape)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs sm:text-sm mb-1.5">
                  <label className="font-medium text-slate-700">ระยะขอบ</label>
                  <span className="font-mono text-slate-600 tabular-nums">{marginMm} มม.</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  value={marginMm}
                  onChange={(e) => {
                    setMarginMm(Number(e.target.value));
                    setResult(null);
                  }}
                  className="w-full accent-orange-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs sm:text-sm mb-1.5">
                  <label className="font-medium text-slate-700">ระยะห่าง</label>
                  <span className="font-mono text-slate-600 tabular-nums">{gapMm} มม.</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={15}
                  value={gapMm}
                  onChange={(e) => {
                    setGapMm(Number(e.target.value));
                    setResult(null);
                  }}
                  className="w-full accent-orange-600"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={drawBorder}
                onChange={(e) => {
                  setDrawBorder(e.target.checked);
                  setResult(null);
                }}
                className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
              />
              <span>ตีเส้นกรอบบางๆ รอบแต่ละหน้าย่อย</span>
            </label>

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleCombine}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
            >
              <Grid2x2 className="w-4 h-4" />
              <span>สร้างไฟล์ PDF ({totalOutSheets} แผ่น)</span>
            </button>
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
