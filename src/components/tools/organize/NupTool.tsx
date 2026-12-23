import { useState } from 'react';
import { PageSizes, PDFDocument, rgb } from 'pdf-lib';
import { Grid2x2 } from 'lucide-react';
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
import { useInitialFile } from '../../../hooks/useInitialFile';

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function NupTool({ tool, onBack, initialFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [sampleThumbs, setSampleThumbs] = useState<string[]>([]);

  const [perSheet, setPerSheet] = useState<2 | 4>(2);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('landscape');
  const [marginMm, setMarginMm] = useState(10);
  const [drawBorder, setDrawBorder] = useState(true);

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
    setProgressLabel('กำลังอ่านไฟล์ PDF...');

    try {
      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      const total = pdfJsDoc.numPages;
      const thumbs: string[] = [];
      for (let p = 1; p <= Math.min(4, total); p++) {
        const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, p, 0.35);
        thumbs.push(dataUrl);
      }
      await closePdfJsDocument(pdfJsDoc);

      setFile(f);
      setBytes(data);
      setNumPages(total);
      setSampleThumbs(thumbs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const handleSelectPerSheet = (count: 2 | 4) => {
    setPerSheet(count);
    setOrientation(count === 2 ? 'landscape' : 'portrait');
    setResult(null);
  };

  const handleCombine = async () => {
    if (!bytes || !file) return;
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel(`กำลังจัดวาง ${perSheet} หน้าต่อแผ่น A4...`);

    try {
      const srcDoc = await loadPdfLibDocument(bytes);
      const outDoc = await PDFDocument.create();
      const srcPages = srcDoc.getPages();

      const [a4W, a4H] =
        orientation === 'landscape'
          ? [PageSizes.A4[1], PageSizes.A4[0]]
          : PageSizes.A4;

      const marginPt = marginMm * 2.83464567;
      const gapPt = marginPt * 0.7;

      const cols = perSheet === 2 ? (orientation === 'landscape' ? 2 : 1) : 2;
      const rows = perSheet === 2 ? (orientation === 'landscape' ? 1 : 2) : 2;

      const cellW = (a4W - marginPt * 2 - gapPt * (cols - 1)) / cols;
      const cellH = (a4H - marginPt * 2 - gapPt * (rows - 1)) / rows;

      const totalSheets = Math.ceil(srcPages.length / perSheet);

      for (let sheet = 0; sheet < totalSheets; sheet++) {
        const outPage = outDoc.addPage([a4W, a4H]);

        for (let slot = 0; slot < perSheet; slot++) {
          const srcIdx = sheet * perSheet + slot;
          if (srcIdx >= srcPages.length) break;

          const embedded = await outDoc.embedPage(srcPages[srcIdx]);
          const col = slot % cols;
          const rowFromTop = Math.floor(slot / cols);

          const cellX = marginPt + col * (cellW + gapPt);
          const cellY = a4H - marginPt - (rowFromTop + 1) * cellH - rowFromTop * gapPt;

          const scale = Math.min(cellW / embedded.width, cellH / embedded.height);
          const drawW = embedded.width * scale;
          const drawH = embedded.height * scale;

          const drawX = cellX + (cellW - drawW) / 2;
          const drawY = cellY + (cellH - drawH) / 2;

          outPage.drawPage(embedded, {
            x: drawX,
            y: drawY,
            width: drawW,
            height: drawH,
          });

          if (drawBorder) {
            outPage.drawRectangle({
              x: drawX,
              y: drawY,
              width: drawW,
              height: drawH,
              borderWidth: 0.6,
              borderColor: rgb(0.75, 0.78, 0.82),
            });
          }
        }
        setProgress(10 + ((sheet + 1) / totalSheets) * 85);
      }

      const outBytes = await outDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_${perSheet}up_A4.pdf`,
        mimeType: 'application/pdf',
        summary: `ย่อ ${numPages} หน้า ลงในกระดาษ A4 จำนวน ${totalSheets} แผ่น`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถรวมหน้าได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const totalOutSheets = Math.ceil(numPages / perSheet);
  const previewCols = perSheet === 2 ? (orientation === 'landscape' ? 2 : 1) : 2;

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
              setSampleThumbs([]);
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
          title="วางไฟล์ PDF เพื่อย่อรวม 2 หน้า หรือ 4 หน้าในกระดาษ A4 แผ่นเดียว"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Live Layout Preview */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-900">
                ตัวอย่างการจัดวางแผ่นที่ 1
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {numPages} หน้าต้นฉบับ → {totalOutSheets} แผ่น A4
              </span>
            </div>

            <div className="bg-slate-100 rounded-xl p-6 flex items-center justify-center border border-slate-200">
              <div
                className={`bg-white shadow-sm border border-slate-300 grid gap-2 transition-all ${
                  orientation === 'landscape'
                    ? 'w-full max-w-[440px] aspect-[297/210]'
                    : 'w-full max-w-[320px] aspect-[210/297]'
                }`}
                style={{
                  padding: `${Math.max(8, marginMm)}px`,
                  gridTemplateColumns: `repeat(${previewCols}, minmax(0, 1fr))`,
                }}
              >
                {Array.from({ length: perSheet }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-center overflow-hidden bg-slate-50 ${
                      drawBorder ? 'border border-slate-300' : ''
                    }`}
                  >
                    {sampleThumbs[idx] ? (
                      <img
                        src={sampleThumbs[idx]}
                        alt={`หน้า ${idx + 1}`}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-xs font-mono text-slate-300">ว่าง</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Settings */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">ตั้งค่าการจัดวางหน้า (N-up)</h2>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                จำนวนหน้าต่อ 1 แผ่น A4
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => handleSelectPerSheet(2)}
                  className={`py-2 px-3 text-sm font-medium rounded-md cursor-pointer ${
                    perSheet === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  2 หน้า / แผ่น
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectPerSheet(4)}
                  className={`py-2 px-3 text-sm font-medium rounded-md cursor-pointer ${
                    perSheet === 4 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  4 หน้า / แผ่น
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                แนวกระดาษ A4
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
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
                  onClick={() => setOrientation('landscape')}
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

            <div>
              <div className="flex justify-between text-sm mb-1.5">
                <label className="font-medium text-slate-700">ระยะขอบกระดาษ</label>
                <span className="font-mono text-slate-600 tabular-nums">{marginMm} มม.</span>
              </div>
              <input
                type="range"
                min={0}
                max={25}
                value={marginMm}
                onChange={(e) => setMarginMm(Number(e.target.value))}
                className="w-full accent-orange-600"
              />
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={drawBorder}
                onChange={(e) => setDrawBorder(e.target.checked)}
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
