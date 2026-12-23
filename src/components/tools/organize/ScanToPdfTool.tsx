import { useEffect, useRef, useState } from 'react';
import Sortable from 'sortablejs';
import { PageSizes, PDFDocument } from 'pdf-lib';
import { Camera, FileCheck2, GripVertical, ImagePlus, RotateCw, Trash2, VideoOff } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import { dataUrlToUint8Array, loadHtmlImage } from '../../../utils/pdfCore';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';

type ScanFilter = 'original' | 'enhance' | 'bw';

interface ScannedPage {
  id: string;
  rawDataUrl: string;
  processedDataUrl: string;
  filter: ScanFilter;
  rotation: number;
}

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
}

async function applyScanFilter(dataUrl: string, filter: ScanFilter): Promise<string> {
  if (filter === 'original') return dataUrl;
  const img = await loadHtmlImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  if (filter === 'enhance') {
    const contrast = 1.35;
    const intercept = 128 * (1 - contrast);
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.min(255, Math.max(0, d[i] * contrast + intercept + 10));
      d[i + 1] = Math.min(255, Math.max(0, d[i + 1] * contrast + intercept + 10));
      d[i + 2] = Math.min(255, Math.max(0, d[i + 2] * contrast + intercept + 10));
    }
  } else if (filter === 'bw') {
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = lum > 142 ? 255 : lum < 95 ? 0 : Math.min(255, Math.max(0, (lum - 95) * 5.4));
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.9);
}

