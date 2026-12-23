import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  PanelLeft,
  Printer,
  RotateCw,
  ScrollText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CATEGORIES, CategoryId, TOOLS, ToolDefinition, ToolId } from '../../../types/tools';
import {
  closePdfJsDocument,
  formatFileSize,
  loadPdfJsDocument,
  PdfJsDoc,
  readFileAsBytes,
  renderPdfJsPageToCanvas,
  renderPdfJsPageToDataUrl,
  triggerDownload,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ToolIcon } from '../../ToolIcon';
import { ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { useInitialFile } from '../../../hooks/useInitialFile';

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
  onForwardFile?: (targetToolId: ToolId, file: File) => void;
}

const FORWARDABLE_TOOLS = TOOLS.filter(
  (t) => t.id !== 'pdf-reader' && t.id !== 'scan-to-pdf' && t.id !== 'jpg-to-pdf',
);

export function PdfReaderTool({ tool, onBack, initialFile, onForwardFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [showSidebar, setShowSidebar] = useState(true);
  const [viewMode, setViewMode] = useState<'single' | 'scroll'>('single');
  const [zoom, setZoom] = useState(1.15);
  const [rotationOffset, setRotationOffset] = useState(0);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [showForwardMenu, setShowForwardMenu] = useState(false);

  const pdfJsRef = useRef<PdfJsDoc | null>(null);
  const singleCanvasRef = useRef<HTMLCanvasElement>(null);
  const scrollCanvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});
  const forwardMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      void closePdfJsDocument(pdfJsRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showForwardMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (forwardMenuRef.current && !forwardMenuRef.current.contains(e.target as Node)) {
        setShowForwardMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowForwardMenu(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showForwardMenu]);

  // Render single page when currentPage, zoom, rotationOffset, or viewMode changes
  useEffect(() => {
    const doc = pdfJsRef.current;
    if (!doc || !file) return;

    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const renderSingle = async () => {
      const canvas = singleCanvasRef.current;
      if (!canvas) return;
      try {
        const { width, height } = await renderPdfJsPageToCanvas(
          doc,
          currentPage,
          canvas,
          zoom * dpr,
          rotationOffset,
        );
        if (!cancelled) {
          canvas.style.width = `${Math.round(width / dpr)}px`;
          canvas.style.height = `${Math.round(height / dpr)}px`;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'ไม่สามารถแสดงหน้า PDF ได้');
        }
      }
    };

    const renderAllScroll = async () => {
      for (let p = 1; p <= doc.numPages; p++) {
        if (cancelled) return;
        const canvas = scrollCanvasRefs.current[p];
        if (!canvas) continue;
        try {
          const { width, height } = await renderPdfJsPageToCanvas(
            doc,
            p,
            canvas,
            zoom * dpr,
            rotationOffset,
          );
          if (!cancelled) {
            canvas.style.width = `${Math.round(width / dpr)}px`;
            canvas.style.height = `${Math.round(height / dpr)}px`;
          }
        } catch {
          // continue rendering remaining pages
        }
      }
    };

    if (viewMode === 'single') {
      void renderSingle();
    } else {
      void renderAllScroll();
    }

    return () => {
      cancelled = true;
    };
  }, [file, currentPage, zoom, rotationOffset, viewMode]);

  const handleFile = async (files: File[]) => {
    const f = files[0];
    if (!f || (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf')) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      return;
    }

    setError(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังเปิดอ่านเอกสาร PDF...');

    try {
      await closePdfJsDocument(pdfJsRef.current);
      const data = await readFileAsBytes(f);
      const doc = await loadPdfJsDocument(data);
      pdfJsRef.current = doc;

      const total = doc.numPages;
      const loadedThumbs: string[] = [];
      for (let p = 1; p <= total; p++) {
        const { dataUrl } = await renderPdfJsPageToDataUrl(doc, p, 0.45);
        loadedThumbs.push(dataUrl);
        setProgress(15 + (p / total) * 85);
      }

      setFile(f);
      setBytes(data);
      setNumPages(total);
      setCurrentPage(1);
      setRotationOffset(0);
      setThumbs(loadedThumbs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const handleJumpPage = (page: number) => {
    const clamped = Math.max(1, Math.min(numPages, page));
    setCurrentPage(clamped);
    if (viewMode === 'scroll') {
      const target = scrollCanvasRefs.current[clamped];
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handlePrint = () => {
    if (!bytes) return;
    const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    iframe.src = url;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        triggerDownload(bytes, file?.name || 'document.pdf', 'application/pdf');
      }
      setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
        URL.revokeObjectURL(url);
      }, 60000);
    };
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
      result={null}
      onReset={
        file
          ? () => {
              void closePdfJsDocument(pdfJsRef.current);
              pdfJsRef.current = null;
              setFile(null);
              setBytes(null);
              setThumbs([]);
              setNumPages(0);
              setError(null);
            }
          : undefined
      }
    >
      {!file ? (
        <FileDropzone
          accept=".pdf,application/pdf"
          category={tool.category}
          title="ลากไฟล์ PDF มาวางที่นี่เพื่อเปิดอ่านเอกสาร"
          subtitle="รองรับไฟล์ PDF ภาษาไทยและเอกสารสแกน แสดงผลคมชัด 100% บนเบราว์เซอร์ของคุณ"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs">
          {/* Reader Control Toolbar */}
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 rounded-t-xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setShowSidebar((v) => !v)}
                title="แสดง/ซ่อนสารบัญหน้า"
                className={`p-2 rounded-lg border text-sm cursor-pointer ${
                  showSidebar
                    ? 'bg-orange-50 border-orange-200 text-orange-700'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <PanelLeft className="w-4 h-4" />
              </button>
              <FileText className="w-4 h-4 text-[#F05A3C] shrink-0" />
              <span className="text-sm font-semibold text-slate-900 truncate max-w-[200px] sm:max-w-xs">
                {file.name}
              </span>
              <span className="hidden sm:inline text-xs font-mono text-slate-500 tabular-nums">
                {numPages} หน้า · {formatFileSize(file.size)}
              </span>
            </div>

            {/* Page Nav + Zoom + Rotate */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => handleJumpPage(currentPage - 1)}
                  className="p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 rounded cursor-pointer"
                  title="หน้าก่อนหน้า"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-1 px-1 text-xs font-mono text-slate-700">
                  <input
                    type="number"
                    min={1}
                    max={numPages}
                    value={currentPage}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (val >= 1 && val <= numPages) handleJumpPage(val);
                    }}
                    className="w-11 text-center py-0.5 border border-slate-200 rounded text-xs font-mono"
                  />
                  <span>/ {numPages}</span>
                </div>
                <button
                  type="button"
                  disabled={currentPage >= numPages}
                  onClick={() => handleJumpPage(currentPage + 1)}
                  className="p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 rounded cursor-pointer"
                  title="หน้าถัดไป"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                  className="p-1.5 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                  title="ย่อ"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="px-1.5 text-xs font-mono text-slate-700 tabular-nums w-12 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                  className="p-1.5 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                  title="ขยาย"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRotationOffset((r) => (r + 90) % 360)}
                title="หมุนมุมมอง 90°"
                className="p-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setViewMode((m) => (m === 'single' ? 'scroll' : 'single'))}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                  viewMode === 'scroll'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <ScrollText className="w-3.5 h-3.5" />
                <span>{viewMode === 'scroll' ? 'อ่านต่อเนื่อง' : 'ทีละหน้า'}</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                title="พิมพ์เอกสาร"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">พิมพ์</span>
              </button>

              <button
                type="button"
                onClick={() => bytes && triggerDownload(bytes, file.name, 'application/pdf')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F05A3C] hover:bg-[#e0482a] text-white rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">ดาวน์โหลด</span>
              </button>

              {onForwardFile && (
                <div className="relative flex items-center gap-1.5 pl-1 border-l border-slate-200" ref={forwardMenuRef}>
                  <span className="hidden xl:inline text-xs font-semibold text-slate-600 whitespace-nowrap">
                    ส่งต่อไฟล์ไปแก้ไข:
                  </span>
                  <button
                    type="button"
                    aria-expanded={showForwardMenu}
                    onClick={() => setShowForwardMenu((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                      showForwardMenu
                        ? 'bg-orange-50 text-[#F05A3C] border-orange-200'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                    }`}
                  >
                    <ArrowRight className="w-3.5 h-3.5 text-[#F05A3C]" />
                    <span className="xl:hidden">ส่งต่อไฟล์ไปแก้ไข</span>
                    <span className="hidden xl:inline">เลือกเครื่องมือ</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        showForwardMenu ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {showForwardMenu && (
                    <div className="absolute right-0 top-full mt-2 w-64 max-h-80 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl py-2 z-30">
                      {(['organize', 'convert', 'edit'] as CategoryId[]).map((catId) => {
                        const catTools = FORWARDABLE_TOOLS.filter((t) => t.category === catId);
                        if (catTools.length === 0) return null;
                        return (
                          <div key={catId} className="px-2 py-1">
                            <p className="px-2 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                              {CATEGORIES[catId].title}
                            </p>
                            {catTools.map((targetTool) => (
                              <button
                                key={targetTool.id}
                                type="button"
                                onClick={() => {
                                  setShowForwardMenu(false);
                                  onForwardFile(targetTool.id, file);
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-left text-xs sm:text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                              >
                                <ToolIcon
                                  id={targetTool.id}
                                  name={targetTool.iconName}
                                  className="w-[18px] h-[18px] shrink-0"
                                />
                                <span className="truncate">{targetTool.name}</span>
                              </button>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Reader Body */}
          <div className="flex h-[72vh] min-h-[500px] bg-slate-200/70 rounded-b-xl overflow-hidden">
            {/* Sidebar Thumbnails */}
            {showSidebar && (
              <aside className="w-44 sm:w-52 bg-slate-50 border-r border-slate-200 overflow-y-auto p-3 space-y-3 shrink-0">
                {thumbs.map((src, idx) => {
                  const pageNum = idx + 1;
                  const active = pageNum === currentPage;
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => handleJumpPage(pageNum)}
                      className={`w-full rounded-lg border-2 overflow-hidden bg-white transition-all cursor-pointer ${
                        active
                          ? 'border-[#F05A3C] ring-2 ring-orange-200'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <img
                        src={src}
                        alt={`หน้า ${pageNum}`}
                        className="w-full h-auto block bg-white"
                      />
                      <div
                        className={`py-1 text-center text-xs font-mono border-t ${
                          active
                            ? 'bg-orange-50 text-[#F05A3C] font-semibold border-orange-100'
                            : 'text-slate-600 border-slate-100'
                        }`}
                      >
                        หน้า {pageNum}
                      </div>
                    </button>
                  );
                })}
              </aside>
            )}

            {/* Main Document Viewport */}
            <div className="flex-1 overflow-auto p-4 sm:p-6 flex flex-col items-center gap-5">
              {viewMode === 'single' ? (
                <canvas
                  ref={singleCanvasRef}
                  className="bg-white shadow-md rounded-xs block max-w-none"
                />
              ) : (
                Array.from({ length: numPages }).map((_, idx) => {
                  const pageNum = idx + 1;
                  return (
                    <div key={pageNum} className="flex flex-col items-center gap-1.5">
                      <canvas
                        ref={(el) => {
                          scrollCanvasRefs.current[pageNum] = el;
                        }}
                        className="bg-white shadow-md rounded-xs block max-w-none"
                      />
                      <span className="text-xs font-mono text-slate-500">
                        หน้า {pageNum} / {numPages}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
