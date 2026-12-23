import { useState } from 'react';
import { PageSizes, PDFDocument } from 'pdf-lib';
import { SplitSquareHorizontal } from 'lucide-react';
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

export function SplitHalfPageTool({ tool, onBack, initialFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);

  const [direction, setDirection] = useState<'vertical' | 'horizontal'>('vertical');
  const [reverseOrder, setReverseOrder] = useState(false);
  const [fitToA4, setFitToA4] = useState(true);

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
    setProgressLabel('กำลังโหลดตัวอย่างหน้าแรก...');

    try {
      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, 1, 0.8);
      setNumPages(pdfJsDoc.numPages);
      await closePdfJsDocument(pdfJsDoc);

      setFile(f);
      setBytes(data);
      setPreviewSrc(dataUrl);
      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const handleSplitHalf = async () => {
    if (!bytes || !file) return;
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังตัดแบ่งครึ่งหน้ากระดาษ...');

    try {
      const srcDoc = await loadPdfLibDocument(bytes);
      const outDoc = await PDFDocument.create();
      const srcPages = srcDoc.getPages();

      for (let i = 0; i < srcPages.length; i++) {
        const srcPage = srcPages[i];
        const box = srcPage.getCropBox();

        let firstBox;
        let secondBox;

        if (direction === 'vertical') {
          const midX = box.x + box.width / 2;
          const leftBox = { left: box.x, bottom: box.y, right: midX, top: box.y + box.height };
          const rightBox = {
            left: midX,
            bottom: box.y,
            right: box.x + box.width,
            top: box.y + box.height,
          };
          firstBox = reverseOrder ? rightBox : leftBox;
          secondBox = reverseOrder ? leftBox : rightBox;
        } else {
          const midY = box.y + box.height / 2;
          const topBox = { left: box.x, bottom: midY, right: box.x + box.width, top: box.y + box.height };
          const bottomBox = { left: box.x, bottom: box.y, right: box.x + box.width, top: midY };
          firstBox = reverseOrder ? bottomBox : topBox;
          secondBox = reverseOrder ? topBox : bottomBox;
        }

        for (const halfBox of [firstBox, secondBox]) {
          const embedded = await outDoc.embedPage(srcPage, halfBox);
          const halfW = halfBox.right - halfBox.left;
          const halfH = halfBox.top - halfBox.bottom;

          if (fitToA4) {
            const isLandscape = halfW > halfH;
            const [a4W, a4H] = isLandscape
              ? [PageSizes.A4[1], PageSizes.A4[0]]
              : PageSizes.A4;
            const page = outDoc.addPage([a4W, a4H]);
            const scale = Math.min(a4W / halfW, a4H / halfH);
            const drawW = halfW * scale;
            const drawH = halfH * scale;
            page.drawPage(embedded, {
              x: (a4W - drawW) / 2,
              y: (a4H - drawH) / 2,
              width: drawW,
              height: drawH,
            });
          } else {
            const page = outDoc.addPage([halfW, halfH]);
            page.drawPage(embedded, { x: 0, y: 0, width: halfW, height: halfH });
          }
        }

        setProgress(10 + ((i + 1) / srcPages.length) * 85);
      }

      const outBytes = await outDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_split_half.pdf`,
        mimeType: 'application/pdf',
        summary: `แบ่งจาก ${srcPages.length} หน้า เป็น ${srcPages.length * 2} หน้าเดี่ยว`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถแบ่งครึ่งหน้าได้');
    } finally {
      setIsProcessing(false);
    }
  };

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
          title="วางไฟล์ PDF หน้าคู่ (เช่น เอกสารสแกน A3) ที่ต้องการแบ่งครึ่ง"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Preview with visual split cut line */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-900">
                ตัวอย่างแนวการตัดแบ่ง (หน้า 1 จาก {numPages})
              </h2>
              <span className="text-xs font-mono text-slate-500">
                ผลลัพธ์จะได้ {numPages * 2} หน้า
              </span>
            </div>

            <div className="flex justify-center bg-slate-100 rounded-xl p-4 border border-slate-200">
              {previewSrc && (
                <div className="relative inline-block shadow-sm bg-white overflow-hidden">
                  <img
                    src={previewSrc}
                    alt="ตัวอย่างหน้าแรก"
                    className="max-h-[420px] w-auto object-contain block"
                  />
                  {direction === 'vertical' ? (
                    <>
                      <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 border-l-2 border-dashed border-orange-600 pointer-events-none" />
                      <span className="absolute top-2 left-2 px-2 py-0.5 bg-slate-900/80 text-white text-xs font-mono rounded">
                        {reverseOrder ? 'หน้า 2' : 'หน้า 1'}
                      </span>
                      <span className="absolute top-2 right-2 px-2 py-0.5 bg-slate-900/80 text-white text-xs font-mono rounded">
                        {reverseOrder ? 'หน้า 1' : 'หน้า 2'}
                      </span>
                    </>
                  ) : (
                    <>
                      <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-orange-600 pointer-events-none" />
                      <span className="absolute top-2 left-2 px-2 py-0.5 bg-slate-900/80 text-white text-xs font-mono rounded">
                        {reverseOrder ? 'หน้า 2' : 'หน้า 1'}
                      </span>
                      <span className="absolute bottom-2 left-2 px-2 py-0.5 bg-slate-900/80 text-white text-xs font-mono rounded">
                        {reverseOrder ? 'หน้า 1' : 'หน้า 2'}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Options */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">ตั้งค่าการแบ่งครึ่งหน้า</h2>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                ทิศทางการตัดแบ่ง
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setDirection('vertical')}
                  className={`py-2 px-3 text-sm font-medium rounded-md cursor-pointer ${
                    direction === 'vertical'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  แนวตั้ง (ซ้าย / ขวา)
                </button>
                <button
                  type="button"
                  onClick={() => setDirection('horizontal')}
                  className={`py-2 px-3 text-sm font-medium rounded-md cursor-pointer ${
                    direction === 'horizontal'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  แนวนอน (บน / ล่าง)
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={reverseOrder}
                onChange={(e) => setReverseOrder(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
              />
              <span>
                สลับลำดับหน้า ({direction === 'vertical' ? 'ขวาขึ้นก่อนซ้าย' : 'ล่างขึ้นก่อนบน'})
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={fitToA4}
                onChange={(e) => setFitToA4(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
              />
              <span>ปรับขนาดหน้าผลลัพธ์ให้พอดีกระดาษ A4 อัตโนมัติ</span>
            </label>

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleSplitHalf}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
            >
              <SplitSquareHorizontal className="w-4 h-4" />
              <span>แบ่งครึ่งหน้าเป็น {numPages * 2} หน้า</span>
            </button>
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
