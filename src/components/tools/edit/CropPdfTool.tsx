import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Crop } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  loadPdfJsDocument,
  loadPdfLibDocument,
  PdfJsDoc,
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

interface CachedPreview {
  dataUrl: string;
  wMm: number;
  hMm: number;
}

const PT_PER_MM = 2.83464567;

export function CropPdfTool({ tool, onBack, initialFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [pageSizeMm, setPageSizeMm] = useState<{ w: number; h: number }>({ w: 210, h: 297 });

  const [topMm, setTopMm] = useState(10);
  const [bottomMm, setBottomMm] = useState(10);
  const [leftMm, setLeftMm] = useState(10);
  const [rightMm, setRightMm] = useState(10);
  const [applyToAll, setApplyToAll] = useState(true);
  const [targetPage, setTargetPage] = useState(1);
  const [targetPageInput, setTargetPageInput] = useState('1');

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);

  const pdfJsRef = useRef<PdfJsDoc | null>(null);
  const previewCacheRef = useRef<Map<number, CachedPreview>>(new Map());
  const renderRequestIdRef = useRef(0);

  useEffect(() => {
    return () => {
      void closePdfJsDocument(pdfJsRef.current);
      pdfJsRef.current = null;
    };
  }, []);

  const renderPagePreview = useCallback(async (pageNum: number, docOverride?: PdfJsDoc) => {
    const doc = docOverride ?? pdfJsRef.current;
    if (!doc) return;

    const clampedPage = Math.max(1, Math.min(doc.numPages, pageNum));
    const reqId = ++renderRequestIdRef.current;
    setPreviewPage(clampedPage);

    const cached = previewCacheRef.current.get(clampedPage);
    if (cached) {
      setPreviewSrc(cached.dataUrl);
      setPageSizeMm({ w: cached.wMm, h: cached.hMm });
      setIsPreviewLoading(false);
      return;
    }

    setIsPreviewLoading(true);
    try {
      const page = await doc.getPage(clampedPage);
      const vp = page.getViewport({ scale: 1 });
      const { dataUrl } = await renderPdfJsPageToDataUrl(doc, clampedPage, 0.95);
      const info: CachedPreview = {
        dataUrl,
        wMm: Math.round(vp.width / PT_PER_MM),
        hMm: Math.round(vp.height / PT_PER_MM),
      };
      previewCacheRef.current.set(clampedPage, info);

      if (reqId === renderRequestIdRef.current) {
        setPreviewSrc(info.dataUrl);
        setPageSizeMm({ w: info.wMm, h: info.hMm });
      }
    } catch (err) {
      if (reqId === renderRequestIdRef.current) {
        setError(err instanceof Error ? err.message : 'ไม่สามารถแสดงตัวอย่างหน้า PDF ได้');
      }
    } finally {
      if (reqId === renderRequestIdRef.current) {
        setIsPreviewLoading(false);
      }
    }
  }, []);

  const handleFile = async (files: File[]) => {
    const f = files[0];
    if (!f || (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf')) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(20);
    setProgressLabel('กำลังอ่านขนาดหน้าและภาพตัวอย่าง...');

    try {
      await closePdfJsDocument(pdfJsRef.current);
      pdfJsRef.current = null;
      previewCacheRef.current.clear();

      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      pdfJsRef.current = pdfJsDoc;

      const total = pdfJsDoc.numPages;
      setFile(f);
      setBytes(data);
      setNumPages(total);
      setTargetPage(1);
      setTargetPageInput('1');

      await renderPagePreview(1, pdfJsDoc);
      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const handleReset = () => {
    renderRequestIdRef.current += 1;
    void closePdfJsDocument(pdfJsRef.current);
    pdfJsRef.current = null;
    previewCacheRef.current.clear();
    setFile(null);
    setBytes(null);
    setNumPages(0);
    setPreviewPage(1);
    setPreviewSrc(null);
    setTargetPage(1);
    setTargetPageInput('1');
    setResult(null);
    setError(null);
  };

  const handleSelectPreviewPage = (nextPage: number) => {
    if (numPages < 1) return;
    const clamped = Math.max(1, Math.min(numPages, nextPage));
    if (!applyToAll) {
      setTargetPage(clamped);
      setTargetPageInput(String(clamped));
    }
    void renderPagePreview(clamped);
  };

  const handleTargetPageChange = (raw: string) => {
    setTargetPageInput(raw);
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isInteger(parsed) && parsed >= 1 && parsed <= numPages) {
      setTargetPage(parsed);
      void renderPagePreview(parsed);
    }
  };

  const commitTargetPageInput = () => {
    const parsed = Number(targetPageInput);
    const clamped =
      targetPageInput.trim() !== '' && Number.isFinite(parsed)
        ? Math.max(1, Math.min(numPages, Math.round(parsed)))
        : targetPage;
    setTargetPage(clamped);
    setTargetPageInput(String(clamped));
    void renderPagePreview(clamped);
  };

  const handleCrop = async () => {
    if (!bytes || !file) return;

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(20);
    setProgressLabel('กำลังครอบตัดขอบกระดาษ PDF...');

    try {
      const pdfDoc = await loadPdfLibDocument(bytes);
      const pages = pdfDoc.getPages();

      const topPt = topMm * PT_PER_MM;
      const bottomPt = bottomMm * PT_PER_MM;
      const leftPt = leftMm * PT_PER_MM;
      const rightPt = rightMm * PT_PER_MM;

      for (let idx = 0; idx < pages.length; idx++) {
        if (!applyToAll && idx + 1 !== targetPage) continue;
        const page = pages[idx];
        const box = page.getCropBox();
        const rotation = ((page.getRotation().angle % 360) + 360) % 360;
        const visW = rotation === 90 || rotation === 270 ? box.height : box.width;
        const visH = rotation === 90 || rotation === 270 ? box.width : box.height;

        if (leftPt + rightPt >= visW - 10 || topPt + bottomPt >= visH - 10) {
          throw new Error(
            `ระยะครอบตัดรวมกันเกินขนาดหน้ากระดาษในหน้า ${idx + 1} (${Math.round(visW / PT_PER_MM)} × ${Math.round(visH / PT_PER_MM)} มม.) กรุณาลดค่าขอบลง`
          );
        }

        let newX = box.x;
        let newY = box.y;
        let newW = box.width;
        let newH = box.height;

        if (rotation === 0) {
          newX = box.x + leftPt;
          newY = box.y + bottomPt;
          newW = box.width - leftPt - rightPt;
          newH = box.height - topPt - bottomPt;
        } else if (rotation === 90) {
          newX = box.x + topPt;
          newY = box.y + leftPt;
          newW = box.width - topPt - bottomPt;
          newH = box.height - leftPt - rightPt;
        } else if (rotation === 180) {
          newX = box.x + rightPt;
          newY = box.y + topPt;
          newW = box.width - leftPt - rightPt;
          newH = box.height - topPt - bottomPt;
        } else {
          // 270 degrees clockwise
          newX = box.x + bottomPt;
          newY = box.y + rightPt;
          newW = box.width - topPt - bottomPt;
          newH = box.height - leftPt - rightPt;
        }

        const safeW = Math.max(20, newW);
        const safeH = Math.max(20, newH);
        page.setCropBox(newX, newY, safeW, safeH);
        page.setMediaBox(newX, newY, safeW, safeH);
      }

      setProgress(85);
      const outBytes = await pdfDoc.save();
      setProgress(100);

      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_cropped.pdf`,
        mimeType: 'application/pdf',
        summary: applyToAll
          ? `ครอบตัดขอบกระดาษทั้งหมด ${pages.length} หน้า`
          : `ครอบตัดขอบกระดาษเฉพาะหน้า ${targetPage}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถครอบตัด PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const isLandscape = pageSizeMm.w > pageSizeMm.h;
  const topPct = Math.min(48, (topMm / pageSizeMm.h) * 100);
  const bottomPct = Math.min(48, (bottomMm / pageSizeMm.h) * 100);
  const leftPct = Math.min(48, (leftMm / pageSizeMm.w) * 100);
  const rightPct = Math.min(48, (rightMm / pageSizeMm.w) * 100);
  const hasMarginWarning =
    leftMm + rightMm >= pageSizeMm.w - 5 || topMm + bottomMm >= pageSizeMm.h - 5;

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
      onReset={file ? handleReset : undefined}
    >
      {!file ? (
        <FileDropzone
          accept=".pdf,application/pdf"
          category={tool.category}
          title="วางไฟล์ PDF ที่ต้องการครอบตัดขอบกระดาษ"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Interactive Crop Box Preview */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                ตัวอย่างพื้นที่ที่จะเก็บไว้ (กรอบเส้นประ)
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                ขนาดเดิม {pageSizeMm.w} × {pageSizeMm.h} มม. ({isLandscape ? 'แนวนอน' : 'แนวตั้ง'})
              </span>
            </div>

            {numPages > 1 && (
              <div className="flex items-center justify-between gap-2 mb-3 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  disabled={previewPage <= 1 || isPreviewLoading}
                  onClick={() => handleSelectPreviewPage(previewPage - 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>ก่อนหน้า</span>
                </button>

                <div className="flex items-center gap-1.5 text-xs text-slate-700">
                  <span>หน้า</span>
                  <select
                    aria-label="เลือกหน้าที่ต้องการดูตัวอย่าง"
                    value={previewPage}
                    disabled={isPreviewLoading}
                    onChange={(e) => handleSelectPreviewPage(Number(e.target.value))}
                    className="px-2 py-1 text-xs font-mono font-semibold text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-violet-500"
                  >
                    {Array.from({ length: numPages }, (_, i) => i + 1).map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <span className="font-mono text-slate-500 tabular-nums">/ {numPages}</span>
                </div>

                <button
                  type="button"
                  disabled={previewPage >= numPages || isPreviewLoading}
                  onClick={() => handleSelectPreviewPage(previewPage + 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  <span>ถัดไป</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="bg-slate-100 rounded-xl p-5 flex justify-center items-center border border-slate-200 min-h-[280px]">
              {previewSrc && (
                <div className="relative inline-block max-w-full bg-white shadow-sm overflow-hidden">
                  <img
                    src={previewSrc}
                    alt={`ตัวอย่างการครอบตัดหน้า ${previewPage}`}
                    className={`max-w-full max-h-[440px] w-auto h-auto block transition-opacity duration-150 ${
                      isPreviewLoading ? 'opacity-50' : 'opacity-100'
                    }`}
                  />
                  {/* Shaded cut masks */}
                  <div
                    className="absolute top-0 left-0 right-0 bg-slate-900/45 pointer-events-none"
                    style={{ height: `${topPct}%` }}
                  />
                  <div
                    className="absolute bottom-0 left-0 right-0 bg-slate-900/45 pointer-events-none"
                    style={{ height: `${bottomPct}%` }}
                  />
                  <div
                    className="absolute left-0 bg-slate-900/45 pointer-events-none"
                    style={{ top: `${topPct}%`, bottom: `${bottomPct}%`, width: `${leftPct}%` }}
                  />
                  <div
                    className="absolute right-0 bg-slate-900/45 pointer-events-none"
                    style={{ top: `${topPct}%`, bottom: `${bottomPct}%`, width: `${rightPct}%` }}
                  />
                  {/* Keep Frame */}
                  <div
                    className="absolute border-2 border-dashed border-violet-500 pointer-events-none"
                    style={{
                      top: `${topPct}%`,
                      bottom: `${bottomPct}%`,
                      left: `${leftPct}%`,
                      right: `${rightPct}%`,
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Crop Margins */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">
              กำหนดระยะตัดขอบกระดาษ (หน่วย: มิลลิเมตร)
            </h2>

            <div className="grid grid-cols-2 gap-4">
              {(
                [
                  ['ขอบบน (Top)', topMm, setTopMm, Math.floor(pageSizeMm.h * 0.45)],
                  ['ขอบล่าง (Bottom)', bottomMm, setBottomMm, Math.floor(pageSizeMm.h * 0.45)],
                  ['ขอบซ้าย (Left)', leftMm, setLeftMm, Math.floor(pageSizeMm.w * 0.45)],
                  ['ขอบขวา (Right)', rightMm, setRightMm, Math.floor(pageSizeMm.w * 0.45)],
                ] as const
              ).map(([label, val, setter, maxVal]) => (
                <div key={label} className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-2">
                    <span>{label}</span>
                    <span className="font-mono font-semibold text-violet-700">{val} มม.</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={maxVal}
                    value={Math.min(val, maxVal)}
                    onChange={(e) => setter(Number(e.target.value))}
                    className="w-full accent-violet-600"
                  />
                </div>
              ))}
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 flex justify-between">
              <span>ขนาดหลังครอบตัดโดยประมาณ (หน้า {previewPage}):</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {Math.max(10, pageSizeMm.w - leftMm - rightMm)} ×{' '}
                {Math.max(10, pageSizeMm.h - topMm - bottomMm)} มม.
              </span>
            </div>

            {hasMarginWarning && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                ระยะตัดขอบรวมกันเกินขนาดหน้า {previewPage} กรุณาลดระยะตัดขอบลง
              </p>
            )}

            <div className="space-y-2.5">
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  checked={applyToAll}
                  onChange={() => setApplyToAll(true)}
                  className="text-violet-600 focus:ring-violet-500"
                />
                <span>ครอบตัดทุกหน้า ({numPages} หน้า)</span>
              </label>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    checked={!applyToAll}
                    onChange={() => {
                      setApplyToAll(false);
                      void renderPagePreview(targetPage);
                    }}
                    className="text-violet-600 focus:ring-violet-500"
                  />
                  <span>ครอบตัดเฉพาะหน้า:</span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={numPages}
                  disabled={applyToAll}
                  value={targetPageInput}
                  onChange={(e) => handleTargetPageChange(e.target.value)}
                  onBlur={commitTargetPageInput}
                  className="w-20 px-2.5 py-1 text-sm font-mono border border-slate-300 rounded-md disabled:opacity-50"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleCrop}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
            >
              <Crop className="w-4 h-4" />
              <span>ครอบตัดไฟล์ PDF</span>
            </button>
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
