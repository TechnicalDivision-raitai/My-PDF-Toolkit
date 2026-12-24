import { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileText,
  HardDrive,
  LayoutGrid,
  Loader2,
  Maximize2,
  PanelLeft,
  Plus,
  Printer,
  RotateCw,
  ScrollText,
  UploadCloud,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CATEGORIES, CategoryId, TOOLS, ToolDefinition, ToolId } from '../../../types/tools';
import {
  ReaderToolResultPayload,
  ToolNavigationContext,
} from '../../../contexts/ToolNavigationContext';
import {
  canUseNativeFilePicker,
  closePdfJsDocument,
  formatFileSize,
  loadPdfJsDocument,
  OpenedFileEntry,
  openPdfFilesWithHandles,
  overwriteFileWithHandle,
  PdfJsDoc,
  PdfPasswordCancelledError,
  readFileAsBytes,
  renderPdfJsPageToCanvas,
  renderPdfJsPageToDataUrl,
  triggerDownload,
  triggerSaveAs,
  WritableFileHandle,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ToolIcon } from '../../ToolIcon';
import { ToolRunner } from '../../ToolRunner';
import { ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { ReaderOrganizeView, ReaderOrganizeViewHandle } from './ReaderOrganizeView';

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
  initialFiles?: File[] | null;
  initialFileEntries?: OpenedFileEntry[] | null;
  onForwardFile?: (targetToolId: ToolId, file: File) => void;
  onUnsavedChange?: (hasUnsaved: boolean, dirtyNames: string[]) => void;
}

type ViewMode = 'single' | 'scroll';
type FitMode = 'fit-page' | 'fit-width' | 'custom';

interface PageSize {
  width: number;
  height: number;
}

interface ReaderTab {
  id: string;
  file: File;
  fileHandle?: WritableFileHandle;
  bytes: Uint8Array;
  pdfDoc: PdfJsDoc;
  numPages: number;
  currentPage: number;
  thumbs: string[];
  pageSizes: Record<number, PageSize>;
  viewMode: ViewMode;
  singleFitMode: FitMode;
  singleCustomZoom: number;
  scrollFitMode: FitMode;
  scrollCustomZoom: number;
  rotationOffset: number;
  isDirty?: boolean;
  isGenerated?: boolean;
  isOrganizing?: boolean;
}

const FORWARDABLE_TOOLS = TOOLS.filter(
  (t) => t.id !== 'pdf-reader' && t.id !== 'scan-to-pdf' && t.id !== 'jpg-to-pdf',
);

const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5];

