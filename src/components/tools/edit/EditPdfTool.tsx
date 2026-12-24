import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowRight,
  Bold,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Eraser,
  FilePenLine,
  Hand,
  Highlighter,
  ImagePlus,
  Italic,
  KeyRound,
  Loader2,
  Maximize2,
  Minus,
  MoveHorizontal,
  PanelLeft,
  Pencil,
  PenTool,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  ScanText,
  Shapes,
  Signature,
  Sparkles,
  Square,
  Strikethrough,
  Trash2,
  Triangle,
  Type,
  Underline,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { rgb } from 'pdf-lib';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  dataUrlToUint8Array,
  loadPdfJsDocument,
  loadPdfLibDocument,
  PdfJsDoc,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  stripExtension,
} from '../../../utils/pdfCore';
import {
  buildSmoothSvgPath,
  NormalizedPoint,
  renderDrawingToPng,
  renderShapeToPng,
  SHAPE_COLOR_PRESETS,
  ShapeKind,
} from '../../../utils/pdfShapes';
import {
  CUSTOM_FONTS_STORAGE_KEY,
  CustomUploadedFont,
  DetectedTextBlock,
  FONT_FAMILY_OPTIONS,
  TEXT_BG_PRESETS,
  TEXT_COLOR_PRESETS,
  TextAlign,
  TextDetectGranularity,
  TextFontKey,
  createCustomFontFromFile,
  detectPageTextBlocks,
  detectScannedTextBlocksWithGemini,
  getFontCss,
  hexToRgb01,
  loadSavedCustomFonts,
  registerCustomFontFace,
  renderRichTextToPng,
} from '../../../utils/pdfTextDetect';
import { FileDropzone } from '../../FileDropzone';
import { GeminiApiKeyModal } from '../../GeminiApiKeyModal';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { useInitialFile } from '../../../hooks/useInitialFile';
import { useToolNavigation } from '../../../contexts/ToolNavigationContext';
import {
  GeminiOcrError,
  getSavedGeminiApiKey,
  hasGeminiApiKey,
} from '../../../utils/geminiKeyStorage';

type OverlayItem =
  | {
      id: string;
      kind: 'text';
      pageNumber: number;
      xPct: number; // 0..1 from left
      yPct: number; // 0..1 from top
      text: string;
      fontFamily: TextFontKey;
      fontSize: number;
      color: string;
      bgColor: string | null;
      bold: boolean;
      italic: boolean;
      underline: boolean;
      strikethrough: boolean;
      align: TextAlign;
      opacity: number;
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
    }
  | {
      id: string;
      kind: 'shape';
      pageNumber: number;
      shape: ShapeKind;
      xPct: number;
      yPct: number;
      wPct: number;
      hPct: number;
      fillColor: string | null;
      strokeColor: string | null;
      strokeWidth: number;
      opacity: number;
      rotation: number;
    }
  | {
      id: string;
      kind: 'drawing';
      pageNumber: number;
      xPct: number;
      yPct: number;
      wPct: number;
      hPct: number;
      points: NormalizedPoint[];
      strokeColor: string;
      strokeWidth: number;
      opacity: number;
      rotation: number;
    };

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

interface SavedSignature {
  id: string;
  dataUrl: string;
  aspect: number;
  label: string;
  createdAt: number;
}

interface EditorSnapshot {
  overlays: OverlayItem[];
  detectedByPage: Record<number, DetectedTextBlock[]>;
}

const MAX_HISTORY = 50;
const SAVED_SIGNATURES_KEY = 'my-pdf-toolkit-saved-signatures-v1';

function loadSavedSignaturesFromStorage(): SavedSignature[] {
  try {
    const raw = localStorage.getItem(SAVED_SIGNATURES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedSignature =>
        item &&
        typeof item.id === 'string' &&
        typeof item.dataUrl === 'string' &&
        item.dataUrl.startsWith('data:image/') &&
        typeof item.aspect === 'number' &&
        typeof item.label === 'string',
    );
  } catch {
    return [];
  }
}

