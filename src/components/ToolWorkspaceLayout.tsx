import React from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Download, HelpCircle, Loader2, RotateCcw } from 'lucide-react';
import { CATEGORIES, ToolDefinition } from '../types/tools';
import { formatFileSize, triggerDownload } from '../utils/pdfCore';
import { ToolIcon } from './ToolIcon';

export interface ProcessedResult {
  data: Uint8Array | Blob;
  filename: string;
  mimeType: string;
  summary?: string;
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
  const resultSize =
    result?.data instanceof Blob ? result.data.size : result?.data?.byteLength ?? 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Breadcrumb & Back */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>หน้าหลัก</span>
          </button>

          <div className="flex items-center gap-2 text-sm text-slate-500 min-w-0">
            <span className={`font-medium ${cat.accentText} whitespace-nowrap`}>
              {cat.title}
            </span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-900 font-semibold truncate">
              {tool.name}
            </span>
          </div>
        </div>

        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>เริ่มใหม่ / ล้างไฟล์</span>
          </button>
        )}
      </div>

      {/* Tool Header + Short Guide */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 flex items-start gap-4">
          <ToolIcon id={tool.id} name={tool.iconName} className="w-12 h-12 shrink-0" />
          <div>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                {tool.name}
              </h1>
              <span className="text-sm text-slate-400 font-medium">
                {tool.englishName}
              </span>
            </div>
            <p className="mt-1.5 text-sm sm:text-base text-slate-600 leading-relaxed">
              {tool.description}
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 mb-2">
            <HelpCircle className="w-4 h-4 text-slate-400" />
            <span>วิธีใช้งานอย่างย่อ</span>
          </div>
          <ol className="space-y-1 text-xs sm:text-sm text-slate-600">
            {tool.guide.map((step, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums mt-0.5">
                  {i + 1}.
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="mt-6 flex items-start justify-between gap-4 p-4 rounded-xl bg-red-50 border border-red-200 text-red-900"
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
        <div className="mt-6 p-5 bg-white border border-slate-200 rounded-xl">
          <div className="flex items-center justify-between gap-4 mb-2.5">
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
        <div className="mt-6 p-5 sm:p-6 bg-emerald-50/70 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-lg shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                ดำเนินการเสร็จสมบูรณ์ พร้อมดาวน์โหลด
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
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

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => triggerDownload(result.data, result.filename, result.mimeType)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>ดาวน์โหลดไฟล์</span>
            </button>
          </div>
        </div>
      )}

      {/* Tool Body */}
      <div className="mt-6">{children}</div>
    </div>
  );
}
