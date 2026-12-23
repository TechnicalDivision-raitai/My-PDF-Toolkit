import { useEffect, useRef, useState } from 'react';
import Sortable from 'sortablejs';
import { PDFDocument } from 'pdf-lib';
import { ArrowDown, ArrowUp, FileText, GripVertical, Plus, Trash2 } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  formatFileSize,
  loadPdfJsDocument,
  loadPdfLibDocument,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { useInitialFile } from '../../../hooks/useInitialFile';

interface MergeFileItem {
  id: string;
  file: File;
  bytes: Uint8Array;
  pageCount: number;
  thumbnail: string;
}

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function MergeTool({ tool, onBack, initialFile }: Props) {
  const [items, setItems] = useState<MergeFileItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!listRef.current || items.length === 0) return;
    const sortable = Sortable.create(listRef.current, {
      animation: 150,
      handle: '.drag-handle',
      ghostClass: 'opacity-40',
      onEnd: (evt) => {
        const { oldIndex, newIndex, item, from } = evt;
        if (oldIndex == null || newIndex == null || oldIndex === newIndex) return;
        const targetIdx = oldIndex > newIndex ? oldIndex + 1 : oldIndex;
        from.insertBefore(item, from.children[targetIdx] || null);
        setItems((prev) => {
          const next = [...prev];
          const [moved] = next.splice(oldIndex, 1);
          next.splice(newIndex, 0, moved);
          return next;
        });
        setResult(null);
      },
    });
    return () => sortable.destroy();
  }, [items.length]);

  const handleAddFiles = async (files: File[]) => {
    setError(null);
    setResult(null);
    const pdfFiles = files.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (pdfFiles.length === 0) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      return;
    }

    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังอ่านไฟล์ PDF...');

    try {
      const loaded: MergeFileItem[] = [];
      for (let i = 0; i < pdfFiles.length; i++) {
        const file = pdfFiles[i];
        const bytes = await readFileAsBytes(file);
        const pdfJsDoc = await loadPdfJsDocument(bytes);
        const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, 1, 0.35);
        loaded.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file,
          bytes,
          pageCount: pdfJsDoc.numPages,
          thumbnail: dataUrl,
        });
        await closePdfJsDocument(pdfJsDoc);
        setProgress(10 + ((i + 1) / pdfFiles.length) * 90);
      }
      setItems((prev) => [...prev, ...loaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleAddFiles);

  const moveItem = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
    setResult(null);
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((x) => x.id !== id));
    setResult(null);
  };

  const handleMerge = async () => {
    if (items.length < 2) {
      setError('กรุณาอัปโหลดไฟล์ PDF อย่างน้อย 2 ไฟล์เพื่อรวมเข้าด้วยกัน');
      return;
    }
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(5);
    setProgressLabel('กำลังรวมไฟล์ PDF...');

    try {
      const mergedPdf = await PDFDocument.create();
      let totalPages = 0;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setProgressLabel(`กำลังรวมไฟล์ ${i + 1} จาก ${items.length}: ${item.file.name}`);
        const srcDoc = await loadPdfLibDocument(item.bytes);
        const indices = srcDoc.getPageIndices();
        const copiedPages = await mergedPdf.copyPages(srcDoc, indices);
        copiedPages.forEach((p) => mergedPdf.addPage(p));
        totalPages += indices.length;
        setProgress(10 + ((i + 1) / items.length) * 80);
      }

      setProgressLabel('กำลังสร้างไฟล์ PDF ผลลัพธ์...');
      const outBytes = await mergedPdf.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: 'merged-document.pdf',
        mimeType: 'application/pdf',
        summary: `รวมทั้งหมด ${items.length} ไฟล์ (${totalPages} หน้า)`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างการรวมไฟล์');
    } finally {
      setIsProcessing(false);
    }
  };

  const totalPages = items.reduce((acc, item) => acc + item.pageCount, 0);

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
        items.length > 0
          ? () => {
              setItems([]);
              setResult(null);
              setError(null);
            }
          : undefined
      }
    >
      {items.length === 0 ? (
        <FileDropzone
          accept=".pdf,application/pdf"
          multiple
          category={tool.category}
          title="ลากไฟล์ PDF หลายไฟล์มาวางที่นี่ เพื่อรวมเป็นไฟล์เดียว"
          subtitle="เลือกได้หลายไฟล์พร้อมกัน หรือเพิ่มทีละไฟล์แล้วลากสลับลำดับได้"
          onFilesSelected={handleAddFiles}
        />
      ) : (
        <div className="space-y-6">
          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-sm text-slate-600">
              เลือกแล้ว{' '}
              <span className="font-semibold text-slate-900 font-mono tabular-nums">
                {items.length}
              </span>{' '}
              ไฟล์ · รวม{' '}
              <span className="font-semibold text-slate-900 font-mono tabular-nums">
                {totalPages}
              </span>{' '}
              หน้า (ลากไอคอนจุดจับเพื่อเรียงลำดับใหม่)
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                <Plus className="w-4 h-4" />
                <span>เพิ่มไฟล์ PDF</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleAddFiles(Array.from(e.target.files));
                    e.target.value = '';
                  }}
                />
              </label>

              <button
                type="button"
                disabled={items.length < 2 || isProcessing}
                onClick={handleMerge}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-xs transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>รวมไฟล์ PDF ({items.length} ไฟล์)</span>
              </button>
            </div>
          </div>

          {/* Sortable List */}
          <div ref={listRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center gap-3.5 hover:border-orange-300 transition-colors"
              >
                <button
                  type="button"
                  title="ลากเพื่อสลับลำดับ"
                  className="drag-handle p-1.5 text-slate-400 hover:text-slate-700 cursor-grab active:cursor-grabbing shrink-0"
                >
                  <GripVertical className="w-5 h-5" />
                </button>

                <div className="w-14 h-20 rounded-lg border border-slate-200 overflow-hidden bg-slate-100 shrink-0 flex items-center justify-center">
                  {item.thumbnail ? (
                    <img
                      src={item.thumbnail}
                      alt={item.file.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <FileText className="w-6 h-6 text-slate-400" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-mono text-orange-700 font-semibold tabular-nums">
                    ลำดับที่ {idx + 1}
                  </div>
                  <p className="text-sm font-semibold text-slate-900 truncate mt-0.5">
                    {item.file.name}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    {item.pageCount} หน้า · {formatFileSize(item.file.size)}
                  </p>
                </div>

                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveItem(idx, -1)}
                    title="เลื่อนขึ้น"
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => moveItem(idx, 1)}
                    title="เลื่อนลง"
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    title="ลบไฟล์นี้"
                    className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