export function EditPdfTool({ tool, onBack, initialFile }: Props) {
  const nav = useToolNavigation();
  const isInsideReader = Boolean(nav?.isInsideReader);

  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [pagePreviewUrl, setPagePreviewUrl] = useState<string | null>(null);
  const [pagePtSize, setPagePtSize] = useState<{ width: number; height: number }>({
    width: 595,
    height: 842,
  });
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [showThumbSidebar, setShowThumbSidebar] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [zoomMode, setZoomMode] = useState<'fitWidth' | 'fitPage' | 'custom'>('fitWidth');
  const [customZoom, setCustomZoom] = useState(1);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 820,
    height: 600,
  });
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);

  const pdfJsRef = useRef<PdfJsDoc | null>(null);
  const pagePreviewCacheRef = useRef<
    Map<number, { dataUrl: string; width: number; height: number }>
  >(new Map());
  const detectedPagesLoadedRef = useRef<Set<number>>(new Set());
  const viewportRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);

  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Detected PDF text blocks state (for direct inline edit & delete)
  const [detectedByPage, setDetectedByPage] = useState<Record<number, DetectedTextBlock[]>>({});
  const [detectGranularity, setDetectGranularity] = useState<TextDetectGranularity>('word');
  const detectGranularityRef = useRef<TextDetectGranularity>(detectGranularity);
  detectGranularityRef.current = detectGranularity;
  const [selectedDetectedId, setSelectedDetectedId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [isDetectingText, setIsDetectingText] = useState(false);
  const [isOcrScanning, setIsOcrScanning] = useState(false);
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [apiKeyModalReason, setApiKeyModalReason] = useState<string | null>(null);
  const [hasSavedApiKey, setHasSavedApiKey] = useState(() => hasGeminiApiKey());
  const pendingOcrAfterKeyRef = useRef(false);
  const [textPopover, setTextPopover] = useState<'color' | 'bg' | 'opacity' | null>(null);
  const textBarRef = useRef<HTMLDivElement>(null);
  const editorHeaderRef = useRef<HTMLDivElement>(null);
  const [editorHeaderHeight, setEditorHeaderHeight] = useState(96);

  useEffect(() => {
    const el = editorHeaderRef.current;
    if (!el) return;
    const updateHeight = () => {
      setEditorHeaderHeight(el.getBoundingClientRect().height);
    };
    updateHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [file]);

  // Undo / Redo history stacks & refs (prevents stale closures in drag/keyboard handlers)
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const overlaysRef = useRef<OverlayItem[]>(overlays);
  overlaysRef.current = overlays;
  const detectedByPageRef = useRef<Record<number, DetectedTextBlock[]>>(detectedByPage);
  detectedByPageRef.current = detectedByPage;
  const undoStackRef = useRef<EditorSnapshot[]>(undoStack);
  undoStackRef.current = undoStack;
  const redoStackRef = useRef<EditorSnapshot[]>(redoStack);
  redoStackRef.current = redoStack;
  const preDragSnapshotRef = useRef<EditorSnapshot | null>(null);
  const preResizeSnapshotRef = useRef<{ snapshot: EditorSnapshot; changed: boolean } | null>(null);
  const typingSnapshotIdRef = useRef<string | null>(null);

  // Custom uploaded fonts (.ttf / .otf / .woff / .woff2)
  const [customFonts, setCustomFonts] = useState<CustomUploadedFont[]>(() =>
    loadSavedCustomFonts(),
  );
  const customFontsRef = useRef<CustomUploadedFont[]>(customFonts);
  customFontsRef.current = customFonts;
  const [showFontModal, setShowFontModal] = useState(false);
  const [fontUploadError, setFontUploadError] = useState<string | null>(null);
  const [isFontUploading, setIsFontUploading] = useState(false);

  // Shape & Freehand drawing tool state
  const [editorMode, setEditorMode] = useState<'select' | 'edit-text' | 'draw'>('select');
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [colorPopover, setColorPopover] = useState<'fill' | 'stroke' | null>(null);
  const [opacityMenuOpen, setOpacityMenuOpen] = useState(false);
  const [defaultShapeFill, setDefaultShapeFill] = useState<string | null>(null);
  const [defaultShapeStroke, setDefaultShapeStroke] = useState<string | null>('#ef4444');
  const [defaultStrokeColor, setDefaultStrokeColor] = useState('#ef4444');
  const [defaultStrokeWidth, setDefaultStrokeWidth] = useState(3);
  const [defaultOpacity, setDefaultOpacity] = useState(1);
  const [activeDrawPtsPx, setActiveDrawPtsPx] = useState<NormalizedPoint[] | null>(null);
  const shapeMenuRef = useRef<HTMLDivElement>(null);
  const styleBarRef = useRef<HTMLDivElement>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);

  // Text creator & default styling state
  const [newText, setNewText] = useState('ข้อความตัวอย่าง');
  const [newFontFamily, setNewFontFamily] = useState<TextFontKey>('th-sarabun');
  const [newFontSize, setNewFontSize] = useState(16);
  const [newColor, setNewColor] = useState('#0f172a');
  const [newBgColor, setNewBgColor] = useState<string | null>(null);
  const [newBold, setNewBold] = useState(false);
  const [newItalic, setNewItalic] = useState(false);
  const [newUnderline, setNewUnderline] = useState(false);
  const [newStrikethrough, setNewStrikethrough] = useState(false);
  const [newAlign, setNewAlign] = useState<TextAlign>('left');
  const [newTextOpacity, setNewTextOpacity] = useState(1);

  // Signature pad & PNG library state
  const [showSigPad, setShowSigPad] = useState(false);
  const [sigTab, setSigTab] = useState<'draw' | 'upload' | 'saved'>('draw');
  const [sigColor, setSigColor] = useState('#0f172a');
  const [hasDrawnStroke, setHasDrawnStroke] = useState(false);
  const [saveForReuse, setSaveForReuse] = useState(true);
  const [uploadedSigRawUrl, setUploadedSigRawUrl] = useState<string | null>(null);
  const [uploadedSigProcessedUrl, setUploadedSigProcessedUrl] = useState<string | null>(null);
  const [uploadedSigAspect, setUploadedSigAspect] = useState(0.4);
  const [uploadedSigLabel, setUploadedSigLabel] = useState('ลายเซ็น PNG');
  const [removeWhiteBg, setRemoveWhiteBg] = useState(false);
  const [savedSignatures, setSavedSignatures] = useState<SavedSignature[]>(() =>
    loadSavedSignaturesFromStorage(),
  );
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingSigRef = useRef(false);

  // Dragging state on stage (shared for overlays & detected text blocks)
  const stageRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    targetType: 'overlay' | 'detected';
    id: string;
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
    moved: boolean;
  } | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);

  useEffect(() => {
    if (customFonts.length > 0) {
      void Promise.all(customFonts.map((f) => registerCustomFontFace(f).catch(() => {})));
    }
    return () => {
      void closePdfJsDocument(pdfJsRef.current);
    };
  }, []);

  const captureSnapshot = (): EditorSnapshot => ({
    overlays: overlaysRef.current,
    detectedByPage: detectedByPageRef.current,
  });

  const pushUndoSnapshot = (snap?: EditorSnapshot) => {
    const entry = snap ?? captureSnapshot();
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), entry]);
    setRedoStack([]);
    typingSnapshotIdRef.current = null;
  };

  const ensureSessionSnapshot = (sessionId: string) => {
    if (typingSnapshotIdRef.current === sessionId) return;
    pushUndoSnapshot();
    typingSnapshotIdRef.current = sessionId;
  };

  const handleUndo = () => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const target = stack[stack.length - 1];
    const currentSnap = captureSnapshot();
    setUndoStack(stack.slice(0, -1));
    setRedoStack([...redoStackRef.current.slice(-(MAX_HISTORY - 1)), currentSnap]);
    setOverlays(target.overlays);
    setDetectedByPage(target.detectedByPage);
    setEditingTextId(null);
    typingSnapshotIdRef.current = null;
    setResult(null);
  };

  const handleRedo = () => {
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    const target = stack[stack.length - 1];
    const currentSnap = captureSnapshot();
    setRedoStack(stack.slice(0, -1));
    setUndoStack([...undoStackRef.current.slice(-(MAX_HISTORY - 1)), currentSnap]);
    setOverlays(target.overlays);
    setDetectedByPage(target.detectedByPage);
    setEditingTextId(null);
    typingSnapshotIdRef.current = null;
    setResult(null);
  };

  const persistCustomFonts = (next: CustomUploadedFont[]) => {
    setCustomFonts(next);
    try {
      localStorage.setItem(CUSTOM_FONTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      setFontUploadError('พื้นที่จัดเก็บฟอนต์ในเบราว์เซอร์เต็ม กรุณาลบฟอนต์เก่าบางรายการออกก่อน');
    }
  };

  const handleUploadCustomFonts = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFontUploadError(null);
    setIsFontUploading(true);
    try {
      const added: CustomUploadedFont[] = [];
      for (const f of Array.from(files)) {
        const font = await createCustomFontFromFile(f);
        added.push(font);
      }
      const next = [...added, ...customFonts];
      persistCustomFonts(next);

      const firstAdded = added[0];
      if (firstAdded) {
        if (selectedDetectedBlock) {
          pushUndoSnapshot();
          updateDetectedBlock(currentPage, selectedDetectedBlock.id, (b) => ({
            ...b,
            fontFamily: firstAdded.key,
            status: b.status === 'deleted' ? 'deleted' : 'edited',
          }));
        } else if (selectedItem?.kind === 'text') {
          pushUndoSnapshot();
          updateSelectedOverlay((o) =>
            o.kind === 'text' ? { ...o, fontFamily: firstAdded.key } : o,
          );
        } else {
          setNewFontFamily(firstAdded.key);
        }
      }
    } catch (err) {
      setFontUploadError(err instanceof Error ? err.message : 'ไม่สามารถโหลดไฟล์ฟอนต์ได้');
    } finally {
      setIsFontUploading(false);
    }
  };

  const deleteCustomFont = (fontId: string) => {
    const target = customFonts.find((f) => f.id === fontId);
    const next = customFonts.filter((f) => f.id !== fontId);
    persistCustomFonts(next);
    if (target && newFontFamily === target.key) {
      setNewFontFamily('th-sarabun');
    }
  };

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Measure scrollable viewport size for Fit-to-Width / Fit-to-Page calculations
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const update = () => {
      setViewportSize({
        width: el.clientWidth,
        height: el.clientHeight,
      });
    };
    update();

    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [file, showThumbSidebar]);

  useEffect(() => {
    if (!zoomMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (zoomMenuRef.current && !zoomMenuRef.current.contains(e.target as Node)) {
        setZoomMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [zoomMenuOpen]);

  useEffect(() => {
    if (!shapeMenuOpen && !colorPopover && !opacityMenuOpen && !textPopover) return;
    const handleOutside = (e: MouseEvent) => {
      if (shapeMenuOpen && shapeMenuRef.current && !shapeMenuRef.current.contains(e.target as Node)) {
        setShapeMenuOpen(false);
      }
      if (
        (colorPopover || opacityMenuOpen) &&
        styleBarRef.current &&
        !styleBarRef.current.contains(e.target as Node)
      ) {
        setColorPopover(null);
        setOpacityMenuOpen(false);
      }
      if (
        textPopover &&
        textBarRef.current &&
        !textBarRef.current.contains(e.target as Node)
      ) {
        setTextPopover(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [shapeMenuOpen, colorPopover, opacityMenuOpen, textPopover]);

  // Keyboard shortcuts (Ctrl+Z / Ctrl+Y Undo/Redo, Escape exits editing, Delete/Backspace removes selected)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        setEditingTextId(null);
        setTextPopover(null);
        setColorPopover(null);
        setOpacityMenuOpen(false);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !isTyping) {
        const lower = e.key.toLowerCase();
        if (lower === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if ((lower === 'z' && e.shiftKey) || lower === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && !isTyping) {
        if (selectedId) {
          e.preventDefault();
          pushUndoSnapshot();
          setOverlays((prev) => prev.filter((o) => o.id !== selectedId));
          setSelectedId(null);
          setResult(null);
        } else if (selectedDetectedId) {
          e.preventDefault();
          pushUndoSnapshot();
          setDetectedByPage((prev) => ({
            ...prev,
            [currentPage]: (prev[currentPage] ?? []).map((b) =>
              b.id === selectedDetectedId ? { ...b, status: 'deleted' } : b,
            ),
          }));
          setEditingTextId(null);
          setResult(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, selectedDetectedId, currentPage]);

  const loadPagePreview = async (
    doc: PdfJsDoc,
    pageNum: number,
  ): Promise<{ dataUrl: string; width: number; height: number }> => {
    const cached = pagePreviewCacheRef.current.get(pageNum);
    if (cached) {
      setPagePreviewUrl(cached.dataUrl);
      setPagePtSize({ width: cached.width, height: cached.height });
      return cached;
    }

    const page = await doc.getPage(pageNum);
    const ptViewport = page.getViewport({ scale: 1 });
    const { dataUrl } = await renderPdfJsPageToDataUrl(doc, pageNum, 2.0);
    const entry = {
      dataUrl,
      width: ptViewport.width,
      height: ptViewport.height,
    };
    pagePreviewCacheRef.current.set(pageNum, entry);
    setPagePreviewUrl(entry.dataUrl);
    setPagePtSize({ width: entry.width, height: entry.height });
    return entry;
  };

  const runPageTextDetection = async (
    doc: PdfJsDoc,
    pageNum: number,
    previewUrl?: string,
    force = false,
    granularityOverride?: TextDetectGranularity,
  ) => {
    if (!force && detectedPagesLoadedRef.current.has(pageNum)) return;
    setIsDetectingText(true);
    const activeGranularity = granularityOverride ?? detectGranularityRef.current;
    try {
      const blocks = await detectPageTextBlocks(
        doc,
        pageNum,
        previewUrl,
        customFontsRef.current,
        activeGranularity,
      );
      detectedPagesLoadedRef.current.add(pageNum);
      setDetectedByPage((prev) => {
        if (!force && prev[pageNum]) return prev;
        const existingDirty = (prev[pageNum] ?? []).filter((b) => b.status !== 'original');
        return {
          ...prev,
          [pageNum]: force && existingDirty.length > 0 ? [...blocks, ...existingDirty] : blocks,
        };
      });
    } catch {
      // Non-fatal: keep editor usable even if text layer cannot be extracted
    } finally {
      setIsDetectingText(false);
    }
  };

  const switchDetectGranularity = (next: TextDetectGranularity) => {
    if (next === detectGranularity) return;
    setDetectGranularity(next);
    detectGranularityRef.current = next;
    detectedPagesLoadedRef.current.clear();
    setSelectedDetectedId(null);
    setEditingTextId(null);
    if (pdfJsRef.current) {
      void runPageTextDetection(
        pdfJsRef.current,
        currentPage,
        pagePreviewUrl ?? undefined,
        true,
        next,
      );
    }
  };

  const runAiOcrOnCurrentPage = async (apiKeyOverride?: string) => {
    if (!pagePreviewUrl) return;
    const activeKey = (apiKeyOverride ?? getSavedGeminiApiKey()).trim();
    if (!activeKey) {
      pendingOcrAfterKeyRef.current = true;
      setApiKeyModalReason(null);
      setShowApiKeyModal(true);
      return;
    }

    setError(null);
    setIsOcrScanning(true);
    try {
      const blocks = await detectScannedTextBlocksWithGemini({
        pagePreviewDataUrl: pagePreviewUrl,
        pageNumber: currentPage,
        pagePtWidth: pagePtSize.width,
        pagePtHeight: pagePtSize.height,
        apiKey: activeKey,
      });
      if (blocks.length === 0) {
        setError('ไม่พบข้อความที่อ่านได้บนหน้านี้ กรุณาลองใหม่หรือใช้เครื่องมือเพิ่มข้อความโดยตรง');
        return;
      }
      detectedPagesLoadedRef.current.add(currentPage);
      setDetectedByPage((prev) => {
        const preservedDirty = (prev[currentPage] ?? []).filter((b) => b.status !== 'original');
        return {
          ...prev,
          [currentPage]: [...blocks, ...preservedDirty],
        };
      });
      setEditorMode('edit-text');
    } catch (err) {
      if (err instanceof GeminiOcrError && err.isKeyError) {
        pendingOcrAfterKeyRef.current = true;
        setApiKeyModalReason(err.message);
        setShowApiKeyModal(true);
      } else {
        setError(err instanceof Error ? err.message : 'ไม่สามารถสแกนข้อความจากหน้าเอกสารได้');
      }
    } finally {
      setIsOcrScanning(false);
    }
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
    setProgress(10);
    setProgressLabel('กำลังเปิดไฟล์ PDF สำหรับแก้ไข...');

    try {
      await closePdfJsDocument(pdfJsRef.current);
      pagePreviewCacheRef.current.clear();
      detectedPagesLoadedRef.current.clear();
      setDetectedByPage({});
      setUndoStack([]);
      setRedoStack([]);
      preDragSnapshotRef.current = null;
      preResizeSnapshotRef.current = null;
      typingSnapshotIdRef.current = null;
      setSelectedDetectedId(null);
      setEditingTextId(null);

      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      pdfJsRef.current = pdfJsDoc;
      setNumPages(pdfJsDoc.numPages);
      setCurrentPage(1);
      setZoomMode('fitWidth');
      setCustomZoom(1);

      const firstEntry = await loadPagePreview(pdfJsDoc, 1);
      void runPageTextDetection(pdfJsDoc, 1, firstEntry.dataUrl, true);
      setProgress(30);
      setProgressLabel('กำลังสร้างภาพย่อแต่ละหน้า...');

      const thumbs: string[] = [];
      for (let p = 1; p <= pdfJsDoc.numPages; p++) {
        const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, p, 0.28);
        thumbs.push(dataUrl);
        setProgress(30 + Math.round((p / pdfJsDoc.numPages) * 65));
      }
      setThumbnails(thumbs);

      setFile(f);
      setBytes(data);
      setOverlays([]);
      setSelectedId(null);
      setEditorMode('select');
      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const changePage = async (nextPage: number) => {
    if (!pdfJsRef.current || nextPage < 1 || nextPage > numPages) return;
    setCurrentPage(nextPage);
    setSelectedId(null);
    setSelectedDetectedId(null);
    setEditingTextId(null);
    const entry = await loadPagePreview(pdfJsRef.current, nextPage);
    void runPageTextDetection(pdfJsRef.current, nextPage, entry.dataUrl);
  };

  const addTextOverlay = () => {
    if (!newText.trim()) return;
    pushUndoSnapshot();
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
        fontFamily: newFontFamily,
        fontSize: newFontSize,
        color: newColor,
        bgColor: newBgColor,
        bold: newBold,
        italic: newItalic,
        underline: newUnderline,
        strikethrough: newStrikethrough,
        align: newAlign,
        opacity: newTextOpacity,
      },
    ]);
    setSelectedDetectedId(null);
    setEditingTextId(null);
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
        pushUndoSnapshot();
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

  const persistSavedSignatures = (next: SavedSignature[]) => {
    setSavedSignatures(next);
    try {
      localStorage.setItem(SAVED_SIGNATURES_KEY, JSON.stringify(next));
    } catch {
      setError('พื้นที่จัดเก็บลายเซ็นในเบราว์เซอร์เต็ม กรุณาลบลายเซ็นเก่าบางรายการออก');
    }
  };

  const placeSignatureOverlay = (dataUrl: string, aspect: number, label: string) => {
    pushUndoSnapshot();
    const id = `sig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setOverlays((prev) => [
      ...prev,
      {
        id,
        kind: 'image',
        pageNumber: currentPage,
        xPct: 0.3,
        yPct: 0.65,
        wPct: 0.25,
        aspect: Math.max(0.08, Math.min(2.5, aspect || 0.4)),
        dataUrl,
        label,
      },
    ]);
    setSelectedId(id);
    setShowSigPad(false);
    setResult(null);
  };

  const deleteSavedSignature = (sigId: string) => {
    const next = savedSignatures.filter((s) => s.id !== sigId);
    persistSavedSignatures(next);
  };

  // Normalize & optionally remove near-white background on uploaded PNG signatures
  useEffect(() => {
    if (!uploadedSigRawUrl) {
      setUploadedSigProcessedUrl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      if (removeWhiteBg) {
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          if (r > 235 && g > 235 && b > 235) {
            d[i + 3] = 0;
          }
        }
        ctx.putImageData(imgData, 0, 0);
      }

      setUploadedSigProcessedUrl(canvas.toDataURL('image/png'));
      setUploadedSigAspect(h / w);
    };
    img.src = uploadedSigRawUrl;
    return () => {
      cancelled = true;
    };
  }, [uploadedSigRawUrl, removeWhiteBg]);

  const handleUploadSignaturePng = (files: FileList | null) => {
    if (!files || !files[0]) return;
    const f = files[0];
    const isPng = f.type === 'image/png' || f.name.toLowerCase().endsWith('.png');
    if (!isPng) {
      setError('กรุณาเลือกไฟล์ภาพลายเซ็นนามสกุล .png เท่านั้น');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setUploadedSigRawUrl(reader.result as string);
      setUploadedSigLabel(stripExtension(f.name) || 'ลายเซ็น PNG');
    };
    reader.readAsDataURL(f);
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
    setHasDrawnStroke(true);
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
    setHasDrawnStroke(false);
  };

  const exportTrimmedDrawnSignature = (): { dataUrl: string; aspect: number } | null => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const { width, height } = canvas;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (pixels[(y * width + x) * 4 + 3] > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      return null;
    }

    const pad = 12;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = sw;
    outCanvas.height = sh;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return null;
    outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

    return {
      dataUrl: outCanvas.toDataURL('image/png'),
      aspect: sh / sw,
    };
  };

  const confirmDrawnSignature = () => {
    const exported = exportTrimmedDrawnSignature();
    if (!exported) return;

    const label = `ลายเซ็นที่วาด ${savedSignatures.length + 1}`;
    if (saveForReuse) {
      const saved: SavedSignature = {
        id: `saved-sig-${Date.now()}`,
        dataUrl: exported.dataUrl,
        aspect: exported.aspect,
        label,
        createdAt: Date.now(),
      };
      persistSavedSignatures([saved, ...savedSignatures]);
    }
    placeSignatureOverlay(exported.dataUrl, exported.aspect, label);
  };

  const confirmUploadedSignature = () => {
    if (!uploadedSigProcessedUrl) return;
    const label = uploadedSigLabel.trim() || 'ลายเซ็น PNG';
    if (saveForReuse) {
      const saved: SavedSignature = {
        id: `saved-png-${Date.now()}`,
        dataUrl: uploadedSigProcessedUrl,
        aspect: uploadedSigAspect,
        label,
        createdAt: Date.now(),
      };
      persistSavedSignatures([saved, ...savedSignatures]);
    }
    placeSignatureOverlay(uploadedSigProcessedUrl, uploadedSigAspect, label);
  };

  // Resize overlay items via bottom-right corner handle
  const resizeStateRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origWPct: number;
    origHPct: number;
  } | null>(null);

  const addShapeOverlay = (shape: ShapeKind) => {
    pushUndoSnapshot();
    const id = `shp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const isLinear = shape === 'line' || shape === 'arrow';
    const pageAspect = Math.max(0.4, pagePtSize.width / Math.max(1, pagePtSize.height));
    const wPct = isLinear ? 0.28 : 0.18;
    const hPct = isLinear ? 0.05 : Math.min(0.45, Math.max(0.08, wPct * pageAspect));

    setOverlays((prev) => [
      ...prev,
      {
        id,
        kind: 'shape',
        pageNumber: currentPage,
        shape,
        xPct: 0.25,
        yPct: 0.25,
        wPct,
        hPct,
        fillColor: isLinear ? null : defaultShapeFill,
        strokeColor: isLinear ? defaultStrokeColor : defaultShapeStroke,
        strokeWidth: defaultStrokeWidth,
        opacity: defaultOpacity,
        rotation: 0,
      },
    ]);
    setEditorMode('select');
    setSelectedId(id);
    setShapeMenuOpen(false);
    setResult(null);
  };

  // Drag overlay items on stage
  const startDrag = (e: React.PointerEvent, item: OverlayItem) => {
    if (editorMode === 'draw') return;
    e.stopPropagation();
    setSelectedDetectedId(null);
    if (editingTextId && editingTextId !== item.id) setEditingTextId(null);
    setSelectedId(item.id);
    preDragSnapshotRef.current = captureSnapshot();
    dragStateRef.current = {
      targetType: 'overlay',
      id: item.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: item.xPct,
      origYPct: item.yPct,
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const startDetectedDrag = (e: React.PointerEvent, block: DetectedTextBlock) => {
    if (editorMode === 'draw') return;
    e.stopPropagation();
    setSelectedId(null);
    setSelectedDetectedId(block.id);
    if (editingTextId && editingTextId !== block.id) setEditingTextId(null);
    preDragSnapshotRef.current = captureSnapshot();
    dragStateRef.current = {
      targetType: 'detected',
      id: block.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: block.xPct,
      origYPct: block.yPct,
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    if (Math.abs(e.clientX - drag.startX) <= 3 && Math.abs(e.clientY - drag.startY) <= 3) {
      return;
    }
    drag.moved = true;
    const rect = stage.getBoundingClientRect();
    const dxPct = (e.clientX - drag.startX) / rect.width;
    const dyPct = (e.clientY - drag.startY) / rect.height;
    const nextX = Math.min(0.95, Math.max(0, drag.origXPct + dxPct));
    const nextY = Math.min(0.95, Math.max(0, drag.origYPct + dyPct));

    if (drag.targetType === 'overlay') {
      setOverlays((prev) =>
        prev.map((it) => (it.id === drag.id ? { ...it, xPct: nextX, yPct: nextY } : it)),
      );
    } else {
      setDetectedByPage((prev) => ({
        ...prev,
        [currentPage]: (prev[currentPage] ?? []).map((b) =>
          b.id === drag.id && b.status !== 'deleted'
            ? { ...b, status: 'edited', xPct: nextX, yPct: nextY }
            : b,
        ),
      }));
    }
    setResult(null);
  };

  const endDrag = (openInlineOnClickId?: string) => {
    const drag = dragStateRef.current;
    const preSnap = preDragSnapshotRef.current;
    dragStateRef.current = null;
    preDragSnapshotRef.current = null;
    if (drag?.moved && preSnap) {
      pushUndoSnapshot(preSnap);
    }
    if (drag && !drag.moved && openInlineOnClickId) {
      setEditingTextId(openInlineOnClickId);
    }
  };

  const startResize = (e: React.PointerEvent, item: OverlayItem) => {
    if (item.kind === 'text') return;
    e.stopPropagation();
    setSelectedId(item.id);
    preResizeSnapshotRef.current = { snapshot: captureSnapshot(), changed: false };
    resizeStateRef.current = {
      id: item.id,
      startX: e.clientX,
      startY: e.clientY,
      origWPct: item.wPct,
      origHPct: item.kind === 'image' ? item.wPct * item.aspect : item.hPct,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveResize = (e: React.PointerEvent) => {
    const rs = resizeStateRef.current;
    const stage = stageRef.current;
    if (!rs || !stage) return;
    if (preResizeSnapshotRef.current) {
      preResizeSnapshotRef.current.changed = true;
    }
    const rect = stage.getBoundingClientRect();
    const dxPct = (e.clientX - rs.startX) / rect.width;
    const dyPct = (e.clientY - rs.startY) / rect.height;

    setOverlays((prev) =>
      prev.map((it) => {
        if (it.id !== rs.id) return it;
        if (it.kind === 'image') {
          return {
            ...it,
            wPct: Math.min(0.92, Math.max(0.05, rs.origWPct + dxPct)),
          };
        }
        if (it.kind === 'shape' || it.kind === 'drawing') {
          return {
            ...it,
            wPct: Math.min(0.95, Math.max(0.025, rs.origWPct + dxPct)),
            hPct: Math.min(0.95, Math.max(0.02, rs.origHPct + dyPct)),
          };
        }
        return it;
      }),
    );
    setResult(null);
  };

  const endResize = () => {
    resizeStateRef.current = null;
    const preResize = preResizeSnapshotRef.current;
    preResizeSnapshotRef.current = null;
    if (preResize?.changed) {
      pushUndoSnapshot(preResize.snapshot);
    }
  };

  // Freehand drawing handlers directly on PDF stage
  const getStageLocalPoint = (e: React.PointerEvent): NormalizedPoint | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    const rect = stage.getBoundingClientRect();
    return {
      x: Math.min(rect.width, Math.max(0, e.clientX - rect.left)),
      y: Math.min(rect.height, Math.max(0, e.clientY - rect.top)),
    };
  };

  const onStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editorMode !== 'draw') {
      if (e.target === e.currentTarget) setSelectedId(null);
      return;
    }
    e.stopPropagation();
    const pt = getStageLocalPoint(e);
    if (!pt) return;
    setSelectedId(null);
    setActiveDrawPtsPx([pt]);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editorMode !== 'draw' || !activeDrawPtsPx) return;
    const pt = getStageLocalPoint(e);
    if (!pt) return;
    const prev = activeDrawPtsPx[activeDrawPtsPx.length - 1];
    if (Math.hypot(pt.x - prev.x, pt.y - prev.y) < 2.5) return;
    setActiveDrawPtsPx((pts) => (pts ? [...pts, pt] : [pt]));
  };

  const finalizeStageDrawing = () => {
    if (editorMode !== 'draw' || !activeDrawPtsPx) return;
    const pts = activeDrawPtsPx;
    setActiveDrawPtsPx(null);
    const stage = stageRef.current;
    if (!stage || pts.length < 2) return;

    const rect = stage.getBoundingClientRect();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    const spanX = maxX - minX;
    const spanY = maxY - minY;
    if (spanX < 3 && spanY < 3) return;

    // Ensure minimum box size for straight horizontal/vertical strokes
    const minBoxPx = 10;
    if (spanX < minBoxPx) {
      const cx = (minX + maxX) / 2;
      minX = Math.max(0, cx - minBoxPx / 2);
      maxX = Math.min(rect.width, minX + minBoxPx);
    }
    if (spanY < minBoxPx) {
      const cy = (minY + maxY) / 2;
      minY = Math.max(0, cy - minBoxPx / 2);
      maxY = Math.min(rect.height, minY + minBoxPx);
    }

    const boxW = Math.max(4, maxX - minX);
    const boxH = Math.max(4, maxY - minY);
    const normPts = pts.map((p) => ({
      x: (p.x - minX) / boxW,
      y: (p.y - minY) / boxH,
    }));

    pushUndoSnapshot();
    const id = `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setOverlays((prev) => [
      ...prev,
      {
        id,
        kind: 'drawing',
        pageNumber: currentPage,
        xPct: minX / rect.width,
        yPct: minY / rect.height,
        wPct: boxW / rect.width,
        hPct: boxH / rect.height,
        points: normPts,
        strokeColor: defaultStrokeColor,
        strokeWidth: defaultStrokeWidth,
        opacity: defaultOpacity,
        rotation: 0,
      },
    ]);
    setResult(null);
  };

  const updateSelectedOverlay = (
    updater: (item: OverlayItem) => OverlayItem,
  ) => {
    if (!selectedId) return;
    setOverlays((prev) => prev.map((o) => (o.id === selectedId ? updater(o) : o)));
    setResult(null);
  };

  const updateDetectedBlock = (
    pageNum: number,
    blockId: string,
    updater: (b: DetectedTextBlock) => DetectedTextBlock,
  ) => {
    setDetectedByPage((prev) => ({
      ...prev,
      [pageNum]: (prev[pageNum] ?? []).map((b) => (b.id === blockId ? updater(b) : b)),
    }));
    setResult(null);
  };

  const deleteDetectedBlock = (pageNum: number, blockId: string, recordHistory = true) => {
    if (recordHistory) pushUndoSnapshot();
    updateDetectedBlock(pageNum, blockId, (b) => ({ ...b, status: 'deleted' }));
    if (editingTextId === blockId) setEditingTextId(null);
  };

  const restoreDetectedBlock = (pageNum: number, blockId: string) => {
    pushUndoSnapshot();
    updateDetectedBlock(pageNum, blockId, (b) => ({
      ...b,
      status: 'original',
      text: b.origText,
      xPct: b.origXPct,
      yPct: b.origYPct,
      wPct: b.origWPct,
      hPct: b.origHPct,
      bgColor: null,
      underline: false,
      strikethrough: false,
      opacity: 1,
      align: 'left',
    }));
    if (editingTextId === blockId) setEditingTextId(null);
  };

  const dirtyDetectedBlocks = Object.values(detectedByPage)
    .flat()
    .filter((b) => b.status !== 'original');
  const totalEditCount = overlays.length + dirtyDetectedBlocks.length;

  const handleSavePdf = async () => {
    if (!bytes || !file) return;
    if (totalEditCount === 0) {
      setError('กรุณาแก้ไขข้อความ ลบข้อความ เพิ่มข้อความ รูปภาพ รูปร่าง หรือลายเซ็นอย่างน้อย 1 รายการก่อนบันทึก');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังบันทึกการแก้ไข ข้อความ รูปร่าง และลายเซ็นลงในไฟล์ PDF...');

    try {
      const pdfDoc = await loadPdfLibDocument(bytes);
      const pdfPages = pdfDoc.getPages();
      const totalSteps = Math.max(1, dirtyDetectedBlocks.length + overlays.length);
      let completedSteps = 0;

      // Pass 1: Mask out original PDF text for all deleted or edited detected blocks
      for (const block of dirtyDetectedBlocks) {
        const page = pdfPages[block.pageNumber - 1];
        if (!page) continue;
        const { width, height } = page.getSize();
        const padX = detectGranularityRef.current === 'word' ? 0.6 : 1.3;
        const padY = 0.8;
        const maskW = block.origWPct * width + padX * 2;
        const maskH = block.origHPct * height + padY * 2;
        const maskX = Math.max(0, block.origXPct * width - padX);
        const maskY = height - (block.origYPct + block.origHPct) * height - padY;
        const { r, g, b } = hexToRgb01(block.maskColor);
        page.drawRectangle({
          x: maskX,
          y: maskY,
          width: maskW,
          height: maskH,
          color: rgb(r, g, b),
          borderWidth: 0,
        });
      }

      // Pass 2: Draw updated text for edited detected blocks
      for (const block of dirtyDetectedBlocks) {
        completedSteps++;
        if (block.status === 'edited' && block.text.trim().length > 0) {
          const page = pdfPages[block.pageNumber - 1];
          if (page) {
            const { width, height } = page.getSize();
            const { pngBytes, ptWidth, ptHeight } = await renderRichTextToPng({
              text: block.text,
              fontSize: block.fontSize,
              fontFamily: block.fontFamily,
              customFonts: customFontsRef.current,
              color: block.color,
              bgColor: block.bgColor,
              bold: block.bold,
              italic: block.italic,
              underline: block.underline,
              strikethrough: block.strikethrough,
              align: block.align,
              opacity: block.opacity,
              minPtWidth: block.wPct * width,
            });
            const embedded = await pdfDoc.embedPng(pngBytes);
            const x = block.xPct * width;
            const y = height - block.yPct * height - ptHeight;
            page.drawImage(embedded, { x, y, width: ptWidth, height: ptHeight });
          }
        }
        setProgress(10 + (completedSteps / totalSteps) * 80);
      }

      // Pass 3: Draw added overlays (text, images, shapes, freehand drawings)
      for (let i = 0; i < overlays.length; i++) {
        const item = overlays[i];
        const page = pdfPages[item.pageNumber - 1];
        if (!page) continue;
        const { width, height } = page.getSize();

        if (item.kind === 'text') {
          const { pngBytes, ptWidth, ptHeight } = await renderRichTextToPng({
            text: item.text,
            fontSize: item.fontSize,
            fontFamily: item.fontFamily,
            customFonts: customFontsRef.current,
            color: item.color,
            bgColor: item.bgColor,
            bold: item.bold,
            italic: item.italic,
            underline: item.underline,
            strikethrough: item.strikethrough,
            align: item.align,
            opacity: item.opacity,
          });
          const embedded = await pdfDoc.embedPng(pngBytes);
          const x = item.xPct * width;
          const y = height - item.yPct * height - ptHeight;
          page.drawImage(embedded, { x, y, width: ptWidth, height: ptHeight });
        } else if (item.kind === 'image') {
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
        } else if (item.kind === 'shape') {
          const ptW = item.wPct * width;
          const ptH = item.hPct * height;
          const { pngBytes, drawWidthPt, drawHeightPt } = await renderShapeToPng({
            shape: item.shape,
            ptWidth: ptW,
            ptHeight: ptH,
            fillColor: item.fillColor,
            strokeColor: item.strokeColor,
            strokeWidth: item.strokeWidth,
            opacity: item.opacity,
            rotation: item.rotation,
          });
          const embedded = await pdfDoc.embedPng(pngBytes);
          const cx = (item.xPct + item.wPct / 2) * width;
          const cy = height - (item.yPct + item.hPct / 2) * height;
          page.drawImage(embedded, {
            x: cx - drawWidthPt / 2,
            y: cy - drawHeightPt / 2,
            width: drawWidthPt,
            height: drawHeightPt,
          });
        } else if (item.kind === 'drawing') {
          const ptW = item.wPct * width;
          const ptH = item.hPct * height;
          const { pngBytes, drawWidthPt, drawHeightPt } = await renderDrawingToPng({
            points: item.points,
            ptWidth: ptW,
            ptHeight: ptH,
            strokeColor: item.strokeColor,
            strokeWidth: item.strokeWidth,
            opacity: item.opacity,
            rotation: item.rotation,
          });
          const embedded = await pdfDoc.embedPng(pngBytes);
          const cx = (item.xPct + item.wPct / 2) * width;
          const cy = height - (item.yPct + item.hPct / 2) * height;
          page.drawImage(embedded, {
            x: cx - drawWidthPt / 2,
            y: cy - drawHeightPt / 2,
            width: drawWidthPt,
            height: drawHeightPt,
          });
        }
        completedSteps++;
        setProgress(10 + (completedSteps / totalSteps) * 80);
      }

      const outBytes = await pdfDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_edited.pdf`,
        mimeType: 'application/pdf',
        summary: `บันทึกการแก้ไขทั้งหมด ${totalEditCount} รายการ`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const pageOverlays = overlays.filter((o) => o.pageNumber === currentPage);
  const pageDetectedBlocks = detectedByPage[currentPage] ?? [];
  const selectedItem = overlays.find((o) => o.id === selectedId) || null;
  const selectedDetectedBlock =
    pageDetectedBlocks.find((b) => b.id === selectedDetectedId) || null;

  const safePtW = Math.max(1, pagePtSize.width);
  const safePtH = Math.max(1, pagePtSize.height);
  const maxFitW = Math.max(280, viewportSize.width - 40);
  const windowFitH =
    typeof window !== 'undefined' ? Math.max(380, window.innerHeight - 190) : 640;
  const maxFitH = Math.max(320, Math.min(windowFitH, viewportSize.height - 48));

  const displayWidth =
    zoomMode === 'fitWidth'
      ? maxFitW
      : zoomMode === 'fitPage'
        ? Math.max(260, Math.min(maxFitW, Math.round(maxFitH * (safePtW / safePtH))))
        : Math.max(220, Math.round(safePtW * customZoom));

  const displayHeight = displayWidth * (safePtH / safePtW);
  const effectiveZoom = displayWidth / safePtW;
  const zoomPercent = Math.round(effectiveZoom * 100);
  const ptScale = effectiveZoom;

  const isSelectedShape = selectedItem?.kind === 'shape';
  const isSelectedDrawing = selectedItem?.kind === 'drawing';
  const isSelectedVector = isSelectedShape || isSelectedDrawing;
  const isSelectedOverlayText = selectedItem?.kind === 'text';
  const showFormatBar = editorMode === 'draw' || isSelectedVector;
  const showTextFormatBar =
    !showFormatBar &&
    (editorMode === 'edit-text' || Boolean(selectedDetectedBlock) || isSelectedOverlayText);

  const activeTextStyle = selectedDetectedBlock
    ? selectedDetectedBlock
    : selectedItem?.kind === 'text'
      ? selectedItem
      : {
          fontFamily: newFontFamily,
          fontSize: newFontSize,
          color: newColor,
          bgColor: newBgColor,
          bold: newBold,
          italic: newItalic,
          underline: newUnderline,
          strikethrough: newStrikethrough,
          align: newAlign,
          opacity: newTextOpacity,
        };

  type TextStylePatch = Partial<{
    fontFamily: TextFontKey;
    fontSize: number;
    color: string;
    bgColor: string | null;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strikethrough: boolean;
    align: TextAlign;
    opacity: number;
  }>;

  const applyTextStylePatch = (patch: TextStylePatch, recordHistory = true) => {
    if (selectedDetectedBlock) {
      if (recordHistory) pushUndoSnapshot();
      updateDetectedBlock(currentPage, selectedDetectedBlock.id, (b) => ({
        ...b,
        ...patch,
        status: b.status === 'deleted' ? 'deleted' : 'edited',
      }));
      return;
    }
    if (selectedItem?.kind === 'text') {
      if (recordHistory) pushUndoSnapshot();
      updateSelectedOverlay((o) => (o.kind === 'text' ? { ...o, ...patch } : o));
      return;
    }
    if (patch.fontFamily !== undefined) setNewFontFamily(patch.fontFamily);
    if (patch.fontSize !== undefined) setNewFontSize(patch.fontSize);
    if (patch.color !== undefined) setNewColor(patch.color);
    if (patch.bgColor !== undefined) setNewBgColor(patch.bgColor);
    if (patch.bold !== undefined) setNewBold(patch.bold);
    if (patch.italic !== undefined) setNewItalic(patch.italic);
    if (patch.underline !== undefined) setNewUnderline(patch.underline);
    if (patch.strikethrough !== undefined) setNewStrikethrough(patch.strikethrough);
    if (patch.align !== undefined) setNewAlign(patch.align);
    if (patch.opacity !== undefined) setNewTextOpacity(patch.opacity);
  };

  const activeIsLinear =
    isSelectedShape && (selectedItem.shape === 'line' || selectedItem.shape === 'arrow');

  const activeFillColor = isSelectedShape ? selectedItem.fillColor : defaultShapeFill;
  const activeStrokeColor = isSelectedShape
    ? selectedItem.strokeColor
    : isSelectedDrawing
      ? selectedItem.strokeColor
      : defaultStrokeColor;
  const activeStrokeWidth = isSelectedVector ? selectedItem.strokeWidth : defaultStrokeWidth;
  const activeOpacity = isSelectedVector ? selectedItem.opacity : defaultOpacity;
  const activeRotation = isSelectedVector ? selectedItem.rotation : 0;

  const setVectorFill = (color: string | null) => {
    setDefaultShapeFill(color);
    const fallbackStroke = defaultShapeStroke || defaultStrokeColor || '#ef4444';
    if (color === null && !defaultShapeStroke) {
      setDefaultShapeStroke(fallbackStroke);
    }
    if (isSelectedShape) {
      pushUndoSnapshot();
      updateSelectedOverlay((o) => {
        if (o.kind !== 'shape') return o;
        if (color === null && !o.strokeColor) {
          return {
            ...o,
            fillColor: null,
            strokeColor: fallbackStroke,
            strokeWidth: Math.max(2, o.strokeWidth),
          };
        }
        return { ...o, fillColor: color };
      });
    }
    setColorPopover(null);
  };

  const setVectorStroke = (color: string | null) => {
    if (color) setDefaultStrokeColor(color);
    if (!isSelectedVector || isSelectedShape) {
      setDefaultShapeStroke(color);
    }
    if (color === null && !defaultShapeFill) {
      setDefaultShapeFill('#22c55e');
    }
    if (isSelectedShape) {
      pushUndoSnapshot();
      updateSelectedOverlay((o) =>
        o.kind === 'shape'
          ? {
              ...o,
              strokeColor: color,
              fillColor: color === null && !o.fillColor ? defaultShapeFill || '#22c55e' : o.fillColor,
              strokeWidth: color && o.strokeWidth === 0 ? 3 : o.strokeWidth,
            }
          : o,
      );
    } else if (isSelectedDrawing && color) {
      pushUndoSnapshot();
      updateSelectedOverlay((o) => (o.kind === 'drawing' ? { ...o, strokeColor: color } : o));
    }
    setColorPopover(null);
  };

  const setVectorStrokeWidth = (w: number, recordHistory = true) => {
    const clamped = Math.min(24, Math.max(0, w));
    const drawClamped = Math.max(1, clamped);
    setDefaultStrokeWidth(drawClamped);
    if (isSelectedShape) {
      if (recordHistory) pushUndoSnapshot();
      updateSelectedOverlay((o) => (o.kind === 'shape' ? { ...o, strokeWidth: clamped } : o));
    } else if (isSelectedDrawing) {
      if (recordHistory) pushUndoSnapshot();
      updateSelectedOverlay((o) =>
        o.kind === 'drawing' ? { ...o, strokeWidth: drawClamped } : o,
      );
    }
  };

  const setVectorOpacity = (op: number, recordHistory = true) => {
    const clamped = Math.min(1, Math.max(0.1, Number(op.toFixed(2))));
    setDefaultOpacity(clamped);
    if (isSelectedVector) {
      if (recordHistory) pushUndoSnapshot();
      updateSelectedOverlay((o) =>
        o.kind === 'shape' || o.kind === 'drawing' ? { ...o, opacity: clamped } : o,
      );
    }
    setOpacityMenuOpen(false);
  };

  const rotateSelectedVector = (deltaDeg: number) => {
    if (!isSelectedVector) return;
    pushUndoSnapshot();
    updateSelectedOverlay((o) => {
      if (o.kind !== 'shape' && o.kind !== 'drawing') return o;
      const next = ((o.rotation + deltaDeg + 180) % 360 + 360) % 360 - 180;
      return { ...o, rotation: Math.round(next) };
    });
  };

  const applyZoomFactor = (nextFactor: number) => {
    const clamped = Math.min(3.0, Math.max(0.35, Number(nextFactor.toFixed(2))));
    setZoomMode('custom');
    setCustomZoom(clamped);
    setZoomMenuOpen(false);
  };

  const commitPageInput = () => {
    const parsed = parseInt(pageInput, 10);
    if (Number.isNaN(parsed)) {
      setPageInput(String(currentPage));
      return;
    }
    const target = Math.min(numPages, Math.max(1, parsed));
    setPageInput(String(target));
    if (target !== currentPage) {
      void changePage(target);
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
              pagePreviewCacheRef.current.clear();
              detectedPagesLoadedRef.current.clear();
              setFile(null);
              setBytes(null);
              setThumbnails([]);
              setOverlays([]);
              setDetectedByPage({});
              setUndoStack([]);
              setRedoStack([]);
              preDragSnapshotRef.current = null;
              preResizeSnapshotRef.current = null;
              typingSnapshotIdRef.current = null;
              setSelectedId(null);
              setSelectedDetectedId(null);
              setEditingTextId(null);
              setEditorMode('select');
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
          title="วางไฟล์ PDF เพื่อแก้ไขข้อความ ลบข้อความเดิม แทรกรูปภาพ รูปร่าง หรือเซ็นชื่อ"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="flex flex-col lg:flex-row gap-4 items-stretch">
          {/* Left & Center: Full-Width & Full-Length Interactive Canvas + Thumbnail Sidebar */}
          <div className="flex-1 min-w-0 w-full bg-white border border-slate-200 rounded-xl flex flex-col">
            {/* Sticky Editor Header (Mode Bar + Contextual Formatting Bars) */}
            <div
              ref={editorHeaderRef}
              className={`sticky z-30 bg-white rounded-t-xl shadow-xs ${
                isInsideReader ? 'top-0' : 'top-16'
              }`}
            >
              {/* Slim Editor Top Bar + Mode Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200 rounded-t-xl">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setShowThumbSidebar((v) => !v)}
                  title={showThumbSidebar ? 'ซ่อนแถบภาพย่อหน้า' : 'แสดงแถบภาพย่อหน้า'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
                    showThumbSidebar
                      ? 'bg-violet-50 text-violet-700 border-violet-200'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <PanelLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">ภาพย่อหน้า</span>
                </button>

                <span className="text-xs font-medium text-slate-700 truncate max-w-[130px] sm:max-w-[200px]">
                  {file.name}
                </span>

                {/* Undo / Redo Buttons */}
                <div className="flex items-center gap-0.5 bg-white border border-slate-200 rounded-lg p-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={undoStack.length === 0}
                    onClick={handleUndo}
                    title="ย้อนกลับ (Ctrl+Z)"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">ย้อนกลับ</span>
                  </button>
                  <button
                    type="button"
                    disabled={redoStack.length === 0}
                    onClick={handleRedo}
                    title="ทำซ้ำ (Ctrl+Y)"
                    className="p-1.5 rounded-md text-slate-700 hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Center Quick Editor Tool Strip (Select / Edit Detected Text / Add Text / Image / Draw / Shapes / Signature) */}
              <div className="flex items-center gap-0.5 bg-white border border-slate-200 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditorMode('select');
                    setEditingTextId(null);
                  }}
                  title="โหมดดู / ย้ายวัตถุอย่างเดียว (ซ่อนกรอบตรวจจับข้อความ)"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    editorMode === 'select'
                      ? 'bg-violet-50 text-violet-700'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Hand className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setEditorMode('edit-text')}
                  title="ตรวจจับและแก้ไข/ลบข้อความเดิมใน PDF โดยตรง"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    editorMode === 'edit-text'
                      ? 'bg-sky-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <FilePenLine className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">แก้ไขข้อความ</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditorMode('edit-text');
                    textInputRef.current?.focus();
                  }}
                  title="เพิ่มข้อความใหม่ลงบนหน้า"
                  className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <Type className="w-4 h-4" />
                </button>

                <label
                  title="แทรกรูปภาพ"
                  className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4" />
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
                  onClick={() => setEditorMode((m) => (m === 'draw' ? 'select' : 'draw'))}
                  title="วาดเส้นอิสระบนหน้ากระดาษ"
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    editorMode === 'draw'
                      ? 'bg-violet-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Pencil className="w-4 h-4" />
                </button>

                <div ref={shapeMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setShapeMenuOpen((v) => !v)}
                    title="แทรกรูปร่าง / รูปทรง / เส้นตรง"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      shapeMenuOpen || isSelectedShape
                        ? 'bg-red-50 text-red-600'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Shapes className="w-4 h-4" />
                  </button>

                  {shapeMenuOpen && (
                    <div className="absolute right-0 sm:left-1/2 sm:-translate-x-1/2 top-full mt-2 w-56 bg-white border border-slate-200 rounded-xl shadow-xl p-2 z-30">
                      <p className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                        เลือกรูปร่าง / เส้นสำหรับแทรก
                      </p>
                      <div className="grid grid-cols-3 gap-1.5 mt-1">
                        {[
                          { kind: 'rect' as ShapeKind, label: 'สี่เหลี่ยม', icon: Square },
                          { kind: 'rounded-rect' as ShapeKind, label: 'มุมมน', icon: Square },
                          { kind: 'circle' as ShapeKind, label: 'วงกลม', icon: Circle },
                          { kind: 'triangle' as ShapeKind, label: 'สามเหลี่ยม', icon: Triangle },
                          { kind: 'line' as ShapeKind, label: 'เส้นตรง', icon: Minus },
                          { kind: 'arrow' as ShapeKind, label: 'ลูกศร', icon: ArrowRight },
                        ].map((s) => {
                          const Icon = s.icon;
                          return (
                            <button
                              key={s.kind}
                              type="button"
                              onClick={() => addShapeOverlay(s.kind)}
                              className="flex flex-col items-center gap-1 py-2 px-1 rounded-lg border border-slate-100 hover:border-violet-300 hover:bg-violet-50/60 text-slate-700 hover:text-violet-700 transition-colors cursor-pointer"
                            >
                              <Icon
                                className={`w-4 h-4 ${
                                  s.kind === 'rounded-rect' ? 'rounded-[3px]' : ''
                                }`}
                              />
                              <span className="text-[11px] font-medium">{s.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEditorMode('select');
                    setHasDrawnStroke(false);
                    setSigTab(savedSignatures.length > 0 ? 'saved' : 'draw');
                    setShowSigPad(true);
                  }}
                  title="ลายเซ็น (วาด / PNG)"
                  className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <Signature className="w-4 h-4" />
                </button>
              </div>

              {/* Right Zoom Quick Bar */}
              <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => applyZoomFactor(effectiveZoom - 0.15)}
                  title="ย่อหน้ากระดาษ"
                  className="p-1 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-mono font-semibold text-slate-700 w-10 text-center tabular-nums">
                  {zoomPercent}%
                </span>
                <button
                  type="button"
                  onClick={() => applyZoomFactor(effectiveZoom + 0.15)}
                  title="ขยายหน้ากระดาษ"
                  className="p-1 rounded hover:bg-slate-100 text-slate-600 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMode('fitWidth')}
                  title="พอดีความกว้างพื้นที่"
                  className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                    zoomMode === 'fitWidth'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  พอดีกว้าง
                </button>
              </div>
            </div>

            {/* Contextual Text Formatting Bar (Acrobat / iLovePDF Style) */}
            {showTextFormatBar && (
              <div
                ref={textBarRef}
                className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-white border-b border-slate-200 text-xs"
              >
                {/* Font Family + Upload Custom Font */}
                <div className="inline-flex items-center gap-1">
                  <select
                    aria-label="แบบอักษร"
                    value={activeTextStyle.fontFamily}
                    onChange={(e) =>
                      applyTextStylePatch({ fontFamily: e.target.value as TextFontKey })
                    }
                    className="px-2 py-1 border border-slate-200 rounded-md bg-white text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-sky-500 max-w-[165px]"
                  >
                    {customFonts.length > 0 && (
                      <optgroup label="ฟอนต์ที่คุณเพิ่มไว้">
                        {customFonts.map((cf) => (
                          <option key={cf.key} value={cf.key}>
                            {cf.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="ฟอนต์ไทยและเอกสารมาตรฐาน">
                      {FONT_FAMILY_OPTIONS.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.shortLabel}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setFontUploadError(null);
                      setShowFontModal(true);
                    }}
                    title="เพิ่มไฟล์ฟอนต์ (.ttf / .otf) เพื่อให้ตรงกับต้นฉบับ"
                    className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 hover:text-sky-700 text-slate-700 font-medium transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>ฟอนต์</span>
                  </button>
                </div>

                {/* Font Size */}
                <div className="inline-flex items-center border border-slate-200 rounded-md overflow-hidden bg-white">
                  <span className="px-1.5 text-[11px] font-semibold text-slate-400 border-r border-slate-100">
                    Aa
                  </span>
                  <input
                    type="number"
                    min={6}
                    max={72}
                    step={0.5}
                    value={activeTextStyle.fontSize}
                    onChange={(e) => {
                      const targetKey = selectedDetectedBlock?.id ?? selectedItem?.id;
                      if (targetKey) ensureSessionSnapshot(`toolbar-fs-${targetKey}`);
                      applyTextStylePatch(
                        { fontSize: Math.min(72, Math.max(6, Number(e.target.value) || 11)) },
                        false,
                      );
                    }}
                    onBlur={() => {
                      typingSnapshotIdRef.current = null;
                    }}
                    className="w-12 px-1 py-1 font-mono text-center text-slate-700 focus:outline-none"
                  />
                </div>

                <span className="h-4 w-px bg-slate-200" />

                {/* B / I / U / S */}
                <div className="inline-flex items-center gap-0.5">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyTextStylePatch({ bold: !activeTextStyle.bold })}
                    title="ตัวหนา"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      activeTextStyle.bold
                        ? 'bg-sky-100 text-sky-700 font-bold'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyTextStylePatch({ italic: !activeTextStyle.italic })}
                    title="ตัวเอียง"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      activeTextStyle.italic
                        ? 'bg-sky-100 text-sky-700'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyTextStylePatch({ underline: !activeTextStyle.underline })}
                    title="ขีดเส้นใต้"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      activeTextStyle.underline
                        ? 'bg-sky-100 text-sky-700'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Underline className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      applyTextStylePatch({ strikethrough: !activeTextStyle.strikethrough })
                    }
                    title="ขีดฆ่าข้อความ"
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      activeTextStyle.strikethrough
                        ? 'bg-sky-100 text-sky-700'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Strikethrough className="w-3.5 h-3.5" />
                  </button>
                </div>

                <span className="h-4 w-px bg-slate-200" />

                {/* Text Color Popover */}
                <div className="relative">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setTextPopover((p) => (p === 'color' ? null : 'color'))}
                    title="สีตัวอักษร"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <span className="font-bold text-slate-800 leading-none">A</span>
                    <span
                      className="w-3.5 h-1.5 rounded-xs border border-slate-300"
                      style={{ backgroundColor: activeTextStyle.color }}
                    />
                    <ChevronDown className="w-3 h-3 text-slate-400" />
                  </button>

                  {textPopover === 'color' && (
                    <div className="absolute left-0 top-full mt-1.5 w-48 bg-white border border-slate-200 rounded-xl shadow-xl p-2.5 z-30 space-y-2">
                      <span className="text-[11px] font-semibold text-slate-600 block">
                        สีตัวอักษร
                      </span>
                      <div className="grid grid-cols-5 gap-1.5">
                        {TEXT_COLOR_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => {
                              applyTextStylePatch({ color: c });
                              setTextPopover(null);
                            }}
                            className={`w-7 h-7 rounded-md border cursor-pointer ${
                              activeTextStyle.color === c
                                ? 'ring-2 ring-sky-600 border-white'
                                : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                      <label className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[11px] text-slate-600 cursor-pointer">
                        <span>กำหนดสีเอง:</span>
                        <input
                          type="color"
                          value={activeTextStyle.color}
                          onChange={(e) => applyTextStylePatch({ color: e.target.value })}
                          className="w-8 h-6 rounded border border-slate-300 cursor-pointer"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Highlight / Background Color Popover */}
                <div className="relative">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setTextPopover((p) => (p === 'bg' ? null : 'bg'))}
                    title="สีไฮไลต์ / พื้นหลังข้อความ"
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border cursor-pointer ${
                      activeTextStyle.bgColor
                        ? 'border-amber-300 bg-amber-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Highlighter className="w-3.5 h-3.5 text-slate-700" />
                    <span
                      className="w-3.5 h-3.5 rounded-xs border border-slate-300"
                      style={{
                        backgroundColor: activeTextStyle.bgColor ?? 'transparent',
                        backgroundImage: !activeTextStyle.bgColor
                          ? 'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)'
                          : undefined,
                        backgroundSize: !activeTextStyle.bgColor ? '6px 6px' : undefined,
                      }}
                    />
                    <ChevronDown className="w-3 h-3 text-slate-400" />
                  </button>

                  {textPopover === 'bg' && (
                    <div className="absolute left-0 top-full mt-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-xl p-2.5 z-30 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-600">
                          ไฮไลต์ / สีพื้นหลัง
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            applyTextStylePatch({ bgColor: null });
                            setTextPopover(null);
                          }}
                          className="text-[11px] font-medium text-sky-600 hover:text-sky-800 cursor-pointer"
                        >
                          ไม่มีสีพื้น
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {TEXT_BG_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => {
                              applyTextStylePatch({ bgColor: c });
                              setTextPopover(null);
                            }}
                            className={`w-9 h-7 rounded-md border cursor-pointer ${
                              activeTextStyle.bgColor === c
                                ? 'ring-2 ring-sky-600 border-white'
                                : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                      <label className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[11px] text-slate-600 cursor-pointer">
                        <span>กำหนดสีเอง:</span>
                        <input
                          type="color"
                          value={activeTextStyle.bgColor ?? '#fef08a'}
                          onChange={(e) => applyTextStylePatch({ bgColor: e.target.value })}
                          className="w-8 h-6 rounded border border-slate-300 cursor-pointer"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Alignment */}
                <div className="inline-flex items-center border border-slate-200 rounded-md overflow-hidden">
                  {(
                    [
                      { key: 'left' as TextAlign, icon: AlignLeft, title: 'ชิดซ้าย' },
                      { key: 'center' as TextAlign, icon: AlignCenter, title: 'กึ่งกลาง' },
                      { key: 'right' as TextAlign, icon: AlignRight, title: 'ชิดขวา' },
                    ] as const
                  ).map((a) => {
                    const Icon = a.icon;
                    return (
                      <button
                        key={a.key}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => applyTextStylePatch({ align: a.key })}
                        title={a.title}
                        className={`p-1.5 transition-colors cursor-pointer ${
                          activeTextStyle.align === a.key
                            ? 'bg-sky-100 text-sky-700'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    );
                  })}
                </div>

                {/* Opacity */}
                <div className="relative">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setTextPopover((p) => (p === 'opacity' ? null : 'opacity'))}
                    title="ความทึบแสงข้อความ"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer font-mono text-slate-700"
                  >
                    <span>{Math.round(activeTextStyle.opacity * 100)}%</span>
                    <ChevronDown className="w-3 h-3 text-slate-400" />
                  </button>
                  {textPopover === 'opacity' && (
                    <div className="absolute left-0 top-full mt-1.5 w-24 bg-white border border-slate-200 rounded-lg shadow-xl py-1 z-30">
                      {[1, 0.85, 0.7, 0.5, 0.25].map((op) => (
                        <button
                          key={op}
                          type="button"
                          onClick={() => {
                            applyTextStylePatch({ opacity: op });
                            setTextPopover(null);
                          }}
                          className="w-full text-left px-3 py-1 font-mono hover:bg-slate-100 text-slate-700 cursor-pointer"
                        >
                          {Math.round(op * 100)}%
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right section: Word/Phrase detection toggle + status + AI OCR fallback + Delete/Restore */}
                <div className="ml-auto flex items-center gap-1.5">
                  <div
                    className="inline-flex items-center border border-slate-200 rounded-md overflow-hidden bg-slate-50"
                    title="เลือกว่าจะคลิกแก้เฉพาะคำ/ตัวเลข หรือเลือกทั้งประโยค"
                  >
                    <button
                      type="button"
                      onClick={() => switchDetectGranularity('word')}
                      className={`px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        detectGranularity === 'word'
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      แก้ทีละคำ/ตัวเลข
                    </button>
                    <button
                      type="button"
                      onClick={() => switchDetectGranularity('phrase')}
                      className={`px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        detectGranularity === 'phrase'
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      ทั้งประโยค
                    </button>
                  </div>

                  {isDetectingText ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-sky-700 px-2 py-1 bg-sky-50 rounded-md">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>กำลังตรวจจับข้อความ...</span>
                    </span>
                  ) : pageDetectedBlocks.length === 0 ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isOcrScanning}
                        onClick={() => void runAiOcrOnCurrentPage()}
                        title="สำหรับไฟล์ PDF แบบสแกน/รูปภาพ ใช้ Gemini AI ตรวจจับตำแหน่งข้อความ (ใช้ API Key ของคุณเอง)"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-medium cursor-pointer disabled:opacity-50"
                      >
                        {isOcrScanning ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>สแกนหาข้อความ (AI OCR)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          pendingOcrAfterKeyRef.current = false;
                          setApiKeyModalReason(null);
                          setShowApiKeyModal(true);
                        }}
                        title={
                          hasSavedApiKey
                            ? 'จัดการหรือลบ Gemini API Key ที่บันทึกไว้'
                            : 'ตั้งค่า Gemini API Key สำหรับ AI OCR'
                        }
                        className="relative inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline text-[11px]">API Key</span>
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            hasSavedApiKey ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                        />
                      </button>
                    </div>
                  ) : (
                    <span className="hidden xl:inline-flex items-center gap-1 text-[11px] text-slate-500 px-2 py-0.5 bg-slate-100 rounded-md">
                      <ScanText className="w-3 h-3 text-sky-600" />
                      <span>ตรวจพบ {pageDetectedBlocks.length} จุด</span>
                    </span>
                  )}

                  {selectedDetectedBlock && (
                    selectedDetectedBlock.status === 'deleted' ? (
                      <button
                        type="button"
                        onClick={() => restoreDetectedBlock(currentPage, selectedDetectedBlock.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 font-medium cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>กู้คืน</span>
                      </button>
                    ) : (
                      <>
                        {selectedDetectedBlock.status === 'edited' && (
                          <button
                            type="button"
                            onClick={() =>
                              restoreDetectedBlock(currentPage, selectedDetectedBlock.id)
                            }
                            title="คืนค่าข้อความต้นฉบับ"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                          >
                            <Undo2 className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">คืนค่าเดิม</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            deleteDetectedBlock(currentPage, selectedDetectedBlock.id)
                          }
                          title="ลบข้อความนี้ออกจาก PDF"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-red-50 hover:bg-red-100 border border-red-200 text-red-600 font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">ลบ</span>
                        </button>
                      </>
                    )
                  )}

                  {isSelectedOverlayText && selectedItem && (
                    <button
                      type="button"
                      onClick={() => {
                        pushUndoSnapshot();
                        setOverlays((prev) => prev.filter((o) => o.id !== selectedItem.id));
                        setSelectedId(null);
                        setEditingTextId(null);
                        setResult(null);
                      }}
                      title="ลบข้อความที่เลือก"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-red-50 hover:bg-red-100 border border-red-200 text-red-600 font-medium cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">ลบ</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Contextual Shape & Drawing Style Bar (matches reference formatting bar) */}
            {showFormatBar && (
              <div
                ref={styleBarRef}
                className="flex flex-wrap items-center gap-2 px-3 py-1.5 bg-white border-b border-slate-200 text-xs"
              >
                {/* Fill Color (for non-linear shapes) */}
                {(isSelectedShape ? !activeIsLinear : editorMode !== 'draw') && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setOpacityMenuOpen(false);
                        setColorPopover((p) => (p === 'fill' ? null : 'fill'));
                      }}
                      title="สีพื้นรูปร่าง"
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      <span
                        className="w-4 h-4 rounded-xs border border-slate-300 block"
                        style={{
                          backgroundColor: activeFillColor ?? 'transparent',
                          backgroundImage: !activeFillColor
                            ? 'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)'
                            : undefined,
                          backgroundSize: !activeFillColor ? '8px 8px' : undefined,
                          backgroundPosition: !activeFillColor ? '0 0, 0 4px, 4px -4px, -4px 0' : undefined,
                        }}
                      />
                      <span className="text-slate-600 hidden sm:inline">สีพื้น</span>
                      <ChevronDown className="w-3 h-3 text-slate-400" />
                    </button>

                    {colorPopover === 'fill' && (
                      <div className="absolute left-0 top-full mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-xl p-2.5 z-30 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-600">สีพื้นรูปร่าง</span>
                          <button
                            type="button"
                            onClick={() => setVectorFill(null)}
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                              activeFillColor === null
                                ? 'bg-violet-50 text-violet-700 border-violet-400 font-semibold'
                                : 'text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-[2px] border border-slate-300 shrink-0"
                              style={{
                                backgroundImage:
                                  'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)',
                                backgroundSize: '6px 6px',
                                backgroundPosition: '0 0, 0 3px, 3px -3px, -3px 0',
                              }}
                            />
                            <span>โปร่งใส (ไม่มีสี)</span>
                          </button>
                        </div>
                        <div className="grid grid-cols-5 gap-1.5">
                          {SHAPE_COLOR_PRESETS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setVectorFill(c)}
                              className={`w-7 h-7 rounded-md border cursor-pointer ${
                                activeFillColor === c
                                  ? 'ring-2 ring-violet-600 border-white'
                                  : 'border-slate-300'
                              }`}
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                        <label className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[11px] text-slate-600 cursor-pointer">
                          <span>กำหนดสีเอง:</span>
                          <span className="relative inline-flex items-center">
                            <input
                              type="color"
                              value={activeFillColor ?? '#0f172a'}
                              onChange={(e) => setVectorFill(e.target.value)}
                              className="w-8 h-6 rounded border border-slate-300 cursor-pointer opacity-0 absolute inset-0"
                            />
                            <span
                              className="w-8 h-6 rounded border border-slate-300 block pointer-events-none"
                              style={{
                                backgroundColor: activeFillColor ?? 'transparent',
                                backgroundImage: !activeFillColor
                                  ? 'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)'
                                  : undefined,
                                backgroundSize: !activeFillColor ? '8px 8px' : undefined,
                                backgroundPosition: !activeFillColor
                                  ? '0 0, 0 4px, 4px -4px, -4px 0'
                                  : undefined,
                              }}
                            />
                          </span>
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {/* Stroke / Line Color */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setOpacityMenuOpen(false);
                      setColorPopover((p) => (p === 'stroke' ? null : 'stroke'));
                    }}
                    title="สีเส้น / สีเส้นขอบ"
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <span
                      className="w-4 h-4 rounded-xs block"
                      style={{
                        border: activeStrokeColor
                          ? `2.5px solid ${activeStrokeColor}`
                          : '1.5px dashed #94a3b8',
                      }}
                    />
                    <span className="text-slate-600 hidden sm:inline">
                      {editorMode === 'draw' || activeIsLinear ? 'สีเส้น' : 'เส้นขอบ'}
                    </span>
                    <ChevronDown className="w-3 h-3 text-slate-400" />
                  </button>

                  {colorPopover === 'stroke' && (
                    <div className="absolute left-0 top-full mt-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-xl p-2.5 z-30 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-600">
                          {editorMode === 'draw' || activeIsLinear ? 'สีเส้น' : 'สีเส้นขอบ'}
                        </span>
                        {isSelectedShape && !activeIsLinear && (
                          <button
                            type="button"
                            onClick={() => setVectorStroke(null)}
                            className="text-[11px] font-medium text-violet-600 hover:text-violet-800 cursor-pointer"
                          >
                            ไม่มีเส้นขอบ
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {SHAPE_COLOR_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setVectorStroke(c)}
                            className={`w-7 h-7 rounded-md border cursor-pointer ${
                              activeStrokeColor === c
                                ? 'ring-2 ring-violet-600 border-white'
                                : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                      <label className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px] text-slate-600 cursor-pointer">
                        <span>กำหนดสีเอง:</span>
                        <input
                          type="color"
                          value={activeStrokeColor ?? '#ef4444'}
                          onChange={(e) => setVectorStroke(e.target.value)}
                          className="w-8 h-6 rounded border border-slate-300 cursor-pointer"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Rotate Left / Right (when a shape or drawing is selected) */}
                {isSelectedVector && (
                  <>
                    <span className="h-4 w-px bg-slate-200" />
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => rotateSelectedVector(-15)}
                        title="หมุนซ้าย 15°"
                        className="p-1.5 rounded-md hover:bg-slate-100 text-slate-600 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => rotateSelectedVector(15)}
                        title="หมุนขวา 15°"
                        className="p-1.5 rounded-md hover:bg-slate-100 text-slate-600 cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      {activeRotation !== 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedOverlay((o) =>
                              o.kind === 'shape' || o.kind === 'drawing' ? { ...o, rotation: 0 } : o,
                            )
                          }
                          title="คลิกเพื่อรีเซ็ตมุมเป็น 0°"
                          className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 font-mono text-[11px] text-slate-600 cursor-pointer"
                        >
                          {activeRotation}°
                        </button>
                      )}
                    </div>
                  </>
                )}

                <span className="h-4 w-px bg-slate-200" />

                {/* Opacity */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setColorPopover(null);
                      setOpacityMenuOpen((v) => !v);
                    }}
                    title="ความทึบแสง"
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-xs border border-slate-300 block"
                      style={{
                        backgroundImage:
                          'linear-gradient(45deg, #94a3b8 25%, transparent 25%), linear-gradient(-45deg, #94a3b8 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #94a3b8 75%), linear-gradient(-45deg, transparent 75%, #94a3b8 75%)',
                        backgroundSize: '8px 8px',
                        backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0',
                      }}
                    />
                    <span className="font-mono font-medium text-slate-700 tabular-nums">
                      {Math.round(activeOpacity * 100)}%
                    </span>
                    <ChevronDown className="w-3 h-3 text-slate-400" />
                  </button>

                  {opacityMenuOpen && (
                    <div className="absolute left-0 top-full mt-1.5 w-24 bg-white border border-slate-200 rounded-lg shadow-xl py-1 z-30">
                      {[1, 0.85, 0.75, 0.5, 0.25, 0.1].map((op) => (
                        <button
                          key={op}
                          type="button"
                          onClick={() => setVectorOpacity(op)}
                          className={`w-full text-left px-3 py-1 font-mono hover:bg-slate-100 cursor-pointer ${
                            Math.abs(activeOpacity - op) < 0.03
                              ? 'text-violet-700 font-semibold bg-violet-50/50'
                              : 'text-slate-700'
                          }`}
                        >
                          {Math.round(op * 100)}%
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <span className="h-4 w-px bg-slate-200" />

                {/* Stroke Width (pt) */}
                <div className="inline-flex items-center gap-1.5" title="ความหนาเส้น (pt)">
                  <div className="flex flex-col gap-[2px] w-4 text-slate-500">
                    <span className="h-[1px] bg-current rounded-full" />
                    <span className="h-[2px] bg-current rounded-full" />
                    <span className="h-[3px] bg-current rounded-full" />
                  </div>
                  <input
                    type="number"
                    min={isSelectedShape && !activeIsLinear ? 0 : 1}
                    max={24}
                    value={activeStrokeWidth}
                    onChange={(e) => setVectorStrokeWidth(Number(e.target.value) || 0)}
                    className="w-12 px-1.5 py-0.5 font-mono text-center border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-violet-500"
                  />
                  <span className="text-slate-500">pt</span>
                </div>

                {/* Right side action: Delete selected or Finish Drawing */}
                <div className="ml-auto flex items-center gap-2">
                  {editorMode === 'draw' && (
                    <button
                      type="button"
                      onClick={() => setEditorMode('select')}
                      className="px-2.5 py-1 rounded-md bg-violet-600 hover:bg-violet-700 text-white font-medium cursor-pointer"
                    >
                      เสร็จสิ้นการวาด
                    </button>
                  )}
                  {isSelectedVector && selectedItem && (
                    <button
                      type="button"
                      onClick={() => {
                        setOverlays((prev) => prev.filter((o) => o.id !== selectedItem.id));
                        setSelectedId(null);
                        setResult(null);
                      }}
                      title="ลบรายการที่เลือก"
                      className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            </div>

            {/* Editor Split Body: Left Thumbnails + Full-Length Stage + Sticky Controls */}
            <div className="relative flex flex-1 min-h-[75vh] bg-slate-200/75 rounded-b-xl">
              {/* Collapsible Left Thumbnail Strip */}
              {showThumbSidebar && (
                <div
                  className="w-24 sm:w-28 shrink-0 bg-slate-100 border-r border-slate-200 rounded-bl-xl p-2 space-y-2.5 self-start sticky z-10 overflow-y-auto"
                  style={{
                    top: `${(isInsideReader ? 0 : 64) + editorHeaderHeight}px`,
                    maxHeight: `calc(100vh - ${(isInsideReader ? 0 : 64) + editorHeaderHeight + 16}px)`,
                  }}
                >
                  {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => {
                    const isActive = pageNum === currentPage;
                    const dirtyCount = (detectedByPage[pageNum] ?? []).filter(
                      (b) => b.status !== 'original',
                    ).length;
                    const itemCount =
                      overlays.filter((o) => o.pageNumber === pageNum).length + dirtyCount;
                    const thumbUrl = thumbnails[pageNum - 1];
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => void changePage(pageNum)}
                        className="w-full flex flex-col items-center gap-1 group cursor-pointer focus:outline-none"
                      >
                        <div
                          className={`relative w-full rounded-md overflow-hidden bg-white transition-all ${
                            isActive
                              ? 'border-2 border-violet-600 ring-2 ring-violet-200 shadow-xs'
                              : 'border border-slate-300 group-hover:border-violet-400'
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
                            <div className="aspect-[3/4] bg-slate-50 flex items-center justify-center text-[10px] text-slate-400">
                              {pageNum}
                            </div>
                          )}
                          {itemCount > 0 && (
                            <span
                              title={`มี ${itemCount} รายการบนหน้านี้`}
                              className="absolute top-1 right-1 px-1.5 py-0.5 rounded-full bg-violet-600 text-white text-[9px] font-bold leading-none shadow-xs"
                            >
                              {itemCount}
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[11px] font-mono tabular-nums ${
                            isActive ? 'font-bold text-violet-700' : 'text-slate-500'
                          }`}
                        >
                          {pageNum}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Slim Vertical Collapse Handle */}
              <button
                type="button"
                onClick={() => setShowThumbSidebar((v) => !v)}
                title={showThumbSidebar ? 'ซ่อนแถบภาพย่อ' : 'เปิดแถบภาพย่อ'}
                className="hidden sm:flex w-3.5 shrink-0 bg-slate-200/90 hover:bg-slate-300 border-r border-slate-300/80 items-center justify-center text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
              >
                {showThumbSidebar ? (
                  <ChevronLeft className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
              </button>

              {/* Wide Document Stage (expands to full page width & height) */}
              <div
                ref={viewportRef}
                onClick={(e) => {
                  if (e.target === e.currentTarget && editorMode !== 'draw') {
                    setSelectedId(null);
                    setSelectedDetectedId(null);
                    setEditingTextId(null);
                  }
                }}
                className="flex-1 min-w-0 flex flex-col justify-between p-4 sm:p-5"
              >
                <div className="w-full overflow-x-auto">
                  <div className="min-w-full w-fit flex justify-center">
                    {pagePreviewUrl && (
                    <div
                      ref={stageRef}
                      onPointerDown={(e) => {
                        if (e.target === e.currentTarget && editorMode !== 'draw') {
                          setSelectedId(null);
                          setSelectedDetectedId(null);
                          setEditingTextId(null);
                        }
                        onStagePointerDown(e);
                      }}
                      onPointerMove={onStagePointerMove}
                      onPointerUp={finalizeStageDrawing}
                      onPointerCancel={finalizeStageDrawing}
                      style={{ width: `${displayWidth}px` }}
                      className={`relative bg-white shadow-md select-none shrink-0 ${
                        editorMode === 'draw' ? 'cursor-crosshair touch-none' : ''
                      }`}
                    >
                      <img
                        src={pagePreviewUrl}
                        alt={`หน้า ${currentPage}`}
                        draggable={false}
                        className="w-full h-auto block pointer-events-none"
                      />

                      {/* Detected PDF Text Blocks: Mask original text when edited/deleted or currently typing inline */}
                      {pageDetectedBlocks.map((block) => {
                        const isSelected =
                          selectedDetectedId === block.id && editorMode !== 'draw';
                        const isEditing =
                          editingTextId === block.id &&
                          editorMode !== 'draw' &&
                          block.status !== 'deleted';
                        const showMask =
                          block.status === 'deleted' ||
                          block.status === 'edited' ||
                          isEditing;
                        const textPx = Math.max(7, block.fontSize * ptScale);
                        const decorParts: string[] = [];
                        if (block.underline) decorParts.push('underline');
                        if (block.strikethrough) decorParts.push('line-through');

                        return (
                          <React.Fragment key={block.id}>
                            {/* Seamless background mask over original text bounding box */}
                            {showMask && (
                              <div
                                onClick={(e) => {
                                  if (editorMode !== 'edit-text') return;
                                  e.stopPropagation();
                                  setSelectedId(null);
                                  setSelectedDetectedId(block.id);
                                }}
                                title={
                                  block.status === 'deleted' && editorMode === 'edit-text'
                                    ? 'ข้อความถูกลบ — คลิกเพื่อกู้คืน'
                                    : undefined
                                }
                                style={{
                                  left: `calc(${block.origXPct * 100}% - 0.6px)`,
                                  top: `calc(${block.origYPct * 100}% - 0.8px)`,
                                  width: `calc(${block.origWPct * 100}% + 1.2px)`,
                                  height: `calc(${block.origHPct * 100}% + 1.6px)`,
                                  backgroundColor: block.maskColor,
                                }}
                                className={`absolute ${
                                  block.status === 'deleted'
                                    ? editorMode === 'edit-text'
                                      ? isSelected
                                        ? 'ring-2 ring-red-500 border border-dashed border-red-400 cursor-pointer z-[5]'
                                        : 'border border-dashed border-red-300/60 hover:border-red-500 cursor-pointer z-[2]'
                                      : 'pointer-events-none z-[1]'
                                    : 'pointer-events-none z-[1]'
                                }`}
                              >
                                {block.status === 'deleted' &&
                                  isSelected &&
                                  editorMode === 'edit-text' && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        restoreDetectedBlock(currentPage, block.id);
                                      }}
                                      title="กู้คืนข้อความเดิม"
                                      className="absolute -top-6 left-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-medium shadow-sm whitespace-nowrap cursor-pointer z-20"
                                    >
                                      <Undo2 className="w-2.5 h-2.5" />
                                      <span>กู้คืนข้อความ</span>
                                    </button>
                                  )}
                              </div>
                            )}

                            {/* Interactive / Editable Detected Text Layer */}
                            {block.status !== 'deleted' &&
                              (editorMode === 'edit-text' || block.status === 'edited') && (
                                <div
                                  onClick={(e) => {
                                    if (editorMode === 'draw') return;
                                    e.stopPropagation();
                                  }}
                                  onPointerDown={(e) => startDetectedDrag(e, block)}
                                  onPointerMove={moveDrag}
                                  onPointerUp={() => endDrag(block.id)}
                                  onPointerCancel={() => endDrag()}
                                  style={{
                                    left: `${block.xPct * 100}%`,
                                    top: `${block.yPct * 100}%`,
                                    minWidth: `${block.wPct * 100}%`,
                                    minHeight: `${block.hPct * 100}%`,
                                    pointerEvents: editorMode === 'draw' ? 'none' : 'auto',
                                  }}
                                  className={`absolute rounded-[2px] transition-colors touch-none ${
                                    isEditing
                                      ? 'ring-2 ring-sky-600 z-20 cursor-text'
                                      : isSelected
                                        ? 'ring-2 ring-sky-600 bg-sky-50/15 z-10 cursor-move'
                                        : editorMode === 'edit-text'
                                          ? 'border border-dashed border-sky-400/45 hover:border-sky-600 hover:bg-sky-500/8 z-[3] cursor-pointer'
                                          : 'hover:ring-1 hover:ring-sky-400 z-[4] cursor-move'
                                  }`}
                                >
                                  {(isSelected || isEditing) && (
                                    <button
                                      type="button"
                                      title="ลบข้อความนี้ออกจาก PDF"
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        deleteDetectedBlock(currentPage, block.id);
                                      }}
                                      className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-sky-600 hover:bg-red-600 text-white flex items-center justify-center shadow-xs cursor-pointer z-30 transition-colors"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}

                                  {isEditing ? (
                                    <textarea
                                      autoFocus
                                      rows={Math.max(1, block.text.split('\n').length)}
                                      value={block.text}
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        ensureSessionSnapshot(`inline-${block.id}`);
                                        updateDetectedBlock(currentPage, block.id, (b) => ({
                                          ...b,
                                          text: val,
                                          status: val !== b.origText ? 'edited' : b.status,
                                        }));
                                      }}
                                      onBlur={() => {
                                        typingSnapshotIdRef.current = null;
                                        setEditingTextId((cur) =>
                                          cur === block.id ? null : cur,
                                        );
                                        if (block.text.trim().length === 0) {
                                          deleteDetectedBlock(currentPage, block.id, false);
                                        }
                                      }}
                                      style={{
                                        fontFamily: getFontCss(block.fontFamily, customFonts),
                                        fontSize: `${textPx}px`,
                                        fontWeight: block.bold ? 700 : 400,
                                        fontStyle: block.italic ? 'italic' : 'normal',
                                        textDecoration: decorParts.join(' ') || 'none',
                                        color: block.color,
                                        backgroundColor: block.bgColor ?? block.maskColor,
                                        textAlign: block.align,
                                        opacity: block.opacity,
                                        lineHeight: 1.32,
                                        minWidth: `${Math.max(48, block.wPct * displayWidth)}px`,
                                      }}
                                      className="w-full px-0 py-0 border-0 outline-none resize-none overflow-hidden block"
                                    />
                                  ) : block.status === 'edited' ? (
                                    <div
                                      onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        setEditingTextId(block.id);
                                      }}
                                      style={{
                                        fontFamily: getFontCss(block.fontFamily, customFonts),
                                        fontSize: `${textPx}px`,
                                        fontWeight: block.bold ? 700 : 400,
                                        fontStyle: block.italic ? 'italic' : 'normal',
                                        textDecoration: decorParts.join(' ') || 'none',
                                        color: block.color,
                                        backgroundColor: block.bgColor ?? 'transparent',
                                        textAlign: block.align,
                                        opacity: block.opacity,
                                        lineHeight: 1.32,
                                        whiteSpace: 'pre-wrap',
                                      }}
                                      className={block.bgColor ? 'px-0.5' : 'px-0'}
                                    >
                                      {block.text}
                                    </div>
                                  ) : null}
                                </div>
                              )}
                          </React.Fragment>
                        );
                      })}

                      {pageOverlays.map((item) => {
                        const isSelected = item.id === selectedId && editorMode !== 'draw';
                        const isBoxSized =
                          item.kind === 'shape' || item.kind === 'drawing';
                        const boxW = isBoxSized ? item.wPct * displayWidth : 0;
                        const boxH = isBoxSized ? item.hPct * displayHeight : 0;
                        const strokePx =
                          isBoxSized ? item.strokeWidth * ptScale : 0;
                        const isEditingOverlayText =
                          item.kind === 'text' && editingTextId === item.id;

                        return (
                          <div
                            key={item.id}
                            onClick={(e) => {
                              if (editorMode === 'draw') return;
                              e.stopPropagation();
                            }}
                            onPointerDown={(e) => startDrag(e, item)}
                            onPointerMove={moveDrag}
                            onPointerUp={() => endDrag()}
                            onPointerCancel={() => endDrag()}
                            style={{
                              left: `${item.xPct * 100}%`,
                              top: `${item.yPct * 100}%`,
                              width:
                                item.kind === 'image' || item.kind === 'shape' || item.kind === 'drawing'
                                  ? `${item.wPct * 100}%`
                                  : undefined,
                              height:
                                item.kind === 'shape' || item.kind === 'drawing'
                                  ? `${item.hPct * 100}%`
                                  : undefined,
                              pointerEvents: editorMode === 'draw' ? 'none' : 'auto',
                            }}
                            className={`absolute touch-none ${
                              isEditingOverlayText ? 'cursor-text' : 'cursor-move'
                            } ${
                              item.kind === 'text' ? 'px-1 py-0.5 rounded' : ''
                            } ${
                              isSelected
                                ? 'ring-2 ring-violet-600 bg-violet-50/15 z-10'
                                : editorMode !== 'draw'
                                  ? 'hover:ring-1 hover:ring-violet-400 z-[6]'
                                  : ''
                            }`}
                          >
                            {isSelected && (
                              <>
                                <button
                                  type="button"
                                  title="ลบรายการนี้"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    pushUndoSnapshot();
                                    setOverlays((prev) => prev.filter((o) => o.id !== item.id));
                                    setSelectedId(null);
                                    if (editingTextId === item.id) setEditingTextId(null);
                                    setResult(null);
                                  }}
                                  className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-xs cursor-pointer z-20"
                                >
                                  <X className="w-3 h-3" />
                                </button>

                                {item.kind !== 'text' && (
                                  <div
                                    title="ลากเพื่อย่อ/ขยายขนาด"
                                    onPointerDown={(e) => startResize(e, item)}
                                    onPointerMove={moveResize}
                                    onPointerUp={endResize}
                                    onPointerCancel={endResize}
                                    className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-white border-2 border-violet-600 rounded-xs cursor-nwse-resize shadow-xs z-20 touch-none"
                                  />
                                )}
                              </>
                            )}

                            {item.kind === 'text' ? (
                              (() => {
                                const decorParts: string[] = [];
                                if (item.underline) decorParts.push('underline');
                                if (item.strikethrough) decorParts.push('line-through');
                                const textPx = Math.max(6, item.fontSize * ptScale);
                                if (isEditingOverlayText) {
                                  return (
                                    <textarea
                                      autoFocus
                                      rows={Math.max(1, item.text.split('\n').length)}
                                      value={item.text}
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onChange={(e) => {
                                        ensureSessionSnapshot(`overlay-${item.id}`);
                                        setOverlays((prev) =>
                                          prev.map((o) =>
                                            o.id === item.id && o.kind === 'text'
                                              ? { ...o, text: e.target.value }
                                              : o,
                                          ),
                                        );
                                        setResult(null);
                                      }}
                                      onBlur={() => {
                                        typingSnapshotIdRef.current = null;
                                        setEditingTextId((cur) => (cur === item.id ? null : cur));
                                      }}
                                      style={{
                                        fontFamily: getFontCss(item.fontFamily, customFonts),
                                        color: item.color,
                                        backgroundColor: item.bgColor ?? 'rgba(255,255,255,0.9)',
                                        fontSize: `${textPx}px`,
                                        fontWeight: item.bold ? 700 : 400,
                                        fontStyle: item.italic ? 'italic' : 'normal',
                                        textDecoration: decorParts.join(' ') || 'none',
                                        textAlign: item.align,
                                        opacity: item.opacity,
                                        lineHeight: 1.32,
                                        minWidth: '110px',
                                      }}
                                      className="px-1 py-0 border-0 outline-none resize-none overflow-hidden rounded"
                                    />
                                  );
                                }
                                return (
                                  <div
                                    onDoubleClick={(e) => {
                                      e.stopPropagation();
                                      setEditingTextId(item.id);
                                    }}
                                    title="ดับเบิลคลิกเพื่อแก้ไขข้อความบนหน้า"
                                    style={{
                                      fontFamily: getFontCss(item.fontFamily, customFonts),
                                      color: item.color,
                                      backgroundColor: item.bgColor ?? 'transparent',
                                      fontSize: `${textPx}px`,
                                      fontWeight: item.bold ? 700 : 400,
                                      fontStyle: item.italic ? 'italic' : 'normal',
                                      textDecoration: decorParts.join(' ') || 'none',
                                      textAlign: item.align,
                                      opacity: item.opacity,
                                      lineHeight: 1.32,
                                      whiteSpace: 'pre-wrap',
                                    }}
                                  >
                                    {item.text}
                                  </div>
                                );
                              })()
                            ) : item.kind === 'image' ? (
                              <img
                                src={item.dataUrl}
                                alt={item.label}
                                draggable={false}
                                className="w-full h-auto block pointer-events-none"
                              />
                            ) : item.kind === 'shape' ? (
                              <div
                                className="w-full h-full pointer-events-none"
                                style={{
                                  opacity: item.opacity,
                                  transform: `rotate(${item.rotation}deg)`,
                                }}
                              >
                                <svg
                                  viewBox={`0 0 ${Math.max(1, boxW)} ${Math.max(1, boxH)}`}
                                  className="w-full h-full overflow-visible block"
                                >
                                  {item.shape === 'rect' && (
                                    <rect
                                      x={0}
                                      y={0}
                                      width={boxW}
                                      height={boxH}
                                      fill={item.fillColor ?? 'none'}
                                      stroke={item.strokeColor ?? 'none'}
                                      strokeWidth={item.strokeColor ? strokePx : 0}
                                      strokeLinejoin="round"
                                    />
                                  )}
                                  {item.shape === 'rounded-rect' && (
                                    <rect
                                      x={0}
                                      y={0}
                                      width={boxW}
                                      height={boxH}
                                      rx={Math.min(boxW, boxH) * 0.16}
                                      ry={Math.min(boxW, boxH) * 0.16}
                                      fill={item.fillColor ?? 'none'}
                                      stroke={item.strokeColor ?? 'none'}
                                      strokeWidth={item.strokeColor ? strokePx : 0}
                                      strokeLinejoin="round"
                                    />
                                  )}
                                  {item.shape === 'circle' && (
                                    <ellipse
                                      cx={boxW / 2}
                                      cy={boxH / 2}
                                      rx={boxW / 2}
                                      ry={boxH / 2}
                                      fill={item.fillColor ?? 'none'}
                                      stroke={item.strokeColor ?? 'none'}
                                      strokeWidth={item.strokeColor ? strokePx : 0}
                                    />
                                  )}
                                  {item.shape === 'triangle' && (
                                    <polygon
                                      points={`${boxW / 2},0 ${boxW},${boxH} 0,${boxH}`}
                                      fill={item.fillColor ?? 'none'}
                                      stroke={item.strokeColor ?? 'none'}
                                      strokeWidth={item.strokeColor ? strokePx : 0}
                                      strokeLinejoin="round"
                                    />
                                  )}
                                  {item.shape === 'line' && (
                                    <line
                                      x1={0}
                                      y1={boxH / 2}
                                      x2={boxW}
                                      y2={boxH / 2}
                                      stroke={item.strokeColor || item.fillColor || '#ef4444'}
                                      strokeWidth={Math.max(1, strokePx)}
                                      strokeLinecap="round"
                                    />
                                  )}
                                  {item.shape === 'arrow' && (() => {
                                    const col = item.strokeColor || item.fillColor || '#ef4444';
                                    const sw = Math.max(1, strokePx);
                                    const headLen = Math.min(boxW * 0.65, Math.max(10, sw * 3.2));
                                    const headHalfW = Math.max(5, sw * 1.7);
                                    const cy = boxH / 2;
                                    const shaftEnd = Math.max(0, boxW - headLen * 0.72);
                                    return (
                                      <g>
                                        <line
                                          x1={0}
                                          y1={cy}
                                          x2={shaftEnd}
                                          y2={cy}
                                          stroke={col}
                                          strokeWidth={sw}
                                          strokeLinecap="round"
                                        />
                                        <polygon
                                          points={`${boxW},${cy} ${boxW - headLen},${cy - headHalfW} ${boxW - headLen},${cy + headHalfW}`}
                                          fill={col}
                                        />
                                      </g>
                                    );
                                  })()}
                                </svg>
                              </div>
                            ) : (
                              <div
                                className="w-full h-full pointer-events-none"
                                style={{
                                  opacity: item.opacity,
                                  transform: `rotate(${item.rotation}deg)`,
                                }}
                              >
                                <svg
                                  viewBox={`0 0 ${Math.max(1, boxW)} ${Math.max(1, boxH)}`}
                                  className="w-full h-full overflow-visible block"
                                >
                                  <path
                                    d={buildSmoothSvgPath(item.points, boxW, boxH)}
                                    fill="none"
                                    stroke={item.strokeColor}
                                    strokeWidth={Math.max(1, strokePx)}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {/* Live Freehand Stroke Preview */}
                      {activeDrawPtsPx && activeDrawPtsPx.length > 0 && (
                        <svg
                          viewBox={`0 0 ${Math.max(1, displayWidth)} ${Math.max(1, displayHeight)}`}
                          className="absolute inset-0 w-full h-full pointer-events-none z-20"
                          style={{ opacity: defaultOpacity }}
                        >
                          <path
                            d={buildSmoothSvgPath(
                              activeDrawPtsPx.map((p) => ({
                                x: p.x / Math.max(1, displayWidth),
                                y: p.y / Math.max(1, displayHeight),
                              })),
                              displayWidth,
                              displayHeight,
                            )}
                            fill="none"
                            stroke={defaultStrokeColor}
                            strokeWidth={Math.max(1, defaultStrokeWidth * ptScale)}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </div>
                  )}
                  </div>
                </div>

                {/* Sticky Bottom Page & Zoom Control Bar */}
                <div className="pointer-events-none sticky bottom-3 z-20 flex justify-center pt-4">
                  <div className="pointer-events-auto inline-flex items-center gap-1 sm:gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800/95 text-white shadow-lg border border-slate-700/80 backdrop-blur-xs">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => void changePage(currentPage - 1)}
                      title="หน้าก่อนหน้า"
                      className="p-1 rounded hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={currentPage >= numPages}
                      onClick={() => void changePage(currentPage + 1)}
                      title="หน้าถัดไป"
                      className="p-1 rounded hover:bg-slate-700 disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>

                    <div className="flex items-center gap-1 text-xs font-mono tabular-nums px-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={pageInput}
                        onChange={(e) => setPageInput(e.target.value)}
                        onBlur={commitPageInput}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            commitPageInput();
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        className="w-9 px-1.5 py-0.5 text-center bg-slate-700 text-white rounded border border-slate-600 focus:outline-none focus:border-violet-400"
                      />
                      <span className="text-slate-300">/ {numPages}</span>
                    </div>

                    <span className="h-4 w-px bg-slate-600 mx-0.5" />

                    <button
                      type="button"
                      onClick={() => applyZoomFactor(effectiveZoom - 0.15)}
                      title="ย่อ (-15%)"
                      className="p-1 rounded hover:bg-slate-700 cursor-pointer"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => applyZoomFactor(effectiveZoom + 0.15)}
                      title="ขยาย (+15%)"
                      className="p-1 rounded hover:bg-slate-700 cursor-pointer"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>

                    <div ref={zoomMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setZoomMenuOpen((v) => !v)}
                        title="เลือกระดับการซูม"
                        className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-xs font-mono font-medium tabular-nums cursor-pointer"
                      >
                        {zoomPercent}%
                      </button>

                      {zoomMenuOpen && (
                        <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-32 bg-slate-800 border border-slate-700 rounded-lg shadow-xl py-1 text-xs z-30">
                          {[0.5, 0.75, 1, 1.25, 1.5, 2, 2.5].map((z) => (
                            <button
                              key={z}
                              type="button"
                              onClick={() => applyZoomFactor(z)}
                              className={`w-full text-left px-3 py-1.5 hover:bg-slate-700 font-mono cursor-pointer ${
                                zoomMode === 'custom' && Math.abs(customZoom - z) < 0.02
                                  ? 'text-violet-300 font-semibold'
                                  : 'text-slate-200'
                              }`}
                            >
                              {Math.round(z * 100)}%
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setZoomMode('fitWidth')}
                      title="พอดีความกว้าง"
                      className={`p-1 rounded transition-colors cursor-pointer ${
                        zoomMode === 'fitWidth'
                          ? 'bg-violet-600 text-white'
                          : 'hover:bg-slate-700 text-slate-200'
                      }`}
                    >
                      <MoveHorizontal className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setZoomMode('fitPage')}
                      title="พอดีเต็มหน้า"
                      className={`p-1 rounded transition-colors cursor-pointer ${
                        zoomMode === 'fitPage'
                          ? 'bg-violet-600 text-white'
                          : 'hover:bg-slate-700 text-slate-200'
                      }`}
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Editing Toolbox */}
          <div className="w-full lg:w-[310px] xl:w-[320px] shrink-0">
            <div className={`space-y-4 lg:sticky ${isInsideReader ? 'lg:top-4' : 'lg:top-20'}`}>
            {/* Add Text */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Type className="w-4 h-4 text-violet-600" />
                <span>เพิ่มข้อความลงบนหน้า</span>
              </div>
              <textarea
                ref={textInputRef}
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

            {/* Shapes, Lines & Freehand Drawing */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Shapes className="w-4 h-4 text-violet-600" />
                  <span>รูปร่าง / รูปทรง / วาดเส้น</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { kind: 'rect' as ShapeKind, label: 'สี่เหลี่ยม', icon: Square },
                  { kind: 'rounded-rect' as ShapeKind, label: 'มุมมน', icon: Square },
                  { kind: 'circle' as ShapeKind, label: 'วงกลม', icon: Circle },
                  { kind: 'triangle' as ShapeKind, label: 'สามเหลี่ยม', icon: Triangle },
                  { kind: 'line' as ShapeKind, label: 'เส้นตรง', icon: Minus },
                  { kind: 'arrow' as ShapeKind, label: 'ลูกศร', icon: ArrowRight },
                ].map((s) => {
                  const Icon = s.icon;
                  return (
                    <button
                      key={s.kind}
                      type="button"
                      onClick={() => addShapeOverlay(s.kind)}
                      className="flex flex-col items-center gap-1 py-2 px-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-violet-50 hover:text-violet-700 border border-slate-200 hover:border-violet-300 rounded-lg transition-colors cursor-pointer"
                    >
                      <Icon className="w-4 h-4" />
                      <span>{s.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setEditorMode((m) => (m === 'draw' ? 'select' : 'draw'))}
                className={`w-full inline-flex items-center justify-center gap-2 py-2 px-3 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                  editorMode === 'draw'
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'text-slate-700 bg-slate-50 hover:bg-slate-100 border-slate-200'
                }`}
              >
                <Pencil className="w-4 h-4" />
                <span>
                  {editorMode === 'draw'
                    ? 'กำลังวาดเส้นอิสระ (คลิกเพื่อออก)'
                    : 'วาดเส้นอิสระบนหน้ากระดาษ'}
                </span>
              </button>
            </div>

            {/* Image & Signature */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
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
                  onClick={() => {
                    setHasDrawnStroke(false);
                    setSigTab(savedSignatures.length > 0 ? 'saved' : 'draw');
                    setShowSigPad(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs sm:text-sm font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
                >
                  <Signature className="w-4 h-4 text-violet-600" />
                  <span>ลายเซ็น (วาด/PNG)</span>
                </button>
              </div>

              {savedSignatures.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-600">
                      ลายเซ็นที่บันทึกไว้ ({savedSignatures.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSigTab('upload');
                        setShowSigPad(true);
                      }}
                      className="text-violet-600 hover:text-violet-800 font-medium cursor-pointer"
                    >
                      + เพิ่ม PNG
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-0.5">
                    {savedSignatures.map((sig) => (
                      <div
                        key={sig.id}
                        className="group relative border border-slate-200 hover:border-violet-400 rounded-lg bg-slate-50/70 p-1.5 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => placeSignatureOverlay(sig.dataUrl, sig.aspect, sig.label)}
                          title={`วาง "${sig.label}" ลงบนหน้า ${currentPage}`}
                          className="w-full flex flex-col items-center gap-1 cursor-pointer"
                        >
                          <div className="w-full h-11 bg-white rounded border border-slate-100 flex items-center justify-center p-1 overflow-hidden">
                            <img
                              src={sig.dataUrl}
                              alt={sig.label}
                              className="max-w-full max-h-full object-contain"
                            />
                          </div>
                          <span className="text-[11px] text-slate-600 truncate w-full text-center">
                            {sig.label}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteSavedSignature(sig.id)}
                          title="ลบลายเซ็นนี้"
                          className="absolute top-1 right-1 p-1 rounded bg-white/90 text-slate-400 hover:text-red-600 border border-slate-200 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Selected detected PDF text inspector */}
            {selectedDetectedBlock && (
              <div className="bg-white border border-sky-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-sky-800">
                    ข้อความที่ตรวจพบในหน้า {currentPage}
                  </span>
                  <div className="flex items-center gap-2">
                    {selectedDetectedBlock.status !== 'original' && (
                      <button
                        type="button"
                        onClick={() =>
                          restoreDetectedBlock(currentPage, selectedDetectedBlock.id)
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>คืนค่าเดิม</span>
                      </button>
                    )}
                    {selectedDetectedBlock.status !== 'deleted' && (
                      <button
                        type="button"
                        onClick={() =>
                          deleteDetectedBlock(currentPage, selectedDetectedBlock.id)
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>ลบข้อความ</span>
                      </button>
                    )}
                  </div>
                </div>

                {selectedDetectedBlock.status === 'deleted' ? (
                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                    ข้อความ &ldquo;{selectedDetectedBlock.origText}&rdquo; ถูกลบและปิดทับด้วยสีพื้นแล้ว
                    กด &ldquo;คืนค่าเดิม&rdquo; เพื่อนำกลับมาได้ตลอดเวลา
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedDetectedBlock.detectedFontRaw && (
                      <div className="flex items-center justify-between gap-2 text-[11px] bg-sky-50/70 border border-sky-100 rounded-lg px-2.5 py-1.5">
                        <div className="min-w-0">
                          <span className="text-slate-500">ฟอนต์ต้นฉบับ: </span>
                          <span className="font-mono font-semibold text-sky-900 break-all">
                            {selectedDetectedBlock.detectedFontRaw}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setFontUploadError(null);
                            setShowFontModal(true);
                          }}
                          className="shrink-0 text-sky-700 hover:text-sky-900 font-medium underline cursor-pointer"
                        >
                          + เพิ่มฟอนต์นี้
                        </button>
                      </div>
                    )}
                    <textarea
                      rows={2}
                      value={selectedDetectedBlock.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        ensureSessionSnapshot(`sidebar-det-${selectedDetectedBlock.id}`);
                        updateDetectedBlock(currentPage, selectedDetectedBlock.id, (b) => ({
                          ...b,
                          text: val,
                          status: val !== b.origText ? 'edited' : b.status,
                        }));
                      }}
                      onBlur={() => {
                        typingSnapshotIdRef.current = null;
                      }}
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span>ขนาด: {selectedDetectedBlock.fontSize}px</span>
                      <input
                        type="range"
                        min={6}
                        max={64}
                        step={0.5}
                        value={selectedDetectedBlock.fontSize}
                        onChange={(e) => {
                          ensureSessionSnapshot(`slider-det-fs-${selectedDetectedBlock.id}`);
                          updateDetectedBlock(currentPage, selectedDetectedBlock.id, (b) => ({
                            ...b,
                            fontSize: Number(e.target.value),
                            status: 'edited',
                          }));
                        }}
                        onPointerUp={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        onBlur={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        className="w-28 accent-sky-600"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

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
                      pushUndoSnapshot();
                      setOverlays((prev) => prev.filter((o) => o.id !== selectedItem.id));
                      setSelectedId(null);
                      setResult(null);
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
                      onChange={(e) => {
                        ensureSessionSnapshot(`sidebar-ov-${selectedItem.id}`);
                        setOverlays((prev) =>
                          prev.map((o) =>
                            o.id === selectedItem.id && o.kind === 'text'
                              ? { ...o, text: e.target.value }
                              : o,
                          ),
                        );
                        setResult(null);
                      }}
                      onBlur={() => {
                        typingSnapshotIdRef.current = null;
                      }}
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                    <div className="flex items-center justify-between text-xs">
                      <span>ขนาด: {selectedItem.fontSize}px</span>
                      <input
                        type="range"
                        min={10}
                        max={64}
                        value={selectedItem.fontSize}
                        onChange={(e) => {
                          ensureSessionSnapshot(`slider-ov-fs-${selectedItem.id}`);
                          setOverlays((prev) =>
                            prev.map((o) =>
                              o.id === selectedItem.id && o.kind === 'text'
                                ? { ...o, fontSize: Number(e.target.value) }
                                : o,
                            ),
                          );
                          setResult(null);
                        }}
                        onPointerUp={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        onBlur={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        className="w-28 accent-violet-600"
                      />
                    </div>
                  </div>
                ) : selectedItem.kind === 'image' ? (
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
                      onChange={(e) => {
                        ensureSessionSnapshot(`slider-img-w-${selectedItem.id}`);
                        setOverlays((prev) =>
                          prev.map((o) =>
                            o.id === selectedItem.id && o.kind === 'image'
                              ? { ...o, wPct: Number(e.target.value) / 100 }
                              : o,
                          ),
                        );
                        setResult(null);
                      }}
                      onPointerUp={() => {
                        typingSnapshotIdRef.current = null;
                      }}
                      onBlur={() => {
                        typingSnapshotIdRef.current = null;
                      }}
                      className="w-full accent-violet-600"
                    />
                  </div>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-600">มุมหมุน</span>
                        <span className="font-mono">{selectedItem.rotation}°</span>
                      </div>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={1}
                        value={selectedItem.rotation}
                        onChange={(e) => {
                          ensureSessionSnapshot(`slider-rot-${selectedItem.id}`);
                          updateSelectedOverlay((o) =>
                            o.kind === 'shape' || o.kind === 'drawing'
                              ? { ...o, rotation: Number(e.target.value) }
                              : o,
                          );
                        }}
                        onPointerUp={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        onBlur={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        className="w-full accent-violet-600"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-600">ความทึบแสง</span>
                        <span className="font-mono">{Math.round(selectedItem.opacity * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        step={5}
                        value={Math.round(selectedItem.opacity * 100)}
                        onChange={(e) => {
                          ensureSessionSnapshot(`slider-op-${selectedItem.id}`);
                          setVectorOpacity(Number(e.target.value) / 100, false);
                        }}
                        onPointerUp={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        onBlur={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        className="w-full accent-violet-600"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-600">ความหนาเส้น</span>
                        <span className="font-mono">{selectedItem.strokeWidth} pt</span>
                      </div>
                      <input
                        type="range"
                        min={selectedItem.kind === 'shape' && !activeIsLinear ? 0 : 1}
                        max={24}
                        value={selectedItem.strokeWidth}
                        onChange={(e) => {
                          ensureSessionSnapshot(`slider-sw-${selectedItem.id}`);
                          setVectorStrokeWidth(Number(e.target.value), false);
                        }}
                        onPointerUp={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        onBlur={() => {
                          typingSnapshotIdRef.current = null;
                        }}
                        className="w-full accent-violet-600"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Save Button */}
            <button
              type="button"
              disabled={isProcessing || totalEditCount === 0}
              onClick={handleSavePdf}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-xs cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>บันทึกไฟล์ PDF ({totalEditCount} รายการ)</span>
            </button>
            </div>
          </div>
        </div>
      )}

      {/* Signature Pad & PNG Library Modal */}
      {showSigPad && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">ลายเซ็นของคุณ</h3>
              <button
                type="button"
                onClick={() => setShowSigPad(false)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 px-2 py-1 rounded cursor-pointer"
              >
                ปิด
              </button>
            </div>

            {/* Mode Tabs */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setHasDrawnStroke(false);
                  setSigTab('draw');
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-md transition-colors cursor-pointer ${
                  sigTab === 'draw'
                    ? 'bg-white text-violet-700 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Signature className="w-3.5 h-3.5" />
                <span>วาดลายเซ็น</span>
              </button>

              <button
                type="button"
                onClick={() => setSigTab('upload')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-md transition-colors cursor-pointer ${
                  sigTab === 'upload'
                    ? 'bg-white text-violet-700 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>เพิ่มภาพ PNG</span>
              </button>

              <button
                type="button"
                onClick={() => setSigTab('saved')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-md transition-colors cursor-pointer ${
                  sigTab === 'saved'
                    ? 'bg-white text-violet-700 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookmarkCheck className="w-3.5 h-3.5" />
                <span>ที่บันทึกไว้ ({savedSignatures.length})</span>
              </button>
            </div>

            {sigTab === 'draw' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500">ลากเมาส์หรือนิ้วเพื่อเซ็นชื่อ</span>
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

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveForReuse}
                    onChange={(e) => setSaveForReuse(e.target.checked)}
                    className="rounded border-slate-300 text-violet-600"
                  />
                  <span>บันทึกลายเซ็นนี้เก็บไว้ใช้ในรอบต่อๆ ไป</span>
                </label>

                <div className="flex items-center justify-between gap-3 pt-1">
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
                      disabled={!hasDrawnStroke}
                      onClick={confirmDrawnSignature}
                      className="px-5 py-2 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                    >
                      ใช้ลายเซ็นนี้
                    </button>
                  </div>
                </div>
              </>
            )}

            {sigTab === 'upload' && (
              <>
                <label className="flex flex-col items-center justify-center gap-2 p-5 border-2 border-dashed border-slate-300 hover:border-violet-400 rounded-xl bg-slate-50 hover:bg-violet-50/30 transition-colors cursor-pointer">
                  <Upload className="w-6 h-6 text-violet-600" />
                  <span className="text-sm font-medium text-slate-800">
                    {uploadedSigProcessedUrl ? 'เปลี่ยนไฟล์ภาพลายเซ็น (.png)' : 'เลือกไฟล์ภาพลายเซ็น (.png)'}
                  </span>
                  <span className="text-xs text-slate-500">
                    รองรับไฟล์ PNG พื้นหลังโปร่งใสหรือพื้นขาว
                  </span>
                  <input
                    type="file"
                    accept="image/png,.png"
                    className="hidden"
                    onChange={(e) => {
                      handleUploadSignaturePng(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>

                {uploadedSigProcessedUrl && (
                  <div className="space-y-3">
                    <div className="border border-slate-200 rounded-xl p-4 flex items-center justify-center h-36 overflow-hidden bg-slate-50 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:12px_12px]">
                      <img
                        src={uploadedSigProcessedUrl}
                        alt="ตัวอย่างลายเซ็น PNG"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          ชื่อเรียกสำหรับบันทึก
                        </label>
                        <input
                          type="text"
                          value={uploadedSigLabel}
                          onChange={(e) => setUploadedSigLabel(e.target.value)}
                          placeholder="เช่น ลายเซ็นส่วนตัว"
                          className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-500"
                        />
                      </div>

                      <div className="flex flex-col justify-end gap-1.5">
                        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={removeWhiteBg}
                            onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                            className="rounded border-slate-300 text-violet-600"
                          />
                          <span>ตัดพื้นหลังสีขาวให้โปร่งใส</span>
                        </label>
                        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={saveForReuse}
                            onChange={(e) => setSaveForReuse(e.target.checked)}
                            className="rounded border-slate-300 text-violet-600"
                          />
                          <span>บันทึกเก็บไว้ใช้ในรอบต่อๆ ไป</span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowSigPad(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    disabled={!uploadedSigProcessedUrl}
                    onClick={confirmUploadedSignature}
                    className="px-5 py-2 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                  >
                    ใช้ลายเซ็นนี้
                  </button>
                </div>
              </>
            )}

            {sigTab === 'saved' && (
              <>
                {savedSignatures.length === 0 ? (
                  <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 rounded-xl bg-slate-50">
                    <p className="text-sm font-medium text-slate-700">ยังไม่มีลายเซ็นที่บันทึกไว้</p>
                    <p className="text-xs text-slate-500">
                      วาดลายเซ็นใหม่ หรือเพิ่มภาพ PNG แล้วเลือกบันทึกเก็บไว้ใช้งานในครั้งถัดไปได้ทันที
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 max-h-72 overflow-y-auto pr-1">
                    {savedSignatures.map((sig) => (
                      <div
                        key={sig.id}
                        className="border border-slate-200 hover:border-violet-400 rounded-xl p-2.5 bg-slate-50/70 flex flex-col gap-2 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => placeSignatureOverlay(sig.dataUrl, sig.aspect, sig.label)}
                          className="w-full h-24 bg-white border border-slate-100 rounded-lg flex items-center justify-center p-2 cursor-pointer"
                        >
                          <img
                            src={sig.dataUrl}
                            alt={sig.label}
                            className="max-w-full max-h-full object-contain"
                          />
                        </button>
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => placeSignatureOverlay(sig.dataUrl, sig.aspect, sig.label)}
                            className="text-xs font-medium text-slate-800 hover:text-violet-700 truncate text-left cursor-pointer"
                          >
                            {sig.label}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteSavedSignature(sig.id)}
                            title="ลบลายเซ็นนี้"
                            className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => setSigTab('upload')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-700 hover:text-violet-900 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>+ เพิ่มภาพ PNG ใหม่</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSigPad(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer"
                  >
                    ปิด
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Custom Font Manager Modal */}
      {showFontModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  เพิ่มฟอนต์เพิ่มเติม (ให้ตรงกับต้นฉบับ PDF)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  รองรับไฟล์ฟอนต์ .ttf, .otf, .woff และ .woff2 (สูงสุด 4 MB ต่อไฟล์)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFontModal(false)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 px-2 py-1 rounded cursor-pointer"
              >
                ปิด
              </button>
            </div>

            <label className="flex flex-col items-center justify-center gap-2 p-5 border-2 border-dashed border-slate-300 hover:border-sky-400 rounded-xl bg-slate-50 hover:bg-sky-50/40 transition-colors cursor-pointer">
              {isFontUploading ? (
                <Loader2 className="w-6 h-6 text-sky-600 animate-spin" />
              ) : (
                <Upload className="w-6 h-6 text-sky-600" />
              )}
              <span className="text-sm font-medium text-slate-800">
                เลือกไฟล์ฟอนต์จากเครื่อง (.ttf / .otf)
              </span>
              <span className="text-xs text-slate-500 text-center">
                เช่น THSarabunPSK.ttf, THSarabunNew.ttf หรือฟอนต์ในโฟลเดอร์ C:\Windows\Fonts
              </span>
              <input
                type="file"
                multiple
                accept=".ttf,.otf,.woff,.woff2"
                className="hidden"
                onChange={(e) => {
                  void handleUploadCustomFonts(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>

            {fontUploadError && (
              <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {fontUploadError}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span>ฟอนต์ที่คุณเพิ่มไว้ ({customFonts.length})</span>
              </div>

              {customFonts.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/60">
                  ยังไม่มีฟอนต์ที่อัปโหลดเพิ่มเติม ฟอนต์ที่เพิ่มจะถูกบันทึกไว้ใช้งานในรอบถัดไปอัตโนมัติ
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {customFonts.map((cf) => (
                    <div
                      key={cf.id}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200 bg-slate-50/60"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-800 truncate">
                          {cf.label}
                        </p>
                        <p
                          style={{ fontFamily: `"${cf.cssFamily}", "Sarabun", sans-serif` }}
                          className="text-sm text-slate-700 truncate mt-0.5"
                        >
                          ตัวอย่างภาษาไทย 123456 ABC abc
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            applyTextStylePatch({ fontFamily: cf.key });
                            setShowFontModal(false);
                          }}
                          className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium cursor-pointer"
                        >
                          เลือกใช้
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteCustomFont(cf.id)}
                          title="ลบฟอนต์นี้"
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-3 py-2.5 text-[11px] text-amber-900 space-y-1">
              <p className="font-semibold">วิธีทำให้ฟอนต์ตรงกับต้นฉบับ 100%:</p>
              <p>
                1. คลิกที่ข้อความในเอกสารเพื่อดูชื่อฟอนต์ต้นฉบับที่ระบบตรวจพบ
                <br />
                2. เปิดโฟลเดอร์ฟอนต์ในเครื่อง (เช่น Windows: C:\Windows\Fonts) หรือดาวน์โหลดไฟล์ .ttf ของฟอนต์นั้นแล้วอัปโหลดที่นี่ ระบบจะจับคู่ให้อัตโนมัติทั้งตอนพิมพ์และตอนบันทึก PDF
              </p>
            </div>
          </div>
        </div>
      )}

      <GeminiApiKeyModal
        isOpen={showApiKeyModal}
        reasonMessage={apiKeyModalReason}
        onClose={() => {
          pendingOcrAfterKeyRef.current = false;
          setShowApiKeyModal(false);
          setApiKeyModalReason(null);
        }}
        onSaved={(savedKey) => {
          setHasSavedApiKey(true);
          setApiKeyModalReason(null);
          if (pendingOcrAfterKeyRef.current) {
            pendingOcrAfterKeyRef.current = false;
            void runAiOcrOnCurrentPage(savedKey);
          }
        }}
        onCleared={() => {
          setHasSavedApiKey(false);
          pendingOcrAfterKeyRef.current = false;
        }}
      />
    </ToolWorkspaceLayout>
  );
}
