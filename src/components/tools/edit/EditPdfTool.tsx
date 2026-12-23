import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  ImagePlus,
  PenTool,
  Save,
  Signature,
  Trash2,
  Type,
} from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  dataUrlToUint8Array,
  loadPdfJsDocument,
  loadPdfLibDocument,
  PdfJsDoc,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  renderTextToPng,
  stripExtension,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';

type OverlayItem =
  | {
      id: string;
      kind: 'text';
      pageNumber: number;
      xPct: number; // 0..1 from left
      yPct: number; // 0..1 from top
      text: string;
      fontSize: number;
      color: string;
      bold: boolean;
    }
  | {
      id: string;
      kind: 'image';
      pageNumber: number;
      xPct: number;
      yPct: number;
      wPct: number; // width fraction of page width
      aspect: number; // h / w
      dataUrl: string;
      label: string;
    };

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
}

export function EditPdfTool({ tool, onBack }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pagePreviewUrl, setPagePreviewUrl] = useState<string | null>(null);
  const pdfJsRef = useRef<PdfJsDoc | null>(null);

  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Text creator state
  const [newText, setNewText] = useState('ข้อความตัวอย่าง');
  const [newFontSize, setNewFontSize] = useState(18);
  const [newColor, setNewColor] = useState('#0f172a');
  const [newBold, setNewBold] = useState(false);

  // Signature pad modal state
  const [showSigPad, setShowSigPad] = useState(false);
  const [sigColor, setSigColor] = useState('#0f172a');
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingSigRef = useRef(false);

  // Dragging state on stage
  const stageRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
  } | null>(null);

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

  const loadPagePreview = async (doc: PdfJsDoc, pageNum: number) => {
    const { dataUrl } = await renderPdfJsPageToDataUrl(doc, pageNum, 1.3);
    setPagePreviewUrl(dataUrl);
  };

  const handleFile = async (files: File[]) => {
    const f = files[0];
    if (!f || (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf')) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(20);
    setProgressLabel('กำลังเปิดไฟล์ PDF สำหรับแก้ไข...');

    try {
      await closePdfJsDocument(pdfJsRef.current);
      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      pdfJsRef.current = pdfJsDoc;
      setNumPages(pdfJsDoc.numPages);
      setCurrentPage(1);
      await loadPagePreview(pdfJsDoc, 1);

      setFile(f);
      setBytes(data);
      setOverlays([]);
      setSelectedId(null);
      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const changePage = async (nextPage: number) => {
    if (!pdfJsRef.current || nextPage < 1 || nextPage > numPages) return;
    setCurrentPage(nextPage);
    setSelectedId(null);
    await loadPagePreview(pdfJsRef.current, nextPage);
  };

  const addTextOverlay = () => {
    if (!newText.trim()) return;
    const id = `txt-${Date.now()}`;
    setOverlays((prev) => [
      ...prev,
      {
        id,
        kind: 'text',
        pageNumber: currentPage,
        xPct: 0.15,
        yPct: 0.15,
        text: newText,
        fontSize: newFontSize,
        color: newColor,
        bold: newBold,
      },
    ]);
    setSelectedId(id);
    setResult(null);
  };

  const handleAddImageFile = (files: FileList | null) => {
    if (!files || !files[0]) return;
    const imgFile = files[0];
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        const id = `img-${Date.now()}`;
        setOverlays((prev) => [
          ...prev,
          {
            id,
            kind: 'image',
            pageNumber: currentPage,
            xPct: 0.2,
            yPct: 0.2,
            wPct: 0.25,
            aspect: img.naturalHeight / img.naturalWidth,
            dataUrl,
            label: imgFile.name,
          },
        ]);
        setSelectedId(id);
        setResult(null);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(imgFile);
  };

  // Signature drawing handlers
  const getSigPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const onSigPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d')!;
    const { x, y } = getSigPoint(e);
    ctx.strokeStyle = sigColor;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingSigRef.current = true;
  };

  const onSigPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingSigRef.current || !sigCanvasRef.current) return;
    const ctx = sigCanvasRef.current.getContext('2d')!;
    const { x, y } = getSigPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const onSigPointerUp = () => {
    isDrawingSigRef.current = false;
  };

  const clearSignatureCanvas = () => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const confirmSignature = () => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const id = `sig-${Date.now()}`;
    setOverlays((prev) => [
      ...prev,
      {
        id,
        kind: 'image',
        pageNumber: currentPage,
        xPct: 0.3,
        yPct: 0.65,
        wPct: 0.28,
        aspect: canvas.height / canvas.width,
        dataUrl,
        label: 'ลายเซ็น',
      },
    ]);
    setSelectedId(id);
    setShowSigPad(false);
    setResult(null);
  };

  // Drag overlay items on stage
  const startDrag = (e: React.PointerEvent, item: OverlayItem) => {
    e.stopPropagation();
    setSelectedId(item.id);
    dragStateRef.current = {
      id: item.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: item.xPct,
      origYPct: item.yPct,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    const dxPct = (e.clientX - drag.startX) / rect.width;
    const dyPct = (e.clientY - drag.startY) / rect.height;

    setOverlays((prev) =>
      prev.map((it) =>
        it.id === drag.id
          ? {
              ...it,
              xPct: Math.min(0.92, Math.max(0, drag.origXPct + dxPct)),
              yPct: Math.min(0.92, Math.max(0, drag.origYPct + dyPct)),
            }
          : it,
      ),
    );
    setResult(null);
  };

  const endDrag = () => {
    dragStateRef.current = null;
  };

  const handleSavePdf = async () => {
    if (!bytes || !file) return;
    if (overlays.length === 0) {
      setError('กรุณาเพิ่มข้อความ รูปภาพ หรือลายเซ็นอย่างน้อย 1 รายการก่อนบันทึก');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังบันทึกข้อความและลายเซ็นลงในไฟล์ PDF...');

    try {
      const pdfDoc = await loadPdfLibDocument(bytes);
      const pdfPages = pdfDoc.getPages();

      for (let i = 0; i < overlays.length; i++) {
        const item = overlays[i];
        const page = pdfPages[item.pageNumber - 1];
        if (!page) continue;
        const { width, height } = page.getSize();

        if (item.kind === 'text') {
          const { pngBytes, ptWidth, ptHeight } = await renderTextToPng({
            text: item.text,
            fontSize: item.fontSize,
            color: item.color,
            bold: item.bold,
          });
          const embedded = await pdfDoc.embedPng(pngBytes);
          const x = item.xPct * width;
          const y = height - item.yPct * height - ptHeight;
          page.drawImage(embedded, { x, y, width: ptWidth, height: ptHeight });
        } else {
          const imgBytes = await dataUrlToUint8Array(item.dataUrl);
          const isPng = item.dataUrl.startsWith('data:image/png');
          const embedded = isPng
            ? await pdfDoc.embedPng(imgBytes)
            : await pdfDoc.embedJpg(imgBytes);
          const drawW = item.wPct * width;
          const drawH = drawW * (embedded.height / embedded.width);
          const x = item.xPct * width;
          const y = height - item.yPct * height - drawH;
          page.drawImage(embedded, { x, y, width: drawW, height: drawH });
        }
        setProgress(10 + ((i + 1) / overlays.length) * 80);
      }

      const outBytes = await pdfDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_edited.pdf`,
        mimeType: 'application/pdf',
        summary: `บันทึกการแก้ไขทั้งหมด ${overlays.length} รายการ`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const pageOverlays = overlays.filter((o) => o.pageNumber === currentPage);
  const selectedItem = overlays.find((o) => o.id === selectedId) || null;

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
              setOverlays([]);
              setPagePreviewUrl(null);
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
          title="วางไฟล์ PDF เพื่อเพิ่มข้อความ แทรกรูปภาพ หรือเซ็นชื่อ"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Interactive Canvas Stage */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => changePage(currentPage - 1)}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-mono font-medium text-slate-700 tabular-nums">
                  หน้า {currentPage} / {numPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= numPages}
                  onClick={() => changePage(currentPage + 1)}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <span className="text-xs text-slate-500">
                ลากข้อความหรือรูปภาพบนหน้ากระดาษเพื่อย้ายตำแหน่ง
              </span>
            </div>

            <div className="bg-slate-100 rounded-xl p-4 flex justify-center overflow-auto border border-slate-200">
              {pagePreviewUrl && (
                <div
                  ref={stageRef}
                  onClick={() => setSelectedId(null)}
                  className="relative inline-block bg-white shadow-sm select-none"
                >
                  <img
                    src={pagePreviewUrl}
                    alt={`หน้า ${currentPage}`}
                    draggable={false}
                    className="max-w-full w-auto max-h-[640px] block pointer-events-none"
                  />

                  {pageOverlays.map((item) => {
                    const isSelected = item.id === selectedId;
                    return (
                      <div
                        key={item.id}
                        onPointerDown={(e) => startDrag(e, item)}
                        onPointerMove={moveDrag}
                        onPointerUp={endDrag}
                        style={{
                          left: `${item.xPct * 100}%`,
                          top: `${item.yPct * 100}%`,
                          width: item.kind === 'image' ? `${item.wPct * 100}%` : undefined,
                        }}
                        className={`absolute cursor-move touch-none px-1 py-0.5 rounded ${
                          isSelected
                            ? 'ring-2 ring-violet-600 bg-violet-50/30'
                            : 'hover:ring-1 hover:ring-violet-400'
                        }`}
                      >
                        {item.kind === 'text' ? (
                          <div
                            style={{
                              color: item.color,
                              fontSize: `${item.fontSize}px`,
                              fontWeight: item.bold ? 700 : 500,
                              lineHeight: 1.35,
                              whiteSpace: 'pre-wrap',
                            }}
                          >
                            {item.text}
                          </div>
                        ) : (
                          <img
                            src={item.dataUrl}
                            alt={item.label}
                            draggable={false}
                            className="w-full h-auto block pointer-events-none"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Editing Toolbox */}
          <div className="lg:col-span-4 space-y-4">
            {/* Add Text */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Type className="w-4 h-4 text-violet-600" />
                <span>เพิ่มข้อความลงบนหน้า</span>
              </div>
              <textarea
                rows={2}
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder="พิมพ์ข้อความภาษาไทยหรืออังกฤษ..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <label className="text-slate-600">ขนาด:</label>
                  <input
                    type="number"
                    min={8}
                    max={72}
                    value={newFontSize}
                    onChange={(e) => setNewFontSize(Number(e.target.value) || 14)}
                    className="w-16 px-2 py-1 font-mono border border-slate-300 rounded"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newBold}
                    onChange={(e) => setNewBold(e.target.checked)}
                    className="rounded border-slate-300 text-violet-600"
                  />
                  <span>ตัวหนา</span>
                </label>
                <input
                  type="color"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  className="w-8 h-7 rounded border border-slate-300 cursor-pointer"
                />
              </div>
              <button
                type="button"
                onClick={addTextOverlay}
                className="w-full py-2 px-3 text-sm font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 rounded-lg cursor-pointer"
              >
                + วางข้อความบนหน้า {currentPage}
              </button>
            </div>

            {/* Image & Signature */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-1">
                <PenTool className="w-4 h-4 text-violet-600" />
                <span>แทรกรูปภาพ / ลายเซ็น</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs sm:text-sm font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer">
                  <ImagePlus className="w-4 h-4 text-violet-600" />
                  <span>แทรกรูปภาพ</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleAddImageFile(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowSigPad(true)}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs sm:text-sm font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
                >
                  <Signature className="w-4 h-4 text-violet-600" />
                  <span>วาดลายเซ็น</span>
                </button>
              </div>
            </div>

            {/* Selected element editor */}
            {selectedItem && (
              <div className="bg-white border border-violet-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-violet-800">
                    แก้ไขรายการที่เลือก
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOverlays((prev) => prev.filter((o) => o.id !== selectedItem.id));
                      setSelectedId(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-800 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ลบออก</span>
                  </button>
                </div>

                {selectedItem.kind === 'text' ? (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={selectedItem.text}
                      onChange={(e) =>
                        setOverlays((prev) =>
                          prev.map((o) =>
                            o.id === selectedItem.id && o.kind === 'text'
                              ? { ...o, text: e.target.value }
                              : o,
                          ),
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                    <div className="flex items-center justify-between text-xs">
                      <span>ขนาด: {selectedItem.fontSize}px</span>
                      <input
                        type="range"
                        min={10}
                        max={64}
                        value={selectedItem.fontSize}
                        onChange={(e) =>
                          setOverlays((prev) =>
                            prev.map((o) =>
                              o.id === selectedItem.id && o.kind === 'text'
                                ? { ...o, fontSize: Number(e.target.value) }
                                : o,
                            ),
                          )
                        }
                        className="w-28 accent-violet-600"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600">ปรับขนาดภาพ/ลายเซ็น</span>
                      <span className="font-mono">{Math.round(selectedItem.wPct * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={85}
                      value={Math.round(selectedItem.wPct * 100)}
                      onChange={(e) =>
                        setOverlays((prev) =>
                          prev.map((o) =>
                            o.id === selectedItem.id && o.kind === 'image'
                              ? { ...o, wPct: Number(e.target.value) / 100 }
                              : o,
                          ),
                        )
                      }
                      className="w-full accent-violet-600"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Save Button */}
            <button
              type="button"
              disabled={isProcessing || overlays.length === 0}
              onClick={handleSavePdf}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-xs cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>บันทึกไฟล์ PDF ({overlays.length} รายการ)</span>
            </button>
          </div>
        </div>
      )}

      {/* Signature Pad Modal */}
      {showSigPad && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">วาดลายเซ็นของคุณ</h3>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">สีหมึก:</span>
                {['#0f172a', '#1d4ed8', '#dc2626'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSigColor(c)}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                      sigColor === c ? 'border-violet-600 scale-110' : 'border-slate-200'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <div className="border-2 border-dashed border-slate-300 rounded-xl bg-slate-50 overflow-hidden">
              <canvas
                ref={sigCanvasRef}
                width={520}
                height={220}
                onPointerDown={onSigPointerDown}
                onPointerMove={onSigPointerMove}
                onPointerUp={onSigPointerUp}
                onPointerCancel={onSigPointerUp}
                className="w-full h-48 touch-none cursor-crosshair bg-white"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={clearSignatureCanvas}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Eraser className="w-4 h-4" />
                <span>ล้างลายเซ็น</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSigPad(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={confirmSignature}
                  className="px-5 py-2 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 rounded-lg cursor-pointer"
                >
                  ใช้ลายเซ็นนี้
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
