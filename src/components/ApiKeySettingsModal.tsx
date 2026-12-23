import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { useGeminiKey } from '../contexts/GeminiKeyContext';
import { testGeminiApiKeyConnection } from '../utils/geminiKeyStorage';

export function ApiKeySettingsModal() {
  const { apiKey, hasKey, isSettingsOpen, closeSettings, saveKey, deleteKey } = useGeminiKey();
  const [draftKey, setDraftKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (isSettingsOpen) {
      setDraftKey(apiKey);
      setShowKey(false);
      setFeedback(null);
      setGuideOpen(!apiKey);
    }
  }, [isSettingsOpen, apiKey]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSettings();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isSettingsOpen, closeSettings]);

  if (!isSettingsOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftKey.trim();
    if (!trimmed) {
      setFeedback({
        type: 'error',
        message: 'กรุณากรอก Gemini API Key ก่อนกดบันทึก',
      });
      return;
    }
    saveKey(trimmed);
    setFeedback({
      type: 'success',
      message: 'บันทึก API Key ลงในเครื่องเรียบร้อยแล้ว พร้อมใช้งานทันที',
    });
  };

  const handleTest = async () => {
    const keyToTest = draftKey.trim() || apiKey;
    if (!keyToTest) {
      setFeedback({
        type: 'error',
        message: 'กรุณากรอก Gemini API Key ก่อนทดสอบการเชื่อมต่อ',
      });
      return;
    }
    setIsTesting(true);
    setFeedback(null);
    try {
      await testGeminiApiKeyConnection(keyToTest);
      setFeedback({
        type: 'success',
        message: 'เชื่อมต่อ Gemini API สำเร็จ! API Key นี้ใช้งานได้ปกติ',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'ทดสอบการเชื่อมต่อไม่สำเร็จ',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleDelete = () => {
    deleteKey();
    setDraftKey('');
    setFeedback({
      type: 'info',
      message: 'ลบ Gemini API Key ออกจากเบราว์เซอร์เรียบร้อยแล้ว',
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gemini-key-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSettings();
      }}
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="gemini-key-modal-title"
                className="text-base sm:text-lg font-bold text-slate-900"
              >
                ตั้งค่า Gemini API Key
              </h2>
              <div className="flex items-center gap-1.5 mt-0.5 text-xs">
                <span
                  className={`w-2 h-2 rounded-full ${
                    hasKey ? 'bg-emerald-500' : 'bg-red-500'
                  }`}
                />
                <span className={hasKey ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                  {hasKey ? 'มี API Key บันทึกอยู่ในเครื่องแล้ว' : 'ยังไม่ได้บันทึก API Key'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="ปิดหน้าต่างตั้งค่า"
            onClick={closeSettings}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Security Notice */}
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs text-emerald-900 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>
            คีย์ของคุณจะถูกจัดเก็บไว้ในเบราว์เซอร์ (localStorage) บนเครื่องของคุณเท่านั้น
            ไม่มีการส่งหรือบันทึกลงเซิร์ฟเวอร์ใดๆ
          </span>
        </div>

        {/* Key Input Form */}
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label
              htmlFor="gemini-api-key-input"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Gemini API Key (AIzaSy...)
            </label>
            <div className="relative">
              <input
                id="gemini-api-key-input"
                type={showKey ? 'text' : 'password'}
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="วางรหัส Gemini API Key ของคุณที่นี่..."
                className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? 'ซ่อน API Key' : 'แสดง API Key'}
                title={showKey ? 'ซ่อน API Key' : 'แสดง API Key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Feedback Alert */}
          {feedback && (
            <div
              role="status"
              className={`flex items-start gap-2 p-3 rounded-xl text-xs leading-relaxed border ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : feedback.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    feedback.type === 'error' ? 'text-red-600' : 'text-slate-500'
                  }`}
                />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              <span>บันทึกคีย์</span>
            </button>

            <button
              type="button"
              disabled={isTesting}
              onClick={handleTest}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
            >
              {isTesting ? (
                <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
              ) : (
                <Wifi className="w-4 h-4 text-slate-600" />
              )}
              <span>{isTesting ? 'กำลังทดสอบ...' : 'ทดสอบการเชื่อมต่อ'}</span>
            </button>

            <button
              type="button"
              disabled={!hasKey && !draftKey.trim()}
              onClick={handleDelete}
              title="ลบคีย์ออกจากเบราว์เซอร์"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-red-600 bg-red-50 hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>ลบคีย์</span>
            </button>
          </div>
        </form>

        {/* Collapsible Accordion Guide */}
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60">
          <button
            type="button"
            aria-expanded={guideOpen}
            onClick={() => setGuideOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-100/70 transition-colors cursor-pointer"
          >
            <span>ยังไม่มี API Key? ดูวิธีขอคีย์ฟรี</span>
            {guideOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
            )}
          </button>

          {guideOpen && (
            <div className="px-4 pb-4 pt-1 border-t border-slate-200/80 bg-white space-y-3 text-xs text-slate-600 leading-relaxed">
              <ol className="space-y-2 list-decimal list-inside">
                <li>
                  ไปที่เว็บไซต์ Google AI Studio{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:text-amber-800 underline underline-offset-2"
                  >
                    <span>aistudio.google.com/apikey</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </li>
                <li>ลงชื่อเข้าใช้ด้วยบัญชี Google ของคุณ</li>
                <li>
                  กดปุ่ม <strong className="text-slate-900">&quot;Create API key&quot;</strong> (สร้างคีย์ API)
                </li>
                <li>
                  คัดลอกรหัสคีย์ที่ได้มาวางในช่องด้านบน แล้วกด{' '}
                  <strong className="text-slate-900">&quot;บันทึกคีย์&quot;</strong>
                </li>
              </ol>

              <p className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200/70 text-[11px] text-amber-900">
                หมายเหตุ: ใช้โควตาฟรีของ Google AI Studio ได้โดยไม่เสียค่าใช้จ่ายสำหรับการใช้งานทั่วไป
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
