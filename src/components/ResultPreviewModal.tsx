import { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileArchive,
  FileImage,
  FileText,
  Loader2,
  Maximize2,
  MoveHorizontal,
  PanelLeft,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  closePdfJsDocument,
  formatFileSize,
  loadPdfJsDocument,
  PdfJsDoc,
  renderPdfJsPageToDataUrl,
} from '../utils/pdfCore';

interface ResultPreviewData {
  data: Uint8Array | Blob;
  filename: string;
  mimeType: string;
  summary?: string;
}

interface ResultPreviewModalProps {
  isOpen: boolean;
  result: ResultPreviewData | null;
  isDownloading: boolean;
  onClose: () => void;
  onDownload: () => void;
}

type ZipEntryKind = 'pdf' | 'image' | 'other';

interface ZipEntryInfo {
  id: string;
  name: string;
  kind: ZipEntryKind;
  zipObject: JSZip.JSZipObject;
}

type ZoomMode = 'fit-page' | 'fit-width' | 'custom';

function getFileKind(filename: string, mimeType: string): ZipEntryKind {
  const lower = filename.toLowerCase();
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (
    mimeType.startsWith('image/') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.png') ||
    lower.endsWith('.webp')
  ) {
    return 'image';
  }
  return 'other';
}

function getMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

async function readResultAsUint8ArrayCopy(data: Uint8Array | Blob): Promise<Uint8Array> {
  if (data instanceof Blob) {
    const ab = await data.arrayBuffer();
    return new Uint8Array(ab);
  }
  // Copy bytes so pdf.js worker transfer never detaches the original downloadable buffer
  return data.slice();
}

