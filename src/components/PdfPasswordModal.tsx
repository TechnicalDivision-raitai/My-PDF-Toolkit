import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Eye, EyeOff, FileText, Lock, X } from 'lucide-react';
import {
  PdfPasswordPromptState,
  subscribePdfPasswordPrompt,
  submitPdfPasswordResponse,
} from '../utils/pdfPasswordBridge';

export function PdfPasswordModal() {
  const [prompt, setPrompt] = useState<PdfPasswordPromptState | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emptyError, setEmptyError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return subscribePdfPasswordPrompt((next) => {
      setPrompt(next);
      setPassword('');
      setShowPassword(false);
      setEmptyError(false);
    });
  }, []);

  useEffect(() => {
    if (!prompt) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        submitPdfPasswordResponse(prompt.id, null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [prompt]);

  if (!prompt) return null;

  const handleCancel = () => {
    submitPdfPasswordResponse(prompt.id, null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setEmptyError(true);
      inputRef.current?.focus();
      return;
    }
    submitPdfPasswordResponse(prompt.id, password);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-password-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCancel();
      }}
      className="fixed inset-0 z-[60] bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-orange-50 border border-orange-200 text-[#F05A3C] shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="pdf-password-modal-title"
                className="text-base sm:text-lg font-bold text-slate-900"
              >
                ไฟล์ PDF นี้ใส่รหัสผ่านไว้
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                กรุณากรอกรหัสผ่านเพื่อปลดล็อกและเปิดอ่านเอกสาร
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="ยกเลิก"
            onClick={handleCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {prompt.fileName && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
            <FileText className="w-4 h-4 text-[#F05A3C] shrink-0" />
            <span className="truncate font-medium">{prompt.fileName}</span>
          </div>
        )}

        {(prompt.isIncorrectRetry || emptyError) && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
          >
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>
              {emptyError
                ? 'กรุณากรอกรหัสผ่านก่อนกดเปิดไฟล์'
                : 'รหัสผ่านไม่ถูกต้อง กรุณากรอกรหัสผ่านใหม่อีกครั้ง'}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="pdf-unlock-password-input"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              รหัสผ่านเอกสาร (Password)
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="pdf-unlock-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (emptyError) setEmptyError(false);
                }}
                autoComplete="off"
                placeholder="กรอกรหัสผ่านของไฟล์ PDF..."
                className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#F05A3C] focus:border-[#F05A3C]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCancel}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-[#F05A3C] hover:bg-[#e0482a] rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              เปิดไฟล์ PDF
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
