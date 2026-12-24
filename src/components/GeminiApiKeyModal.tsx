import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearGeminiApiKey,
  getSavedGeminiApiKey,
  saveGeminiApiKey,
} from '../utils/geminiKeyStorage';

interface GeminiApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (apiKey: string) => void;
  onCleared?: () => void;
  reasonMessage?: string | null;
}

export function GeminiApiKeyModal({
  isOpen,
  onClose,
  onSaved,
  onCleared,
  reasonMessage,
}: GeminiApiKeyModalProps) {
  const [inputKey, setInputKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [hasExistingKey, setHasExistingKey] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const saved = getSavedGeminiApiKey();
    setInputKey(saved);
    setHasExistingKey(saved.length > 0);
    setShowKey(false);
    setValidationError(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputKey.trim();
    if (!trimmed) {
      setValidationError('กรุณากรอก Gemini API Key ก่อนกดบันทึก');
      return;
    }
    if (/\s/.test(trimmed)) {
      setValidationError('Gemini API Key ไม่ควรมีช่องว่างหรือขึ้นบรรทัดใหม่');
      return;
    }
    saveGeminiApiKey(trimmed);
    setHasExistingKey(true);
    setValidationError(null);
    onSaved?.(trimmed);
    onClose();
  };

  const handleClear = () => {
    clearGeminiApiKey();
    setInputKey('');
    setHasExistingKey(false);
    setValidationError(null);
    onCleared?.();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gemini-api-key-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="gemini-api-key-modal-title"
                className="text-base font-bold text-slate-900"
              >
                ตั้งค่า Gemini API Key (AI OCR)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                ใช้โควตาของคุณเองโดยตรง ทำงานได้บนทุกเบราว์เซอร์และ PWA
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {reasonMessage && (
          <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2.5 text-xs text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{reasonMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="gemini-api-key-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Gemini API Key
            </label>
            <div className="relative">
              <input
                id="gemini-api-key-input"
                type={showKey ? 'text' : 'password'}
                value={inputKey}
                onChange={(e) => {
                  setInputKey(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="AIza..."
                autoComplete="off"
                spellCheck={false}
                autoFocus
                className="w-full pr-10 pl-3 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                title={showKey ? 'ซ่อนคีย์' : 'แสดงคีย์'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {validationError && (
              <p className="text-xs text-red-600">{validationError}</p>
            )}
          </div>

          <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 px-3 py-2.5 text-[11px] text-emerald-900 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              คีย์จะถูกบันทึกไว้เฉพาะในเบราว์เซอร์เครื่องนี้ (localStorage) และส่งตรงไปยัง
              Google Gemini API เท่านั้น ไม่ผ่านเซิร์ฟเวอร์อื่น
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-amber-700 hover:text-amber-800 underline underline-offset-2"
            >
              <span>ขอรับ Gemini API Key ฟรี (Google AI Studio)</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div>
              {hasExistingKey && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>ลบคีย์ออก</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-xs cursor-pointer"
              >
                บันทึกคีย์
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
