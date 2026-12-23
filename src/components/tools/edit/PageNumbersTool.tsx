import { useState } from 'react';
import { Hash } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  loadPdfJsDocument,
  loadPdfLibDocument,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  renderTextToPng,
  stripExtension,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { useInitialFile } from '../../../hooks/useInitialFile';

type PositionKey =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

type NumberFormat = 'simple' | 'slash' | 'thai' | 'dash';

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

function formatPageLabel(num: number, total: number, format: NumberFormat): string {
  switch (format) {
    case 'simple':
      return `${num}`;
    case 'slash':
      return `${num} / ${total}`;
    case 'thai':
      return `หน้า ${num} จาก ${total}`;
    case 'dash':
      return `- ${num} -`;
  }
}

export function PageNumbersTool({ tool, onBack, initialFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);

  const [position, setPosition] = useState<PositionKey>('bottom-center');
  const [format, setFormat] = useState<NumberFormat>('simple');
  const [fontSize, setFontSize] = useState(12);
  const [color, setColor] = useState('#1e293b');
  const [marginPt, setMarginPt] = useState(24);
  const [skipFirstPage, setSkipFirstPage] = useState(false);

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
    setProgress(25);
    setProgressLabel('กำลังโหลดตัวอย่างหน้าแรก...');

    try {
      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, 1, 0.85);
      const total = pdfJsDoc.numPages;
      await closePdfJsDocument(pdfJsDoc);

      setFile(f);
      setBytes(data);
      setNumPages(total);
      setPreviewSrc(dataUrl);
      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const handleApply = async () => {
    if (!bytes || !file) return;
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังใส่หมายเลขหน้าลงใน PDF...');

    try {
      const pdfDoc = await loadPdfLibDocument(bytes);
      const pages = pdfDoc.getPages();
      const total = pages.length;

      for (let i = 0; i < total; i++) {
        if (skipFirstPage && i === 0) continue;

        const page = pages[i];
        const { width, height } = page.getSize();
        const label = formatPageLabel(i + 1, total, format);

        const { pngBytes, ptWidth, ptHeight } = await renderTextToPng({
          text: label,
          fontSize,
          color,
          bold: false,
        });
        const embedded = await pdfDoc.embedPng(pngBytes);

        let x = marginPt;
        if (position.endsWith('center')) x = (width - ptWidth) / 2;
        else if (position.endsWith('right')) x = width - ptWidth - marginPt;

        let y = marginPt;
        if (position.startsWith('top')) y = height - ptHeight - marginPt;

        page.drawImage(embedded, { x, y, width: ptWidth, height: ptHeight });
        setProgress(10 + ((i + 1) / total) * 85);
      }

      const outBytes = await pdfDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_numbered.pdf`,
        mimeType: 'application/pdf',
        summary: `ใส่หมายเลขหน้าแล้วทั้งหมด ${skipFirstPage ? Math.max(0, total - 1) : total} หน้า`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถใส่หมายเลขหน้าได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const sampleText = formatPageLabel(skipFirstPage && numPages > 1 ? 2 : 1, numPages || 1, format);

  const previewPositionClass: Record<PositionKey, string> = {
    'top-left': 'top-4 left-4',
    'top-center': 'top-4 left-1/2 -translate-x-1/2',
    'top-right': 'top-4 right-4',
    'bottom-left': 'bottom-4 left-4',
    'bottom-center': 'bottom-4 left-1/2 -translate-x-1/2',
    'bottom-right': 'bottom-4 right-4',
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
          title="วางไฟล์ PDF ที่ต้องการใส่หมายเลขหน้า"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Preview */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-4">
              ตัวอย่างตำแหน่งหมายเลขหน้า (เอกสาร {numPages} หน้า)
            </h2>
            <div className="bg-slate-100 rounded-xl p-5 flex justify-center border border-slate-200">
              {previewSrc && (
                <div className="relative inline-block bg-white shadow-sm">
                  <img
                    src={previewSrc}
                    alt="ตัวอย่างหน้าแรก"
                    className="max-h-[440px] w-auto object-contain block"
                  />
                  {!skipFirstPage && (
                    <span
                      className={`absolute px-1.5 py-0.5 font-medium pointer-events-none ${previewPositionClass[position]}`}
                      style={{ color, fontSize: `${Math.max(10, fontSize)}px` }}
                    >
                      {sampleText}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Settings */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">ตั้งค่าหมายเลขหน้า</h2>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                ตำแหน่งบนกระดาษ (6 ตำแหน่ง)
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['top-left', 'บนซ้าย'],
                    ['top-center', 'บนกลาง'],
                    ['top-right', 'บนขวา'],
                    ['bottom-left', 'ล่างซ้าย'],
                    ['bottom-center', 'ล่างกลาง'],
                    ['bottom-right', 'ล่างขวา'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPosition(key)}
                    className={`py-2 px-3 text-xs sm:text-sm font-medium rounded-lg border cursor-pointer ${
                      position === key
                        ? 'border-violet-600 bg-violet-50 text-violet-800'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                รูปแบบตัวเลข
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['simple', '1, 2, 3'],
                    ['slash', '1 / N'],
                    ['thai', 'หน้า 1 จาก N'],
                    ['dash', '- 1 -'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFormat(key)}
                    className={`py-2 px-3 text-sm font-medium rounded-lg border cursor-pointer ${
                      format === key
                        ? 'border-violet-600 bg-violet-50 text-violet-800'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-sm mb-1.5">
                  <label className="font-medium text-slate-700">ขนาดอักษร</label>
                  <span className="font-mono text-slate-600">{fontSize} pt</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={28}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full accent-violet-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-sm mb-1.5">
                  <label className="font-medium text-slate-700">ระยะห่างจากขอบ</label>
                  <span className="font-mono text-slate-600">{marginPt} pt</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={60}
                  value={marginPt}
                  onChange={(e) => setMarginPt(Number(e.target.value))}
                  className="w-full accent-violet-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipFirstPage}
                  onChange={(e) => setSkipFirstPage(e.target.checked)}
                  className="rounded border-slate-300 text-violet-600 focus:ring-violet-500"
                />
                <span>ไม่ใส่เลขหน้าในหน้าแรก (หน้าปก)</span>
              </label>

              <div className="flex items-center gap-2">
                <label className="text-sm text-slate-700">สีข้อความ:</label>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-9 h-8 rounded border border-slate-300 cursor-pointer"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleApply}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
            >
              <Hash className="w-4 h-4" />
              <span>ใส่หมายเลขหน้า PDF</span>
            </button>
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
