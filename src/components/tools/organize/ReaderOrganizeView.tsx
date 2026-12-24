import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import Sortable from 'sortablejs';
import JSZip from 'jszip';
import { degrees, PageSizes, PDFDocument } from 'pdf-lib';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  Eye,
  FileOutput,
  FilePlus2,
  GripVertical,
  HardDrive,
  ImagePlus,
  Loader2,
  MoreHorizontal,
  PlusSquare,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  closePdfJsDocument,
  imageFileToPngOrJpgBytes,
  loadPdfJsDocument,
  loadPdfLibDocument,
  parseSplitGroups,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  stripExtension,
} from '../../../utils/pdfCore';

type PageItem =
  | {
      id: string;
      kind: 'pdf';
      sourceId: string;
      pageIndex: number; // 0-based
      thumb: string;
      rotation: number;
      baseLandscape: boolean;
      label: string;
    }
  | {
      id: string;
      kind: 'blank';
      rotation: number;
      baseLandscape: boolean;
      label: string;
    }
  | {
      id: string;
      kind: 'image';
      file: File;
      thumb: string;
      rotation: number;
      baseLandscape: boolean;
      label: string;
    };

type ActivePanel = 'none' | 'extract' | 'split';
type OpenDropdown = 'none' | 'select' | 'insert' | 'more';

export interface ReaderOrganizeViewHandle {
  buildUpdatedBytes: () => Promise<{ bytes: Uint8Array; hasChanges: boolean } | null>;
  markSaved: () => void;
}

interface ReaderOrganizeViewProps {
  tabId: string;
  fileName: string;
  initialBytes: Uint8Array;
  initialThumbs: string[];
  initialPageSizes: Record<number, { width: number; height: number }>;
  initialPage: number;
  canOverwrite: boolean;
  isGenerated?: boolean;
  isDirty?: boolean;
  onHasChangesChange?: (hasChanges: boolean) => void;
  onSaveClick: () => void | Promise<void>;
  onClose: () => void | Promise<void>;
  onExtractFiles: (
    files: File[],
    options: { deletedFromSource: boolean; updatedSourceBytes?: Uint8Array },
  ) => Promise<void>;
  onError: (msg: string | null) => void;
}

function isItemLandscape(item: PageItem): boolean {
  const quarterTurns = (Math.abs(item.rotation) / 90) % 2 === 1;
  return quarterTurns ? !item.baseLandscape : item.baseLandscape;
}

function formatSelectedIndices(indices: number[]): string {
  if (indices.length === 0) return '';
  const sorted = [...indices].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(', ');
}

function makeInitialItems(
  sourceId: string,
  thumbs: string[],
  pageSizes: Record<number, { width: number; height: number }>,
): PageItem[] {
  return thumbs.map((thumb, i) => {
    const size = pageSizes[i + 1];
    return {
      id: `${sourceId}-p${i}`,
      kind: 'pdf',
      sourceId,
      pageIndex: i,
      thumb,
      rotation: 0,
      baseLandscape: size ? size.width > size.height : false,
      label: `หน้า ${i + 1}`,
    };
  });
}