export function ScanToPdfTool({ tool, onBack }: Props) {
  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [cameraActive, setCameraActive] = useState(false);
  const [defaultFilter, setDefaultFilter] = useState<ScanFilter>('enhance');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (!gridRef.current || pages.length === 0) return;
    const sortable = Sortable.create(gridRef.current, {
      animation: 150,
      ghostClass: 'opacity-40',
      onEnd: (evt) => {
        const { oldIndex, newIndex, item, from } = evt;
        if (oldIndex == null || newIndex == null || oldIndex === newIndex) return;
        const targetIdx = oldIndex > newIndex ? oldIndex + 1 : oldIndex;
        from.insertBefore(item, from.children[targetIdx] || null);
        setPages((prev) => {
          const next = [...prev];
          const [moved] = next.splice(oldIndex, 1);
          next.splice(newIndex, 0, moved);
          return next;
        });
        setResult(null);
      },
    });
    return () => sortable.destroy();
  }, [pages.length]);

  const startCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง กรุณาเลือกอัปโหลดรูปภาพแทน');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      }
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch {
      setError('ไม่ได้รับอนุญาตให้เข้าถึงกล้อง หรือไม่พบกล้องในอุปกรณ์นี้');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const captureFromCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const rawDataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const processedDataUrl = await applyScanFilter(rawDataUrl, defaultFilter);
    setPages((prev) => [
      ...prev,
      {
        id: `scan-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        rawDataUrl,
        processedDataUrl,
        filter: defaultFilter,
        rotation: 0,
      },
    ]);
    setResult(null);
  };

  const handleUploadImages = async (files: File[]) => {
    setError(null);
    setResult(null);
    const imgFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imgFiles.length === 0) {
      setError('กรุณาเลือกไฟล์รูปภาพ (JPG, PNG)');
      return;
    }

    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังนำเข้ารูปภาพและปรับแต่งเอกสาร...');

    try {
      const added: ScannedPage[] = [];
      for (let i = 0; i < imgFiles.length; i++) {
        const rawDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์ภาพได้'));
          reader.readAsDataURL(imgFiles[i]);
        });
        const processedDataUrl = await applyScanFilter(rawDataUrl, defaultFilter);
        added.push({
          id: `scan-${Date.now()}-${i}-${Math.random().toString(36).slice(2)}`,
          rawDataUrl,
          processedDataUrl,
          filter: defaultFilter,
          rotation: 0,
        });
        setProgress(10 + ((i + 1) / imgFiles.length) * 90);
      }
      setPages((prev) => [...prev, ...added]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'นำเข้ารูปภาพไม่สำเร็จ');
    } finally {
      setIsProcessing(false);
    }
  };

  const changePageFilter = async (id: string, filter: ScanFilter) => {
    const target = pages.find((p) => p.id === id);
    if (!target) return;
    const processedDataUrl = await applyScanFilter(target.rawDataUrl, filter);
    setPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, filter, processedDataUrl } : p)),
    );
    setResult(null);
  };

  const rotatePage = (id: string) => {
    setPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, rotation: (p.rotation + 90) % 360 } : p)),
    );
    setResult(null);
  };

  const deletePage = (id: string) => {
    setPages((prev) => prev.filter((p) => p.id !== id));
    setResult(null);
  };

  const handleBuildPdf = async () => {
    if (pages.length === 0) {
      setError('กรุณาถ่ายภาพหรือเลือกรูปภาพอย่างน้อย 1 ภาพ');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังสร้างเอกสาร PDF จากภาพสแกน...');

    try {
      const pdfDoc = await PDFDocument.create();
      const [a4W, a4H] = PageSizes.A4;
      const margin = 16;

      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        // Bake rotation onto canvas if needed
        const img = await loadHtmlImage(p.processedDataUrl);
        const canvas = document.createElement('canvas');
        const rot = p.rotation % 360;
        const swap = rot === 90 || rot === 270;
        canvas.width = swap ? img.naturalHeight : img.naturalWidth;
        canvas.height = swap ? img.naturalWidth : img.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((rot * Math.PI) / 180);
        ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

        const bakedUrl = canvas.toDataURL('image/jpeg', 0.9);
        const jpgBytes = await dataUrlToUint8Array(bakedUrl);
        const embedded = await pdfDoc.embedJpg(jpgBytes);

        const isImgLandscape = embedded.width > embedded.height;
        const [pW, pH] = isImgLandscape ? [a4H, a4W] : [a4W, a4H];
        const page = pdfDoc.addPage([pW, pH]);

        const maxW = pW - margin * 2;
        const maxH = pH - margin * 2;
        const scale = Math.min(maxW / embedded.width, maxH / embedded.height);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;

        page.drawImage(embedded, {
          x: (pW - drawW) / 2,
          y: (pH - drawH) / 2,
          width: drawW,
          height: drawH,
        });

        setProgress(10 + ((i + 1) / pages.length) * 85);
      }

      const outBytes = await pdfDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: 'scanned-document.pdf',
        mimeType: 'application/pdf',
        summary: `สร้างเอกสาร PDF จากภาพสแกน ${pages.length} หน้า`,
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
        pages.length > 0 || cameraActive
          ? () => {
              stopCamera();
              setPages([]);
              setResult(null);
              setError(null);
            }
          : undefined
      }
    >
      <div className="space-y-6">
        {/* Controls bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-xs cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>เปิดกล้องถ่ายภาพ</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                <VideoOff className="w-4 h-4" />
                <span>ปิดกล้อง</span>
              </button>
            )}

            <label className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer">
              <ImagePlus className="w-4 h-4 text-orange-600" />
              <span>เลือกรูปภาพจากเครื่อง</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) handleUploadImages(Array.from(e.target.files));
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-slate-500">โหมดปรับภาพเริ่มต้น:</span>
              <select
                value={defaultFilter}
                onChange={(e) => setDefaultFilter(e.target.value as ScanFilter)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-slate-800 text-xs font-medium"
              >
                <option value="original">สีต้นฉบับ</option>
                <option value="enhance">เอกสารคมชัด</option>
                <option value="bw">ขาว-ดำ (สแกน)</option>
              </select>
            </div>

            {pages.length > 0 && (
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleBuildPdf}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs cursor-pointer"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>สร้างไฟล์ PDF ({pages.length} หน้า)</span>
              </button>
            )}
          </div>
        </div>

        {/* Camera viewfinder */}
        {cameraActive && (
          <div className="bg-slate-900 rounded-xl p-4 flex flex-col items-center gap-4">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full max-w-2xl max-h-[420px] rounded-lg bg-black object-contain"
            />
            <button
              type="button"
              onClick={captureFromCamera}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-full shadow-sm cursor-pointer"
            >
              <Camera className="w-5 h-5" />
              <span>ถ่ายภาพหน้าเอกสารนี้</span>
            </button>
          </div>
        )}

        {/* Scanned pages grid */}
        {pages.length === 0 && !cameraActive ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-xl py-16 px-6 text-center">
            <Camera className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="text-base font-semibold text-slate-800">ยังไม่มีภาพเอกสารที่สแกน</p>
            <p className="text-sm text-slate-500 mt-1">
              กด "เปิดกล้องถ่ายภาพ" หรือ "เลือกรูปภาพจากเครื่อง" ด้านบนเพื่อเริ่มต้น
            </p>
          </div>
        ) : (
          pages.length > 0 && (
            <div
              ref={gridRef}
              className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4"
            >
              {pages.map((p, idx) => (
                <div
                  key={p.id}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="flex items-center justify-between px-3 py-2 bg-slate-50 border-b border-slate-100">
                    <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-slate-700 cursor-grab">
                      <GripVertical className="w-3.5 h-3.5 text-slate-400" />
                      หน้า {idx + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => rotatePage(p.id)}
                        title="หมุน 90°"
                        className="p-1 text-slate-500 hover:text-orange-600 cursor-pointer"
                      >
                        <RotateCw className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePage(p.id)}
                        title="ลบภาพนี้"
                        className="p-1 text-slate-500 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="aspect-[3/4] bg-slate-100 flex items-center justify-center p-2 overflow-hidden">
                    <img
                      src={p.processedDataUrl}
                      alt={`สแกนหน้า ${idx + 1}`}
                      className="max-w-full max-h-full object-contain bg-white transition-transform"
                      style={{ transform: `rotate(${p.rotation}deg)` }}
                    />
                  </div>

                  <div className="p-2 border-t border-slate-100 grid grid-cols-3 gap-1 bg-slate-50">
                    {(
                      [
                        ['original', 'ต้นฉบับ'],
                        ['enhance', 'คมชัด'],
                        ['bw', 'ขาว-ดำ'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => changePageFilter(p.id, key)}
                        className={`py-1 text-xs font-medium rounded cursor-pointer ${
                          p.filter === key
                            ? 'bg-orange-600 text-white'
                            : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </ToolWorkspaceLayout>
  );
}
