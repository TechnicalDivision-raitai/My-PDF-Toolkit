import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileText,
  FolderOpen,
  Maximize2,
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

type ViewMode = 'single' | 'scroll';
type FitMode = 'fit-page' | 'fit-width' | 'custom';

interface PageSize {
  width: number;
  height: number;
}

const FORWARDABLE_TOOLS = TOOLS.filter(
  (t) => t.id !== 'pdf-reader' && t.id !== 'scan-to-pdf' && t.id !== 'jpg-to-pdf',
);

const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5];

export function PdfReaderTool({ tool, onBack, initialFile, onForwardFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [pageSizes, setPageSizes] = useState<Record<number, PageSize>>({});

  // Collapsed by default for maximum reading area; can toggle via toolbar or edge tab
  const [showSidebar, setShowSidebar] = useState(false);

  // Default: single-page mode with Fit-to-Window; Continuous mode uses user zoom
  const [viewMode, setViewMode] = useState<ViewMode>('single');
  const [singleFitMode, setSingleFitMode] = useState<FitMode>('fit-page');
  const [singleCustomZoom, setSingleCustomZoom] = useState(1);
  const [scrollFitMode, setScrollFitMode] = useState<FitMode>('custom');
  const [scrollCustomZoom, setScrollCustomZoom] = useState(1);

  const [rotationOffset, setRotationOffset] = useState(0);
  const [viewportSize, setViewportSize] = useState({ width: 960, height: 700 });

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [showForwardMenu, setShowForwardMenu] = useState(false);
  const [showZoomMenu, setShowZoomMenu] = useState(false);

  const pdfJsRef = useRef<PdfJsDoc | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const singleCanvasRef = useRef<HTMLCanvasElement>(null);
  const scrollCanvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});
  const scrollWrapperRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const thumbButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const forwardMenuRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);

  const lastWheelTurnRef = useRef(0);
  const wheelDeltaAccRef = useRef(0);
  const programmaticScrollUntilRef = useRef(0);

  useEffect(() => {
    return () => {
      void closePdfJsDocument(pdfJsRef.current);
    };
  }, []);

  // Keep page input synced with currentPage
  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Keep active thumbnail visible when sidebar is open
  useEffect(() => {
    if (!showSidebar) return;
    thumbButtonRefs.current[currentPage]?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [currentPage, showSidebar]);

  // Close dropdowns on outside click / Escape
  useEffect(() => {
    if (!showForwardMenu && !showZoomMenu) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (forwardMenuRef.current && !forwardMenuRef.current.contains(target)) {
        setShowForwardMenu(false);
      }
      if (zoomMenuRef.current && !zoomMenuRef.current.contains(target)) {
        setShowZoomMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowForwardMenu(false);
        setShowZoomMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showForwardMenu, showZoomMenu]);

  // Observe main reading viewport dimensions for crisp Fit-to-Window & Fit-to-Width sizing
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !file) return;

    const updateSize = () => {
      setViewportSize({
        width: el.clientWidth,
        height: el.clientHeight,
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [file]);

  const getRotatedPageSize = (pageNum: number): PageSize => {
    const raw = pageSizes[pageNum] ?? { width: 595, height: 842 };
    const quarterTurn = rotationOffset % 180 !== 0;
    return quarterTurn ? { width: raw.height, height: raw.width } : raw;
  };

  // Effective zoom for the active mode
  const effectiveZoom = useMemo(() => {
    const activePageSize = getRotatedPageSize(currentPage);
    const padX = 28;
    const padY = 24;
    const availW = Math.max(160, viewportSize.width - padX);
    const availH = Math.max(160, viewportSize.height - padY);

    if (viewMode === 'single') {
      if (singleFitMode === 'fit-page') {
        return Math.max(
          0.2,
          Math.min(3.0, Math.min(availW / activePageSize.width, availH / activePageSize.height)),
        );
      }
      if (singleFitMode === 'fit-width') {
        return Math.max(0.2, Math.min(3.0, availW / activePageSize.width));
      }
      return singleCustomZoom;
    }

    if (scrollFitMode === 'fit-page') {
      return Math.max(
        0.2,
        Math.min(3.0, Math.min(availW / activePageSize.width, availH / activePageSize.height)),
      );
    }
    if (scrollFitMode === 'fit-width') {
      return Math.max(0.2, Math.min(3.0, (availW - 12) / activePageSize.width));
    }
    return scrollCustomZoom;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    viewMode,
    singleFitMode,
    singleCustomZoom,
    scrollFitMode,
    scrollCustomZoom,
    viewportSize,
    currentPage,
    pageSizes,
    rotationOffset,
  ]);

  // Render Single Page Mode cleanly at effectiveZoom
  useEffect(() => {
    const doc = pdfJsRef.current;
    if (!doc || !file || viewMode !== 'single') return;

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
          effectiveZoom * dpr,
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

    void renderSingle();
    return () => {
      cancelled = true;
    };
  }, [file, viewMode, currentPage, effectiveZoom, rotationOffset]);

  // Render Continuous Scroll Mode pages (prioritize currentPage area, then rest)
  useEffect(() => {
    const doc = pdfJsRef.current;
    if (!doc || !file || viewMode !== 'scroll') return;

    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const renderScrollPages = async () => {
      // Order pages nearest to currentPage first so initial view & zoom feel instant
      const order: number[] = [];
      for (let offset = 0; offset < doc.numPages; offset++) {
        const forward = currentPage + offset;
        const backward = currentPage - offset;
        if (forward <= doc.numPages) order.push(forward);
        if (offset > 0 && backward >= 1) order.push(backward);
      }

      for (const p of order) {
        if (cancelled) return;
        const canvas = scrollCanvasRefs.current[p];
        if (!canvas) continue;
        try {
          const { width, height } = await renderPdfJsPageToCanvas(
            doc,
            p,
            canvas,
            effectiveZoom * dpr,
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

    void renderScrollPages();
    return () => {
      cancelled = true;
    };
    // Intentionally omit currentPage so scrolling continuously doesn't re-render every page on page-number change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, viewMode, effectiveZoom, rotationOffset]);

  // Mouse wheel page-turning in Single-Page mode
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !file || viewMode !== 'single') return;

    const handleWheel = (e: WheelEvent) => {
      if (numPages <= 1) return;

      const canScrollVertically = el.scrollHeight > el.clientHeight + 4;
      if (canScrollVertically) {
        const atTop = el.scrollTop <= 2;
        const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
        if ((e.deltaY > 0 && !atBottom) || (e.deltaY < 0 && !atTop)) {
          return;
        }
      }

      e.preventDefault();
      const now = performance.now();
      if (now - lastWheelTurnRef.current < 190) return;

      wheelDeltaAccRef.current += e.deltaY;
      if (Math.abs(wheelDeltaAccRef.current) < 20) return;

      const dir = wheelDeltaAccRef.current > 0 ? 1 : -1;
      wheelDeltaAccRef.current = 0;
      lastWheelTurnRef.current = now;

      setCurrentPage((prev) => {
        const next = Math.max(1, Math.min(numPages, prev + dir));
        if (next !== prev) {
          el.scrollTop = 0;
        }
        return next;
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [file, viewMode, numPages]);

  // Keyboard navigation (Arrow keys / PageUp / PageDown)
  useEffect(() => {
    if (!file || numPages <= 1) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.key === 'PageDown' || e.key === 'ArrowRight' || (viewMode === 'single' && e.key === 'ArrowDown')) {
        e.preventDefault();
        handleJumpPage(currentPage + 1);
      } else if (e.key === 'PageUp' || e.key === 'ArrowLeft' || (viewMode === 'single' && e.key === 'ArrowUp')) {
        e.preventDefault();
        handleJumpPage(currentPage - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, numPages, currentPage, viewMode]);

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
      const sizes: Record<number, PageSize> = {};

      for (let p = 1; p <= total; p++) {
        const page = await doc.getPage(p);
        const baseVp = page.getViewport({ scale: 1, rotation: page.rotate });
        sizes[p] = { width: baseVp.width, height: baseVp.height };

        const { dataUrl } = await renderPdfJsPageToDataUrl(doc, p, 0.42);
        loadedThumbs.push(dataUrl);
        setProgress(15 + (p / total) * 85);
      }

      setPageSizes(sizes);
      setFile(f);
      setBytes(data);
      setNumPages(total);
      setCurrentPage(1);
      setRotationOffset(0);
      setViewMode('single');
      setSingleFitMode('fit-page');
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
    if (viewMode === 'single') {
      if (viewportRef.current) viewportRef.current.scrollTop = 0;
    } else {
      programmaticScrollUntilRef.current = performance.now() + 650;
      scrollWrapperRefs.current[clamped]?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }
  };

  const handleViewportScroll = () => {
    if (viewMode !== 'scroll' || !viewportRef.current) return;
    if (performance.now() < programmaticScrollUntilRef.current) return;

    const container = viewportRef.current;
    const targetY = container.scrollTop + container.clientHeight * 0.35;

    let closestPage = currentPage;
    let closestDist = Infinity;

    for (let p = 1; p <= numPages; p++) {
      const wrapper = scrollWrapperRefs.current[p];
      if (!wrapper) continue;
      const top = wrapper.offsetTop;
      const bottom = top + wrapper.offsetHeight;
      if (targetY >= top && targetY <= bottom) {
        closestPage = p;
        break;
      }
      const center = top + wrapper.offsetHeight / 2;
      const dist = Math.abs(center - targetY);
      if (dist < closestDist) {
        closestDist = dist;
        closestPage = p;
      }
    }

    if (closestPage !== currentPage) {
      setCurrentPage(closestPage);
    }
  };

  const applyCustomZoom = (nextZoom: number) => {
    const clamped = Math.max(0.25, Math.min(3.0, Number(nextZoom.toFixed(2))));
    if (viewMode === 'single') {
      setSingleFitMode('custom');
      setSingleCustomZoom(clamped);
    } else {
      setScrollFitMode('custom');
      setScrollCustomZoom(clamped);
    }
  };

  const handleSelectMode = (mode: ViewMode) => {
    if (mode === viewMode) return;
    setViewMode(mode);
    if (mode === 'single') {
      setSingleFitMode('fit-page');
      if (viewportRef.current) viewportRef.current.scrollTop = 0;
    } else {
      window.setTimeout(() => {
        programmaticScrollUntilRef.current = performance.now() + 500;
        scrollWrapperRefs.current[currentPage]?.scrollIntoView({
          behavior: 'auto',
          block: 'start',
        });
      }, 40);
    }
  };

  const handleSelectZoomOption = (option: FitMode | number) => {
    setShowZoomMenu(false);
    if (typeof option === 'number') {
      applyCustomZoom(option);
      return;
    }
    if (viewMode === 'single') {
      setSingleFitMode(option);
    } else {
      setScrollFitMode(option);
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

  const handleCloseFile = () => {
    void closePdfJsDocument(pdfJsRef.current);
    pdfJsRef.current = null;
    setFile(null);
    setBytes(null);
    setThumbs([]);
    setPageSizes({});
    setNumPages(0);
    setError(null);
  };

  if (!file) {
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
      >
        <FileDropzone
          accept=".pdf,application/pdf"
          category={tool.category}
          title="ลากไฟล์ PDF มาวางที่นี่เพื่อเปิดอ่านเอกสาร"
          subtitle="รองรับไฟล์ PDF ภาษาไทยและเอกสารสแกน แสดงผลเต็มหน้าจอและเลื่อนเมาส์อ่านได้สะดวก"
          onFilesSelected={handleFile}
        />
      </ToolWorkspaceLayout>
    );
  }

  const activeFitMode = viewMode === 'single' ? singleFitMode : scrollFitMode;

  return (
    <div className="h-[calc(100vh-4rem)] w-full flex flex-col bg-[#70757c] overflow-hidden">
      {/* Compact Adobe-Style Reader Toolbar */}
      <div className="bg-[#f8f9fa] border-b border-slate-300 px-2.5 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 z-20">
        {/* Left: Sidebar toggle + Filename + New file */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setShowSidebar((v) => !v)}
            title={showSidebar ? 'ย่อสารบัญหน้า' : 'แสดงสารบัญหน้า'}
            className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
              showSidebar
                ? 'bg-orange-50 border-orange-300 text-[#F05A3C]'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <PanelLeft className="w-4 h-4" />
            <span className="hidden lg:inline">สารบัญ</span>
          </button>

          <div className="flex items-center gap-1.5 min-w-0 px-2 py-1 rounded-md bg-white border border-slate-200">
            <FileText className="w-3.5 h-3.5 text-[#F05A3C] shrink-0" />
            <span
              title={`${file.name} (${formatFileSize(file.size)})`}
              className="text-xs font-semibold text-slate-800 truncate max-w-[130px] sm:max-w-[210px]"
            >
              {file.name}
            </span>
          </div>

          <button
            type="button"
            onClick={handleCloseFile}
            title="เปิดไฟล์ PDF อื่น"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-300 rounded-md cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span className="hidden md:inline">เปลี่ยนไฟล์</span>
          </button>
        </div>

        {/* Center: Page Nav + Zoom + Reading Mode + Rotate */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Page Navigation */}
          <div className="flex items-center gap-0.5 bg-white border border-slate-300 rounded-md px-1 py-0.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => handleJumpPage(currentPage - 1)}
              className="p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-30 rounded cursor-pointer"
              title="หน้าก่อนหน้า"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={currentPage >= numPages}
              onClick={() => handleJumpPage(currentPage + 1)}
              className="p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-30 rounded cursor-pointer"
              title="หน้าถัดไป"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Number(pageInput);
                if (Number.isFinite(parsed) && parsed >= 1 && parsed <= numPages) {
                  handleJumpPage(Math.floor(parsed));
                } else {
                  setPageInput(String(currentPage));
                }
              }}
              className="flex items-center gap-1 px-1 text-xs font-mono text-slate-700"
            >
              <input
                type="text"
                inputMode="numeric"
                aria-label="หมายเลขหน้า"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => {
                  const parsed = Number(pageInput);
                  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= numPages) {
                    handleJumpPage(Math.floor(parsed));
                  } else {
                    setPageInput(String(currentPage));
                  }
                }}
                className="w-9 text-center py-0.5 border border-slate-300 rounded text-xs font-mono bg-white focus:outline-none focus:border-[#F05A3C]"
              />
              <span className="text-slate-500">/ {numPages}</span>
            </form>
          </div>

          {/* Zoom Controls + Fit Dropdown */}
          <div className="relative flex items-center bg-white border border-slate-300 rounded-md p-0.5" ref={zoomMenuRef}>
            <button
              type="button"
              onClick={() => applyCustomZoom(effectiveZoom - 0.15)}
              className="p-1 text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
              title="ย่อ"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setShowZoomMenu((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono text-slate-800 hover:bg-slate-100 rounded cursor-pointer min-w-[66px] justify-center"
              title="เลือกขนาดการแสดงผล"
            >
              <span className="tabular-nums">{Math.round(effectiveZoom * 100)}%</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => applyCustomZoom(effectiveZoom + 0.15)}
              className="p-1 text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
              title="ขยาย"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            {showZoomMenu && (
              <div className="absolute left-0 top-full mt-1.5 w-44 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-40 text-xs">
                <button
                  type="button"
                  onClick={() => handleSelectZoomOption('fit-page')}
                  className={`w-full flex items-center justify-between px-3 py-1.5 text-left hover:bg-slate-50 cursor-pointer ${
                    activeFitMode === 'fit-page' ? 'text-[#F05A3C] font-semibold bg-orange-50/70' : 'text-slate-700'
                  }`}
                >
                  <span>พอดีหน้าต่าง</span>
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectZoomOption('fit-width')}
                  className={`w-full flex items-center justify-between px-3 py-1.5 text-left hover:bg-slate-50 cursor-pointer ${
                    activeFitMode === 'fit-width' ? 'text-[#F05A3C] font-semibold bg-orange-50/70' : 'text-slate-700'
                  }`}
                >
                  <span>พอดีความกว้าง</span>
                </button>
                <div className="my-1 border-t border-slate-100" />
                {ZOOM_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleSelectZoomOption(preset)}
                    className={`w-full px-3 py-1.5 text-left font-mono hover:bg-slate-50 cursor-pointer ${
                      activeFitMode === 'custom' && Math.abs(effectiveZoom - preset) < 0.02
                        ? 'text-[#F05A3C] font-semibold bg-orange-50/70'
                        : 'text-slate-700'
                    }`}
                  >
                    {Math.round(preset * 100)}%
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Reading Mode Toggle: Single (Fit Window + Wheel Page Flip) vs Continuous Scroll */}
          <div className="inline-flex items-center bg-slate-200/70 p-0.5 rounded-md border border-slate-300">
            <button
              type="button"
              onClick={() => handleSelectMode('single')}
              title="โหมดทีละหน้า (พอดีหน้าต่าง และเลื่อนเมาส์เพื่อเปลี่ยนหน้า)"
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                viewMode === 'single'
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ทีละหน้า
            </button>
            <button
              type="button"
              onClick={() => handleSelectMode('scroll')}
              title="โหมดอ่านต่อเนื่อง (แสดงตามขนาดย่อ/ขยาย พร้อมเลื่อนอ่านต่อเนื่อง)"
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                viewMode === 'scroll'
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ScrollText className="w-3 h-3" />
              <span>ต่อเนื่อง</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setRotationOffset((r) => (r + 90) % 360)}
            title="หมุนมุมมอง 90°"
            className="p-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-md cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right: Print, Download, Forward */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handlePrint}
            title="พิมพ์เอกสาร"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-md cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">พิมพ์</span>
          </button>

          <button
            type="button"
            onClick={() => bytes && triggerDownload(bytes, file.name, 'application/pdf')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-[#F05A3C] hover:bg-[#e0482a] text-white rounded-md cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ดาวน์โหลด</span>
          </button>

          {onForwardFile && (
            <div className="relative flex items-center gap-1 pl-1 border-l border-slate-300" ref={forwardMenuRef}>
              <span className="hidden xl:inline text-xs font-medium text-slate-600 whitespace-nowrap">
                ส่งต่อไฟล์ไปแก้ไข:
              </span>
              <button
                type="button"
                aria-expanded={showForwardMenu}
                onClick={() => setShowForwardMenu((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                  showForwardMenu
                    ? 'bg-orange-50 text-[#F05A3C] border-orange-300'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                <ArrowRight className="w-3.5 h-3.5 text-[#F05A3C]" />
                <span className="xl:hidden">ส่งต่อ</span>
                <span className="hidden xl:inline">เลือกเครื่องมือ</span>
                <ChevronDown
                  className={`w-3 h-3 transition-transform ${showForwardMenu ? 'rotate-180' : ''}`}
                />
              </button>

              {showForwardMenu && (
                <div className="absolute right-0 top-full mt-1.5 w-64 max-h-80 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl py-2 z-40">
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

      {/* Inline error notice if rendering fails */}
      {error && (
        <div
          role="alert"
          className="bg-red-50 border-b border-red-200 px-4 py-2 text-xs text-red-800 flex items-center justify-between gap-2 shrink-0"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-700 font-semibold hover:underline cursor-pointer"
          >
            ปิด
          </button>
        </div>
      )}

      {/* Main Reader Body: Collapsible Thumbnail Sidebar + Full-Height Dark-Backdrop Viewport */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Sidebar Thumbnails (สารบัญหน้า) */}
        {showSidebar && (
          <aside className="w-44 sm:w-52 bg-slate-100 border-r border-slate-300 overflow-y-auto p-2.5 space-y-2.5 shrink-0">
            <div className="px-1 py-0.5 text-[11px] font-semibold text-slate-500 flex items-center justify-between">
              <span>สารบัญหน้า</span>
              <span className="font-mono">{numPages} หน้า</span>
            </div>
            {thumbs.map((src, idx) => {
              const pageNum = idx + 1;
              const active = pageNum === currentPage;
              return (
                <button
                  key={pageNum}
                  ref={(el) => {
                    thumbButtonRefs.current[pageNum] = el;
                  }}
                  type="button"
                  onClick={() => handleJumpPage(pageNum)}
                  className={`w-full rounded-lg border-2 overflow-hidden bg-white transition-all cursor-pointer ${
                    active
                      ? 'border-[#F05A3C] ring-2 ring-orange-200'
                      : 'border-slate-300 hover:border-slate-400'
                  }`}
                >
                  <img
                    src={src}
                    alt={`หน้า ${pageNum}`}
                    className="w-full h-auto block bg-white"
                  />
                  <div
                    className={`py-1 text-center text-[11px] font-mono border-t ${
                      active
                        ? 'bg-orange-50 text-[#F05A3C] font-semibold border-orange-100'
                        : 'text-slate-600 border-slate-100'
                    }`}
                  >
                    {pageNum}
                  </div>
                </button>
              );
            })}
          </aside>
        )}

        {/* Left Edge Toggle Handle (like Adobe Acrobat's collapsible rail) */}
        <button
          type="button"
          onClick={() => setShowSidebar((v) => !v)}
          title={showSidebar ? 'ย่อสารบัญหน้า' : 'แสดงสารบัญหน้า'}
          aria-label={showSidebar ? 'ย่อสารบัญหน้า' : 'แสดงสารบัญหน้า'}
          className="w-3.5 bg-[#e9ecef] hover:bg-[#dde1e6] border-r border-slate-300/90 flex items-center justify-center text-slate-600 hover:text-slate-900 shrink-0 transition-colors cursor-pointer"
        >
          {showSidebar ? (
            <ChevronLeft className="w-3 h-3" />
          ) : (
            <ChevronRight className="w-3 h-3" />
          )}
        </button>

        {/* Document Viewport */}
        <div
          ref={viewportRef}
          onScroll={handleViewportScroll}
          className="flex-1 overflow-auto bg-[#70757c] relative"
        >
          {viewMode === 'single' ? (
            <div className="min-h-full min-w-full flex items-center justify-center p-3 sm:p-4">
              <canvas
                ref={singleCanvasRef}
                className="bg-white shadow-[0_8px_28px_rgba(0,0,0,0.35)] block max-w-none"
              />
            </div>
          ) : (
            <div className="min-h-full w-fit min-w-full flex flex-col items-center gap-4 py-4 px-4 mx-auto">
              {Array.from({ length: numPages }).map((_, idx) => {
                const pageNum = idx + 1;
                const rotated = getRotatedPageSize(pageNum);
                const cssW = Math.max(1, Math.round(rotated.width * effectiveZoom));
                const cssH = Math.max(1, Math.round(rotated.height * effectiveZoom));

                return (
                  <div
                    key={pageNum}
                    ref={(el) => {
                      scrollWrapperRefs.current[pageNum] = el;
                    }}
                    className="flex flex-col items-center gap-1.5 shrink-0"
                  >
                    <div
                      style={{ width: `${cssW}px`, height: `${cssH}px` }}
                      className="bg-white shadow-[0_8px_24px_rgba(0,0,0,0.32)] flex items-center justify-center overflow-hidden"
                    >
                      <canvas
                        ref={(el) => {
                          scrollCanvasRefs.current[pageNum] = el;
                        }}
                        className="bg-white block max-w-none"
                      />
                    </div>
                    <span className="text-[11px] font-mono text-slate-200/90">
                      หน้า {pageNum} / {numPages}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