export const ReaderOrganizeView = forwardRef<ReaderOrganizeViewHandle, ReaderOrganizeViewProps>(
  function ReaderOrganizeView(
    {
      tabId,
      fileName,
      initialBytes,
      initialThumbs,
      initialPageSizes,
      initialPage,
      canOverwrite,
      isGenerated = false,
      isDirty = false,
      onHasChangesChange,
      onSaveClick,
      onClose,
      onExtractFiles,
      onError,
    },
    ref,
  ) {
    const baseName = useMemo(() => stripExtension(fileName) || 'document', [fileName]);
    const mainSourceId = useMemo(() => `main-${tabId}`, [tabId]);

    const [sources, setSources] = useState<Record<string, Uint8Array>>(() => ({
      [mainSourceId]: initialBytes,
    }));
    const [items, setItems] = useState<PageItem[]>(() =>
      makeInitialItems(mainSourceId, initialThumbs, initialPageSizes),
    );
    const [history, setHistory] = useState<PageItem[][]>([]);
    const [hasChanges, setHasChanges] = useState(false);

    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
      const clampedIdx = Math.max(0, Math.min(initialThumbs.length - 1, initialPage - 1));
      const initialItemId = `${mainSourceId}-p${clampedIdx}`;
      return initialThumbs.length > 0 ? new Set([initialItemId]) : new Set();
    });
    const [selectionInput, setSelectionInput] = useState(String(initialPage || 1));
    const [activePanel, setActivePanel] = useState<ActivePanel>('none');
    const [openDropdown, setOpenDropdown] = useState<OpenDropdown>('none');
    const [isBusy, setIsBusy] = useState(false);
    const [busyLabel, setBusyLabel] = useState('');

    // Extract options
    const [deleteAfterExtract, setDeleteAfterExtract] = useState(false);
    const [extractAsSeparate, setExtractAsSeparate] = useState(false);

    // Split options
    const [splitMode, setSplitMode] = useState<'every' | 'ranges'>('every');
    const [splitEveryN, setSplitEveryN] = useState(1);
    const [splitRangesText, setSplitRangesText] = useState(() =>
      initialThumbs.length > 1
        ? `1-${Math.ceil(initialThumbs.length / 2)}, ${Math.ceil(initialThumbs.length / 2) + 1}-${initialThumbs.length}`
        : '1',
    );

    const [previewModalItem, setPreviewModalItem] = useState<{
      title: string;
      src: string | null;
      isBlank?: boolean;
    } | null>(null);

    const itemsRef = useRef<PageItem[]>(items);
    itemsRef.current = items;
    const sourcesRef = useRef<Record<string, Uint8Array>>(sources);
    sourcesRef.current = sources;
    const hasChangesRef = useRef(hasChanges);
    hasChangesRef.current = hasChanges;

    const gridRef = useRef<HTMLDivElement>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const sortableRef = useRef<Sortable | null>(null);
    const lastClickedIdxRef = useRef<number | null>(
      Math.max(0, Math.min(initialThumbs.length - 1, initialPage - 1)),
    );
    const insertPdfInputRef = useRef<HTMLInputElement>(null);
    const insertImgInputRef = useRef<HTMLInputElement>(null);
    const replaceInputRef = useRef<HTMLInputElement>(null);

    const createdObjectUrlsRef = useRef<string[]>([]);

    // Cleanup object URLs on unmount
    useEffect(() => {
      return () => {
        createdObjectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      };
    }, []);

    // Reset state if parent switches tab or updates bytes externally (e.g. after saving)
    useEffect(() => {
      const nextSourceId = `main-${tabId}`;
      const nextItems = makeInitialItems(nextSourceId, initialThumbs, initialPageSizes);
      setSources({ [nextSourceId]: initialBytes });
      setItems(nextItems);
      setHistory([]);
      setHasChanges(false);
      onHasChangesChange?.(false);
      const clampedIdx = Math.max(0, Math.min(nextItems.length - 1, initialPage - 1));
      setSelectedIds(nextItems[clampedIdx] ? new Set([nextItems[clampedIdx].id]) : new Set());
      lastClickedIdxRef.current = clampedIdx;
      setSplitRangesText(
        nextItems.length > 1
          ? `1-${Math.ceil(nextItems.length / 2)}, ${Math.ceil(nextItems.length / 2) + 1}-${nextItems.length}`
          : '1',
      );
      setActivePanel('none');
      setOpenDropdown('none');
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tabId, initialBytes]);

    // Sync selection input text
    const selectedIndices = useMemo(() => {
      const out: number[] = [];
      items.forEach((it, idx) => {
        if (selectedIds.has(it.id)) out.push(idx + 1);
      });
      return out;
    }, [items, selectedIds]);

    useEffect(() => {
      setSelectionInput(formatSelectedIndices(selectedIndices));
    }, [selectedIndices]);

    // Close dropdowns on outside click / Escape
    useEffect(() => {
      const onMouseDown = (e: MouseEvent) => {
        if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
          setOpenDropdown('none');
        }
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setOpenDropdown('none');
          setPreviewModalItem(null);
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
          const target = e.target as HTMLElement | null;
          if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
          e.preventDefault();
          handleUndo();
        }
      };
      document.addEventListener('mousedown', onMouseDown);
      document.addEventListener('keydown', onKeyDown);
      return () => {
        document.removeEventListener('mousedown', onMouseDown);
        document.removeEventListener('keydown', onKeyDown);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [history.length]);

    // Sortable drag & drop reordering
    useEffect(() => {
      const el = gridRef.current;
      if (!el) return;

      sortableRef.current?.destroy();
      sortableRef.current = Sortable.create(el, {
        animation: 150,
        ghostClass: 'opacity-40',
        chosenClass: 'scale-[1.02]',
        filter: 'button, input',
        preventOnFilter: false,
        onEnd: (evt) => {
          if (evt.oldIndex == null || evt.newIndex == null || evt.oldIndex === evt.newIndex) {
            return;
          }
          const current = itemsRef.current;
          setHistory((h) => [...h.slice(-19), current]);
          const next = [...current];
          const [moved] = next.splice(evt.oldIndex, 1);
          next.splice(evt.newIndex, 0, moved);
          setItems(next);
          setHasChanges(true);
          onHasChangesChange?.(true);
        },
      });

      return () => {
        sortableRef.current?.destroy();
        sortableRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [items.length === 0]);

    const commitItemsChange = (updater: (prev: PageItem[]) => PageItem[]) => {
      setItems((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        setHistory((h) => [...h.slice(-19), prev]);
        setHasChanges(true);
        onHasChangesChange?.(true);
        return next;
      });
    };

    const handleUndo = () => {
      setHistory((prevHistory) => {
        if (prevHistory.length === 0) return prevHistory;
        const previousItems = prevHistory[prevHistory.length - 1];
        setItems(previousItems);
        const remainingHistory = prevHistory.slice(0, -1);
        const stillDirty = remainingHistory.length > 0;
        setHasChanges(stillDirty);
        onHasChangesChange?.(stillDirty);
        setOpenDropdown('none');
        return remainingHistory;
      });
    };

    const buildPdfBytesFromItems = async (
      targetItems: PageItem[],
      loadedSrcDocsCache?: Record<string, PDFDocument>,
    ): Promise<Uint8Array> => {
      const outDoc = await PDFDocument.create();
      const srcDocs = loadedSrcDocsCache ?? {};

      for (const item of targetItems) {
        if (item.kind === 'blank') {
          const page = outDoc.addPage(PageSizes.A4);
          if (item.rotation) page.setRotation(degrees(item.rotation));
        } else if (item.kind === 'pdf') {
          if (!srcDocs[item.sourceId]) {
            const srcBytes = sourcesRef.current[item.sourceId];
            if (!srcBytes) throw new Error('ไม่พบข้อมูลต้นฉบับของหน้าเอกสาร');
            srcDocs[item.sourceId] = await loadPdfLibDocument(srcBytes);
          }
          const [copied] = await outDoc.copyPages(srcDocs[item.sourceId], [item.pageIndex]);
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

      return await outDoc.save();
    };

    useImperativeHandle(ref, () => ({
      buildUpdatedBytes: async () => {
        if (!hasChangesRef.current) return { bytes: initialBytes, hasChanges: false };
        if (itemsRef.current.length === 0) {
          onError('ไม่สามารถบันทึกเอกสารที่ไม่มีหน้าเหลืออยู่ได้ กรุณาเพิ่มอย่างน้อย 1 หน้า');
          return null;
        }
        setIsBusy(true);
        setBusyLabel('กำลังอัปเดตหน้าเอกสาร...');
        try {
          const updated = await buildPdfBytesFromItems(itemsRef.current);
          return { bytes: updated, hasChanges: true };
        } catch (err) {
          onError(err instanceof Error ? err.message : 'ไม่สามารถประกอบไฟล์ PDF ใหม่ได้');
          return null;
        } finally {
          setIsBusy(false);
          setBusyLabel('');
        }
      },
      markSaved: () => {
        setHasChanges(false);
        hasChangesRef.current = false;
        onHasChangesChange?.(false);
      },
    }));

    const getInsertIndex = () => {
      if (selectedIds.size === 0) return items.length;
      let lastIdx = -1;
      items.forEach((it, idx) => {
        if (selectedIds.has(it.id)) lastIdx = idx;
      });
      return lastIdx >= 0 ? lastIdx + 1 : items.length;
    };

    const readPdfAsPageItems = async (file: File) => {
      const sourceId = `src-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const bytes = await readFileAsBytes(file);
      const doc = await loadPdfJsDocument(bytes, { fileName: file.name });
      const loaded: PageItem[] = [];
      try {
        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p);
          const vp = page.getViewport({ scale: 1, rotation: page.rotate });
          const { dataUrl } = await renderPdfJsPageToDataUrl(doc, p, 0.42);
          loaded.push({
            id: `${sourceId}-p${p - 1}`,
            kind: 'pdf',
            sourceId,
            pageIndex: p - 1,
            thumb: dataUrl,
            rotation: 0,
            baseLandscape: vp.width > vp.height,
            label: `${file.name} หน้า ${p}`,
          });
        }
      } finally {
        await closePdfJsDocument(doc);
      }
      return { sourceId, bytes, loaded };
    };

    const handleInsertPdf = async (file: File) => {
      onError(null);
      setIsBusy(true);
      setBusyLabel(`กำลังแทรกหน้าจาก ${file.name}...`);
      try {
        const { sourceId, bytes, loaded } = await readPdfAsPageItems(file);
        const insertAt = getInsertIndex();
        setSources((prev) => ({ ...prev, [sourceId]: bytes }));
        commitItemsChange((prev) => {
          const next = [...prev];
          next.splice(insertAt, 0, ...loaded);
          return next;
        });
        setSelectedIds(new Set(loaded.map((l) => l.id)));
      } catch (err) {
        onError(err instanceof Error ? err.message : 'ไม่สามารถแทรกไฟล์ PDF ได้');
      } finally {
        setIsBusy(false);
        setBusyLabel('');
      }
    };

    const handleInsertImages = async (files: File[]) => {
      onError(null);
      const added: PageItem[] = [];
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const thumb = URL.createObjectURL(file);
        createdObjectUrlsRef.current.push(thumb);
        const dims = await new Promise<{ w: number; h: number }>((resolve) => {
          const img = new Image();
          img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
          img.onerror = () => resolve({ w: 1, h: 1 });
          img.src = thumb;
        });
        added.push({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind: 'image',
          file,
          thumb,
          rotation: 0,
          baseLandscape: dims.w > dims.h,
          label: file.name,
        });
      }
      if (added.length > 0) {
        const insertAt = getInsertIndex();
        commitItemsChange((prev) => {
          const next = [...prev];
          next.splice(insertAt, 0, ...added);
          return next;
        });
        setSelectedIds(new Set(added.map((a) => a.id)));
      }
    };

    const addBlankPage = () => {
      const newBlank: PageItem = {
        id: `blank-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: 'blank',
        rotation: 0,
        baseLandscape: false,
        label: 'หน้าว่าง (A4)',
      };
      const insertAt = getInsertIndex();
      commitItemsChange((prev) => {
        const next = [...prev];
        next.splice(insertAt, 0, newBlank);
        return next;
      });
      setSelectedIds(new Set([newBlank.id]));
      setOpenDropdown('none');
    };

    const handleReplaceSelected = async (files: File[]) => {
      const file = files[0];
      if (!file || selectedIds.size === 0) return;

      onError(null);
      setIsBusy(true);
      setBusyLabel(`กำลังแทนที่หน้าที่เลือกด้วย ${file.name}...`);
      try {
        let replacementItems: PageItem[] = [];
        let newSourceEntry: [string, Uint8Array] | null = null;

        if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
          const { sourceId, bytes, loaded } = await readPdfAsPageItems(file);
          replacementItems = loaded;
          newSourceEntry = [sourceId, bytes];
        } else if (file.type.startsWith('image/')) {
          const thumb = URL.createObjectURL(file);
          createdObjectUrlsRef.current.push(thumb);
          const dims = await new Promise<{ w: number; h: number }>((resolve) => {
            const img = new Image();
            img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
            img.onerror = () => resolve({ w: 1, h: 1 });
            img.src = thumb;
          });
          replacementItems = [
            {
              id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              kind: 'image',
              file,
              thumb,
              rotation: 0,
              baseLandscape: dims.w > dims.h,
              label: file.name,
            },
          ];
        } else {
          onError('กรุณาเลือกไฟล์ PDF หรือรูปภาพสำหรับแทนที่');
          return;
        }

        if (newSourceEntry) {
          const [srcId, srcBytes] = newSourceEntry;
          setSources((prev) => ({ ...prev, [srcId]: srcBytes }));
        }

        commitItemsChange((prev) => {
          const firstIdx = prev.findIndex((it) => selectedIds.has(it.id));
          if (firstIdx < 0) return prev;
          const remaining = prev.filter((it) => !selectedIds.has(it.id));
          const keptBefore = prev.slice(0, firstIdx).filter((it) => !selectedIds.has(it.id)).length;
          remaining.splice(keptBefore, 0, ...replacementItems);
          return remaining;
        });
        setSelectedIds(new Set(replacementItems.map((r) => r.id)));
      } catch (err) {
        onError(err instanceof Error ? err.message : 'ไม่สามารถแทนที่หน้าเอกสารได้');
      } finally {
        setIsBusy(false);
        setBusyLabel('');
      }
    };

    const handleCardClick = (e: React.MouseEvent, idx: number, id: string) => {
      if (e.shiftKey && lastClickedIdxRef.current != null) {
        const start = Math.min(lastClickedIdxRef.current, idx);
        const end = Math.max(lastClickedIdxRef.current, idx);
        const next = new Set(e.ctrlKey || e.metaKey ? selectedIds : []);
        for (let i = start; i <= end; i++) {
          if (items[i]) next.add(items[i].id);
        }
        setSelectedIds(next);
      } else if (e.ctrlKey || e.metaKey) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
        lastClickedIdxRef.current = idx;
      } else {
        setSelectedIds(new Set([id]));
        lastClickedIdxRef.current = idx;
      }
    };

    const toggleCardCheckbox = (e: React.MouseEvent, idx: number, id: string) => {
      e.stopPropagation();
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      lastClickedIdxRef.current = idx;
    };

    const applySelectionPreset = (
      preset: 'all' | 'none' | 'odd' | 'even' | 'portrait' | 'landscape',
    ) => {
      const next = new Set<string>();
      items.forEach((it, idx) => {
        const pageNum = idx + 1;
        if (preset === 'all') next.add(it.id);
        else if (preset === 'odd' && pageNum % 2 === 1) next.add(it.id);
        else if (preset === 'even' && pageNum % 2 === 0) next.add(it.id);
        else if (preset === 'portrait' && !isItemLandscape(it)) next.add(it.id);
        else if (preset === 'landscape' && isItemLandscape(it)) next.add(it.id);
      });
      setSelectedIds(next);
      setOpenDropdown('none');
    };

    const commitSelectionInput = () => {
      const trimmed = selectionInput.trim();
      if (!trimmed) {
        setSelectedIds(new Set());
        return;
      }
      try {
        const groups = parseSplitGroups(trimmed, items.length);
        const next = new Set<string>();
        for (const group of groups) {
          for (const p of group) {
            const item = items[p - 1];
            if (item) next.add(item.id);
          }
        }
        setSelectedIds(next);
        onError(null);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'ช่วงหน้าไม่ถูกต้อง');
        setSelectionInput(formatSelectedIndices(selectedIndices));
      }
    };

    const rotateSelected = (deltaDeg: number) => {
      if (selectedIds.size === 0) return;
      commitItemsChange((prev) =>
        prev.map((it) =>
          selectedIds.has(it.id) ? { ...it, rotation: (it.rotation + deltaDeg + 360) % 360 } : it,
        ),
      );
    };

    const rotateItem = (id: string, deltaDeg: number) => {
      commitItemsChange((prev) =>
        prev.map((it) =>
          it.id === id ? { ...it, rotation: (it.rotation + deltaDeg + 360) % 360 } : it,
        ),
      );
    };

    const deleteSelected = () => {
      if (selectedIds.size === 0) return;
      if (items.length - selectedIds.size < 1) {
        onError('ไม่สามารถลบหน้าทั้งหมดออกจากเอกสารได้ (ต้องเหลืออย่างน้อย 1 หน้า)');
        return;
      }
      onError(null);
      commitItemsChange((prev) => prev.filter((it) => !selectedIds.has(it.id)));
      setSelectedIds(new Set());
    };

    const deleteItem = (id: string) => {
      if (items.length <= 1) {
        onError('ไม่สามารถลบหน้าสุดท้ายออกจากเอกสารได้');
        return;
      }
      onError(null);
      commitItemsChange((prev) => prev.filter((it) => it.id !== id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    };

    const duplicateSelected = () => {
      if (selectedIds.size === 0) return;
      const selectedList = items.filter((it) => selectedIds.has(it.id));
      const copies = selectedList.map((it) => ({
        ...it,
        id: `${it.id}-copy-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      }));
      const insertAt = getInsertIndex();
      commitItemsChange((prev) => {
        const next = [...prev];
        next.splice(insertAt, 0, ...copies);
        return next;
      });
      setSelectedIds(new Set(copies.map((c) => c.id)));
      setOpenDropdown('none');
    };

    const reverseAllPages = () => {
      commitItemsChange((prev) => [...prev].reverse());
      setOpenDropdown('none');
    };

    const rotateAllPages = (deltaDeg: number) => {
      commitItemsChange((prev) =>
        prev.map((it) => ({ ...it, rotation: (it.rotation + deltaDeg + 360) % 360 })),
      );
      setOpenDropdown('none');
    };

    const openPreviewForSelected = async () => {
      const target = items.find((it) => selectedIds.has(it.id)) || items[0];
      if (!target) return;
      setOpenDropdown('none');

      if (target.kind === 'blank') {
        setPreviewModalItem({ title: target.label, src: null, isBlank: true });
        return;
      }
      if (target.kind === 'image') {
        setPreviewModalItem({ title: target.label, src: target.thumb });
        return;
      }
      try {
        const srcBytes = sourcesRef.current[target.sourceId];
        if (!srcBytes) return;
        const doc = await loadPdfJsDocument(srcBytes);
        const { dataUrl } = await renderPdfJsPageToDataUrl(
          doc,
          target.pageIndex + 1,
          1.4,
          'image/jpeg',
          0.92,
          target.rotation,
        );
        await closePdfJsDocument(doc);
        setPreviewModalItem({ title: target.label, src: dataUrl });
      } catch {
        setPreviewModalItem({ title: target.label, src: target.thumb });
      }
    };

    const handleExtract = async () => {
      const selectedList = items.filter((it) => selectedIds.has(it.id));
      if (selectedList.length === 0) {
        onError('กรุณาคลิกเลือกหน้าที่ต้องการแยกออกอย่างน้อย 1 หน้า');
        return;
      }
      const remaining = items.filter((it) => !selectedIds.has(it.id));
      if (deleteAfterExtract && remaining.length === 0) {
        onError('ไม่สามารถลบหน้าทั้งหมดออกจากเอกสารเดิมได้ (ต้องเหลืออย่างน้อย 1 หน้า)');
        return;
      }

      onError(null);
      setIsBusy(true);
      setBusyLabel('กำลังแยกหน้าที่เลือก...');
      try {
        const srcCache: Record<string, PDFDocument> = {};
        const updatedSourceBytes =
          deleteAfterExtract && remaining.length > 0
            ? await buildPdfBytesFromItems(remaining, srcCache)
            : undefined;

        const outFiles: File[] = [];
        if (extractAsSeparate && selectedList.length > 1) {
          for (const item of selectedList) {
            const singleBytes = await buildPdfBytesFromItems([item], srcCache);
            const pageNo = items.findIndex((x) => x.id === item.id) + 1;
            outFiles.push(
              new File([singleBytes.slice().buffer], `${baseName}_page_${pageNo}.pdf`, {
                type: 'application/pdf',
                lastModified: Date.now(),
              }),
            );
          }
        } else {
          const outBytes = await buildPdfBytesFromItems(selectedList, srcCache);
          outFiles.push(
            new File([outBytes.slice().buffer], `${baseName}_extracted.pdf`, {
              type: 'application/pdf',
              lastModified: Date.now(),
            }),
          );
        }

        if (deleteAfterExtract) {
          setItems(remaining);
          setSelectedIds(new Set());
          setHistory((h) => [...h.slice(-19), items]);
          setHasChanges(true);
          onHasChangesChange?.(true);
        }
        setActivePanel('none');
        await onExtractFiles(outFiles, {
          deletedFromSource: deleteAfterExtract,
          updatedSourceBytes,
        });
      } catch (err) {
        onError(err instanceof Error ? err.message : 'ไม่สามารถแยกหน้าเอกสารได้');
      } finally {
        setIsBusy(false);
        setBusyLabel('');
      }
    };

    const handleSplit = async () => {
      if (items.length === 0) return;
      onError(null);
      setIsBusy(true);
      setBusyLabel('กำลังแบ่งไฟล์ PDF...');
      try {
        let groups: PageItem[][] = [];
        if (splitMode === 'every') {
          const step = Math.max(1, splitEveryN);
          for (let i = 0; i < items.length; i += step) {
            groups.push(items.slice(i, i + step));
          }
        } else {
          const numGroups = parseSplitGroups(splitRangesText, items.length);
          groups = numGroups.map((g) => g.map((p) => items[p - 1]).filter(Boolean));
        }

        const srcCache: Record<string, PDFDocument> = {};
        if (groups.length > 12) {
          // Many split files -> bundle as ZIP download prompt
          const zip = new JSZip();
          for (let i = 0; i < groups.length; i++) {
            const partBytes = await buildPdfBytesFromItems(groups[i], srcCache);
            zip.file(`${baseName}_part_${i + 1}.pdf`, partBytes);
          }
          const zipBlob = await zip.generateAsync({ type: 'blob' });
          const { triggerDownload } = await import('../../../utils/pdfCore');
          await triggerDownload(zipBlob, `${baseName}_split.zip`, 'application/zip');
          setActivePanel('none');
          return;
        }

        const outFiles: File[] = [];
        for (let i = 0; i < groups.length; i++) {
          const partBytes = await buildPdfBytesFromItems(groups[i], srcCache);
          outFiles.push(
            new File([partBytes.slice().buffer], `${baseName}_part_${i + 1}.pdf`, {
              type: 'application/pdf',
              lastModified: Date.now(),
            }),
          );
        }
        setActivePanel('none');
        await onExtractFiles(outFiles, { deletedFromSource: false });
      } catch (err) {
        onError(err instanceof Error ? err.message : 'ไม่สามารถแบ่งไฟล์ PDF ได้');
      } finally {
        setIsBusy(false);
        setBusyLabel('');
      }
    };

    const hasSelection = selectedIds.size > 0;

    return (
      <div className="flex-1 flex flex-col min-h-0 bg-white overflow-hidden">
        {/* Hidden inputs for Insert / Replace */}
        <input
          ref={insertPdfInputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleInsertPdf(f);
            e.target.value = '';
          }}
        />
        <input
          ref={insertImgInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void handleInsertImages(Array.from(e.target.files));
            e.target.value = '';
          }}
        />
        <input
          ref={replaceInputRef}
          type="file"
          accept=".pdf,application/pdf,image/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void handleReplaceSelected(Array.from(e.target.files));
            e.target.value = '';
          }}
        />

        {/* Acrobat-Style Secondary Organize Pages Ribbon (green left accent bar) */}
        <div
          ref={toolbarRef}
          className="bg-white border-b border-slate-300 border-l-4 border-l-emerald-600 shrink-0 z-20"
        >
          <div className="px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
            {/* Left: Mode Title */}
            <div className="flex items-center gap-2 shrink-0 pr-1">
              <span className="text-sm font-bold text-slate-900 whitespace-nowrap">
                จัดระเบียบ PDF
              </span>
              {isBusy && (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span className="hidden md:inline">{busyLabel || 'กำลังประมวลผล...'}</span>
                </span>
              )}
            </div>

            {/* Center: Acrobat Organize Commands */}
            <div className="flex flex-wrap items-center gap-1">
              {/* Page range selector + dropdown */}
              <div className="relative flex items-center mr-0.5">
                <input
                  type="text"
                  value={selectionInput}
                  onChange={(e) => setSelectionInput(e.target.value)}
                  onBlur={commitSelectionInput}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitSelectionInput();
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  placeholder="หน้า เช่น 1-3"
                  title="พิมพ์หมายเลขหรือช่วงหน้าเพื่อเลือก เช่น 1, 3-5"
                  className="w-20 sm:w-24 pl-2 pr-1 py-1 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-l-md focus:outline-none focus:ring-1 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => setOpenDropdown((d) => (d === 'select' ? 'none' : 'select'))}
                  title="เลือกหน้าแบบด่วน"
                  className="px-1.5 py-1 text-slate-600 bg-slate-50 hover:bg-slate-100 border border-l-0 border-slate-300 rounded-r-md cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {openDropdown === 'select' && (
                  <div className="absolute left-0 top-full mt-1.5 w-44 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-40 text-xs">
                    {(
                      [
                        ['all', 'เลือกทั้งหมด'],
                        ['none', 'ยกเลิกการเลือก'],
                        ['odd', 'เฉพาะหน้าคี่'],
                        ['even', 'เฉพาะหน้าคู่'],
                        ['portrait', 'เฉพาะหน้าแนวตั้ง'],
                        ['landscape', 'เฉพาะหน้าแนวนอน'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => applySelectionPreset(key)}
                        className="w-full text-left px-3 py-1.5 text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Rotate Left / Right / Delete */}
              <button
                type="button"
                disabled={!hasSelection || isBusy}
                onClick={() => rotateSelected(-90)}
                title="หมุนซ้าย 90° (หน้าที่เลือก)"
                className="p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-35 rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!hasSelection || isBusy}
                onClick={() => rotateSelected(90)}
                title="หมุนขวา 90° (หน้าที่เลือก)"
                className="p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-35 rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <RotateCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!hasSelection || isBusy}
                onClick={deleteSelected}
                title="ลบหน้าที่เลือก"
                className="p-1.5 text-slate-700 hover:text-red-600 hover:bg-red-50 disabled:opacity-35 rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Trash2 className="w-4 h-4" />
              </button>

              <span className="h-5 w-px bg-slate-200 mx-1 hidden sm:inline-block" />

              {/* Extract */}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setOpenDropdown('none');
                  setActivePanel((p) => (p === 'extract' ? 'none' : 'extract'));
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs sm:text-sm font-medium rounded-md border transition-colors cursor-pointer ${
                  activePanel === 'extract'
                    ? 'bg-blue-50 text-blue-700 border-blue-300'
                    : 'text-slate-700 border-transparent hover:bg-slate-100'
                }`}
              >
                <FileOutput className="w-4 h-4 text-slate-600" />
                <span>แยกหน้า</span>
              </button>

              {/* Insert Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setOpenDropdown((d) => (d === 'insert' ? 'none' : 'insert'))}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs sm:text-sm font-medium rounded-md border transition-colors cursor-pointer ${
                    openDropdown === 'insert'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : 'text-slate-700 border-transparent hover:bg-slate-100'
                  }`}
                >
                  <FilePlus2 className="w-4 h-4 text-slate-600" />
                  <span>แทรก</span>
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>

                {openDropdown === 'insert' && (
                  <div className="absolute left-0 top-full mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-40 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenDropdown('none');
                        insertPdfInputRef.current?.click();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <FilePlus2 className="w-4 h-4 text-emerald-600" />
                      <span>แทรกหน้าจากไฟล์ PDF...</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenDropdown('none');
                        insertImgInputRef.current?.click();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4 text-emerald-600" />
                      <span>แทรกจากรูปภาพ...</span>
                    </button>
                    <button
                      type="button"
                      onClick={addBlankPage}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <PlusSquare className="w-4 h-4 text-emerald-600" />
                      <span>แทรกหน้าว่าง (A4)</span>
                    </button>
                    <button
                      type="button"
                      disabled={!hasSelection}
                      onClick={duplicateSelected}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Copy className="w-4 h-4 text-emerald-600" />
                      <span>ทำสำเนาหน้าที่เลือก</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Replace */}
              <button
                type="button"
                disabled={!hasSelection || isBusy}
                onClick={() => {
                  setOpenDropdown('none');
                  replaceInputRef.current?.click();
                }}
                title={
                  hasSelection
                    ? 'แทนที่หน้าที่เลือกด้วยไฟล์ PDF หรือรูปภาพอื่น'
                    : 'กรุณาเลือกหน้าที่ต้องการแทนที่ก่อน'
                }
                className="inline-flex items-center gap-1.5 px-2 py-1 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <RefreshCw className="w-4 h-4 text-slate-600" />
                <span>แทนที่</span>
              </button>

              {/* Split */}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setOpenDropdown('none');
                  setActivePanel((p) => (p === 'split' ? 'none' : 'split'));
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs sm:text-sm font-medium rounded-md border transition-colors cursor-pointer ${
                  activePanel === 'split'
                    ? 'bg-orange-50 text-orange-700 border-orange-300'
                    : 'text-slate-700 border-transparent hover:bg-slate-100'
                }`}
              >
                <Scissors className="w-4 h-4 text-slate-600" />
                <span>แบ่งไฟล์</span>
              </button>

              {/* More Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setOpenDropdown((d) => (d === 'more' ? 'none' : 'more'))}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs sm:text-sm font-medium rounded-md border transition-colors cursor-pointer ${
                    openDropdown === 'more'
                      ? 'bg-slate-100 text-slate-900 border-slate-300'
                      : 'text-slate-700 border-transparent hover:bg-slate-100'
                  }`}
                >
                  <MoreHorizontal className="w-4 h-4 text-slate-600" />
                  <span>เพิ่มเติม</span>
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>

                {openDropdown === 'more' && (
                  <div className="absolute left-0 top-full mt-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-40 text-xs">
                    <button
                      type="button"
                      disabled={history.length === 0}
                      onClick={handleUndo}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Undo2 className="w-4 h-4 text-slate-500" />
                      <span>ย้อนกลับ (Ctrl+Z)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void openPreviewForSelected()}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Eye className="w-4 h-4 text-slate-500" />
                      <span>ดูภาพขยายหน้าที่เลือก</span>
                    </button>
                    <button
                      type="button"
                      disabled={!hasSelection}
                      onClick={duplicateSelected}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Copy className="w-4 h-4 text-slate-500" />
                      <span>ทำสำเนาหน้าที่เลือก</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateAllPages(90)}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <RotateCw className="w-4 h-4 text-slate-500" />
                      <span>หมุนทุกหน้า 90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={reverseAllPages}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <ArrowLeftRight className="w-4 h-4 text-slate-500" />
                      <span>กลับลำดับหน้าทั้งหมด</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Undo quick icon when history exists */}
              {history.length > 0 && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleUndo}
                  title="ย้อนกลับ (Ctrl+Z)"
                  className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                >
                  <Undo2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Right: Save (overwrite) + Pill Close Button */}
            <div className="flex items-center gap-2 ml-auto shrink-0">
              <span className="hidden lg:inline text-xs font-mono text-slate-500 tabular-nums">
                {hasSelection
                  ? `เลือก ${selectedIds.size}/${items.length}`
                  : `${items.length} หน้า`}
              </span>

              <button
                type="button"
                disabled={isBusy || !(hasChanges || isDirty)}
                onClick={() => void onSaveClick()}
                title={
                  !(hasChanges || isDirty)
                    ? 'ยังไม่มีการแก้ไขไฟล์'
                    : isGenerated
                      ? 'แท็บจากการแยกไฟล์: บันทึกแบบเลือกตำแหน่งจัดเก็บใหม่ (Save As) ไม่ทับไฟล์เดิม'
                      : canOverwrite
                        ? 'บันทึกการแก้ไขทับไฟล์เดิมทันที (Ctrl+S)'
                        : 'บันทึกไฟล์ PDF (เลือกตำแหน่งจัดเก็บ / Save As)'
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full transition-colors ${
                  hasChanges || isDirty
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer disabled:opacity-50'
                    : 'bg-slate-200 text-slate-400 border border-slate-200 cursor-not-allowed'
                }`}
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>บันทึก</span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onClose()}
                title="ปิดโหมดจัดระเบียบและกลับสู่โหมดอ่านเอกสาร"
                className="px-4 py-1 text-xs sm:text-sm font-semibold text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-400 rounded-full transition-colors cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
            </div>
          </div>

          {/* Sub-bar: Extract Options */}
          {activePanel === 'extract' && (
            <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs sm:text-sm">
              <div className="flex flex-wrap items-center gap-4 text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteAfterExtract}
                    onChange={(e) => setDeleteAfterExtract(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>ลบหน้าที่แยกออกจากเอกสารเดิม</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={extractAsSeparate}
                    onChange={(e) => setExtractAsSeparate(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>แยกแต่ละหน้าเป็นแท็บเดี่ยว</span>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy || !hasSelection}
                  onClick={() => void handleExtract()}
                  className="px-3.5 py-1 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-45 rounded-lg cursor-pointer"
                >
                  แยกหน้า ({selectedIds.size})
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel('none')}
                  className="px-3 py-1 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
              </div>
            </div>
          )}

          {/* Sub-bar: Split Options */}
          {activePanel === 'split' && (
            <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs sm:text-sm">
              <div className="flex flex-wrap items-center gap-4 text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    checked={splitMode === 'every'}
                    onChange={() => setSplitMode('every')}
                    className="text-orange-600 focus:ring-orange-500"
                  />
                  <span>แบ่งทีละ</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, items.length)}
                    disabled={splitMode !== 'every'}
                    value={splitEveryN}
                    onChange={(e) =>
                      setSplitEveryN(Math.max(1, Math.min(items.length, Number(e.target.value) || 1)))
                    }
                    className="w-14 px-2 py-0.5 text-xs font-mono border border-slate-300 rounded bg-white disabled:opacity-50"
                  />
                  <span>หน้า</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    checked={splitMode === 'ranges'}
                    onChange={() => setSplitMode('ranges')}
                    className="text-orange-600 focus:ring-orange-500"
                  />
                  <span>ช่วงหน้า:</span>
                  <input
                    type="text"
                    disabled={splitMode !== 'ranges'}
                    value={splitRangesText}
                    onChange={(e) => setSplitRangesText(e.target.value)}
                    placeholder="1-3, 4-6"
                    className="w-36 px-2 py-0.5 text-xs font-mono border border-slate-300 rounded bg-white disabled:opacity-50"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSplit()}
                  className="px-3.5 py-1 text-xs sm:text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-45 rounded-lg cursor-pointer"
                >
                  แบ่งไฟล์
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel('none')}
                  className="px-3 py-1 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  ยกเลิก
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Main Clean White Thumbnail Grid Area (Acrobat Organize Pages canvas) */}
        <div className="flex-1 overflow-y-auto bg-white px-4 sm:px-6 lg:px-8 py-6">
          <div
            ref={gridRef}
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-5 max-w-[1600px] mx-auto"
          >
            {items.map((item, idx) => {
              const isSelected = selectedIds.has(item.id);
              const rotatedQuarter = (Math.abs(item.rotation) / 90) % 2 === 1;
              return (
                <div
                  key={item.id}
                  onClick={(e) => handleCardClick(e, idx, item.id)}
                  className={`group relative rounded-md p-3 transition-all cursor-grab active:cursor-grabbing select-none border-2 ${
                    isSelected
                      ? 'bg-[#d8ebfa] border-[#1f80e0] shadow-xs'
                      : 'bg-transparent border-transparent hover:bg-slate-50 hover:border-slate-200'
                  }`}
                >
                  {/* Hover Checkbox & Quick Actions */}
                  <div
                    className={`absolute top-2 left-2 right-2 z-10 flex items-center justify-between transition-opacity ${
                      isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => toggleCardCheckbox(e, idx, item.id)}
                      title={isSelected ? 'ยกเลิกเลือกหน้านี้' : 'เลือกหน้านี้'}
                      className={`w-5 h-5 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#1f80e0] border-[#1f80e0] text-white'
                          : 'bg-white/95 border-slate-300 text-transparent hover:border-slate-400'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </button>

                    <div className="flex items-center gap-0.5 bg-white/95 border border-slate-200 rounded-md shadow-2xs p-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          rotateItem(item.id, -90);
                        }}
                        title="หมุนซ้าย 90°"
                        className="p-1 text-slate-600 hover:text-blue-600 rounded cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          rotateItem(item.id, 90);
                        }}
                        title="หมุนขวา 90°"
                        className="p-1 text-slate-600 hover:text-blue-600 rounded cursor-pointer"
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
                        className="p-1 text-slate-600 hover:text-red-600 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Thumbnail Container */}
                  <div className="h-48 flex items-center justify-center p-2 overflow-hidden">
                    {item.kind === 'blank' ? (
                      <div
                        className={`bg-white border border-dashed border-slate-300 shadow-xs flex items-center justify-center text-xs text-slate-400 transition-transform ${
                          rotatedQuarter ? 'w-36 h-24' : 'w-28 h-40'
                        }`}
                      >
                        หน้าว่าง A4
                      </div>
                    ) : (
                      <img
                        src={item.thumb}
                        alt={item.label}
                        draggable={false}
                        className={`object-contain bg-white border border-slate-200/90 shadow-sm transition-transform ${
                          rotatedQuarter ? 'max-w-[152px] max-h-[152px]' : 'max-w-full max-h-full'
                        }`}
                        style={{ transform: `rotate(${item.rotation}deg)` }}
                      />
                    )}
                  </div>

                  {/* Centered Page Number */}
                  <div className="mt-1 flex items-center justify-center gap-1 text-xs font-mono text-slate-700 tabular-nums">
                    <GripVertical className="w-3 h-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                    <span className={isSelected ? 'font-bold text-slate-900' : 'font-medium'}>
                      {idx + 1}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Lightbox Preview Modal */}
        {previewModalItem && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
            onClick={() => setPreviewModalItem(null)}
          >
            <div
              className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  {previewModalItem.title}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewModalItem(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-6 bg-slate-100 flex-1 overflow-auto flex items-center justify-center">
                {previewModalItem.isBlank ? (
                  <div className="w-64 h-80 bg-white border border-dashed border-slate-300 flex items-center justify-center text-sm text-slate-400">
                    หน้าว่าง A4
                  </div>
                ) : (
                  previewModalItem.src && (
                    <img
                      src={previewModalItem.src}
                      alt={previewModalItem.title}
                      className="max-w-full max-h-[70vh] object-contain bg-white shadow-md"
                    />
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  },
);
