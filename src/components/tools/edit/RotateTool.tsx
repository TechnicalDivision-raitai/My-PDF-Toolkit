import { useState } from 'react';
import { degrees } from 'pdf-lib';
import { RotateCcw, RotateCw } from 'lucide-react';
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

interface PageRotationItem {
  pageNumber: number;
  thumb: string;
  deltaAngle: number; // 0, 90, 180, 270
}

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function RotateTool({ tool, onBack, initialFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pages, setPages] = useState<PageRotationItem[]>([]);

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
    setProgress(10);
    setProgressLabel('กำลังโหลดตัวอย่างหน้าเอกสาร...');

    try {
      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      const loaded: PageRotationItem[] = [];
      for (let p = 1; p <= pdfJsDoc.numPages; p++) {
        const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, p, 0.35);
        loaded.push({ pageNumber: p, thumb: dataUrl, deltaAngle: 0 });
        setProgress(10 + (p / pdfJsDoc.numPages) * 85);
      }
      await closePdfJsDocument(pdfJsDoc);

      setFile(f);
      setBytes(data);
      setPages(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const rotateAll = (delta: number) => {
    setPages((prev) =>
      prev.map((p) => ({ ...p, deltaAngle: (((p.deltaAngle + delta) % 360) + 360) % 360 })),
    );
    setResult(null);
  };

  const rotateOne = (pageNumber: number, delta: number) => {
    setPages((prev) =>
      prev.map((p) =>
        p.pageNumber === pageNumber
          ? { ...p, deltaAngle: (((p.deltaAngle + delta) % 360) + 360) % 360 }
          : p,
      ),
    );
    setResult(null);
  };

  const handleSave = async () => {
    if (!bytes || !file) return;
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(25);
    setProgressLabel('กำลังบันทึกการหมุนหน้า PDF...');

    try {
      const pdfDoc = await loadPdfLibDocument(bytes);
      const pdfPages = pdfDoc.getPages();
      pages.forEach((item, idx) => {
        if (item.deltaAngle !== 0 && pdfPages[idx]) {
          const orig = pdfPages[idx].getRotation().angle;
          pdfPages[idx].setRotation(degrees((orig + item.deltaAngle) % 360));
        }
      });

      const outBytes = await pdfDoc.save();
      setProgress(100);
      const changedCount = pages.filter((p) => p.deltaAngle !== 0).length;
      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_rotated.pdf`,
        mimeType: 'application/pdf',
        summary: `บันทึกแล้ว (ปรับมุมหมุน ${changedCount} หน้า จากทั้งหมด ${pages.length} หน้า)`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกไฟล์ PDF ได้');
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
              setPages([]);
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
          title="วางไฟล์ PDF ที่ต้องการหมุนหน้า"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => rotateAll(-90)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 text-violet-600" />
                <span>หมุนซ้าย 90° ทั้งไฟล์</span>
              </button>
              <button
                type="button"
                onClick={() => rotateAll(90)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <RotateCw className="w-4 h-4 text-violet-600" />
                <span>หมุนขวา 90° ทั้งไฟล์</span>
              </button>
              <button
                type="button"
                onClick={() => rotateAll(180)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <RotateCw className="w-4 h-4 text-violet-600" />
                <span>หมุน 180° ทั้งไฟล์</span>
              </button>
            </div>

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleSave}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              <span>บันทึกไฟล์ PDF</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {pages.map((p) => (
              <div
                key={p.pageNumber}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="aspect-[3/4] bg-slate-100 p-3 flex items-center justify-center overflow-hidden">
                  <img
                    src={p.thumb}
                    alt={`หน้า ${p.pageNumber}`}
                    className="max-w-full max-h-full object-contain bg-white shadow-2xs transition-transform duration-200"
                    style={{ transform: `rotate(${p.deltaAngle}deg)` }}
                  />
                </div>
                <div className="px-2.5 py-2 border-t border-slate-100 flex items-center justify-between bg-slate-50">
                  <span className="text-xs font-mono text-slate-700 tabular-nums">
                    หน้า {p.pageNumber}
                    {p.deltaAngle !== 0 && (
                      <span className="ml-1 text-violet-700 font-semibold">
                        ({p.deltaAngle}°)
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => rotateOne(p.pageNumber, -90)}
                      title="หมุนซ้าย 90°"
                      className="p-1 text-slate-500 hover:text-violet-700 rounded hover:bg-white cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateOne(p.pageNumber, 90)}
                      title="หมุนขวา 90°"
                      className="p-1 text-slate-500 hover:text-violet-700 rounded hover:bg-white cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
