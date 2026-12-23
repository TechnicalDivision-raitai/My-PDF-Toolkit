import { useState } from 'react';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { Check, FileOutput } from 'lucide-react';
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
import { useToolNavigation } from '../../../contexts/ToolNavigationContext';

interface PagePreview {
  pageNumber: number;
  thumb: string;
}

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function ExtractPagesTool({ tool, onBack, initialFile }: Props) {
  const nav = useToolNavigation();
  const isInsideReader = Boolean(nav?.isInsideReader);

  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [pages, setPages] = useState<PagePreview[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [extractMode, setExtractMode] = useState<'single' | 'separate'>('single');
  const [deleteAfterExtract, setDeleteAfterExtract] = useState(false);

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
    setProgressLabel('กำลังโหลดตัวอย่างทุกหน้า...');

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
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const togglePage = (pageNumber: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pageNumber)) next.delete(pageNumber);
      else next.add(pageNumber);
      return next;
    });
    setResult(null);
  };

  const handleExtract = async () => {
    if (!bytes || !file) return;
    if (selected.size === 0) {
      setError('กรุณาเลือกหน้าที่ต้องการแยกออกมาอย่างน้อย 1 หน้า');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(15);
    setProgressLabel('กำลังดึงหน้าที่เลือกออกมา...');

    try {
      const srcDoc = await loadPdfLibDocument(bytes);
      const orderedPages = Array.from(selected).sort((a, b) => a - b);
      const remainingIndices = pages
        .map((p) => p.pageNumber - 1)
        .filter((idx) => !selected.has(idx + 1));

      if (isInsideReader && deleteAfterExtract && remainingIndices.length === 0) {
        setError('ไม่สามารถลบหน้าทั้งหมดออกจากเอกสารเดิมได้ (ต้องเหลืออย่างน้อย 1 หน้า)');
        return;
      }

      const updatedSource =
        isInsideReader && deleteAfterExtract && remainingIndices.length > 0
          ? await (async () => {
              const remainingDoc = await PDFDocument.create();
              const copiedRemaining = await remainingDoc.copyPages(srcDoc, remainingIndices);
              copiedRemaining.forEach((p) => remainingDoc.addPage(p));
              return {
                bytes: await remainingDoc.save(),
                summary: `ลบออก ${orderedPages.length} หน้า (เหลือ ${remainingIndices.length} หน้า)`,
              };
            })()
          : undefined;

      const baseName = stripExtension(file.name);

      if (extractMode === 'single' || orderedPages.length === 1) {
        const outDoc = await PDFDocument.create();
        const copied = await outDoc.copyPages(
          srcDoc,
          orderedPages.map((p) => p - 1),
        );
        copied.forEach((p) => outDoc.addPage(p));
        const outBytes = await outDoc.save();
        setProgress(100);
        setResult({
          data: outBytes,
          filename: `${baseName}_extracted.pdf`,
          mimeType: 'application/pdf',
          summary: `แยกออกมา ${orderedPages.length} หน้า (${orderedPages.join(', ')})`,
          updatedSource,
        });
      } else {
        const zip = new JSZip();
        for (let i = 0; i < orderedPages.length; i++) {
          const pNum = orderedPages[i];
          const outDoc = await PDFDocument.create();
          const [copied] = await outDoc.copyPages(srcDoc, [pNum - 1]);
          outDoc.addPage(copied);
          const outBytes = await outDoc.save();
          zip.file(`${baseName}_page_${String(pNum).padStart(3, '0')}.pdf`, outBytes);
          setProgress(15 + ((i + 1) / orderedPages.length) * 75);
        }
        setProgressLabel('กำลังบีบอัดไฟล์เป็น .ZIP...');
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        setProgress(100);
        setResult({
          data: zipBlob,
          filename: `${baseName}_extracted_pages.zip`,
          mimeType: 'application/zip',
          summary: `แยกออกเป็น ${orderedPages.length} ไฟล์เดี่ยวในรูปแบบ ZIP`,
          updatedSource,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถแยกหน้า PDF ได้');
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
              setSelected(new Set());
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
          title="วางไฟล์ PDF เพื่อเลือกหน้าที่ต้องการแยกออกมา"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="text-sm text-slate-600">
                เลือกแล้ว{' '}
                <span className="font-mono font-semibold text-orange-600">{selected.size}</span>{' '}
                จาก <span className="font-mono font-semibold text-slate-900">{pages.length}</span> หน้า
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setExtractMode('single')}
                  className={`px-3 py-1.5 rounded-md cursor-pointer ${
                    extractMode === 'single' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  รวมเป็น 1 ไฟล์ PDF
                </button>
                <button
                  type="button"
                  onClick={() => setExtractMode('separate')}
                  className={`px-3 py-1.5 rounded-md cursor-pointer ${
                    extractMode === 'separate' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  แยกไฟล์ละหน้า (.ZIP)
                </button>
              </div>

              {isInsideReader && (
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={deleteAfterExtract}
                    onChange={(e) => setDeleteAfterExtract(e.target.checked)}
                    className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  <span>ลบหน้าที่แยกออกจากเอกสารเดิม</span>
                </label>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSelected(new Set(pages.map((p) => p.pageNumber)))}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                เลือกทุกหน้า
              </button>
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                ล้างการเลือก
              </button>
              <button
                type="button"
                disabled={selected.size === 0 || isProcessing}
                onClick={handleExtract}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-xs cursor-pointer"
              >
                <FileOutput className="w-4 h-4" />
                <span>แยกหน้าที่เลือก</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {pages.map((p) => {
              const isPicked = selected.has(p.pageNumber);
              return (
                <button
                  key={p.pageNumber}
                  type="button"
                  onClick={() => togglePage(p.pageNumber)}
                  className={`group relative text-left rounded-xl border-2 overflow-hidden transition-all cursor-pointer ${
                    isPicked
                      ? 'border-orange-600 bg-orange-50/40 ring-2 ring-orange-200'
                      : 'border-slate-200 bg-white hover:border-slate-400'
                  }`}
                >
                  <div className="relative aspect-[3/4] bg-white">
                    <img
                      src={p.thumb}
                      alt={`หน้า ${p.pageNumber}`}
                      className="w-full h-full object-contain"
                    />
                    <div
                      className={`absolute top-2 right-2 w-6 h-6 rounded-md flex items-center justify-center border ${
                        isPicked
                          ? 'bg-orange-600 border-orange-600 text-white'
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
