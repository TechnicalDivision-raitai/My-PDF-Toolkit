import { useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import { Check, Trash2 } from 'lucide-react';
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

interface PagePreview {
  pageNumber: number;
  thumb: string;
}

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function RemovePagesTool({ tool, onBack, initialFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pages, setPages] = useState<PagePreview[]>([]);
  const [selectedToRemove, setSelectedToRemove] = useState<Set<number>>(new Set());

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
    setProgressLabel('กำลังโหลดภาพตัวอย่างทุกหน้า...');

    try {
      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      const loaded: PagePreview[] = [];

      for (let p = 1; p <= pdfJsDoc.numPages; p++) {
        const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, p, 0.35);
        loaded.push({ pageNumber: p, thumb: dataUrl });
        setProgress(10 + (p / pdfJsDoc.numPages) * 85);
      }
      await closePdfJsDocument(pdfJsDoc);

      setFile(f);
      setBytes(data);
      setPages(loaded);
      setSelectedToRemove(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const togglePage = (pageNumber: number) => {
    setSelectedToRemove((prev) => {
      const next = new Set(prev);
      if (next.has(pageNumber)) next.delete(pageNumber);
      else next.add(pageNumber);
      return next;
    });
    setResult(null);
  };

  const handleSave = async () => {
    if (!bytes || !file) return;
    if (selectedToRemove.size === 0) {
      setError('กรุณาคลิกเลือกหน้าที่ต้องการลบอย่างน้อย 1 หน้า');
      return;
    }
    if (selectedToRemove.size >= pages.length) {
      setError('ไม่สามารถลบออกทุกหน้าได้ ต้องเหลือไว้อย่างน้อย 1 หน้า');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(25);
    setProgressLabel('กำลังลบหน้าที่เลือกและสร้างไฟล์ใหม่...');

    try {
      const srcDoc = await loadPdfLibDocument(bytes);
      const outDoc = await PDFDocument.create();
      const keepIndices = pages
        .filter((p) => !selectedToRemove.has(p.pageNumber))
        .map((p) => p.pageNumber - 1);

      const copied = await outDoc.copyPages(srcDoc, keepIndices);
      copied.forEach((p) => outDoc.addPage(p));
      setProgress(80);
      const outBytes = await outDoc.save();
      setProgress(100);

      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_removed.pdf`,
        mimeType: 'application/pdf',
        summary: `ลบออก ${selectedToRemove.size} หน้า (คงเหลือ ${keepIndices.length} หน้า)`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกไฟล์ใหม่ได้');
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
              setSelectedToRemove(new Set());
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
          title="วางไฟล์ PDF เพื่อเลือกหน้าที่ต้องการลบ"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-sm text-slate-600">
              ทั้งหมด <span className="font-mono font-semibold text-slate-900">{pages.length}</span> หน้า · เลือกลบ{' '}
              <span className="font-mono font-semibold text-red-600">{selectedToRemove.size}</span> หน้า · คงเหลือ{' '}
              <span className="font-mono font-semibold text-emerald-700">
                {pages.length - selectedToRemove.size}
              </span>{' '}
              หน้า
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedToRemove(new Set())}
                className="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                ล้างการเลือก
              </button>
              <button
                type="button"
                disabled={selectedToRemove.size === 0 || selectedToRemove.size >= pages.length || isProcessing}
                onClick={handleSave}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-xs cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>บันทึกไฟล์ PDF ใหม่</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {pages.map((p) => {
              const marked = selectedToRemove.has(p.pageNumber);
              return (
                <button
                  key={p.pageNumber}
                  type="button"
                  onClick={() => togglePage(p.pageNumber)}
                  className={`group relative text-left rounded-xl border-2 overflow-hidden transition-all cursor-pointer ${
                    marked
                      ? 'border-red-500 bg-red-50/40 ring-2 ring-red-200'
                      : 'border-slate-200 bg-white hover:border-slate-400'
                  }`}
                >
                  <div className="relative aspect-[3/4] bg-white">
                    <img
                      src={p.thumb}
                      alt={`หน้า ${p.pageNumber}`}
                      className={`w-full h-full object-contain transition-opacity ${
                        marked ? 'opacity-40' : 'opacity-100'
                      }`}
                    />
                    {marked && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-600/15">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-600 text-white text-xs font-semibold shadow-xs">
                          <Trash2 className="w-3.5 h-3.5" />
                          ลบออก
                        </span>
                      </div>
                    )}
                    <div
                      className={`absolute top-2 right-2 w-6 h-6 rounded-md flex items-center justify-center border ${
                        marked
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-white/90 border-slate-300 text-transparent group-hover:border-slate-400'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </div>
                  </div>
                  <div className="py-1.5 px-2 text-center text-xs font-mono text-slate-700 border-t border-slate-100 tabular-nums">
                    หน้า {p.pageNumber}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