export function PdfReaderTool({
  tool,
  onBack,
  initialFile,
  initialFiles,
  initialFileEntries,
  onUnsavedChange,
}: Props) {
  const [tabs, setTabs] = useState<ReaderTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [pageInput, setPageInput] = useState('1');

  // Collapsed by default for maximum reading area; can toggle via toolbar or edge tab
  const [showSidebar, setShowSidebar] = useState(false);
  const [organizeHasChanges, setOrganizeHasChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [viewportSize, setViewportSize] = useState({ width: 960, height: 700 });

  const [isProcessing, setIsProcessing] = useState(false);
  const [isAddingTabs, setIsAddingTabs] = useState(false);
  const [isDraggingOverReader, setIsDraggingOverReader] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [showForwardMenu, setShowForwardMenu] = useState(false);
  const [showZoomMenu, setShowZoomMenu] = useState(false);
  const [embeddedTool, setEmbeddedTool] = useState<{
    toolId: ToolId;
    file: File;
    sourceTabId: string;
    key: number;
  } | null>(null);
  const [readerBanner, setReaderBanner] = useState<string | null>(null);
  const [pendingCloseConfirm, setPendingCloseConfirm] = useState<
    { type: 'single'; tab: ReaderTab } | { type: 'all'; dirtyTabs: ReaderTab[] } | null
  >(null);

  const tabsRef = useRef<ReaderTab[]>([]);
  tabsRef.current = tabs;

  const organizeViewRef = useRef<ReaderOrganizeViewHandle>(null);
  const addFileInputRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const singleCanvasRef = useRef<HTMLCanvasElement>(null);
  const scrollCanvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});
  const scrollWrapperRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const thumbButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const forwardMenuRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);

  const handledSingleRef = useRef<File | null>(null);
  const handledBatchRef = useRef<File[] | null>(null);
  const handledEntriesRef = useRef<OpenedFileEntry[] | null>(null);
  const lastWheelTurnRef = useRef(0);
  const wheelDeltaAccRef = useRef(0);
  const programmaticScrollUntilRef = useRef(0);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0] ?? null,
    [tabs, activeTabId],
  );
  const organizeMode = Boolean(activeTab?.isOrganizing);
  const activeTabHasUnsaved = Boolean(
    activeTab && (activeTab.isDirty || (organizeMode && organizeHasChanges)),
  );

  const embeddedToolDef = useMemo(
    () => (embeddedTool ? TOOLS.find((t) => t.id === embeddedTool.toolId) ?? null : null),
    [embeddedTool],
  );

  const setTabOrganizeMode = (tabId: string, next: boolean) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, isOrganizing: next } : t)));
  };

  const updateActiveTab = (updater: (tab: ReaderTab) => ReaderTab) => {
    if (!activeTab) return;
    const targetId = activeTab.id;
    setTabs((prev) => prev.map((t) => (t.id === targetId ? updater(t) : t)));
  };

  // Cleanup all open pdf.js documents and unsaved state on unmount
  useEffect(() => {
    return () => {
      tabsRef.current.forEach((t) => {
        void closePdfJsDocument(t.pdfDoc);
      });
      onUnsavedChange?.(false, []);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Warn user before closing browser/PWA window when any tab has unsaved edits
  useEffect(() => {
    const dirtyTabs = tabs.filter((t) => t.isDirty || (organizeHasChanges && t.id === activeTab?.id));
    const hasUnsaved = dirtyTabs.length > 0;
    onUnsavedChange?.(
      hasUnsaved,
      dirtyTabs.map((t) => t.file.name),
    );

    if (!hasUnsaved) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [tabs, organizeHasChanges, activeTab?.id, onUnsavedChange]);

  // Sync page number input and reset active organize dirty flag when switching tabs
  useEffect(() => {
    if (activeTab) {
      setPageInput(String(activeTab.currentPage));
    }
  }, [activeTab?.id, activeTab?.currentPage]);

  useEffect(() => {
    setOrganizeHasChanges(false);
  }, [activeTab?.id]);

  // Keep active thumbnail visible when sidebar is open
  useEffect(() => {
    if (!showSidebar || !activeTab) return;
    thumbButtonRefs.current[activeTab.currentPage]?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [activeTab?.id, activeTab?.currentPage, showSidebar]);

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

  // Auto-dismiss success banner after opening result tabs
  useEffect(() => {
    if (!readerBanner) return;
    const timer = window.setTimeout(() => setReaderBanner(null), 8000);
    return () => window.clearTimeout(timer);
  }, [readerBanner]);

  // Observe main reading viewport dimensions for crisp Fit-to-Window & Fit-to-Width sizing
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !activeTab || organizeMode) return;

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
  }, [Boolean(activeTab), organizeMode]);

  const getRotatedPageSize = (tab: ReaderTab, pageNum: number): PageSize => {
    const raw = tab.pageSizes[pageNum] ?? { width: 595, height: 842 };
    const quarterTurn = tab.rotationOffset % 180 !== 0;
    return quarterTurn ? { width: raw.height, height: raw.width } : raw;
  };

  // Effective zoom for the active tab & active mode
  const effectiveZoom = useMemo(() => {
    if (!activeTab) return 1;
    const activePageSize = getRotatedPageSize(activeTab, activeTab.currentPage);
    const padX = 28;
    const padY = 24;
    const availW = Math.max(160, viewportSize.width - padX);
    const availH = Math.max(160, viewportSize.height - padY);

    if (activeTab.viewMode === 'single') {
      if (activeTab.singleFitMode === 'fit-page') {
        return Math.max(
          0.2,
          Math.min(3.0, Math.min(availW / activePageSize.width, availH / activePageSize.height)),
        );
      }
      if (activeTab.singleFitMode === 'fit-width') {
        return Math.max(0.2, Math.min(3.0, availW / activePageSize.width));
      }
      return activeTab.singleCustomZoom;
    }

    if (activeTab.scrollFitMode === 'fit-page') {
      return Math.max(
        0.2,
        Math.min(3.0, Math.min(availW / activePageSize.width, availH / activePageSize.height)),
      );
    }
    if (activeTab.scrollFitMode === 'fit-width') {
      return Math.max(0.2, Math.min(3.0, (availW - 12) / activePageSize.width));
    }
    return activeTab.scrollCustomZoom;
  }, [activeTab, viewportSize]);

  // Render Single Page Mode cleanly at effectiveZoom
  useEffect(() => {
    if (!activeTab || activeTab.viewMode !== 'single') return;

    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const renderSingle = async () => {
      const canvas = singleCanvasRef.current;
      if (!canvas) return;
      try {
        const { width, height } = await renderPdfJsPageToCanvas(
          activeTab.pdfDoc,
          activeTab.currentPage,
          canvas,
          effectiveZoom * dpr,
          activeTab.rotationOffset,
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
  }, [
    activeTab?.id,
    activeTab?.pdfDoc,
    activeTab?.viewMode,
    activeTab?.currentPage,
    activeTab?.rotationOffset,
    effectiveZoom,
    organizeMode,
  ]);

  // Render Continuous Scroll Mode pages (prioritize currentPage area, then rest)
  useEffect(() => {
    if (!activeTab || activeTab.viewMode !== 'scroll') return;

    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const startPage = activeTab.currentPage;

    const renderScrollPages = async () => {
      const order: number[] = [];
      for (let offset = 0; offset < activeTab.numPages; offset++) {
        const forward = startPage + offset;
        const backward = startPage - offset;
        if (forward <= activeTab.numPages) order.push(forward);
        if (offset > 0 && backward >= 1) order.push(backward);
      }

      for (const p of order) {
        if (cancelled) return;
        const canvas = scrollCanvasRefs.current[p];
        if (!canvas) continue;
        try {
          const { width, height } = await renderPdfJsPageToCanvas(
            activeTab.pdfDoc,
            p,
            canvas,
            effectiveZoom * dpr,
            activeTab.rotationOffset,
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
  }, [
    activeTab?.id,
    activeTab?.pdfDoc,
    activeTab?.viewMode,
    activeTab?.rotationOffset,
    effectiveZoom,
    organizeMode,
  ]);

  // Reset or align scroll position when switching tabs
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !activeTab) return;
    if (activeTab.viewMode === 'single') {
      el.scrollTop = 0;
    } else if (activeTab.currentPage > 1) {
      programmaticScrollUntilRef.current = performance.now() + 450;
      scrollWrapperRefs.current[activeTab.currentPage]?.scrollIntoView({
        behavior: 'auto',
        block: 'start',
      });
    } else {
      el.scrollTop = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.id]);

  // Mouse wheel page-turning in Single-Page mode
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !activeTab || activeTab.viewMode !== 'single') return;

    const tabId = activeTab.id;
    const total = activeTab.numPages;

    const handleWheel = (e: WheelEvent) => {
      if (total <= 1) return;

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

      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== tabId) return t;
          const next = Math.max(1, Math.min(t.numPages, t.currentPage + dir));
          if (next === t.currentPage) return t;
          el.scrollTop = 0;
          return { ...t, currentPage: next };
        }),
      );
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [activeTab?.id, activeTab?.viewMode, activeTab?.numPages, organizeMode]);

  const handleJumpPage = (page: number) => {
    if (!activeTab) return;
    const clamped = Math.max(1, Math.min(activeTab.numPages, page));
    updateActiveTab((t) => ({ ...t, currentPage: clamped }));

    if (activeTab.viewMode === 'single') {
      if (viewportRef.current) viewportRef.current.scrollTop = 0;
    } else {
      programmaticScrollUntilRef.current = performance.now() + 650;
      scrollWrapperRefs.current[clamped]?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }
  };

  // Keyboard navigation (Arrow keys / PageUp / PageDown) & Ctrl+S direct save
  useEffect(() => {
    if (!activeTab || embeddedTool) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activeTab.isDirty || (organizeMode && organizeHasChanges)) {
          void handleSaveTab(activeTab);
        }
        return;
      }

      if (organizeMode || activeTab.numPages <= 1) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (
        e.key === 'PageDown' ||
        e.key === 'ArrowRight' ||
        (activeTab.viewMode === 'single' && e.key === 'ArrowDown')
      ) {
        e.preventDefault();
        handleJumpPage(activeTab.currentPage + 1);
      } else if (
        e.key === 'PageUp' ||
        e.key === 'ArrowLeft' ||
        (activeTab.viewMode === 'single' && e.key === 'ArrowUp')
      ) {
        e.preventDefault();
        handleJumpPage(activeTab.currentPage - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeTab?.id,
    activeTab?.numPages,
    activeTab?.currentPage,
    activeTab?.viewMode,
    activeTab?.isDirty,
    Boolean(embeddedTool),
    organizeMode,
    organizeHasChanges,
  ]);

  const openEntriesAsTabs = async (
    incomingEntries: OpenedFileEntry[],
    options?: { markDirty?: boolean; isGenerated?: boolean },
  ) => {
    const validPdfs = incomingEntries.filter(
      ({ file: f }) => f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf',
    );
    if (validPdfs.length === 0) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      return;
    }

    const hadTabsOpen = tabsRef.current.length > 0;
    setError(null);
    if (hadTabsOpen) {
      setIsAddingTabs(true);
    } else {
      setIsProcessing(true);
      setProgress(8);
      setProgressLabel(
        validPdfs.length > 1
          ? `กำลังเปิดเอกสาร PDF ${validPdfs.length} ไฟล์...`
          : 'กำลังเปิดอ่านเอกสาร PDF...',
      );
    }

    const createdTabs: ReaderTab[] = [];
    const failedMessages: string[] = [];

    try {
      for (let i = 0; i < validPdfs.length; i++) {
        const { file: f, handle } = validPdfs[i];
        if (!hadTabsOpen) {
          setProgressLabel(`กำลังเปิดไฟล์ (${i + 1}/${validPdfs.length}): ${f.name}`);
        }

        try {
          const data = await readFileAsBytes(f);
          const doc = await loadPdfJsDocument(data, { fileName: f.name });

          const total = doc.numPages;
          const loadedThumbs: string[] = [];
          const sizes: Record<number, PageSize> = {};

          for (let p = 1; p <= total; p++) {
            const page = await doc.getPage(p);
            const baseVp = page.getViewport({ scale: 1, rotation: page.rotate });
            sizes[p] = { width: baseVp.width, height: baseVp.height };

            const { dataUrl } = await renderPdfJsPageToDataUrl(doc, p, 0.42);
            loadedThumbs.push(dataUrl);

            if (!hadTabsOpen) {
              const fileShare = 1 / validPdfs.length;
              const overall = (i + p / total) * fileShare;
              setProgress(10 + overall * 90);
            }
          }

          createdTabs.push({
            id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
            file: f,
            fileHandle: options?.isGenerated ? undefined : handle,
            bytes: data,
            pdfDoc: doc,
            numPages: total,
            currentPage: 1,
            thumbs: loadedThumbs,
            pageSizes: sizes,
            viewMode: 'scroll',
            singleFitMode: 'fit-page',
            singleCustomZoom: 1.5,
            scrollFitMode: 'custom',
            scrollCustomZoom: 1.5,
            rotationOffset: 0,
            isDirty: Boolean(options?.markDirty),
            isGenerated: Boolean(options?.isGenerated),
            isOrganizing: false,
          });
        } catch (err) {
          if (err instanceof PdfPasswordCancelledError) {
            continue;
          }
          failedMessages.push(
            err instanceof Error ? `${f.name}: ${err.message}` : `ไม่สามารถเปิดไฟล์ ${f.name} ได้`,
          );
        }
      }

      if (createdTabs.length > 0) {
        setTabs((prev) => [...prev, ...createdTabs]);
        setActiveTabId(createdTabs[0].id);
      }
      if (failedMessages.length > 0) {
        setError(failedMessages[0]);
      }
    } finally {
      setIsProcessing(false);
      setIsAddingTabs(false);
    }
  };

  const openFilesAsTabs = async (
    incomingFiles: File[],
    options?: { markDirty?: boolean; isGenerated?: boolean },
  ) => {
    await openEntriesAsTabs(
      incomingFiles.map((file) => ({ file })),
      options,
    );
  };

  const handleBrowseWithHandle = (): boolean | Promise<boolean> => {
    if (!canUseNativeFilePicker()) return false;
    return openPdfFilesWithHandles(true).then(async (entries) => {
      if (entries === null) return false; // fall back to <input type="file">
      if (entries.length > 0) {
        await openEntriesAsTabs(entries);
      }
      return true;
    });
  };

  // Load forwarded initialFile or OS launchQueue initialFiles/entries into tabs
  useEffect(() => {
    if (
      initialFileEntries &&
      initialFileEntries.length > 0 &&
      handledEntriesRef.current !== initialFileEntries
    ) {
      handledEntriesRef.current = initialFileEntries;
      void openEntriesAsTabs(initialFileEntries);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFileEntries]);

  useEffect(() => {
    if (initialFiles && initialFiles.length > 0 && handledBatchRef.current !== initialFiles) {
      handledBatchRef.current = initialFiles;
      void openFilesAsTabs(initialFiles);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFiles]);

  useEffect(() => {
    if (initialFile && handledSingleRef.current !== initialFile) {
      handledSingleRef.current = initialFile;
      void openFilesAsTabs([initialFile]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  const performCloseTab = (tabId: string) => {
    const closing = tabsRef.current.find((t) => t.id === tabId);
    if (closing) {
      void closePdfJsDocument(closing.pdfDoc);
    }

    const currentTabs = tabsRef.current;
    const closingIdx = currentTabs.findIndex((t) => t.id === tabId);
    const remaining = currentTabs.filter((t) => t.id !== tabId);
    setTabs(remaining);

    if (activeTabId === tabId || activeTab?.id === tabId) {
      if (remaining.length === 0) {
        setActiveTabId(null);
        setEmbeddedTool(null);
      } else {
        const nextIndex = Math.min(Math.max(0, closingIdx), remaining.length - 1);
        setActiveTabId(remaining[nextIndex].id);
      }
    }
  };

  const performCloseAllTabs = () => {
    tabsRef.current.forEach((t) => void closePdfJsDocument(t.pdfDoc));
    setTabs([]);
    setActiveTabId(null);
    setEmbeddedTool(null);
    setReaderBanner(null);
    setError(null);
  };

  const handleCloseTab = async (tabId: string) => {
    const closing = tabs.find((t) => t.id === tabId);
    if (!closing) return;
    if (closing.isDirty || (organizeMode && organizeHasChanges && closing.id === activeTab?.id)) {
      if (organizeMode && organizeHasChanges && closing.id === activeTab?.id) {
        const flushed = await flushOrganizeChangesToTab(closing.id);
        const latest = tabsRef.current.find((t) => t.id === tabId) ?? closing;
        setPendingCloseConfirm({
          type: 'single',
          tab: flushed ? latest : closing,
        });
      } else {
        setPendingCloseConfirm({ type: 'single', tab: closing });
      }
      return;
    }
    if (closing.id === activeTab?.id) setTabOrganizeMode(closing.id, false);
    performCloseTab(tabId);
  };

  const handleCloseAllTabs = () => {
    const dirtyTabs = tabs.filter(
      (t) => t.isDirty || (organizeMode && organizeHasChanges && t.id === activeTab?.id),
    );
    if (dirtyTabs.length > 0) {
      setPendingCloseConfirm({ type: 'all', dirtyTabs });
      return;
    }
    performCloseAllTabs();
  };

  const flushOrganizeChangesToTab = async (
    targetTabId: string,
    markDirty = true,
  ): Promise<Uint8Array | null> => {
    if (!organizeMode || !organizeViewRef.current || activeTab?.id !== targetTabId) {
      return tabsRef.current.find((t) => t.id === targetTabId)?.bytes ?? null;
    }
    const result = await organizeViewRef.current.buildUpdatedBytes();
    if (!result) return null;
    if (!result.hasChanges) return result.bytes;

    await updateSourceTabFromBytes(targetTabId, result.bytes, undefined, markDirty);
    setOrganizeHasChanges(false);
    return result.bytes;
  };

  // Save directly over original file when a writable FileSystemFileHandle exists (no Save As!),
  // otherwise fall back to Save As dialog (triggerSaveAs) and rename generated tabs to savedName.
  const handleSaveTab = async (tab: ReaderTab): Promise<boolean> => {
    if (isSaving) return false;
    setIsSaving(true);
    setError(null);
    try {
      let bytesToSave = tab.bytes;
      if (organizeMode && tab.id === activeTab?.id && organizeHasChanges) {
        const flushed = await flushOrganizeChangesToTab(tab.id, true);
        if (!flushed) return false;
        bytesToSave = flushed;
      }

      if (!tab.isGenerated && tab.fileHandle) {
        const outcome = await overwriteFileWithHandle(
          tab.fileHandle,
          bytesToSave,
          'application/pdf',
        );
        if (outcome === 'saved') {
          setTabs((prev) =>
            prev.map((t) => (t.id === tab.id ? { ...t, bytes: bytesToSave, isDirty: false } : t)),
          );
          if (tab.id === activeTab?.id) {
            organizeViewRef.current?.markSaved();
            setOrganizeHasChanges(false);
          }
          setReaderBanner(`บันทึกทับไฟล์ "${tab.file.name}" เรียบร้อยแล้ว`);
          return true;
        }
        if (outcome === 'cancelled') {
          return false;
        }
      }

      // Save As (for generated/split tabs or when opened without writable handle)
      const { saved, savedName, handle } = await triggerSaveAs(
        bytesToSave,
        tab.file.name,
        'application/pdf',
      );
      if (saved) {
        const nextName = savedName && savedName.trim() ? savedName.trim() : tab.file.name;
        const renamedFile =
          nextName !== tab.file.name
            ? new File([bytesToSave.slice().buffer], nextName, {
                type: 'application/pdf',
                lastModified: Date.now(),
              })
            : tab.file;
        const promotedToNormalTab = Boolean(handle);
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tab.id
              ? {
                  ...t,
                  file: renamedFile,
                  fileHandle: handle ?? t.fileHandle,
                  bytes: bytesToSave,
                  isDirty: false,
                  isGenerated: promotedToNormalTab ? false : t.isGenerated,
                }
              : t,
          ),
        );
        if (tab.id === activeTab?.id) {
          organizeViewRef.current?.markSaved();
          setOrganizeHasChanges(false);
        }
        setReaderBanner(
          promotedToNormalTab
            ? `บันทึกไฟล์ "${nextName}" เรียบร้อยแล้ว (การแก้ไขครั้งถัดไปจะบันทึกทับไฟล์นี้โดยตรง)`
            : `บันทึกไฟล์ "${nextName}" เรียบร้อยแล้ว`,
        );
      }
      return saved;
    } finally {
      setIsSaving(false);
    }
  };

  // Explicit Save As / Download (always prompts for save location)
  const handleDownloadTab = async (tab: ReaderTab): Promise<boolean> => {
    let bytesToSave = tab.bytes;
    if (organizeMode && tab.id === activeTab?.id && organizeHasChanges) {
      const flushed = await flushOrganizeChangesToTab(tab.id, true);
      if (!flushed) return false;
      bytesToSave = flushed;
    }
    const { saved, savedName, handle } = await triggerSaveAs(
      bytesToSave,
      tab.file.name,
      'application/pdf',
    );
    if (saved) {
      if (tab.isGenerated) {
        const nextName = savedName && savedName.trim() ? savedName.trim() : tab.file.name;
        const renamedFile =
          nextName !== tab.file.name
            ? new File([bytesToSave.slice().buffer], nextName, {
                type: 'application/pdf',
                lastModified: Date.now(),
              })
            : tab.file;
        const promotedToNormalTab = Boolean(handle);
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tab.id
              ? {
                  ...t,
                  file: renamedFile,
                  fileHandle: handle ?? t.fileHandle,
                  bytes: bytesToSave,
                  isDirty: false,
                  isGenerated: promotedToNormalTab ? false : t.isGenerated,
                }
              : t,
          ),
        );
        setReaderBanner(
          promotedToNormalTab
            ? `บันทึกไฟล์ "${nextName}" เรียบร้อยแล้ว (การแก้ไขครั้งถัดไปจะบันทึกทับไฟล์นี้โดยตรง)`
            : `บันทึกไฟล์ "${nextName}" เรียบร้อยแล้ว`,
        );
      } else {
        setTabs((prev) =>
          prev.map((t) => (t.id === tab.id ? { ...t, bytes: bytesToSave, isDirty: false } : t)),
        );
      }
      if (tab.id === activeTab?.id) {
        organizeViewRef.current?.markSaved();
        setOrganizeHasChanges(false);
      }
    }
    return saved;
  };

  const handleCloseOrganizeMode = async () => {
    if (!activeTab) return;
    if (organizeHasChanges) {
      const flushed = await flushOrganizeChangesToTab(activeTab.id, true);
      if (!flushed) return;
      setReaderBanner(`อัปเดตลำดับ/การแก้ไขหน้าใน "${activeTab.file.name}" แล้ว (กดบันทึกเพื่อยืนยันการเปลี่ยนแปลง)`);
    }
    setOrganizeHasChanges(false);
    setTabOrganizeMode(activeTab.id, false);
  };

  const handleToggleOrganizeMode = async () => {
    if (!activeTab) return;
    setShowForwardMenu(false);
    setShowZoomMenu(false);
    if (organizeMode) {
      await handleCloseOrganizeMode();
    } else {
      setEmbeddedTool(null);
      setOrganizeHasChanges(false);
      setTabOrganizeMode(activeTab.id, true);
    }
  };

  const handleSwitchTab = async (nextTabId: string) => {
    if (activeTab && nextTabId === activeTab.id) return;
    if (activeTab && organizeMode && organizeHasChanges) {
      await flushOrganizeChangesToTab(activeTab.id, true);
    }
    setOrganizeHasChanges(false);
    setActiveTabId(nextTabId);
  };

  const handleOpenToolInReader = (targetId: ToolId, sourceFile: File, sourceTabId: string) => {
    setShowForwardMenu(false);
    setShowZoomMenu(false);
    setReaderBanner(null);
    if (targetId === 'organize') {
      setEmbeddedTool(null);
      setOrganizeHasChanges(false);
      setTabOrganizeMode(sourceTabId, true);
      return;
    }
    setEmbeddedTool({ toolId: targetId, file: sourceFile, sourceTabId, key: Date.now() });
  };

  const updateSourceTabFromBytes = async (
    sourceTabId: string,
    newBytes: Uint8Array,
    newFilename?: string,
    markDirty = true,
  ): Promise<boolean> => {
    const targetTab = tabsRef.current.find((t) => t.id === sourceTabId);
    if (!targetTab) return false;

    const updatedFile = new File(
      [newBytes.slice().buffer],
      newFilename ?? targetTab.file.name,
      { type: 'application/pdf', lastModified: Date.now() },
    );

    const newDoc = await loadPdfJsDocument(newBytes, { fileName: updatedFile.name });
    const newTotal = newDoc.numPages;
    const loadedThumbs: string[] = [];
    const sizes: Record<number, PageSize> = {};

    for (let p = 1; p <= newTotal; p++) {
      const page = await newDoc.getPage(p);
      const baseVp = page.getViewport({ scale: 1, rotation: page.rotate });
      sizes[p] = { width: baseVp.width, height: baseVp.height };
      const { dataUrl } = await renderPdfJsPageToDataUrl(newDoc, p, 0.42);
      loadedThumbs.push(dataUrl);
    }

    const oldDoc = targetTab.pdfDoc;
    setTabs((prev) =>
      prev.map((t) =>
        t.id === sourceTabId
          ? {
              ...t,
              file: updatedFile,
              bytes: newBytes,
              pdfDoc: newDoc,
              numPages: newTotal,
              currentPage: Math.min(t.currentPage, newTotal),
              thumbs: loadedThumbs,
              pageSizes: sizes,
              isDirty: markDirty,
            }
          : t,
      ),
    );
    void closePdfJsDocument(oldDoc);
    return true;
  };

  const handleEmbeddedToolResult = async (
    result: ReaderToolResultPayload,
    sourceTabId: string,
  ) => {
    const isPdf =
      result.mimeType === 'application/pdf' || result.filename.toLowerCase().endsWith('.pdf');
    const isZip =
      result.mimeType === 'application/zip' || result.filename.toLowerCase().endsWith('.zip');

    let sourceUpdated = false;
    if (result.updatedSource) {
      try {
        sourceUpdated = await updateSourceTabFromBytes(
          sourceTabId,
          result.updatedSource.bytes,
          result.updatedSource.filename,
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? `แยกหน้าสำเร็จ แต่ไม่สามารถอัปเดตเอกสารต้นฉบับได้: ${err.message}`
            : 'แยกหน้าสำเร็จ แต่ไม่สามารถอัปเดตเอกสารต้นฉบับได้',
        );
      }
    }

    if (isPdf) {
      const blobPart = result.data instanceof Blob ? result.data : result.data.slice().buffer;
      const nextFile = new File([blobPart], result.filename, {
        type: 'application/pdf',
        lastModified: Date.now(),
      });
      setEmbeddedTool(null);
      await openFilesAsTabs([nextFile], { markDirty: true, isGenerated: true });
      setReaderBanner(
        sourceUpdated
          ? `เปิดแท็บใหม่ "${result.filename}" (บันทึกแบบ Save As) และลบหน้าที่แยกออกจากเอกสารเดิมแล้ว`
          : `เปิดแท็บใหม่ "${result.filename}" แล้ว (แท็บแยกไฟล์จะบันทึกแบบ Save As ไม่ทับไฟล์เดิม)`,
      );
      return;
    }

    if (isZip) {
      try {
        const zip = await JSZip.loadAsync(result.data);
        const pdfEntries = Object.values(zip.files)
          .filter((entry) => !entry.dir && entry.name.toLowerCase().endsWith('.pdf'))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

        if (pdfEntries.length > 0 && pdfEntries.length <= 12) {
          const extractedFiles: File[] = [];
          for (const entry of pdfEntries) {
            const bytes = await entry.async('uint8array');
            const baseName = entry.name.split('/').pop() || entry.name;
            extractedFiles.push(
              new File([bytes.slice().buffer], baseName, {
                type: 'application/pdf',
                lastModified: Date.now(),
              }),
            );
          }
          setEmbeddedTool(null);
          await openFilesAsTabs(extractedFiles, { markDirty: true, isGenerated: true });
          setReaderBanner(
            sourceUpdated
              ? `เปิดแท็บใหม่ ${extractedFiles.length} ไฟล์ (บันทึกแบบ Save As) และลบหน้าที่แยกออกจากเอกสารเดิมแล้ว`
              : `เปิดแท็บใหม่ ${extractedFiles.length} ไฟล์แล้ว (แท็บแยกไฟล์จะบันทึกแบบ Save As ไม่ทับไฟล์เดิม)`,
          );
        } else if (sourceUpdated) {
          setReaderBanner(
            'ลบหน้าที่แยกออกจากเอกสารเดิมแล้ว (กรุณาดาวน์โหลดไฟล์ผลลัพธ์ด้านล่างและบันทึกเอกสารเดิมก่อนปิด)',
          );
        }
      } catch {
        // Keep embedded tool download box visible if archive inspection fails
      }
    }
  };

  const handleViewportScroll = () => {
    if (!activeTab || activeTab.viewMode !== 'scroll' || !viewportRef.current) return;
    if (performance.now() < programmaticScrollUntilRef.current) return;

    const container = viewportRef.current;
    const targetY = container.scrollTop + container.clientHeight * 0.35;

    let closestPage = activeTab.currentPage;
    let closestDist = Infinity;

    for (let p = 1; p <= activeTab.numPages; p++) {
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

    if (closestPage !== activeTab.currentPage) {
      updateActiveTab((t) => ({ ...t, currentPage: closestPage }));
    }
  };

  const scrollToAlignedPage = (pageNum: number) => {
    window.setTimeout(() => {
      programmaticScrollUntilRef.current = performance.now() + 500;
      scrollWrapperRefs.current[pageNum]?.scrollIntoView({
        behavior: 'auto',
        block: 'start',
      });
    }, 40);
  };

  const applyCustomZoom = (nextZoom: number) => {
    if (!activeTab) return;
    const clamped = Math.max(0.25, Math.min(3.0, Number(nextZoom.toFixed(2))));
    const wasSingle = activeTab.viewMode === 'single';
    const pageToAlign = activeTab.currentPage;
    updateActiveTab((t) => ({
      ...t,
      viewMode: 'scroll',
      scrollFitMode: 'custom',
      scrollCustomZoom: clamped,
    }));
    if (wasSingle) {
      scrollToAlignedPage(pageToAlign);
    }
  };

  const handleSelectMode = (mode: ViewMode) => {
    if (!activeTab || mode === activeTab.viewMode) return;
    const pageToAlign = activeTab.currentPage;
    updateActiveTab((t) =>
      mode === 'single'
        ? { ...t, viewMode: 'single', singleFitMode: 'fit-page' }
        : { ...t, viewMode: 'scroll' },
    );

    if (mode === 'single') {
      if (viewportRef.current) viewportRef.current.scrollTop = 0;
    } else {
      scrollToAlignedPage(pageToAlign);
    }
  };

  const handleSelectZoomOption = (option: FitMode | number) => {
    setShowZoomMenu(false);
    if (!activeTab) return;
    if (typeof option === 'number') {
      applyCustomZoom(option);
      return;
    }
    if (option === 'fit-page') {
      updateActiveTab((t) => ({
        ...t,
        viewMode: 'single',
        singleFitMode: 'fit-page',
      }));
      if (viewportRef.current) viewportRef.current.scrollTop = 0;
      return;
    }
    const wasSingle = activeTab.viewMode === 'single';
    const pageToAlign = activeTab.currentPage;
    updateActiveTab((t) => ({
      ...t,
      viewMode: 'scroll',
      scrollFitMode: option,
    }));
    if (wasSingle) {
      scrollToAlignedPage(pageToAlign);
    }
  };

  const handlePrint = () => {
    if (!activeTab) return;
    const blob = new Blob([activeTab.bytes.slice().buffer], { type: 'application/pdf' });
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
        void triggerDownload(
          activeTab.bytes,
          activeTab.file.name || 'document.pdf',
          'application/pdf',
        );
      }
      setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
        URL.revokeObjectURL(url);
      }, 60000);
    };
  };

  if (!activeTab) {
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
          multiple
          category={tool.category}
          title="ลากไฟล์ PDF มาวางที่นี่เพื่อเปิดอ่านเอกสาร (เลือกได้หลายไฟล์พร้อมกัน)"
          subtitle="รองรับการเปิดอ่านหลายไฟล์แบบแยกแท็บ จัดระเบียบหน้า และกดบันทึกทับไฟล์เดิมได้ทันที"
          onFilesSelected={openFilesAsTabs}
          onBrowseClick={handleBrowseWithHandle}
        />
      </ToolWorkspaceLayout>
    );
  }

  const activeFitMode =
    activeTab.viewMode === 'single' ? activeTab.singleFitMode : activeTab.scrollFitMode;

  return (
    <div
      onDragOver={(e) => {
        if (embeddedTool) return;
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setIsDraggingOverReader(true);
        }
      }}
      onDragLeave={(e) => {
        if (embeddedTool) return;
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDraggingOverReader(false);
        }
      }}
      onDrop={(e) => {
        if (embeddedTool) return;
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setIsDraggingOverReader(false);
          void openFilesAsTabs(Array.from(e.dataTransfer.files));
        }
      }}
      className="h-[calc(100vh-4rem)] w-full flex flex-col bg-[#70757c] overflow-hidden relative"
    >
      {/* Hidden input for adding more PDF tabs */}
      <input
        ref={addFileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          if (picked.length > 0) {
            void openFilesAsTabs(picked);
          }
          e.target.value = '';
        }}
      />

      {/* Document Tabs Strip (Multi-PDF Reading) */}
      <div className="bg-[#e9ecef] border-b border-slate-300 px-2 pt-1.5 flex items-end gap-1 overflow-x-auto shrink-0">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab.id;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              onClick={() => void handleSwitchTab(tab.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  void handleSwitchTab(tab.id);
                }
              }}
              title={`${tab.file.name} (${tab.numPages} หน้า · ${formatFileSize(tab.file.size)})${
                tab.isGenerated
                  ? ' — แท็บจากการแยกไฟล์ (บันทึกแบบ Save As)'
                  : tab.fileHandle
                    ? ' — เปิดจากไฟล์ (บันทึกทับไฟล์เดิมได้)'
                    : ''
              }${
                tab.isDirty || (organizeHasChanges && isActive)
                  ? ' — มีการแก้ไขที่ยังไม่ได้บันทึก'
                  : ''
              }`}
              className={`group flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 text-xs rounded-t-lg border-t border-x transition-colors cursor-pointer shrink-0 select-none ${
                isActive
                  ? 'bg-[#f8f9fa] text-slate-900 border-slate-300 font-semibold -mb-px pb-[7px] z-10'
                  : 'bg-[#dde1e6] hover:bg-[#e5e8ec] text-slate-600 border-transparent'
              }`}
            >
              <FileText
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? 'text-[#F05A3C]' : 'text-slate-500'
                }`}
              />
              {(tab.isDirty || (organizeHasChanges && isActive)) && (
                <span
                  title="ยังไม่ได้บันทึกไฟล์"
                  className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                />
              )}
              <span className="truncate max-w-[140px] sm:max-w-[190px]">{tab.file.name}</span>
              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                {tab.numPages}น.
              </span>
              <button
                type="button"
                aria-label={`ปิด ${tab.file.name}`}
                title={`ปิดแท็บ ${tab.file.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleCloseTab(tab.id);
                }}
                className="p-0.5 rounded hover:bg-slate-300/70 text-slate-400 hover:text-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => {
            const result = handleBrowseWithHandle();
            if (typeof result === 'boolean') {
              if (!result) addFileInputRef.current?.click();
              return;
            }
            void result.then((handled) => {
              if (!handled) addFileInputRef.current?.click();
            });
          }}
          disabled={isAddingTabs}
          title="เปิดไฟล์ PDF เพิ่มในแท็บใหม่"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 mb-0.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-white/80 rounded-md transition-colors shrink-0 cursor-pointer disabled:opacity-50"
        >
          {isAddingTabs ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F05A3C]" />
          ) : (
            <Plus className="w-3.5 h-3.5 text-[#F05A3C]" />
          )}
          <span>{isAddingTabs ? 'กำลังเปิด...' : 'เปิดไฟล์เพิ่ม'}</span>
        </button>

        {tabs.length > 1 && (
          <button
            type="button"
            onClick={handleCloseAllTabs}
            title="ปิดแท็บทั้งหมด"
            className="ml-auto px-2 py-1.5 mb-0.5 text-[11px] font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors shrink-0 cursor-pointer"
          >
            ปิดทั้งหมด
          </button>
        )}
      </div>

      {/* Compact Adobe-Style Reader Toolbar */}
      <div className="bg-[#f8f9fa] border-b border-slate-300 px-2.5 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 z-20">
        {/* Left: Sidebar toggle + Active file summary */}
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

          <span className="hidden md:inline text-xs font-mono text-slate-500 tabular-nums px-1">
            {activeTab.numPages} หน้า · {formatFileSize(activeTab.file.size)}
          </span>
        </div>

        {/* Center: Page Nav + Zoom + Reading Mode + Rotate */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Page Navigation */}
          <div className="flex items-center gap-0.5 bg-white border border-slate-300 rounded-md px-1 py-0.5">
            <button
              type="button"
              disabled={activeTab.currentPage <= 1}
              onClick={() => handleJumpPage(activeTab.currentPage - 1)}
              className="p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-30 rounded cursor-pointer"
              title="หน้าก่อนหน้า"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={activeTab.currentPage >= activeTab.numPages}
              onClick={() => handleJumpPage(activeTab.currentPage + 1)}
              className="p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-30 rounded cursor-pointer"
              title="หน้าถัดไป"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Number(pageInput);
                if (Number.isFinite(parsed) && parsed >= 1 && parsed <= activeTab.numPages) {
                  handleJumpPage(Math.floor(parsed));
                } else {
                  setPageInput(String(activeTab.currentPage));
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
                  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= activeTab.numPages) {
                    handleJumpPage(Math.floor(parsed));
                  } else {
                    setPageInput(String(activeTab.currentPage));
                  }
                }}
                className="w-9 text-center py-0.5 border border-slate-300 rounded text-xs font-mono bg-white focus:outline-none focus:border-[#F05A3C]"
              />
              <span className="text-slate-500">/ {activeTab.numPages}</span>
            </form>
          </div>

          {/* Zoom Controls + Fit Dropdown */}
          <div
            className="relative flex items-center bg-white border border-slate-300 rounded-md p-0.5"
            ref={zoomMenuRef}
          >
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
                    activeFitMode === 'fit-page'
                      ? 'text-[#F05A3C] font-semibold bg-orange-50/70'
                      : 'text-slate-700'
                  }`}
                >
                  <span>พอดีหน้าต่าง</span>
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectZoomOption('fit-width')}
                  className={`w-full flex items-center justify-between px-3 py-1.5 text-left hover:bg-slate-50 cursor-pointer ${
                    activeFitMode === 'fit-width'
                      ? 'text-[#F05A3C] font-semibold bg-orange-50/70'
                      : 'text-slate-700'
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

          {/* Reading Mode Toggle */}
          <div className="inline-flex items-center bg-slate-200/70 p-0.5 rounded-md border border-slate-300">
            <button
              type="button"
              onClick={() => handleSelectMode('single')}
              title="โหมดทีละหน้า (พอดีหน้าต่าง และเลื่อนเมาส์เพื่อเปลี่ยนหน้า)"
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeTab.viewMode === 'single'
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
                activeTab.viewMode === 'scroll'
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
            onClick={() =>
              updateActiveTab((t) => ({ ...t, rotationOffset: (t.rotationOffset + 90) % 360 }))
            }
            title="หมุนมุมมอง 90°"
            className="p-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-md cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right: Organize Pages Toggle, Save (overwrite), Save As, Print, Forward */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleToggleOrganizeMode()}
            title={
              organizeMode
                ? 'ปิดโหมดจัดระเบียบหน้าเพื่อกลับสู่โหมดอ่าน'
                : 'เปิดโหมดจัดระเบียบหน้า PDF ภายในหน้านี้'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              organizeMode
                ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">จัดระเบียบ PDF</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            title="พิมพ์เอกสาร"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-md cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={isSaving || !activeTabHasUnsaved}
            onClick={() => void handleSaveTab(activeTab)}
            title={
              !activeTabHasUnsaved
                ? 'ยังไม่มีการแก้ไขไฟล์'
                : activeTab.isGenerated
                  ? 'แท็บจากการแยกไฟล์: บันทึกแบบเลือกตำแหน่งจัดเก็บใหม่ (Save As) จะไม่ทับไฟล์เดิม'
                  : activeTab.fileHandle
                    ? 'บันทึกไฟล์ทับต้นฉบับโดยตรง (Ctrl+S)'
                    : 'บันทึกไฟล์ PDF (เลือกตำแหน่งจัดเก็บ / Save As)'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
              activeTabHasUnsaved
                ? 'bg-[#F05A3C] hover:bg-[#e0482a] disabled:opacity-60 text-white cursor-pointer'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed'
            }`}
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <HardDrive className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">บันทึก</span>
            {activeTabHasUnsaved && (
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full bg-amber-300 ring-1 ring-white/80 shrink-0"
              />
            )}
          </button>

          {!activeTab.isGenerated && (
            <button
              type="button"
              onClick={() => void handleDownloadTab(activeTab)}
              title="บันทึกสำเนาเป็นไฟล์ใหม่ (Save As)"
              aria-label="บันทึกสำเนาเป็นไฟล์ใหม่ (Save As)"
              className="inline-flex items-center justify-center p-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

          <div
            className="relative flex items-center gap-1 pl-1 border-l border-slate-300"
            ref={forwardMenuRef}
          >
            <span className="hidden xl:inline text-xs font-medium text-slate-600 whitespace-nowrap">
              เครื่องมือ PDF:
            </span>
            <button
              type="button"
              aria-expanded={showForwardMenu}
              title="ใช้งานเครื่องมือ PDF กับไฟล์ในแท็บนี้โดยตรง (ผลลัพธ์จะเปิดในแท็บใหม่)"
              onClick={() => setShowForwardMenu((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                showForwardMenu
                  ? 'bg-orange-50 text-[#F05A3C] border-orange-300'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Wrench className="w-3.5 h-3.5 text-[#F05A3C]" />
              <span className="xl:hidden">เครื่องมือ</span>
              <span className="hidden xl:inline">จัดการ / แก้ไข</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform ${showForwardMenu ? 'rotate-180' : ''}`}
              />
            </button>

            {showForwardMenu && (
              <div className="absolute right-0 top-full mt-1.5 w-64 max-h-80 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl py-2 z-40">
                <p className="px-3 pb-1.5 mb-1 text-[11px] text-slate-500 border-b border-slate-100">
                  เลือกเครื่องมือใช้งานทันที (ผลลัพธ์จะเปิดขึ้นแท็บใหม่)
                </p>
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
                          onClick={() =>
                            handleOpenToolInReader(targetTool.id, activeTab.file, activeTab.id)
                          }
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
        </div>
      </div>

      {/* Inline error notice */}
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

      {/* Result tab notice */}
      {readerBanner && (
        <div
          role="status"
          className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="truncate">{readerBanner}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {activeTabHasUnsaved && (
              <button
                type="button"
                onClick={() => void handleSaveTab(activeTab)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold transition-colors cursor-pointer"
              >
                <HardDrive className="w-3 h-3" />
                <span>บันทึก</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setReaderBanner(null)}
              className="text-emerald-700 font-semibold hover:underline px-1 cursor-pointer"
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      {/* Main Body: Inline Organize Pages Mode OR Reading Viewport */}
      {organizeMode ? (
        <ReaderOrganizeView
          key={activeTab.id}
          ref={organizeViewRef}
          tabId={activeTab.id}
          fileName={activeTab.file.name}
          initialBytes={activeTab.bytes}
          initialThumbs={activeTab.thumbs}
          initialPageSizes={activeTab.pageSizes}
          initialPage={activeTab.currentPage}
          canOverwrite={!activeTab.isGenerated && Boolean(activeTab.fileHandle)}
          isGenerated={Boolean(activeTab.isGenerated)}
          isDirty={Boolean(activeTab.isDirty)}
          onHasChangesChange={setOrganizeHasChanges}
          onSaveClick={() => {
            void handleSaveTab(activeTab);
          }}
          onClose={handleCloseOrganizeMode}
          onError={setError}
          onExtractFiles={async (extractedFiles, { deletedFromSource, updatedSourceBytes }) => {
            const sourceTabId = activeTab.id;
            if (deletedFromSource && updatedSourceBytes) {
              await updateSourceTabFromBytes(sourceTabId, updatedSourceBytes, undefined, true);
            } else if (organizeHasChanges) {
              await flushOrganizeChangesToTab(sourceTabId, true);
            }
            // Keep source tab in Organize mode (isOrganizing stays true) while new extracted tab opens in Reader mode
            setTabOrganizeMode(sourceTabId, true);
            await openFilesAsTabs(extractedFiles, { markDirty: true, isGenerated: true });
            setOrganizeHasChanges(false);
            setReaderBanner(
              deletedFromSource
                ? `เปิดแท็บใหม่ ${extractedFiles.length} ไฟล์ (บันทึกแบบ Save As) และลบหน้าที่แยกออกจากเอกสารเดิมแล้ว`
                : `เปิดแท็บใหม่ ${extractedFiles.length} ไฟล์แล้ว (แท็บแยกไฟล์จะบันทึกแบบ Save As ไม่ทับไฟล์เดิม)`,
            );
          }}
        />
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden relative">
          {showSidebar && (
            <aside className="w-44 sm:w-52 bg-slate-100 border-r border-slate-300 overflow-y-auto p-2.5 space-y-2.5 shrink-0">
              <div className="px-1 py-0.5 text-[11px] font-semibold text-slate-500 flex items-center justify-between">
                <span>สารบัญหน้า</span>
                <span className="font-mono">{activeTab.numPages} หน้า</span>
              </div>
              {activeTab.thumbs.map((src, idx) => {
                const pageNum = idx + 1;
                const active = pageNum === activeTab.currentPage;
                return (
                  <button
                    key={`${activeTab.id}-thumb-${pageNum}`}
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

          {/* Left Edge Toggle Handle */}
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
            {activeTab.viewMode === 'single' ? (
              <div
                key={`${activeTab.id}-single`}
                className="min-h-full min-w-full flex items-center justify-center p-3 sm:p-4"
              >
                <canvas
                  ref={singleCanvasRef}
                  className="bg-white shadow-[0_8px_28px_rgba(0,0,0,0.35)] block max-w-none"
                />
              </div>
            ) : (
              <div
                key={`${activeTab.id}-scroll`}
                className="min-h-full w-fit min-w-full flex flex-col items-center gap-4 py-4 px-4 mx-auto"
              >
                {Array.from({ length: activeTab.numPages }).map((_, idx) => {
                  const pageNum = idx + 1;
                  const rotated = getRotatedPageSize(activeTab, pageNum);
                  const cssW = Math.max(1, Math.round(rotated.width * effectiveZoom));
                  const cssH = Math.max(1, Math.round(rotated.height * effectiveZoom));

                  return (
                    <div
                      key={`${activeTab.id}-p-${pageNum}`}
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
                        หน้า {pageNum} / {activeTab.numPages}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Embedded Tool Overlay (keeps all open reader tabs intact) */}
      {embeddedTool && embeddedToolDef && (
        <div className="absolute inset-0 z-30 bg-slate-50 overflow-y-auto">
          <ToolNavigationContext.Provider
            value={{
              isInsideReader: true,
              onBackToReader: () => setEmbeddedTool(null),
              onReaderResult: (res) => {
                void handleEmbeddedToolResult(res, embeddedTool.sourceTabId);
              },
              forwardFile: (nextId, nextFile) => {
                if (nextId === 'pdf-reader') {
                  setEmbeddedTool(null);
                  void openFilesAsTabs([nextFile], { markDirty: true, isGenerated: true });
                } else {
                  setEmbeddedTool({
                    toolId: nextId,
                    file: nextFile,
                    sourceTabId: embeddedTool.sourceTabId,
                    key: Date.now(),
                  });
                }
              },
            }}
          >
            <ToolRunner
              key={embeddedTool.key}
              tool={embeddedToolDef}
              onBack={() => setEmbeddedTool(null)}
              initialFile={embeddedTool.file}
            />
          </ToolNavigationContext.Provider>
        </div>
      )}

      {/* Unsaved Changes Confirmation Modal (Tab Close / Close All) */}
      {pendingCloseConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setPendingCloseConfirm(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  มีไฟล์ที่แก้ไขแล้วยังไม่ได้บันทึก
                </h3>
                {pendingCloseConfirm.type === 'single' ? (
                  <p className="mt-1 text-sm text-slate-600 break-words">
                    ไฟล์{' '}
                    <span className="font-semibold text-slate-900">
                      "{pendingCloseConfirm.tab.file.name}"
                    </span>{' '}
                    มีการแก้ไขหรือแยกหน้าไว้และยังไม่ได้บันทึก หากปิดแท็บข้อมูลที่แก้ไขจะสูญหาย
                  </p>
                ) : (
                  <div className="mt-1 text-sm text-slate-600 space-y-1.5">
                    <p>
                      มีไฟล์ที่แก้ไขแล้วยังไม่ได้บันทึกจำนวน{' '}
                      <span className="font-semibold text-slate-900">
                        {pendingCloseConfirm.dirtyTabs.length}
                      </span>{' '}
                      ไฟล์ หากปิดทั้งหมดข้อมูลที่ยังไม่บันทึกจะสูญหาย:
                    </p>
                    <ul className="list-disc pl-5 text-xs text-slate-700 max-h-24 overflow-y-auto space-y-0.5">
                      {pendingCloseConfirm.dirtyTabs.map((t) => (
                        <li key={t.id} className="truncate">
                          {t.file.name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingCloseConfirm(null)}
                className="px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingCloseConfirm;
                  setPendingCloseConfirm(null);
                  if (target.type === 'single') {
                    performCloseTab(target.tab.id);
                  } else {
                    performCloseAllTabs();
                  }
                }}
                className="px-3.5 py-2 text-xs sm:text-sm font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg cursor-pointer"
              >
                ปิดโดยไม่บันทึก
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = pendingCloseConfirm;
                  setPendingCloseConfirm(null);
                  if (target.type === 'single') {
                    const saved = await handleSaveTab(target.tab);
                    if (saved) {
                      setTabOrganizeMode(target.tab.id, false);
                      performCloseTab(target.tab.id);
                    }
                  } else {
                    const savedIds = new Set<string>();
                    let allSaved = true;
                    for (const t of target.dirtyTabs) {
                      const saved = await handleSaveTab(t);
                      if (!saved) {
                        allSaved = false;
                        break;
                      }
                      savedIds.add(t.id);
                    }
                    if (savedIds.size > 0) {
                      setTabs((prev) =>
                        prev.map((t) => (savedIds.has(t.id) ? { ...t, isDirty: false } : t)),
                      );
                    }
                    if (allSaved) {
                      performCloseAllTabs();
                    }
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs cursor-pointer"
              >
                <HardDrive className="w-4 h-4" />
                <span>
                  {pendingCloseConfirm.type === 'single'
                    ? 'บันทึกและปิดแท็บ'
                    : 'บันทึกทั้งหมดแล้วปิด'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drag & drop overlay when dragging files over open reader */}
      {isDraggingOverReader && !embeddedTool && (
        <div className="absolute inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-6 pointer-events-none">
          <div className="bg-white border-2 border-dashed border-[#F05A3C] rounded-2xl px-8 py-6 shadow-2xl flex flex-col items-center gap-2 text-center">
            <UploadCloud className="w-8 h-8 text-[#F05A3C]" />
            <p className="text-sm sm:text-base font-bold text-slate-900">
              วางไฟล์ PDF เพื่อเปิดอ่านในแท็บใหม่
            </p>
            <p className="text-xs text-slate-500">สามารถวางหลายไฟล์พร้อมกันได้</p>
          </div>
        </div>
      )}
    </div>
  );
}
