import { useEffect, useMemo, useRef, useState } from 'react';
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
  ImagePlus,
  LayoutGrid,
  MoreHorizontal,
  PlusSquare,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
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
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { useInitialFile } from '../../../hooks/useInitialFile';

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

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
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

export function OrganizePagesTool({ tool, onBack, initialFile }: Props) {
  const [baseName, setBaseName] = useState('organized');
  const [sources, setSources] = useState<Record<string, Uint8Array>>({});
  const [items, setItems] = useState<PageItem[]>([]);

  // Selection & toolbar panel states
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionInput, setSelectionInput] = useState('');
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  const [openDropdown, setOpenDropdown] = useState<OpenDropdown>('none');

  // Extract sub-toolbar state
  const [deleteAfterExtract, setDeleteAfterExtract] = useState(false);
  const [extractAsSeparate, setExtractAsSeparate] = useState(false);

  // Split sub-toolbar state
  const [splitMode, setSplitMode] = useState<'every' | 'ranges'>('every');
  const [splitEveryN, setSplitEveryN] = useState(1);
  const [splitRangesText, setSplitRangesText] = useState('1-2, 3-4');

  // Preview lightbox state
  const [previewModalItem, setPreviewModalItem] = useState<{
    title: string;
    src: string | null;
    isBlank?: boolean;
  } | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const lastClickedIdxRef = useRef<number | null>(null);
  const insertPdfInputRef = useRef<HTMLInputElement>(null);
  const insertImgInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  // Keep page range input synced with selected cards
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
    if (openDropdown === 'none') return;
    const handleOutside = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenDropdown('none');
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDropdown('none');
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openDropdown]);

  // SortableJS drag-and-drop reorder
  useEffect(() => {
    if (!gridRef.current || items.length === 0) return;
    const sortable = Sortable.create(gridRef.current, {
      animation: 150,
      ghostClass: 'opacity-40',
      filter: 'button, input, label',
      preventOnFilter: false,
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

  const readPdfAsPageItems = async (
    file: File,
  ): Promise<{ sourceId: string; bytes: Uint8Array; loaded: PageItem[] }> => {
    const bytes = await readFileAsBytes(file);
    const sourceId = `src-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const pdfJsDoc = await loadPdfJsDocument(bytes);
    const loaded: PageItem[] = [];

    for (let p = 1; p <= pdfJsDoc.numPages; p++) {
      const page = await pdfJsDoc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, p, 0.36);
      loaded.push({
        id: `${sourceId}-p${p}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'pdf',
        sourceId,
        pageIndex: p - 1,
        thumb: dataUrl,
        rotation: 0,
        baseLandscape: vp.width > vp.height,
        label: `หน้า ${p}`,
      });
      setProgress(10 + (p / pdfJsDoc.numPages) * 85);
    }
    await closePdfJsDocument(pdfJsDoc);
    return { sourceId, bytes, loaded };
  };

  const getInsertIndex = (): number => {
    let maxIdx = -1;
    items.forEach((it, idx) => {
      if (selectedIds.has(it.id)) maxIdx = Math.max(maxIdx, idx);
    });
    return maxIdx >= 0 ? maxIdx + 1 : items.length;
  };

  const loadPdfPages = async (file: File, isInitial: boolean) => {
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel(`กำลังอ่านหน้าทั้งหมดจาก ${file.name}...`);

    try {
      const { sourceId, bytes, loaded } = await readPdfAsPageItems(file);
      if (isInitial) {
        setBaseName(stripExtension(file.name));
        setSources({ [sourceId]: bytes });
        setItems(loaded);
        setSelectedIds(loaded[0] ? new Set([loaded[0].id]) : new Set());
        lastClickedIdxRef.current = loaded.length > 0 ? 0 : null;
        setSplitRangesText(
          loaded.length > 1
            ? `1-${Math.ceil(loaded.length / 2)}, ${Math.ceil(loaded.length / 2) + 1}-${loaded.length}`
            : '1',
        );
      } else {
        const insertAt = getInsertIndex();
        setSources((prev) => ({ ...prev, [sourceId]: bytes }));
        setItems((prev) => {
          const next = [...prev];
          next.splice(insertAt, 0, ...loaded);
          return next;
        });
        setSelectedIds(new Set(loaded.map((l) => l.id)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, (files) => {
    if (files[0]) return loadPdfPages(files[0], true);
  });

  const handleInsertImages = async (files: File[]) => {
    setError(null);
    setResult(null);
    const added: PageItem[] = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const thumb = URL.createObjectURL(file);
      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve({ w: 1, h: 1 });
        img.src = thumb;
      });
      added.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2)}`,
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
      setItems((prev) => {
        const next = [...prev];
        next.splice(insertAt, 0, ...added);
        return next;
      });
      setSelectedIds(new Set(added.map((a) => a.id)));
    }
  };

  const addBlankPage = () => {
    const newBlank: PageItem = {
      id: `blank-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      kind: 'blank',
      rotation: 0,
      baseLandscape: false,
      label: 'หน้าว่าง (A4)',
    };
    const insertAt = getInsertIndex();
    setItems((prev) => {
      const next = [...prev];
      next.splice(insertAt, 0, newBlank);
      return next;
    });
    setSelectedIds(new Set([newBlank.id]));
    setOpenDropdown('none');
    setResult(null);
  };

  const handleReplaceSelected = async (files: File[]) => {
    const file = files[0];
    if (!file || selectedIds.size === 0) return;

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel(`กำลังแทนที่หน้าที่เลือกด้วย ${file.name}...`);

    try {
      let replacementItems: PageItem[] = [];
      let newSourceEntry: [string, Uint8Array] | null = null;

      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const { sourceId, bytes, loaded } = await readPdfAsPageItems(file);
        replacementItems = loaded;
        newSourceEntry = [sourceId, bytes];
      } else if (file.type.startsWith('image/')) {
        const thumb = URL.createObjectURL(file);
        const dims = await new Promise<{ w: number; h: number }>((resolve) => {
          const img = new Image();
          img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
          img.onerror = () => resolve({ w: 1, h: 1 });
          img.src = thumb;
        });
        replacementItems = [
          {
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            kind: 'image',
            file,
            thumb,
            rotation: 0,
            baseLandscape: dims.w > dims.h,
            label: file.name,
          },
        ];
      } else {
        setError('กรุณาเลือกไฟล์ PDF หรือไฟล์รูปภาพสำหรับแทนที่');
        return;
      }

      if (newSourceEntry) {
        const [srcId, srcBytes] = newSourceEntry;
        setSources((prev) => ({ ...prev, [srcId]: srcBytes }));
      }

      setItems((prev) => {
        const firstIdx = prev.findIndex((it) => selectedIds.has(it.id));
        if (firstIdx < 0) return prev;
        const remaining = prev.filter((it) => !selectedIds.has(it.id));
        const keptBefore = prev.slice(0, firstIdx).filter((it) => !selectedIds.has(it.id)).length;
        remaining.splice(keptBefore, 0, ...replacementItems);
        return remaining;
      });
      setSelectedIds(new Set(replacementItems.map((r) => r.id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถแทนที่หน้าเอกสารได้');
    } finally {
      setIsProcessing(false);
    }
  };

  // Selection helpers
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
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ช่วงหน้าไม่ถูกต้อง');
      setSelectionInput(formatSelectedIndices(selectedIndices));
    }
  };

  // Page operations on selection or individual cards
  const rotateSelected = (deltaDeg: number) => {
    if (selectedIds.size === 0) return;
    setItems((prev) =>
      prev.map((it) =>
        selectedIds.has(it.id) ? { ...it, rotation: (it.rotation + deltaDeg + 360) % 360 } : it,
      ),
    );
    setResult(null);
  };

  const rotateItem = (id: string, deltaDeg: number) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id ? { ...it, rotation: (it.rotation + deltaDeg + 360) % 360 } : it,
      ),
    );
    setResult(null);
  };

  const deleteSelected = () => {
    if (selectedIds.size === 0) return;
    setItems((prev) => prev.filter((it) => !selectedIds.has(it.id)));
    setSelectedIds(new Set());
    setResult(null);
  };

  const deleteItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setResult(null);
  };

  const duplicateSelected = () => {
    if (selectedIds.size === 0) return;
    const selectedList = items.filter((it) => selectedIds.has(it.id));
    const copies = selectedList.map((it) => ({
      ...it,
      id: `${it.id}-copy-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    }));
    const insertAt = getInsertIndex();
    setItems((prev) => {
      const next = [...prev];
      next.splice(insertAt, 0, ...copies);
      return next;
    });
    setSelectedIds(new Set(copies.map((c) => c.id)));
    setOpenDropdown('none');
    setResult(null);
  };

  const reverseAllPages = () => {
    setItems((prev) => [...prev].reverse());
    setOpenDropdown('none');
    setResult(null);
  };

  const rotateAllPages = (deltaDeg: number) => {
    setItems((prev) =>
      prev.map((it) => ({ ...it, rotation: (it.rotation + deltaDeg + 360) % 360 })),
    );
    setOpenDropdown('none');
    setResult(null);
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
      const srcBytes = sources[target.sourceId];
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

  // Shared PDF assembler for Save, Extract, and Split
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
          const srcBytes = sources[item.sourceId];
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

  const handleSave = async () => {
    if (items.length === 0) {
      setError('ไม่มีหน้าเอกสารเหลืออยู่ กรุณาเพิ่มหน้าอย่างน้อย 1 หน้า');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(15);
    setProgressLabel('กำลังประกอบไฟล์ PDF ตามลำดับใหม่...');

    try {
      const outBytes = await buildPdfBytesFromItems(items);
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

  const handleExtract = async () => {
    const selectedList = items.filter((it) => selectedIds.has(it.id));
    if (selectedList.length === 0) {
      setError('กรุณาคลิกเลือกหน้าที่ต้องการแยกออกอย่างน้อย 1 หน้า');
      return;
    }

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังแยกหน้าที่เลือก...');

    try {
      const remaining = items.filter((it) => !selectedIds.has(it.id));
      if (deleteAfterExtract && remaining.length === 0) {
        setError('ไม่สามารถลบหน้าทั้งหมดออกจากเอกสารเดิมได้ (ต้องเหลืออย่างน้อย 1 หน้า)');
        return;
      }

      const srcCache: Record<string, PDFDocument> = {};
      const updatedSource =
        deleteAfterExtract && remaining.length > 0
          ? {
              bytes: await buildPdfBytesFromItems(remaining, srcCache),
              summary: `ลบออก ${selectedList.length} หน้า (เหลือ ${remaining.length} หน้า)`,
            }
          : undefined;

      if (extractAsSeparate && selectedList.length > 1) {
        const zip = new JSZip();
        for (let i = 0; i < selectedList.length; i++) {
          const singleBytes = await buildPdfBytesFromItems([selectedList[i]], srcCache);
          const pageNo = items.findIndex((x) => x.id === selectedList[i].id) + 1;
          zip.file(`${baseName}_page_${pageNo}.pdf`, singleBytes);
          setProgress(10 + ((i + 1) / selectedList.length) * 80);
        }
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        setProgress(100);
        setResult({
          data: zipBlob,
          filename: `${baseName}_extracted.zip`,
          mimeType: 'application/zip',
          summary: `แยก ${selectedList.length} หน้าเป็นไฟล์เดี่ยว (.ZIP)`,
          updatedSource,
        });
      } else {
        const outBytes = await buildPdfBytesFromItems(selectedList, srcCache);
        setProgress(100);
        setResult({
          data: outBytes,
          filename: `${baseName}_extracted.pdf`,
          mimeType: 'application/pdf',
          summary: `แยกหน้าที่เลือก ${selectedList.length} หน้า`,
          updatedSource,
        });
      }

      if (deleteAfterExtract) {
        setItems(remaining);
        setSelectedIds(new Set());
      }
      setActivePanel('none');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถแยกหน้าเอกสารได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSplit = async () => {
    if (items.length === 0) return;

    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังแบ่งไฟล์ PDF...');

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
      if (groups.length === 1) {
        const singleBytes = await buildPdfBytesFromItems(groups[0], srcCache);
        setProgress(100);
        setResult({
          data: singleBytes,
          filename: `${baseName}_part1.pdf`,
          mimeType: 'application/pdf',
          summary: `แบ่งเอกสารจำนวน ${groups[0].length} หน้า`,
        });
      } else {
        const zip = new JSZip();
        for (let i = 0; i < groups.length; i++) {
          const partBytes = await buildPdfBytesFromItems(groups[i], srcCache);
          zip.file(`${baseName}_part_${i + 1}.pdf`, partBytes);
          setProgress(10 + ((i + 1) / groups.length) * 85);
        }
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        setProgress(100);
        setResult({
          data: zipBlob,
          filename: `${baseName}_split.zip`,
          mimeType: 'application/zip',
          summary: `แบ่งออกเป็น ${groups.length} ไฟล์ (.ZIP)`,
        });
      }
      setActivePanel('none');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถแบ่งไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const hasSelection = selectedIds.size > 0;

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
              setSelectedIds(new Set());
              setActivePanel('none');
              setOpenDropdown('none');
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
          subtitle="ลากสลับตำแหน่งหน้า หมุน ลบ แยก แทรก แทนที่ หรือแบ่งไฟล์ PDF ได้ทันที"
          onFilesSelected={(files) => {
            const pdf = files[0];
            if (pdf && (pdf.type === 'application/pdf' || pdf.name.toLowerCase().endsWith('.pdf'))) {
              void loadPdfPages(pdf, true);
            } else {
              setError('กรุณาเลือกไฟล์นามสกุล .pdf');
            }
          }}
        />
      ) : (
        <div className="space-y-4">
          {/* Hidden file inputs for Insert / Replace */}
          <input
            ref={insertPdfInputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void loadPdfPages(f, false);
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

          {/* Main Organize Pages Command Toolbar (Acrobat-style) */}
          <div
            ref={toolbarRef}
            className="bg-white border border-slate-200 rounded-xl shadow-2xs"
          >
            <div className="px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {/* Page Range Selector + Preset Dropdown */}
                <div className="relative flex items-center">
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
                    placeholder="เลือกหน้า เช่น 1-3"
                    title="พิมพ์หมายเลขหรือช่วงหน้าเพื่อเลือก เช่น 1, 3-5"
                    className="w-24 sm:w-28 pl-2.5 pr-1 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-l-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setOpenDropdown((d) => (d === 'select' ? 'none' : 'select'))
                    }
                    title="เลือกหน้าแบบด่วน"
                    className="px-1.5 py-1.5 text-slate-600 bg-slate-50 hover:bg-slate-100 border border-l-0 border-slate-300 rounded-r-lg cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>

                  {openDropdown === 'select' && (
                    <div className="absolute left-0 top-full mt-1.5 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30 text-xs">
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

                {/* Rotate Left / Rotate Right / Delete */}
                <button
                  type="button"
                  disabled={!hasSelection}
                  onClick={() => rotateSelected(-90)}
                  title="หมุนซ้าย 90° (หน้าที่เลือก)"
                  className="p-2 text-slate-700 hover:bg-slate-100 disabled:opacity-35 rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={!hasSelection}
                  onClick={() => rotateSelected(90)}
                  title="หมุนขวา 90° (หน้าที่เลือก)"
                  className="p-2 text-slate-700 hover:bg-slate-100 disabled:opacity-35 rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={!hasSelection}
                  onClick={deleteSelected}
                  title="ลบหน้าที่เลือก"
                  className="p-2 text-slate-700 hover:text-red-600 hover:bg-red-50 disabled:opacity-35 rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                <span className="h-5 w-px bg-slate-200 mx-1 hidden sm:inline-block" />

                {/* Extract */}
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown('none');
                    setActivePanel((p) => (p === 'extract' ? 'none' : 'extract'));
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                    activePanel === 'extract'
                      ? 'bg-blue-50 text-blue-700 border-blue-300'
                      : 'text-slate-700 bg-white border-transparent hover:bg-slate-100'
                  }`}
                >
                  <FileOutput className="w-4 h-4 text-blue-600" />
                  <span>แยกหน้า</span>
                </button>

                {/* Insert Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenDropdown((d) => (d === 'insert' ? 'none' : 'insert'))
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                      openDropdown === 'insert'
                        ? 'bg-orange-50 text-orange-700 border-orange-200'
                        : 'text-slate-700 bg-white border-transparent hover:bg-slate-100'
                    }`}
                  >
                    <FilePlus2 className="w-4 h-4 text-orange-600" />
                    <span>แทรก</span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  {openDropdown === 'insert' && (
                    <div className="absolute left-0 top-full mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenDropdown('none');
                          insertPdfInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <FilePlus2 className="w-4 h-4 text-orange-600" />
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
                        <ImagePlus className="w-4 h-4 text-orange-600" />
                        <span>แทรกจากรูปภาพ...</span>
                      </button>
                      <button
                        type="button"
                        onClick={addBlankPage}
                        className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <PlusSquare className="w-4 h-4 text-orange-600" />
                        <span>แทรกหน้าว่าง (A4)</span>
                      </button>
                      <button
                        type="button"
                        disabled={!hasSelection}
                        onClick={duplicateSelected}
                        className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Copy className="w-4 h-4 text-orange-600" />
                        <span>ทำสำเนาหน้าที่เลือก</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Replace */}
                <button
                  type="button"
                  disabled={!hasSelection}
                  onClick={() => {
                    setOpenDropdown('none');
                    replaceInputRef.current?.click();
                  }}
                  title={
                    hasSelection
                      ? 'แทนที่หน้าที่เลือกด้วยไฟล์ PDF หรือรูปภาพอื่น'
                      : 'กรุณาเลือกหน้าที่ต้องการแทนที่ก่อน'
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <RefreshCw className="w-4 h-4 text-slate-600" />
                  <span>แทนที่</span>
                </button>

                {/* Split */}
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown('none');
                    setActivePanel((p) => (p === 'split' ? 'none' : 'split'));
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                    activePanel === 'split'
                      ? 'bg-orange-50 text-orange-700 border-orange-300'
                      : 'text-slate-700 bg-white border-transparent hover:bg-slate-100'
                  }`}
                >
                  <Scissors className="w-4 h-4 text-orange-600" />
                  <span>แบ่งไฟล์</span>
                </button>

                {/* More Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenDropdown((d) => (d === 'more' ? 'none' : 'more'))}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                      openDropdown === 'more'
                        ? 'bg-slate-100 text-slate-900 border-slate-300'
                        : 'text-slate-700 bg-white border-transparent hover:bg-slate-100'
                    }`}
                  >
                    <MoreHorizontal className="w-4 h-4 text-slate-600" />
                    <span>เพิ่มเติม</span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  {openDropdown === 'more' && (
                    <div className="absolute left-0 top-full mt-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-30 text-xs">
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
              </div>

              {/* Right: Summary & Save */}
              <div className="flex items-center gap-3 ml-auto">
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {hasSelection
                    ? `เลือก ${selectedIds.size} / ${items.length} หน้า`
                    : `รวม ${items.length} หน้า`}
                </span>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleSave}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
                >
                  <LayoutGrid className="w-4 h-4" />
                  <span>บันทึกไฟล์ PDF</span>
                </button>
              </div>
            </div>

            {/* Sub-toolbar: Extract Options (matches Acrobat Extract panel) */}
            {activePanel === 'extract' && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-center sm:justify-between gap-4 rounded-b-xl">
                <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-700">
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
                    <span>แยกแต่ละหน้าเป็นไฟล์เดี่ยว (.ZIP)</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isProcessing || !hasSelection}
                    onClick={handleExtract}
                    className="px-4 py-1.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-45 rounded-lg cursor-pointer disabled:cursor-not-allowed"
                  >
                    แยกหน้า ({selectedIds.size})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePanel('none')}
                    className="px-3.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                </div>
              </div>
            )}

            {/* Sub-toolbar: Split Options */}
            {activePanel === 'split' && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-center sm:justify-between gap-4 rounded-b-xl">
                <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-700">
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
                      className="w-14 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white disabled:opacity-50"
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
                      className="w-36 px-2.5 py-1 text-xs font-mono border border-slate-300 rounded bg-white disabled:opacity-50"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={handleSplit}
                    className="px-4 py-1.5 text-xs sm:text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 disabled:opacity-45 rounded-lg cursor-pointer"
                  >
                    แบ่งไฟล์
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePanel('none')}
                    className="px-3.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                </div>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500 px-1">
            คลิกที่หน้าเพื่อเลือก (กด Ctrl/Shift เพื่อเลือกหลายหน้า) หรือลากวางการ์ดเพื่อสลับลำดับหน้า
          </p>

          {/* Sortable Page Grid (preserving portrait & landscape aspect ratios) */}
          <div
            ref={gridRef}
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4"
          >
            {items.map((item, idx) => {
              const isSelected = selectedIds.has(item.id);
              const rotatedQuarter = (Math.abs(item.rotation) / 90) % 2 === 1;
              return (
                <div
                  key={item.id}
                  onClick={(e) => handleCardClick(e, idx, item.id)}
                  className={`group relative rounded-xl p-2.5 transition-all cursor-grab active:cursor-grabbing select-none border ${
                    isSelected
                      ? 'bg-blue-50/75 border-blue-500 ring-2 ring-blue-500/30 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
                  }`}
                >
                  {/* Top Bar: Checkbox + Quick Actions */}
                  <div className="flex items-center justify-between mb-2">
                    <button
                      type="button"
                      onClick={(e) => toggleCardCheckbox(e, idx, item.id)}
                      title={isSelected ? 'ยกเลิกเลือกหน้านี้' : 'เลือกหน้านี้'}
                      className={`w-5 h-5 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white border-slate-300 text-transparent group-hover:border-slate-400'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </button>

                    <div className="flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          rotateItem(item.id, -90);
                        }}
                        title="หมุนซ้าย 90°"
                        className="p-1 text-slate-500 hover:text-blue-600 bg-white/90 rounded cursor-pointer"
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
                        className="p-1 text-slate-500 hover:text-blue-600 bg-white/90 rounded cursor-pointer"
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
                        className="p-1 text-slate-500 hover:text-red-600 bg-white/90 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Page Thumbnail Frame (equal height, displays portrait/landscape proportionally) */}
                  <div className="h-44 flex items-center justify-center p-1.5 overflow-hidden">
                    {item.kind === 'blank' ? (
                      <div
                        className={`bg-white border border-dashed border-slate-300 shadow-2xs flex items-center justify-center text-[11px] text-slate-400 transition-transform ${
                          rotatedQuarter ? 'w-32 h-24' : 'w-28 h-36'
                        }`}
                      >
                        หน้าว่าง A4
                      </div>
                    ) : (
                      <img
                        src={item.thumb}
                        alt={item.label}
                        draggable={false}
                        className={`object-contain bg-white border border-slate-200 shadow-2xs transition-transform ${
                          rotatedQuarter ? 'max-w-[136px] max-h-[136px]' : 'max-w-full max-h-full'
                        }`}
                        style={{ transform: `rotate(${item.rotation}deg)` }}
                      />
                    )}
                  </div>

                  {/* Bottom Page Number + Drag Grip */}
                  <div className="mt-1.5 flex items-center justify-center gap-1 text-xs font-mono text-slate-700 tabular-nums">
                    <GripVertical className="w-3 h-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                    <span className={isSelected ? 'font-bold text-blue-700' : 'font-medium'}>
                      {idx + 1}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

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
              <span className="text-sm font-semibold text-slate-900">{previewModalItem.title}</span>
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
    </ToolWorkspaceLayout>
  );
}
