import { useEffect, useRef, useState } from 'react';
import Sortable from 'sortablejs';
import { PageSizes, PDFDocument } from 'pdf-lib';
import { GripVertical, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import { formatFileSize, imageFileToPngOrJpgBytes } from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';

interface ImageItem {
  id: string;
  file: File;
  previewUrl: string;
}

type PageSizeOption = 'a4-auto' | 'a4-portrait' | 'a4-landscape' | 'fit';
type MarginOption = 0 | 10 | 20;

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
}

export function JpgToPdfTool({ tool, onBack }: Props) {
  const [images, setImages] = useState<ImageItem[]>([]);
  const [pageSize, setPageSize] = useState<PageSizeOption>('a4-auto');
  const [marginMm, setMarginMm] = useState<MarginOption>(10);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!gridRef.current || images.length === 0) return;
    const sortable = Sortable.create(gridRef.current, {
      animation: 150,
      ghostClass: 'opacity-40',
      onEnd: (evt) => {
        const { oldIndex, newIndex, item, from } = evt;
        if (oldIndex == null || newIndex == null || oldIndex === newIndex) return;
        const targetIdx = oldIndex > newIndex ? oldIndex + 1 : oldIndex;
        from.insertBefore(item, from.children[targetIdx] || null);
        setImages((prev) => {
          const next = [...prev];
          const [moved] = next.splice(oldIndex, 1);
          next.splice(newIndex, 0, moved);
          return next;
        });
        setResult(null);
      },
    });
    return () => sortable.destroy();
  }, [images.length]);

  const handleFiles = (files: File[]) => {
    setError(null);
    setResult(null);
    const valid = files.filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) {
      setError('กรุณาเลือกไฟล์รูปภาพ (JPG, PNG หรือ WebP)');
      return;
    }
    const added: ImageItem[] = valid.map((file) => ({
      id: `img-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setImages((prev) => [...prev, ...added]);
  };

  const removeImage = (id: string) => {
    setImages((prev) => prev.filter((it) => it.id !== id));
    setResult(null);
  };

  const handleConvert = async () => {
    if (images.length === 0) {
      setError('กรุณาอัปโหลดรูปภาพอย่างน้อย 1 รูป');
      return;
    }
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(5);
    setProgressLabel('กำลังแปลงรูปภาพเป็นไฟล์ PDF...');

    try {
      const pdfDoc = await PDFDocument.create();
      const marginPt = marginMm * 2.83464567;

      for (let i = 0; i < images.length; i++) {
        const item = images[i];
        setProgressLabel(`กำลังเพิ่มรูปที่ ${i + 1} จาก ${images.length}...`);
        const imgData = await imageFileToPngOrJpgBytes(item.file);
        const embedded =
          imgData.type === 'jpg'
            ? await pdfDoc.embedJpg(imgData.bytes)
            : await pdfDoc.embedPng(imgData.bytes);

        if (pageSize === 'fit') {
          const w = embedded.width + marginPt * 2;
          const h = embedded.height + marginPt * 2;
          const page = pdfDoc.addPage([w, h]);
          page.drawImage(embedded, {
            x: marginPt,
            y: marginPt,
            width: embedded.width,
            height: embedded.height,
          });
        } else {
          const [a4W, a4H] = PageSizes.A4;
          const isLandscape =
            pageSize === 'a4-landscape' ||
            (pageSize === 'a4-auto' && embedded.width > embedded.height);
          const [pW, pH] = isLandscape ? [a4H, a4W] : [a4W, a4H];
          const page = pdfDoc.addPage([pW, pH]);

          const availW = Math.max(10, pW - marginPt * 2);
          const availH = Math.max(10, pH - marginPt * 2);
          const scale = Math.min(availW / embedded.width, availH / embedded.height);
          const drawW = embedded.width * scale;
          const drawH = embedded.height * scale;

          page.drawImage(embedded, {
            x: (pW - drawW) / 2,
            y: (pH - drawH) / 2,
            width: drawW,
            height: drawH,
          });
        }
        setProgress(10 + ((i + 1) / images.length) * 85);
      }

      const outBytes = await pdfDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: 'images-to-pdf.pdf',
        mimeType: 'application/pdf',
        summary: `แปลงรูปภาพทั้งหมด ${images.length} รูป เป็น PDF`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถแปลงรูปภาพเป็น PDF ได้');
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
        images.length > 0
          ? () => {
              setImages([]);
              setResult(null);
              setError(null);
            }
          : undefined
      }
    >
      {images.length === 0 ? (
        <FileDropzone
          accept="image/*"
          multiple
          category={tool.category}
          title="ลากรูปภาพ (JPG, PNG, WebP) มาวางที่นี่"
          subtitle="เลือกได้หลายรูปพร้อมกัน ลากจัดลำดับและปรับขนาดกระดาษได้"
          onFilesSelected={handleFiles}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Image Grid */}
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-sm text-slate-600">
                จำนวน <span className="font-mono font-semibold text-slate-900">{images.length}</span> รูป (ลากการ์ดเพื่อสลับลำดับหน้า)
              </span>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer">
                <Plus className="w-4 h-4" />
                <span>เพิ่มรูปภาพ</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleFiles(Array.from(e.target.files));
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            <div ref={gridRef} className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {images.map((item, idx) => (
                <div
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden cursor-grab active:cursor-grabbing hover:border-amber-400"
                >
                  <div className="flex items-center justify-between px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 text-xs">
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-700">
                      <GripVertical className="w-3.5 h-3.5 text-slate-400" />#{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeImage(item.id)}
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="aspect-[3/4] bg-slate-100 p-2 flex items-center justify-center">
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="max-w-full max-h-full object-contain bg-white"
                    />
                  </div>
                  <div className="px-2.5 py-1.5 border-t border-slate-100 text-xs text-slate-500 truncate">
                    {item.file.name} · {formatFileSize(item.file.size)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Settings */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">ตั้งค่าหน้ากระดาษ</h2>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                ขนาดกระดาษ (Page Size)
              </label>
              <div className="space-y-2">
                {(
                  [
                    ['a4-auto', 'A4 อัตโนมัติ (ปรับตั้ง/นอนตามภาพ)'],
                    ['a4-portrait', 'A4 แนวตั้งทั้งหมด'],
                    ['a4-landscape', 'A4 แนวนอนทั้งหมด'],
                    ['fit', 'พอดีขนาดภาพต้นฉบับ (Fit to Image)'],
                  ] as const
                ).map(([val, label]) => (
                  <label
                    key={val}
                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-sm cursor-pointer ${
                      pageSize === val
                        ? 'border-amber-500 bg-amber-50/50 text-slate-900 font-medium'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="pageSize"
                      checked={pageSize === val}
                      onChange={() => setPageSize(val)}
                      className="text-amber-600 focus:ring-amber-500"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                ระยะขอบกระดาษ (Margin)
              </label>
              <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-lg text-xs font-medium">
                {(
                  [
                    [0, 'ไม่มีขอบ'],
                    [10, 'ขอบเล็ก'],
                    [20, 'ขอบปกติ'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setMarginMm(val)}
                    className={`py-2 px-2 rounded-md cursor-pointer ${
                      marginMm === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={isProcessing}
              onClick={handleConvert}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
              <span>แปลงเป็น PDF ({images.length} หน้า)</span>
            </button>
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
