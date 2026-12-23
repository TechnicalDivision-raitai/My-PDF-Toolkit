import { useState } from 'react';
import { Download, Monitor, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Automatically hide when already running as an installed Windows/Desktop/Mobile PWA
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) return;
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1F2937] hover:bg-slate-800 rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>ติดตั้งแอพ</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="My PDF Toolkit"
                  className="w-11 h-11 rounded-xl border border-slate-200 shrink-0"
                />
                <div>
                  <h3 id="pwa-install-title" className="text-base font-bold text-slate-900">
                    ติดตั้ง My PDF Toolkit บนหน้าจอ
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    เปิดใช้งานเป็นแอปพลิเคชันแบบออฟไลน์ได้ทันที
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="ปิด"
                onClick={() => setShowGuide(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isIOS ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <Smartphone className="w-4 h-4 text-[#F05A3C]" />
                  <span>วิธีติดตั้งบน iPhone / iPad (Safari)</span>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-xs sm:text-sm text-slate-600">
                  <li>แตะปุ่ม <strong>แชร์ (Share)</strong> ที่แถบเครื่องมือ Safari</li>
                  <li>เลื่อนลงแล้วเลือก <strong>เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong></li>
                  <li>กด <strong>เพิ่ม (Add)</strong> เพื่อสร้างไอคอนแอป</li>
                </ol>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700 space-y-2.5">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <Monitor className="w-4 h-4 text-[#F05A3C]" />
                  <span>วิธีติดตั้งเป็นไอคอนบน Desktop ของ Windows</span>
                </div>
                {isInIframe && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    ขณะนี้แอปเปิดอยู่ในหน้าต่างตัวอย่าง (Iframe) — กรุณาเปิดลิงก์แอปในแท็บใหม่ของเบราว์เซอร์ Chrome หรือ Microsoft Edge ก่อน แล้วกดปุ่ม <strong>"ติดตั้งแอพ"</strong> อีกครั้ง
                  </p>
                )}
                <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-slate-600">
                  <li>
                    เปิดแอปด้วย <strong>Google Chrome</strong> หรือ <strong>Microsoft Edge</strong> บน Windows
                  </li>
                  <li>
                    คลิกไอคอน <strong>ติดตั้งแอป (Install)</strong> ที่มุมขวาของแถบที่อยู่ด้านบน หรือเมนู <strong>⋮ &rarr; บันทึกและแชร์ &rarr; ติดตั้งหน้านี้เป็นแอป</strong>
                  </li>
                  <li>
                    กด <strong>ติดตั้ง (Install)</strong> เพื่อวางไอคอน <strong>PDF Toolkit</strong> บนหน้า Desktop ทันที
                  </li>
                </ol>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 text-sm font-medium text-white bg-[#1F2937] hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                เข้าใจแล้ว
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
