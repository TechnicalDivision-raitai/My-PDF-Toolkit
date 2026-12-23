import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { ChevronLeft, ChevronRight, FileText, Scissors, X, ZoomIn } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  formatFileSize,
  loadPdfJsDocument,
  loadPdfLibDocument,
  parseSplitGroups,
  PdfJsDoc,
  readFileAsBytes,
  renderPdfJsPageToCanvas,
  renderPdfJsPageToDataUrl,
  stripExtension,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { useInitialFile } from '../../../hooks/useInitialFile';
import { useToolNavigation } from '../../../contexts/ToolNavigationContext';

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function SplitTool({ tool, onBack, initialFile }: Props) {
  const nav = useToolNavigation();
  const isInsideReader = Boolean(nav?.isInsideReader);

  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [mode, setMode] = useState<'ranges' | 'all'>('ranges');
  const [rangeText, setRangeText] = useState('1-2, 3-4');
  const [mergeRangesIntoOne, setMergeRangesIntoOne] = useState(false);
  const [deleteExtractedFromSource, setDeleteExtractedFromSource] = useState(false);

  // Full-size page reader modal inside SplitTool
  const [zoomPage, setZoomPage] = useState<number | null>(null);
  const zoomCanvasRef = useRef<HTMLCanvasElement>(null);
  const pdfJsRef = useRef<PdfJsDoc | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);

  useEffect(() => {
    return () => {
      void closePdfJsDocument(pdfJsRef.current);
    };
  }, []);

  useEffect(() => {
    if (zoomPage == null || !pdfJsRef.current) return;
    let cancelled = false;
    const renderModalPage = async () => {
      const canvas = zoomCanvasRef.current;
      const doc = pdfJsRef.current;
      if (!canvas || !doc) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const { width, height } = await renderPdfJsPageToCanvas(doc, zoomPage, canvas, 1.35 * dpr);
      if (!cancelled) {
        canvas.style.width = `${Math.round(width / dpr)}px`;
        canvas.style.height = `${Math.round(height / dpr)}px`;
      }
    };
    void renderModalPage();
    return () => {
      cancelled = true;
    };
  }, [zoomPage]);

  const handleFile = async (files: File[]) => {
    const f = files[0];
    if (!f || (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf')) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(15);
    setProgressLabel('กำลังเปิดไฟล์ PDF และสร้างภาพตัวอย่าง...');

    try {
      await closePdfJsDocument(pdfJsRef.current);
      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      pdfJsRef.current = pdfJsDoc;
      const total = pdfJsDoc.numPages;

      const previewLimit = Math.min(total, 12);
      const loadedThumbs: string[] = [];
      for (let p = 1; p <= previewLimit; p++) {
        const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, p, 0.65);
        loadedThumbs.push(dataUrl);
        setProgress(15 + (p / previewLimit) * 80);
      }

      setFile(f);
      setBytes(data);
      setNumPages(total);
      setThumbs(loadedThumbs);
      setRangeText(total > 1 ? `1-${Math.ceil(total / 2)}, ${Math.ceil(total / 2) + 1}-${total}` : '1');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const handleSplit = async () => {
    if (!bytes || !file) return;
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังแยกหน้าเอกสาร PDF...');

    try {
      const srcDoc = await loadPdfLibDocument(bytes);
      const baseName = stripExtension(file.name);

      if (mode === 'all') {
        const zip = new JSZip();
        for (let i = 0; i < numPages; i++) {
          setProgressLabel(`กำลังแยกหน้า ${i + 1} จาก ${numPages}...`);
          const newDoc = await PDFDocument.create();
          const [copied] = await newDoc.copyPages(srcDoc, [i]);
          newDoc.addPage(copied);
          const partBytes = await newDoc.save();
          zip.file(`${baseName}_page_${String(i + 1).padStart(3, '0')}.pdf`, partBytes);
          setProgress(10 + ((i + 1) / numPages) * 80);
        }
        setProgressLabel('กำลังบีบอัดไฟล์เป็น .ZIP...');
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        setProgress(100);
        setResult({
          data: zipBlob,
          filename: `${baseName}_split_all_pages.zip`,
          mimeType: 'application/zip',
          summary: `แยกออกเป็น ${numPages} ไฟล์เดี่ยวในรูปแบบ ZIP`,
        });
      } else {
        const groups = parseSplitGroups(rangeText, numPages);
        const extractedSet = new Set(groups.flat());
        const remainingIndices: number[] = [];
        for (let p = 1; p <= numPages; p++) {
          if (!extractedSet.has(p)) remainingIndices.push(p - 1);
        }

        if (isInsideReader && deleteExtractedFromSource && remainingIndices.length === 0) {
          setError('ไม่สามารถลบหน้าทั้งหมดออกจากเอกสารเดิมได้ (ต้องเหลืออย่างน้อย 1 หน้า)');
          return;
        }

        const updatedSource =
          isInsideReader && deleteExtractedFromSource && remainingIndices.length > 0
            ? await (async () => {
                const remainingDoc = await PDFDocument.create();
                const copiedRemaining = await remainingDoc.copyPages(srcDoc, remainingIndices);
                copiedRemaining.forEach((p) => remainingDoc.addPage(p));
                return {
                  bytes: await remainingDoc.save(),
                  summary: `ลบออก ${extractedSet.size} หน้า (เหลือ ${remainingIndices.length} หน้า)`,
                };
              })()
            : undefined;

        if (mergeRangesIntoOne || groups.length === 1) {
          const outDoc = await PDFDocument.create();
          const flatIndices = groups.flat().map((p) => p - 1);
          const copied = await outDoc.copyPages(srcDoc, flatIndices);
          copied.forEach((p) => outDoc.addPage(p));
          const outBytes = await outDoc.save();
          setProgress(100);
          setResult({
            data: outBytes,
            filename: `${baseName}_split.pdf`,
            mimeType: 'application/pdf',
            summary: `ดึงออกมา ${flatIndices.length} หน้า เป็นไฟล์ PDF เดียว`,
            updatedSource,
          });
        } else {
          const zip = new JSZip();
          for (let g = 0; g < groups.length; g++) {
            const pages = groups[g];
            setProgressLabel(`กำลังสร้างไฟล์ชุดที่ ${g + 1} จาก ${groups.length}...`);
            const outDoc = await PDFDocument.create();
            const copied = await outDoc.copyPages(
              srcDoc,
              pages.map((p) => p - 1),
            );
            copied.forEach((p) => outDoc.addPage(p));
            const outBytes = await outDoc.save();
            const label =
              pages.length === 1
                ? `p${pages[0]}`
                : `p${pages[0]}-${pages[pages.length - 1]}`;
            zip.file(`${baseName}_part${g + 1}_${label}.pdf`, outBytes);
            setProgress(10 + ((g + 1) / groups.length) * 80);
          }
          setProgressLabel('กำลังบีบอัดไฟล์เป็น .ZIP...');
          const zipBlob = await zip.generateAsync({ type: 'blob' });
          setProgress(100);
          setResult({
            data: zipBlob,
            filename: `${baseName}_split_parts.zip`,
            mimeType: 'application/zip',
            summary: `แยกตามช่วงเป็น ${groups.length} ไฟล์ PDF ใน .ZIP`,
            updatedSource,
          });
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถแยกไฟล์ PDF ได้');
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
              void closePdfJsDocument(pdfJsRef.current);
              pdfJsRef.current = null;
              setFile(null);
              setBytes(null);
              setThumbs([]);
              setZoomPage(null);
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
          title="วางไฟล์ PDF ที่ต้องการแยกหน้า"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Page preview */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="w-5 h-5 text-orange-600 shrink-0" />
                <span className="font-semibold text-slate-900 truncate">{file.name}</span>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                {numPages} หน้า · {formatFileSize(file.size)}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {thumbs.map((src, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setZoomPage(idx + 1)}
                  className="group relative text-left border border-slate-200 hover:border-orange-400 rounded-lg overflow-hidden bg-slate-50 cursor-pointer transition-colors"
                >
                  <div className="relative aspect-[3/4] bg-white">
                    <img
                      src={src}
                      alt={`หน้า ${idx + 1}`}
                      className="w-full h-full object-contain bg-white"
                    />
                    <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute inset-0 bg-slate-900/20 flex items-center justify-center">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white text-slate-900 text-xs font-semibold shadow-sm">
                        <ZoomIn className="w-3.5 h-3.5" />
                        เปิดอ่าน
                      </span>
                    </span>
                  </div>
                  <div className="py-1 text-center text-xs font-mono text-slate-600 border-t border-slate-100 tabular-nums">
                    หน้า {idx + 1}
                  </div>
                </button>
              ))}
            </div>
            {numPages > thumbs.length && (
              <p className="mt-3 text-xs text-slate-500 text-center">
                แสดงตัวอย่าง {thumbs.length} หน้าแรกจากทั้งหมด {numPages} หน้า (คลิกที่ภาพเพื่อขยายอ่าน)
              </p>
            )}
          </div>

          {/* Right: Settings */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">ตั้งค่าการแยกไฟล์</h2>

            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('ranges')}
                className={`py-2 px-3 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'ranges'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                แยกตามช่วงหน้า
              </button>
              <button
                type="button"
                onClick={() => setMode('all')}
                className={`py-2 px-3 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                แยกออกทุกหน้า
              </button>
            </div>

            {mode === 'ranges' ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    ระบุช่วงหน้าที่ต้องการแยก (เช่น 1-3, 4-6, 8)
                  </label>
                  <input
                    type="text"
                    value={rangeText}
                    onChange={(e) => setRangeText(e.target.value)}
                    placeholder="1-3, 4-6"
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                  <p className="mt-1.5 text-xs text-slate-500">
                    คั่นแต่ละช่วงด้วยเครื่องหมายจุลภาค (,) โดยแต่ละช่วงจะถูกแยกเป็น 1 ไฟล์ PDF
                  </p>
                </div>

                <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mergeRangesIntoOne}
                    onChange={(e) => setMergeRangesIntoOne(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  <span>รวมช่วงหน้าที่เลือกทั้งหมดเป็นไฟล์ PDF เดียวกัน (ไม่แยกเป็นหลายไฟล์)</span>
                </label>

                {isInsideReader && (
                  <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deleteExtractedFromSource}
                      onChange={(e) => setDeleteExtractedFromSource(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                    <span>ลบหน้าที่แยกออกจากเอกสารเดิม</span>
                  </label>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-600">
                ระบบจะแยกหน้าเอกสารทั้ง <span className="font-semibold text-slate-900 font-mono">{numPages}</span> หน้า ออกเป็นไฟล์ PDF เดี่ยวจำนวน {numPages} ไฟล์ และบีบอัดเป็นไฟล์ <span className="font-mono font-medium">.ZIP</span> ให้ดาวน์โหลดในครั้งเดียว
              </div>
            )}

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleSplit}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Scissors className="w-4 h-4" />
              <span>แยกไฟล์ PDF</span>
            </button>
          </div>
        </div>
      )}

      {/* Full-size Page Reader Modal */}
      {zoomPage != null && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/70 flex flex-col items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={zoomPage <= 1}
                  onClick={() => setZoomPage((p) => (p && p > 1 ? p - 1 : p))}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-mono font-semibold text-slate-800 tabular-nums">
                  หน้า {zoomPage} / {numPages}
                </span>
                <button
                  type="button"
                  disabled={zoomPage >= numPages}
                  onClick={() => setZoomPage((p) => (p && p < numPages ? p + 1 : p))}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setZoomPage(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-slate-200 p-5 flex justify-center">
              <canvas ref={zoomCanvasRef} className="bg-white shadow-md block max-w-none" />
            </div>
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
