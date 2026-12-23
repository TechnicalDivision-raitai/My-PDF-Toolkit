import { useEffect, useRef, useState } from 'react';
import Sortable from 'sortablejs';
import { degrees, PageSizes, PDFDocument } from 'pdf-lib';
import {
  FilePlus2,
  GripVertical,
  ImagePlus,
  LayoutGrid,
  PlusSquare,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  imageFileToPngOrJpgBytes,
  loadPdfJsDocument,
  loadPdfLibDocument,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  stripExtension,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';

type PageItem =
  | {
      id: string;
      kind: 'pdf';
      sourceId: string;
      pageIndex: number; // 0-based
      thumb: string;
      rotation: number;
      label: string;
    }
  | {
      id: string;
      kind: 'blank';
      rotation: number;
      label: string;
    }
  | {
      id: string;
      kind: 'image';
      file: File;
      thumb: string;
      rotation: number;
      label: string;
    };

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
}

export function OrganizePagesTool({ tool, onBack }: Props) {
  const [baseName, setBaseName] = useState('organized');
  const [sources, setSources] = useState<Record<string, Uint8Array>>({});
  const [items, setItems] = useState<PageItem[]>([]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!gridRef.current || items.length === 0) return;
    const sortable = Sortable.create(gridRef.current, {
      animation: 150,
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

  const loadPdfPages = async (file: File, isInitial: boolean) => {
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel(`กำลังอ่านหน้าทั้งหมดจาก ${file.name}...`);

    try {
      const bytes = await readFileAsBytes(file);
      const sourceId = `src-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const pdfJsDoc = await loadPdfJsDocument(bytes);
      const loaded: PageItem[] = [];

      for (let p = 1; p <= pdfJsDoc.numPages; p++) {
        const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, p, 0.32);
        loaded.push({
          id: `${sourceId}-p${p}`,
          kind: 'pdf',
          sourceId,
          pageIndex: p - 1,
          thumb: dataUrl,
          rotation: 0,
          label: `หน้า ${p}`,
        });
        setProgress(10 + (p / pdfJsDoc.numPages) * 85);
      }
      await closePdfJsDocument(pdfJsDoc);

      if (isInitial) {
        setBaseName(stripExtension(file.name));
      }
      setSources((prev) => ({ ...prev, [sourceId]: bytes }));
      setItems((prev) => [...prev, ...loaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleInsertImages = async (files: File[]) => {
    setError(null);
    setResult(null);
    const added: PageItem[] = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const thumb = URL.createObjectURL(file);
      added.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        kind: 'image',
        file,
        thumb,
        rotation: 0,
        label: file.name,
      });
    }
    if (added.length > 0) {
      setItems((prev) => [...prev, ...added]);
    }
  };

  const addBlankPage = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `blank-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        kind: 'blank',
        rotation: 0,
        label: 'หน้าว่าง (A4)',
      },
    ]);
    setResult(null);
  };

  const rotateItem = (id: string) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, rotation: (it.rotation + 90) % 360 } : it)),
    );
    setResult(null);
  };

  const deleteItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    setResult(null);
  };

  const handleSave = async () => {
    if (items.length === 0) {
      setError('ไม่มีหน้าเอกสารเหลืออยู่ กรุณาเพิ่มหน้าอย่างน้อย 1 หน้า');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(5);
    setProgressLabel('กำลังประกอบไฟล์ PDF ตามลำดับใหม่...');

    try {
      const outDoc = await PDFDocument.create();
      const loadedSrcDocs: Record<string, PDFDocument> = {};

      for (const [srcId, srcBytes] of Object.entries(sources)) {
        loadedSrcDocs[srcId] = await loadPdfLibDocument(srcBytes);
      }

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setProgress(10 + ((i + 1) / items.length) * 80);

        if (item.kind === 'blank') {
          const page = outDoc.addPage(PageSizes.A4);
          if (item.rotation) page.setRotation(degrees(item.rotation));
        } else if (item.kind === 'pdf') {
          const srcDoc = loadedSrcDocs[item.sourceId];
          const [copied] = await outDoc.copyPages(srcDoc, [item.pageIndex]);
          if (item.rotation) {
            const current = copied.getRotation().angle;
            copied.setRotation(degrees((current + item.rotation) % 360));
          }
          outDoc.addPage(copied);
        } else if (item.kind === 'image') {
          const imgInfo = await imageFileToPngOrJpgBytes(item.file);
          const embedded =
            imgInfo.type === 'jpg'
              ? await outDoc.embedJpg(imgInfo.bytes)
              : await outDoc.embedPng(imgInfo.bytes);

          const [a4W, a4H] = PageSizes.A4;
          const margin = 24;
          const maxW = a4W - margin * 2;
          const maxH = a4H - margin * 2;
          const ratio = Math.min(maxW / embedded.width, maxH / embedded.height);
          const drawW = embedded.width * ratio;
          const drawH = embedded.height * ratio;

          const page = outDoc.addPage(PageSizes.A4);
          page.drawImage(embedded, {
            x: (a4W - drawW) / 2,
            y: (a4H - drawH) / 2,
            width: drawW,
            height: drawH,
          });
          if (item.rotation) page.setRotation(degrees(item.rotation));
        }
      }

      setProgressLabel('กำลังบันทึกไฟล์ PDF...');
      const outBytes = await outDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: `${baseName}_organized.pdf`,
        mimeType: 'application/pdf',
        summary: `จัดเรียงใหม่ทั้งหมด ${items.length} หน้า`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างไฟล์ PDF ได้');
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
        items.length > 0
          ? () => {
              setItems([]);
              setSources({});
              setResult(null);
              setError(null);
            }
          : undefined
      }
    >
      {items.length === 0 ? (
        <FileDropzone
          accept=".pdf,application/pdf"
          category={tool.category}
          title="วางไฟล์ PDF เพื่อเริ่มจัดระเบียบหน้า"
          subtitle="ลากสลับตำแหน่งหน้า เพิ่มหน้าว่าง หรือแทรกหน้าจากไฟล์ PDF และรูปภาพอื่นได้"
          onFilesSelected={(files) => {
            const pdf = files[0];
            if (pdf && (pdf.type === 'application/pdf' || pdf.name.toLowerCase().endsWith('.pdf'))) {
              loadPdfPages(pdf, true);
            } else {
              setError('กรุณาเลือกไฟล์นามสกุล .pdf');
            }
          }}
        />
      ) : (
        <div className="space-y-5">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={addBlankPage}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <PlusSquare className="w-4 h-4 text-orange-600" />
                <span>เพิ่มหน้าว่าง</span>
              </button>

              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer">
                <FilePlus2 className="w-4 h-4 text-orange-600" />
                <span>แทรกไฟล์ PDF</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) loadPdfPages(f, false);
                    e.target.value = '';
                  }}
                />
              </label>

              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer">
                <ImagePlus className="w-4 h-4 text-orange-600" />
                <span>แทรกรูปภาพ</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleInsertImages(Array.from(e.target.files));
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-sm text-slate-500 font-mono tabular-nums">
                รวม {items.length} หน้า
              </span>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleSave}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
              >
                <LayoutGrid className="w-4 h-4" />
                <span>บันทึกไฟล์ PDF</span>
              </button>
            </div>
          </div>

          {/* Sortable Grid */}
          <div
            ref={gridRef}
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4"
          >
            {items.map((item, idx) => (
              <div
                key={item.id}
                className="group bg-white border border-slate-200 rounded-xl overflow-hidden hover:border-orange-400 transition-colors cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center justify-between px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-700 tabular-nums">
                    <GripVertical className="w-3.5 h-3.5 text-slate-400" />
                    #{idx + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        rotateItem(item.id);
                      }}
                      title="หมุน 90°"
                      className="p-1 text-slate-500 hover:text-orange-600 rounded cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteItem(item.id);
                      }}
                      title="ลบหน้านี้"
                      className="p-1 text-slate-500 hover:text-red-600 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="aspect-[3/4] bg-slate-100 flex items-center justify-center p-2 overflow-hidden">
                  {item.kind === 'blank' ? (
                    <div
                      className="w-full h-full bg-white border border-dashed border-slate-300 rounded flex items-center justify-center text-xs text-slate-400 transition-transform"
                      style={{ transform: `rotate(${item.rotation}deg)` }}
                    >
                      หน้าว่าง A4
                    </div>
                  ) : (
                    <img
                      src={item.thumb}
                      alt={item.label}
                      className="max-w-full max-h-full object-contain bg-white shadow-2xs transition-transform"
                      style={{ transform: `rotate(${item.rotation}deg)` }}
                    />
                  )}
                </div>

                <div className="px-2.5 py-1.5 text-center text-xs text-slate-600 truncate border-t border-slate-100">
                  {item.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
