import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Download,
  Eye,
  HelpCircle,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { CATEGORIES, CategoryId, TOOLS, ToolDefinition, ToolId } from '../types/tools';
import { UpdatedSourceDocument, useToolNavigation } from '../contexts/ToolNavigationContext';
import { formatFileSize, triggerDownload } from '../utils/pdfCore';
import { ResultPreviewModal } from './ResultPreviewModal';
import { ToolIcon } from './ToolIcon';

export interface ProcessedResult {
  data: Uint8Array | Blob;
  filename: string;
  mimeType: string;
  summary?: string;
  updatedSource?: UpdatedSourceDocument;
}

interface ToolWorkspaceLayoutProps {
  tool: ToolDefinition;
  onBack: () => void;
  isProcessing: boolean;
  progress: number;
  progressLabel?: string;
  error: string | null;
  onDismissError?: () => void;
  result: ProcessedResult | null;
  onReset?: () => void;
  children: React.ReactNode;
}

const PDF_FORWARD_EXCLUDED: Set<ToolId> = new Set(['scan-to-pdf', 'jpg-to-pdf']);

export function ToolWorkspaceLayout({
  tool,
  onBack,
  isProcessing,
  progress,
  progressLabel = 'กำลังประมวลผลไฟล์บนเบราว์เซอร์...',
  error,
  onDismissError,
  result,
  onReset,
  children,
}: ToolWorkspaceLayoutProps) {
  const cat = CATEGORIES[tool.category];
  const nav = useToolNavigation();
  const isInsideReader = Boolean(nav?.isInsideReader);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const forwardRef = useRef<HTMLDivElement>(null);
  const handledReaderResultRef = useRef<ProcessedResult | null>(null);
  const lastPreviewedResultRef = useRef<ProcessedResult | null>(null);

  const resultSize =
    result?.data instanceof Blob ? result.data.size : result?.data?.byteLength ?? 0;

  const isPdfResult = Boolean(
    result &&
      (result.mimeType === 'application/pdf' || result.filename.toLowerCase().endsWith('.pdf')),
  );

  const forwardTargets = TOOLS.filter(
    (t) => t.id !== tool.id && !PDF_FORWARD_EXCLUDED.has(t.id),
  );

  useEffect(() => {
    setForwardOpen(false);
  }, [result]);

  useEffect(() => {
    if (
      isInsideReader &&
      nav?.onReaderResult &&
      result &&
      !isProcessing &&
      handledReaderResultRef.current !== result
    ) {
      handledReaderResultRef.current = result;
      nav.onReaderResult(result);
    }
  }, [isInsideReader, nav, result, isProcessing]);

  useEffect(() => {
    if (!result) {
      lastPreviewedResultRef.current = null;
      setIsPreviewOpen(false);
      return;
    }
    if (!isInsideReader && !isProcessing && lastPreviewedResultRef.current !== result) {
      lastPreviewedResultRef.current = result;
      setIsPreviewOpen(true);
    }
  }, [isInsideReader, result, isProcessing]);

  const handleDownloadResult = async () => {
    if (!result || isDownloading) return;
    setIsDownloading(true);
    try {
      await triggerDownload(result.data, result.filename, result.mimeType);
    } finally {
      setIsDownloading(false);
    }
  };

  useEffect(() => {
    if (!forwardOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (forwardRef.current && !forwardRef.current.contains(e.target as Node)) {
        setForwardOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setForwardOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [forwardOpen]);

  const handleForwardResult = (targetToolId: ToolId) => {
    if (!result || !nav) return;
    const blobPart = result.data instanceof Blob ? result.data : result.data.slice().buffer;
    const nextFile = new File([blobPart], result.filename, {
      type: 'application/pdf',
      lastModified: Date.now(),
    });
    setForwardOpen(false);
    nav.forwardFile(targetToolId, nextFile);
  };

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-5">
      {/* Compact Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-200">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (isInsideReader && nav?.onBackToReader) {
                nav.onBackToReader();
              } else {
                onBack();
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isInsideReader ? 'กลับหน้าเปิดอ่าน PDF' : 'หน้าหลัก'}</span>
          </button>

          <ToolIcon id={tool.id} name={tool.iconName} className="w-9 h-9 shrink-0 hidden sm:block" />

          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
                {tool.name}
              </h1>
              <span className="text-xs text-slate-400 font-medium hidden md:inline">
                {tool.englishName}
              </span>
              <span className={`text-xs font-medium ${cat.accentText} hidden sm:inline`}>
                · {cat.title}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 truncate max-w-2xl">
              {tool.description}
            </p>
          </div>
        </div>

        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>เริ่มใหม่ / ล้างไฟล์</span>
          </button>
        )}
      </div>

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start justify-between gap-4 p-4 rounded-xl bg-red-50 border border-red-200 text-red-900"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">เกิดข้อผิดพลาดในการดำเนินการ</p>
              <p className="text-sm text-red-700 mt-0.5">{error}</p>
            </div>
          </div>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              className="text-xs font-medium text-red-700 hover:text-red-900 px-2 py-1 rounded cursor-pointer whitespace-nowrap"
            >
              ปิด
            </button>
          )}
        </div>
      )}

      {/* Progress Bar */}
      {isProcessing && (
        <div className="mt-4 p-4 bg-white border border-slate-200 rounded-xl">
          <div className="flex items-center justify-between gap-4 mb-2">
            <div className="flex items-center gap-2.5 text-sm font-medium text-slate-800">
              <Loader2 className={`w-4 h-4 animate-spin ${cat.accentText}`} />
              <span>{progressLabel}</span>
            </div>
            <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
              {Math.min(100, Math.max(0, Math.round(progress)))}%
            </span>
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-200 rounded-full ${cat.accentBg}`}
              style={{ width: `${Math.min(100, Math.max(5, progress))}%` }}
            />
          </div>
        </div>
      )}

      {/* Download Result Box */}
      {result && !isProcessing && (
        <div className="mt-4 p-4 sm:p-5 bg-emerald-50/70 border border-emerald-200 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="p-2 bg-emerald-100 text-emerald-700 rounded-lg shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                ดำเนินการเสร็จสมบูรณ์ พร้อมดาวน์โหลด
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5 break-words">
                <span className="font-medium text-slate-800">{result.filename}</span>
                <span className="mx-2 text-slate-400">·</span>
                <span className="font-mono tabular-nums">{formatFileSize(resultSize)}</span>
                {result.summary && (
                  <>
                    <span className="mx-2 text-slate-400">·</span>
                    <span>{result.summary}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isPdfResult && nav && (
              <div className="relative flex items-center gap-2" ref={forwardRef}>
                <span className="text-xs font-semibold text-emerald-900 whitespace-nowrap">
                  ส่งต่อไฟล์ไปแก้ไข:
                </span>
                <button
                  type="button"
                  aria-expanded={forwardOpen}
                  onClick={() => setForwardOpen((v) => !v)}
                  className="inline-flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-emerald-300 hover:border-emerald-400 rounded-lg shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>เลือกเครื่องมือ</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform ${
                      forwardOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {forwardOpen && (
                  <div className="absolute right-0 top-full mt-2 w-64 max-h-80 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl py-2 z-30">
                    {(['organize', 'convert', 'edit'] as CategoryId[]).map((catId) => {
                      const catTools = forwardTargets.filter((t) => t.category === catId);
                      if (catTools.length === 0) return null;
                      return (
                        <div key={catId} className="px-2 py-1">
                          <p className="px-2 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                            {CATEGORIES[catId].title}
                          </p>
                          {catTools.map((target) => (
                            <button
                              key={target.id}
                              type="button"
                              onClick={() => handleForwardResult(target.id)}
                              className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-left text-xs sm:text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <ToolIcon
                                id={target.id}
                                name={target.iconName}
                                className="w-[18px] h-[18px] shrink-0"
                              />
                              <span className="truncate">{target.name}</span>
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {!isInsideReader && (
              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-emerald-800 bg-white hover:bg-emerald-50 border border-emerald-300 rounded-lg shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>ดูตัวอย่าง</span>
              </button>
            )}

            <button
              type="button"
              disabled={isDownloading}
              onClick={() => void handleDownloadResult()}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg shadow-xs transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{isDownloading ? 'กำลังเลือกตำแหน่งบันทึก...' : 'ดาวน์โหลดไฟล์'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Tool Body */}
      <div className="mt-4">{children}</div>

      {/* Bottom Quick Guide */}
      <div className="mt-6 bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 mb-2.5">
          <HelpCircle className="w-4 h-4 text-slate-400" />
          <span>วิธีใช้งานอย่างย่อ</span>
        </div>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs sm:text-sm text-slate-600">
          {tool.guide.map((step, i) => (
            <li
              key={i}
              className="flex items-start gap-2 bg-slate-50/80 border border-slate-100 rounded-lg px-3 py-2"
            >
              <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums mt-0.5 shrink-0">
                {i + 1}.
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>

      {!isInsideReader && (
        <ResultPreviewModal
          isOpen={isPreviewOpen}
          result={result}
          isDownloading={isDownloading}
          onClose={() => setIsPreviewOpen(false)}
          onDownload={() => void handleDownloadResult()}
        />
      )}
    </div>
  );
}
