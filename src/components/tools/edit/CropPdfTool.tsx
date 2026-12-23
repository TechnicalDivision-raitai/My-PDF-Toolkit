import { useState } from 'react';
import { Crop } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  loadPdfJsDocument,
  loadPdfLibDocument,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  stripExtension,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
}

const PT_PER_MM = 2.83464567;

export function CropPdfTool({ tool, onBack }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [pageSizeMm, setPageSizeMm] = useState<{ w: number; h: number }>({ w: 210, h: 297 });

  const [topMm, setTopMm] = useState(10);
  const [bottomMm, setBottomMm] = useState(10);
  const [leftMm, setLeftMm] = useState(10);
  const [rightMm, setRightMm] = useState(10);
  const [applyToAll, setApplyToAll] = useState(true);
  const [targetPage, setTargetPage] = useState(1);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);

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
      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      const firstPage = await pdfJsDoc.getPage(1);
      const vp = firstPage.getViewport({ scale: 1 });
      const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, 1, 0.85);
      const total = pdfJsDoc.numPages;
      await closePdfJsDocument(pdfJsDoc);

      setFile(f);
      setBytes(data);
      setNumPages(total);
      setPreviewSrc(dataUrl);
      setPageSizeMm({
        w: Math.round(vp.width / PT_PER_MM),
        h: Math.round(vp.height / PT_PER_MM),
      });
      setTargetPage(1);
      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCrop = async () => {
    if (!bytes || !file) return;
    if (leftMm + rightMm >= pageSizeMm.w - 5 || topMm + bottomMm >= pageSizeMm.h - 5) {
      setError('ระยะครอบตัดรวมกันเกินขนาดหน้ากระดาษ กรุณาลดค่าขอบลง');
      return;
    }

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

      pages.forEach((page, idx) => {
        if (!applyToAll && idx + 1 !== targetPage) return;
        const box = page.getCropBox();
        const newX = box.x + leftPt;
        const newY = box.y + bottomPt;
        const newW = Math.max(20, box.width - leftPt - rightPt);
        const newH = Math.max(20, box.height - topPt - bottomPt);
        page.setCropBox(newX, newY, newW, newH);
        page.setMediaBox(newX, newY, newW, newH);
      });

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

  const topPct = Math.min(45, (topMm / pageSizeMm.h) * 100);
  const bottomPct = Math.min(45, (bottomMm / pageSizeMm.h) * 100);
  const leftPct = Math.min(45, (leftMm / pageSizeMm.w) * 100);
  const rightPct = Math.min(45, (rightMm / pageSizeMm.w) * 100);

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
        file
          ? () => {
              setFile(null);
              setBytes(null);
              setPreviewSrc(null);
              setResult(null);
              setError(null);
            }
          : undefined
      }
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
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-900">
                ตัวอย่างพื้นที่ที่จะเก็บไว้ (กรอบเส้นประ)
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                ขนาดเดิม {pageSizeMm.w} × {pageSizeMm.h} มม.
              </span>
            </div>

            <div className="bg-slate-100 rounded-xl p-5 flex justify-center border border-slate-200">
              {previewSrc && (
                <div className="relative inline-block bg-white shadow-sm overflow-hidden">
                  <img
                    src={previewSrc}
                    alt="ตัวอย่างการครอบตัด"
                    className="max-h-[440px] w-auto object-contain block"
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
                    value={val}
                    onChange={(e) => setter(Number(e.target.value))}
                    className="w-full accent-violet-600"
                  />
                </div>
              ))}
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 flex justify-between">
              <span>ขนาดหลังครอบตัดโดยประมาณ:</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {Math.max(10, pageSizeMm.w - leftMm - rightMm)} ×{' '}
                {Math.max(10, pageSizeMm.h - topMm - bottomMm)} มม.
              </span>
            </div>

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
                    onChange={() => setApplyToAll(false)}
                    className="text-violet-600 focus:ring-violet-500"
                  />
                  <span>ครอบตัดเฉพาะหน้า:</span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={numPages}
                  disabled={applyToAll}
                  value={targetPage}
                  onChange={(e) =>
                    setTargetPage(Math.max(1, Math.min(numPages, Number(e.target.value) || 1)))
                  }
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
