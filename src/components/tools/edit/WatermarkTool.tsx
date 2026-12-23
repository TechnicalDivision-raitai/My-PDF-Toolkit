import { useState } from 'react';
import { degrees } from 'pdf-lib';
import { Stamp } from 'lucide-react';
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

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function WatermarkTool({ tool, onBack, initialFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);

  const [text, setText] = useState('เอกสารลับ / CONFIDENTIAL');
  const [fontSize, setFontSize] = useState(40);
  const [opacity, setOpacity] = useState(25);
  const [angle, setAngle] = useState(-35);
  const [color, setColor] = useState('#dc2626');
  const [layoutMode, setLayoutMode] = useState<'center' | 'tiled'>('center');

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
    if (!text.trim()) {
      setError('กรุณากรอกข้อความลายน้ำ');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังฝังลายน้ำลงในทุกหน้าของ PDF...');

    try {
      const pdfDoc = await loadPdfLibDocument(bytes);
      const { pngBytes, ptWidth, ptHeight } = await renderTextToPng({
        text: text.trim(),
        fontSize,
        color,
        opacity: opacity / 100,
        bold: true,
      });
      const embedded = await pdfDoc.embedPng(pngBytes);

      // pdf-lib rotates counter-clockwise around bottom-left corner, CSS rotates clockwise
      const pdfAngleDeg = -angle;
      const rad = (pdfAngleDeg * Math.PI) / 180;
      const dx = (ptWidth / 2) * Math.cos(rad) - (ptHeight / 2) * Math.sin(rad);
      const dy = (ptWidth / 2) * Math.sin(rad) + (ptHeight / 2) * Math.cos(rad);

      const pages = pdfDoc.getPages();
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        const { width, height } = page.getSize();

        if (layoutMode === 'center') {
          const cx = width / 2;
          const cy = height / 2;
          page.drawImage(embedded, {
            x: cx - dx,
            y: cy - dy,
            width: ptWidth,
            height: ptHeight,
            rotate: degrees(pdfAngleDeg),
          });
        } else {
          const stepX = Math.max(ptWidth * 1.4, 220);
          const stepY = Math.max(ptHeight * 2.5, 180);
          for (let cy = stepY * 0.5; cy < height + stepY * 0.2; cy += stepY) {
            for (let cx = stepX * 0.4; cx < width + stepX * 0.2; cx += stepX) {
              page.drawImage(embedded, {
                x: cx - dx,
                y: cy - dy,
                width: ptWidth,
                height: ptHeight,
                rotate: degrees(pdfAngleDeg),
              });
            }
          }
        }
        setProgress(15 + ((i + 1) / pages.length) * 80);
      }

      const outBytes = await pdfDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_watermarked.pdf`,
        mimeType: 'application/pdf',
        summary: `เพิ่มลายน้ำ "${text.trim()}" ลงใน ${pages.length} หน้า`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถใส่ลายน้ำได้');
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
          title="วางไฟล์ PDF ที่ต้องการใส่ลายน้ำ"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Live Preview */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-4">
              ตัวอย่างลายน้ำบนหน้า 1 (ทั้งหมด {numPages} หน้า)
            </h2>
            <div className="bg-slate-100 rounded-xl p-5 flex justify-center border border-slate-200">
              {previewSrc && (
                <div className="relative inline-block bg-white shadow-sm overflow-hidden">
                  <img
                    src={previewSrc}
                    alt="ตัวอย่างหน้าแรก"
                    className="max-h-[450px] w-auto object-contain block"
                  />
                  {layoutMode === 'center' ? (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden">
                      <span
                        className="font-bold whitespace-nowrap select-none"
                        style={{
                          color,
                          opacity: opacity / 100,
                          fontSize: `${Math.max(14, fontSize * 0.65)}px`,
                          transform: `rotate(${angle}deg)`,
                        }}
                      >
                        {text || 'ลายน้ำ'}
                      </span>
                    </div>
                  ) : (
                    <div className="absolute inset-0 grid grid-cols-2 grid-rows-3 place-items-center pointer-events-none overflow-hidden p-4">
                      {Array.from({ length: 6 }).map((_, idx) => (
                        <span
                          key={idx}
                          className="font-bold whitespace-nowrap select-none"
                          style={{
                            color,
                            opacity: opacity / 100,
                            fontSize: `${Math.max(11, fontSize * 0.45)}px`,
                            transform: `rotate(${angle}deg)`,
                          }}
                        >
                          {text || 'ลายน้ำ'}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Settings */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">ตั้งค่าลายน้ำ</h2>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                ข้อความลายน้ำ (รองรับภาษาไทยและอังกฤษ)
              </label>
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="เช่น สำเนาถูกต้อง / ห้ามคัดลอก"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                รูปแบบการจัดวาง
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg text-sm font-medium">
                <button
                  type="button"
                  onClick={() => setLayoutMode('center')}
                  className={`py-2 px-3 rounded-md cursor-pointer ${
                    layoutMode === 'center' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  วางกึ่งกลางหน้า
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode('tiled')}
                  className={`py-2 px-3 rounded-md cursor-pointer ${
                    layoutMode === 'tiled' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  เรียงซ้ำเต็มหน้า
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-sm mb-1.5">
                  <label className="font-medium text-slate-700">ขนาดตัวอักษร</label>
                  <span className="font-mono text-slate-600">{fontSize} pt</span>
                </div>
                <input
                  type="range"
                  min={16}
                  max={90}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full accent-violet-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-sm mb-1.5">
                  <label className="font-medium text-slate-700">ความทึบแสง</label>
                  <span className="font-mono text-slate-600">{opacity}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={opacity}
                  onChange={(e) => setOpacity(Number(e.target.value))}
                  className="w-full accent-violet-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-sm mb-1.5">
                  <label className="font-medium text-slate-700">มุมเอียง</label>
                  <span className="font-mono text-slate-600">{angle}°</span>
                </div>
                <input
                  type="range"
                  min={-90}
                  max={90}
                  step={5}
                  value={angle}
                  onChange={(e) => setAngle(Number(e.target.value))}
                  className="w-full accent-violet-600"
                />
              </div>

              <div className="flex items-center justify-between pt-4">
                <label className="text-sm font-medium text-slate-700">สีลายน้ำ</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-10 h-9 rounded border border-slate-300 cursor-pointer"
                  />
                  <span className="text-xs font-mono text-slate-500">{color}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleApply}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
            >
              <Stamp className="w-4 h-4" />
              <span>ใส่ลายน้ำลงใน PDF</span>
            </button>
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