export function ResultPreviewModal({
  isOpen,
  result,
  isDownloading,
  onClose,
  onDownload,
}: ResultPreviewModalProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Active preview content state
  const [isZipMode, setIsZipMode] = useState(false);
  const [zipEntries, setZipEntries] = useState<ZipEntryInfo[]>([]);
  const [selectedZipId, setSelectedZipId] = useState<string | null>(null);
  const [activeKind, setActiveKind] = useState<ZipEntryKind>('pdf');
  const [activeTitle, setActiveTitle] = useState('');

  // PDF preview state
  const [numPages, setNumPages] = useState(0);
  const [docVersion, setDocVersion] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [showSidebar, setShowSidebar] = useState(true);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit-page');
  const [customZoom, setCustomZoom] = useState(1);
  const [computedScale, setComputedScale] = useState(1);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [renderedPage, setRenderedPage] = useState<{
    url: string;
    cssW: number;
    cssH: number;
  } | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [isRenderingPage, setIsRenderingPage] = useState(false);

  const pdfDocRef = useRef<PdfJsDoc | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const renderGenRef = useRef(0);
  const activeObjectUrlRef = useRef<string | null>(null);
  const loadGenRef = useRef(0);

  const cleanupResources = useCallback(async () => {
    renderGenRef.current += 1;

    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }

    const oldDoc = pdfDocRef.current;
    pdfDocRef.current = null;
    await closePdfJsDocument(oldDoc);
  }, []);

  const openPdfBytes = useCallback(
    async (bytes: Uint8Array, title: string, gen: number) => {
      await cleanupResources();
      if (loadGenRef.current !== gen) return;

      setImageUrl(null);
      setRenderedPage(null);
      setThumbs({});
      setActiveKind('pdf');
      setActiveTitle(title);

      const doc = await loadPdfJsDocument(bytes);
      if (loadGenRef.current !== gen) {
        await closePdfJsDocument(doc);
        return;
      }

      pdfDocRef.current = doc;
      setNumPages(doc.numPages);
      setCurrentPage(1);
      setPageInput('1');
      setZoomMode('fit-page');
      setCustomZoom(1);
      setDocVersion((v) => v + 1);

      // Load thumbnails in background so page 1 renders immediately without waiting
      if (doc.numPages > 1) {
        void (async () => {
          const thumbCount = Math.min(doc.numPages, 24);
          for (let p = 1; p <= thumbCount; p++) {
            if (loadGenRef.current !== gen) return;
            try {
              const { dataUrl } = await renderPdfJsPageToDataUrl(doc, p, 0.22);
              if (loadGenRef.current !== gen) return;
              setThumbs((prev) => ({ ...prev, [p]: dataUrl }));
            } catch {
              // ignore individual thumbnail errors
            }
          }
        })();
      }
    },
    [cleanupResources],
  );

  const openZipEntry = useCallback(
    async (entry: ZipEntryInfo, gen: number) => {
      setSelectedZipId(entry.id);
      setLoadError(null);
      setIsLoading(true);
      try {
        if (entry.kind === 'pdf') {
          const bytes = await entry.zipObject.async('uint8array');
          if (loadGenRef.current !== gen) return;
          await openPdfBytes(bytes.slice(), entry.name, gen);
        } else if (entry.kind === 'image') {
          await cleanupResources();
          if (loadGenRef.current !== gen) return;
          const rawBlob = await entry.zipObject.async('blob');
          const typedBlob = new Blob([rawBlob], { type: getMimeFromFilename(entry.name) });
          const url = URL.createObjectURL(typedBlob);
          activeObjectUrlRef.current = url;
          setImageUrl(url);
          setActiveKind('image');
          setActiveTitle(entry.name);
          setNumPages(0);
          setCurrentPage(1);
          setZoomMode('fit-page');
          setCustomZoom(1);
        } else {
          await cleanupResources();
          if (loadGenRef.current !== gen) return;
          setImageUrl(null);
          setActiveKind('other');
          setActiveTitle(entry.name);
          setNumPages(0);
        }
      } catch (err) {
        if (loadGenRef.current === gen) {
          setLoadError(err instanceof Error ? err.message : 'ไม่สามารถเปิดตัวอย่างไฟล์นี้ได้');
        }
      } finally {
        if (loadGenRef.current === gen) {
          setIsLoading(false);
        }
      }
    },
    [cleanupResources, openPdfBytes],
  );

  // Measure preview stage size for fit-page / fit-width scaling
  useEffect(() => {
    if (!isOpen) return;
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      setStageSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isOpen, isLoading, showSidebar, isZipMode, numPages]);

  // Load result whenever modal opens with a result
  useEffect(() => {
    if (!isOpen || !result) {
      loadGenRef.current += 1;
      void cleanupResources();
      setZipEntries([]);
      setSelectedZipId(null);
      setRenderedPage(null);
      setImageUrl(null);
      setNumPages(0);
      setThumbs({});
      setLoadError(null);
      return;
    }

    const gen = ++loadGenRef.current;
    const lowerName = result.filename.toLowerCase();
    const isZip =
      result.mimeType === 'application/zip' || lowerName.endsWith('.zip');

    const loadAll = async () => {
      setIsLoading(true);
      setLoadError(null);
      setShowSidebar(true);

      try {
        if (isZip) {
          setIsZipMode(true);
          const bytesCopy = await readResultAsUint8ArrayCopy(result.data);
          if (loadGenRef.current !== gen) return;
          const zip = await JSZip.loadAsync(bytesCopy);
          const entries: ZipEntryInfo[] = [];

          zip.forEach((relativePath, zipObj) => {
            if (zipObj.dir) return;
            const kind = getFileKind(relativePath, getMimeFromFilename(relativePath));
            entries.push({
              id: relativePath,
              name: relativePath,
              kind,
              zipObject: zipObj,
            });
          });

          entries.sort((a, b) => a.name.localeCompare(b.name, 'th', { numeric: true }));
          if (loadGenRef.current !== gen) return;
          setZipEntries(entries);

          if (entries.length === 0) {
            setActiveKind('other');
            setActiveTitle(result.filename);
            setLoadError('ไม่พบไฟล์ภายในไฟล์ .zip');
            setIsLoading(false);
            return;
          }

          await openZipEntry(entries[0], gen);
        } else {
          setIsZipMode(false);
          setZipEntries([]);
          setSelectedZipId(null);
          const kind = getFileKind(result.filename, result.mimeType);

          if (kind === 'pdf') {
            const bytesCopy = await readResultAsUint8ArrayCopy(result.data);
            if (loadGenRef.current !== gen) return;
            await openPdfBytes(bytesCopy, result.filename, gen);
          } else if (kind === 'image') {
            await cleanupResources();
            if (loadGenRef.current !== gen) return;
            const blob =
              result.data instanceof Blob
                ? result.data
                : new Blob([result.data.slice().buffer], { type: result.mimeType });
            const url = URL.createObjectURL(blob);
            activeObjectUrlRef.current = url;
            setImageUrl(url);
            setActiveKind('image');
            setActiveTitle(result.filename);
            setNumPages(0);
            setZoomMode('fit-page');
            setCustomZoom(1);
          } else {
            await cleanupResources();
            if (loadGenRef.current !== gen) return;
            setActiveKind('other');
            setActiveTitle(result.filename);
            setNumPages(0);
          }
          if (loadGenRef.current === gen) {
            setIsLoading(false);
          }
        }
      } catch (err) {
        if (loadGenRef.current === gen) {
          setLoadError(err instanceof Error ? err.message : 'ไม่สามารถสร้างตัวอย่างไฟล์ได้');
          setIsLoading(false);
        }
      }
    };

    void loadAll();

    return () => {
      loadGenRef.current += 1;
      void cleanupResources();
    };
  }, [isOpen, result, cleanupResources, openPdfBytes, openZipEntry]);

  // Render active PDF page on an offscreen canvas into a crisp PNG data URL
  useEffect(() => {
    if (!isOpen || isLoading || loadError || activeKind !== 'pdf') return;
    const doc = pdfDocRef.current;
    const stage = stageRef.current;
    if (!doc || currentPage < 1 || currentPage > doc.numPages) return;

    const effectiveStageW = stageSize.width || stage?.clientWidth || 800;
    const effectiveStageH = stageSize.height || stage?.clientHeight || 600;
    const myGen = ++renderGenRef.current;

    const renderCurrentPage = async () => {
      setIsRenderingPage(true);
      try {
        const page = await doc.getPage(currentPage);
        if (renderGenRef.current !== myGen) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const availW = Math.max(220, effectiveStageW - 40);
        const availH = Math.max(200, effectiveStageH - 40);

        let nextScale = customZoom;
        if (zoomMode === 'fit-page') {
          nextScale = Math.min(availW / baseViewport.width, availH / baseViewport.height);
        } else if (zoomMode === 'fit-width') {
          nextScale = availW / baseViewport.width;
        }
        nextScale = Math.min(3, Math.max(0.2, nextScale));
        setComputedScale(nextScale);

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: nextScale * dpr });
        const cssViewport = page.getViewport({ scale: nextScale });

        const offscreen = document.createElement('canvas');
        offscreen.width = Math.max(1, Math.floor(viewport.width));
        offscreen.height = Math.max(1, Math.floor(viewport.height));

        const task = page.render({
          canvas: offscreen,
          viewport,
        });
        await task.promise;

        if (renderGenRef.current !== myGen) return;
        const url = offscreen.toDataURL('image/png');
        setRenderedPage({
          url,
          cssW: Math.floor(cssViewport.width),
          cssH: Math.floor(cssViewport.height),
        });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name !== 'RenderingCancelledException' && renderGenRef.current === myGen) {
          setLoadError('ไม่สามารถแสดงตัวอย่างหน้านี้ได้');
        }
      } finally {
        if (renderGenRef.current === myGen) {
          setIsRenderingPage(false);
        }
      }
    };

    void renderCurrentPage();
    return () => {
      renderGenRef.current += 1;
    };
  }, [isOpen, isLoading, loadError, activeKind, docVersion, currentPage, numPages, zoomMode, customZoom, stageSize]);

  // Keyboard shortcuts: Escape to close, arrows to flip pages
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (isInput || activeKind !== 'pdf' || numPages <= 1) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        setCurrentPage((p) => {
          const next = Math.min(numPages, p + 1);
          setPageInput(String(next));
          return next;
        });
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        setCurrentPage((p) => {
          const next = Math.max(1, p - 1);
          setPageInput(String(next));
          return next;
        });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, activeKind, numPages]);

  if (!isOpen || !result) return null;

  const resultSize =
    result.data instanceof Blob ? result.data.size : result.data.byteLength;
  const hasSidebarContent = isZipMode ? zipEntries.length > 0 : numPages > 1;
  const displayZoomPct = Math.round((zoomMode === 'custom' ? customZoom : computedScale) * 100);

  const goToPage = (next: number) => {
    const clamped = Math.min(numPages, Math.max(1, next));
    setCurrentPage(clamped);
    setPageInput(String(clamped));
  };

  const adjustZoom = (delta: number) => {
    const base = zoomMode === 'custom' ? customZoom : computedScale;
    const next = Math.min(3, Math.max(0.25, Math.round((base + delta) * 20) / 20));
    setZoomMode('custom');
    setCustomZoom(next);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-preview-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="px-4 sm:px-5 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 shrink-0">
              {isZipMode ? (
                <FileArchive className="w-5 h-5" />
              ) : (
                <FileText className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="result-preview-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 truncate"
              >
                ตรวจสอบตัวอย่างก่อนดาวน์โหลด
              </h2>
              <p className="text-xs text-slate-500 truncate">
                <span className="font-medium text-slate-700">{result.filename}</span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="font-mono tabular-nums">{formatFileSize(resultSize)}</span>
                {result.summary && (
                  <>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>{result.summary}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างตัวอย่าง"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Viewer Toolbar */}
        <div className="px-3 sm:px-4 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            {hasSidebarContent && (
              <button
                type="button"
                onClick={() => setShowSidebar((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer shrink-0 ${
                  showSidebar
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <PanelLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {isZipMode ? `รายการไฟล์ (${zipEntries.length})` : `ภาพย่อหน้า (${numPages})`}
                </span>
              </button>
            )}
            {isZipMode && activeTitle && (
              <span className="text-xs font-medium text-slate-700 truncate max-w-[180px] sm:max-w-[280px]">
                {activeTitle}
              </span>
            )}
          </div>

          {/* Page Navigation (PDF only) */}
          {activeKind === 'pdf' && numPages > 0 && (
            <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-1.5 py-1">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => goToPage(currentPage - 1)}
                aria-label="หน้าก่อนหน้า"
                className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => {
                  const parsed = parseInt(pageInput, 10);
                  goToPage(Number.isNaN(parsed) ? currentPage : parsed);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const parsed = parseInt(pageInput, 10);
                    goToPage(Number.isNaN(parsed) ? currentPage : parsed);
                  }
                }}
                className="w-10 text-center font-mono font-semibold text-slate-800 border border-slate-200 rounded py-0.5 tabular-nums focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
              <span className="font-mono text-slate-500 pr-1 tabular-nums">/ {numPages}</span>
              <button
                type="button"
                disabled={currentPage >= numPages}
                onClick={() => goToPage(currentPage + 1)}
                aria-label="หน้าถัดไป"
                className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Zoom Controls (PDF & Image) */}
          {(activeKind === 'pdf' || activeKind === 'image') && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => adjustZoom(-0.15)}
                title="ย่อ"
                className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="w-12 text-center font-mono font-medium text-slate-700 tabular-nums">
                {displayZoomPct}%
              </span>
              <button
                type="button"
                onClick={() => adjustZoom(0.15)}
                title="ขยาย"
                className="p-1.5 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoomMode('fit-page')}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border font-medium cursor-pointer ${
                  zoomMode === 'fit-page'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Maximize2 className="w-3 h-3" />
                <span className="hidden sm:inline">พอดีหน้า</span>
              </button>
              {activeKind === 'pdf' && (
                <button
                  type="button"
                  onClick={() => setZoomMode('fit-width')}
                  className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border font-medium cursor-pointer ${
                    zoomMode === 'fit-width'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <MoveHorizontal className="w-3 h-3" />
                  <span className="hidden sm:inline">พอดีกว้าง</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Body: Optional Left Sidebar + Main Preview Stage */}
        <div className="flex-1 min-h-0 flex bg-slate-200/80">
          {showSidebar && hasSidebarContent && (
            <aside className="w-40 sm:w-52 shrink-0 bg-slate-100 border-r border-slate-200 overflow-y-auto p-2.5 space-y-2">
              {isZipMode ? (
                zipEntries.map((entry) => {
                  const isActive = entry.id === selectedZipId;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        const gen = ++loadGenRef.current;
                        void openZipEntry(entry, gen);
                      }}
                      className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-emerald-600 text-white font-semibold shadow-xs'
                          : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200'
                      }`}
                    >
                      {entry.kind === 'image' ? (
                        <FileImage className="w-4 h-4 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 shrink-0" />
                      )}
                      <span className="truncate">{entry.name}</span>
                    </button>
                  );
                })
              ) : (
                <div className="space-y-2.5">
                  {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => {
                    const isActive = pageNum === currentPage;
                    const thumbUrl = thumbs[pageNum];
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => goToPage(pageNum)}
                        className="w-full flex flex-col items-center gap-1 cursor-pointer focus:outline-none"
                      >
                        <div
                          className={`w-full rounded-md overflow-hidden bg-white ${
                            isActive
                              ? 'border-2 border-emerald-600 ring-2 ring-emerald-200 shadow-xs'
                              : 'border border-slate-300 hover:border-emerald-400'
                          }`}
                        >
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={`หน้า ${pageNum}`}
                              draggable={false}
                              className="w-full h-auto block"
                            />
                          ) : (
                            <div className="aspect-[3/4] flex items-center justify-center text-[11px] font-mono text-slate-400">
                              {pageNum}
                            </div>
                          )}
                        </div>
                        <span
                          className={`text-[11px] font-mono tabular-nums ${
                            isActive ? 'font-bold text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {pageNum}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>
          )}

          {/* Main Stage */}
          <div
            ref={stageRef}
            className="flex-1 min-w-0 overflow-auto p-4 sm:p-5 flex items-start justify-center relative"
          >
            {isLoading && (
              <div className="m-auto flex flex-col items-center gap-2 text-slate-600">
                <Loader2 className="w-7 h-7 animate-spin text-emerald-600" />
                <span className="text-sm font-medium">กำลังสร้างหน้าตัวอย่าง...</span>
              </div>
            )}

            {!isLoading && loadError && (
              <div className="m-auto bg-white border border-red-200 rounded-xl px-5 py-4 text-sm text-red-700 max-w-md text-center">
                {loadError}
              </div>
            )}

            {!isLoading && !loadError && activeKind === 'pdf' && (
              <div className="relative m-auto flex items-center justify-center">
                {renderedPage ? (
                  <img
                    src={renderedPage.url}
                    alt={`${activeTitle} หน้า ${currentPage}`}
                    width={renderedPage.cssW}
                    height={renderedPage.cssH}
                    draggable={false}
                    className="bg-white shadow-lg border border-slate-300 block max-w-none"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-slate-600 py-12">
                    <Loader2 className="w-7 h-7 animate-spin text-emerald-600" />
                    <span className="text-sm font-medium">กำลังเรนเดอร์หน้าเอกสาร...</span>
                  </div>
                )}
                {isRenderingPage && renderedPage && (
                  <div className="absolute top-2 right-2 p-1.5 rounded-full bg-white/90 shadow-sm border border-slate-200">
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  </div>
                )}
              </div>
            )}

            {!isLoading && !loadError && activeKind === 'image' && imageUrl && (
              <div className="m-auto">
                <img
                  src={imageUrl}
                  alt={activeTitle}
                  className="bg-white shadow-lg border border-slate-300 block max-w-none"
                  style={
                    zoomMode === 'fit-page'
                      ? {
                          maxWidth: `${Math.max(240, stageSize.width - 40)}px`,
                          maxHeight: `${Math.max(200, stageSize.height - 40)}px`,
                          objectFit: 'contain',
                        }
                      : {
                          width: `${Math.max(20, Math.round(customZoom * 100))}%`,
                          height: 'auto',
                        }
                  }
                />
              </div>
            )}

            {!isLoading && !loadError && activeKind === 'other' && (
              <div className="m-auto bg-white border border-slate-200 rounded-xl px-6 py-5 text-sm text-slate-600 text-center">
                ไฟล์นี้ไม่รองรับการแสดงตัวอย่างบนหน้าเว็บ สามารถกดดาวน์โหลดเพื่อตรวจสอบในเครื่องได้ครับ
              </div>
            )}
          </div>
        </div>

        {/* Bottom Action Bar */}
        <div className="px-4 sm:px-5 py-3 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500">
            ตรวจสอบความเรียบร้อยของหน้า เอกสาร และแนวกระดาษก่อนกดดาวน์โหลด
          </p>
          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              กลับไปแก้ไข / ปิดตัวอย่าง
            </button>
            <button
              type="button"
              disabled={isDownloading}
              onClick={onDownload}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{isDownloading ? 'กำลังเลือกตำแหน่งบันทึก...' : 'ดาวน์โหลดไฟล์'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
