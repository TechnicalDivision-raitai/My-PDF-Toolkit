import React, { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { CategoryId, CATEGORIES } from '../types/tools';

interface FileDropzoneProps {
  accept: string;
  multiple?: boolean;
  category: CategoryId;
  title?: string;
  subtitle?: string;
  onFilesSelected: (files: File[]) => void;
  onBrowseClick?: () => boolean | Promise<boolean>;
  compact?: boolean;
}

export function FileDropzone({
  accept,
  multiple = false,
  category,
  title = 'ลากไฟล์มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์',
  subtitle = 'ประมวลผลบนเบราว์เซอร์ของคุณ 100% ไม่มีการอัปโหลดขึ้นเซิร์ฟเวอร์',
  onFilesSelected,
  onBrowseClick,
  compact = false,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const isOpeningRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const cat = CATEGORIES[category];

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    onFilesSelected(multiple ? files : [files[0]]);
    if (inputRef.current) inputRef.current.value = '';
  };

  const triggerBrowse = () => {
    if (isOpeningRef.current) return;

    if (!onBrowseClick) {
      inputRef.current?.click();
      return;
    }

    isOpeningRef.current = true;
    let result: boolean | Promise<boolean>;
    try {
      result = onBrowseClick();
    } catch {
      isOpeningRef.current = false;
      inputRef.current?.click();
      return;
    }

    if (typeof result === 'boolean') {
      isOpeningRef.current = false;
      if (!result) {
        inputRef.current?.click();
      }
      return;
    }

    void result
      .then((handled) => {
        if (!handled) {
          inputRef.current?.click();
        }
      })
      .catch(() => {
        inputRef.current?.click();
      })
      .finally(() => {
        isOpeningRef.current = false;
      });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        if (e.target === inputRef.current) return;
        triggerBrowse();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerBrowse();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`group relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${cat.accentRing} ${
        compact ? 'px-6 py-8' : 'px-6 py-14 sm:py-16'
      } ${
        isDragging
          ? `${cat.accentBorder} ${cat.accentBgSoft}`
          : 'border-slate-300 bg-white hover:border-slate-400 hover:bg-slate-50/70'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => handleFiles(e.target.files)}
      />

      <div
        className={`flex items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105 ${
          compact ? 'w-11 h-11 mb-3' : 'w-14 h-14 mb-4'
        } ${cat.accentBgSoft} ${cat.accentText}`}
      >
        <UploadCloud className={compact ? 'w-5 h-5' : 'w-7 h-7'} />
      </div>

      <p className="text-base sm:text-lg font-semibold text-slate-900 text-center">
        {title}
      </p>
      <p className="mt-1.5 text-sm text-slate-500 text-center max-w-md">
        {subtitle}
      </p>

      <div className="mt-5">
        <span
          className={`inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium rounded-lg shadow-xs transition-colors whitespace-nowrap ${cat.accentButton}`}
        >
          {multiple ? 'เลือกไฟล์จากอุปกรณ์' : 'เลือกไฟล์ PDF / รูปภาพ'}
        </span>
      </div>
    </div>
  );
}
