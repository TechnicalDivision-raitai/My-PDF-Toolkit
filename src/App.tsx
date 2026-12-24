import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Terminal } from 'lucide-react';
import { CategoryId, TOOLS, ToolId } from './types/tools';
import { ToolNavigationContext } from './contexts/ToolNavigationContext';
import { PdfPasswordModal } from './components/PdfPasswordModal';
import { TopBar } from './components/TopBar';
import { Dashboard } from './components/Dashboard';
import { OfflineBanner } from './components/OfflineBanner';
import { PdfReaderTool } from './components/tools/organize/PdfReaderTool';
import { ToolRunner } from './components/ToolRunner';
import { OpenedFileEntry, WritableFileHandle } from './utils/pdfCore';
import { ChromeIconGuideModal } from './components/ChromeIconGuideModal';

interface LaunchParams {
  files?: ReadonlyArray<WritableFileHandle>;
}

interface LaunchQueue {
  setConsumer: (consumer: (launchParams: LaunchParams) => void | Promise<void>) => void;
}

declare global {
  interface Window {
    launchQueue?: LaunchQueue;
  }
}

export default function App() {
  const [activeToolId, setActiveToolId] = useState<ToolId | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | 'all'>('all');
  const [forwardedFile, setForwardedFile] = useState<File | null>(null);
  const [forwardedFileEntries, setForwardedFileEntries] = useState<OpenedFileEntry[] | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [unsavedReaderInfo, setUnsavedReaderInfo] = useState<{
    hasUnsaved: boolean;
    fileNames: string[];
  }>({ hasUnsaved: false, fileNames: [] });
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);
  const [showChromeIconGuide, setShowChromeIconGuide] = useState(false);

  const handleUnsavedReaderChange = useCallback((hasUnsaved: boolean, fileNames: string[]) => {
    setUnsavedReaderInfo({ hasUnsaved, fileNames });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('launchQueue' in window) || !window.launchQueue) {
      return;
    }

    window.launchQueue.setConsumer(async (launchParams) => {
      try {
        if (!launchParams?.files || launchParams.files.length === 0) {
          return;
        }
        const loaded = await Promise.all(
          launchParams.files.map(async (handle) => ({
            file: await handle.getFile(),
            handle,
          })),
        );
        const pdfEntries = loaded.filter(
          ({ file }) => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'),
        );

        if (pdfEntries.length === 0) {
          setLaunchError('ไม่สามารถเปิดไฟล์ได้ กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
          return;
        }

        setLaunchError(null);
        setForwardedFile(null);
        setForwardedFileEntries(pdfEntries);
        setActiveToolId('pdf-reader');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        console.error('Failed to open PDF from launchQueue:', err);
        setLaunchError('ไม่สามารถเปิดไฟล์ PDF จากระบบปฏิบัติการได้ กรุณาลองใหม่อีกครั้ง');
      }
    });
  }, []);

  const activeTool = activeToolId ? TOOLS.find((t) => t.id === activeToolId) ?? null : null;

  const guardLeaveReader = (action: () => void) => {
    if (activeToolId === 'pdf-reader' && unsavedReaderInfo.hasUnsaved) {
      setPendingNavAction(() => action);
      return;
    }
    action();
  };

  const navigateCategory = (cat: CategoryId | 'all') => {
    guardLeaveReader(() => {
      setForwardedFile(null);
      setForwardedFileEntries(null);
      setActiveToolId(null);
      setSelectedCategory(cat);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  const openTool = (id: ToolId, initialFile?: File | null) => {
    if (id === 'pdf-reader' && activeToolId === 'pdf-reader' && !initialFile) {
      return;
    }
    guardLeaveReader(() => {
      setForwardedFile(initialFile ?? null);
      setForwardedFileEntries(null);
      setActiveToolId(id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  const renderActiveTool = () => {
    if (!activeTool) return null;
    const goBack = () => {
      guardLeaveReader(() => {
        setForwardedFile(null);
        setForwardedFileEntries(null);
        setActiveToolId(null);
      });
    };

    if (activeTool.id === 'pdf-reader') {
      return (
        <PdfReaderTool
          tool={activeTool}
          onBack={goBack}
          initialFile={forwardedFile}
          initialFileEntries={forwardedFileEntries}
          onForwardFile={(targetId, file) => openTool(targetId, file)}
          onUnsavedChange={handleUnsavedReaderChange}
        />
      );
    }

    return <ToolRunner tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
  };

  return (
    <ToolNavigationContext.Provider value={{ forwardFile: openTool }}>
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
          <TopBar
            activeToolId={activeToolId}
            onGoHome={() => navigateCategory('all')}
            onSelectCategory={navigateCategory}
            onSelectTool={(id) => openTool(id)}
          />

        {/* Main Content */}
        <main className="flex-1">
          {launchError && (
            <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-4">
              <div
                role="alert"
                className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
              >
                <span>{launchError}</span>
                <button
                  type="button"
                  onClick={() => setLaunchError(null)}
                  className="px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-100 rounded-md cursor-pointer"
                >
                  ปิด
                </button>
              </div>
            </div>
          )}
          {activeTool ? (
            renderActiveTool()
          ) : (
            <Dashboard
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              onSelectTool={(id) => openTool(id)}
            />
          )}
        </main>

        {/* Minimal Footer (hidden in full-height PDF Reader mode) */}
        {activeToolId !== 'pdf-reader' && (
          <footer className="border-t border-slate-200 bg-white">
            <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs sm:text-sm text-slate-500">
              <p>
                My PDF Toolkit · ประมวลผลเอกสาร PDF บนเบราว์เซอร์ของคุณ 100% (Offline Client-Side)
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <span>ไฟล์เอกสารทั้งหมดไม่ถูกอัปโหลดไปยังเซิร์ฟเวอร์ภายนอก</span>
                <button
                  type="button"
                  onClick={() => setShowChromeIconGuide(true)}
                  title="คำสั่ง PowerShell แก้ไอคอนไฟล์ PDF สำหรับผู้ใช้งาน Google Chrome"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Terminal className="w-3 h-3" />
                  <span>แก้ไอคอน PDF (Chrome)</span>
                </button>
              </div>
            </div>
          </footer>
        )}
        <OfflineBanner />
        <PdfPasswordModal />
        <ChromeIconGuideModal
          isOpen={showChromeIconGuide}
          onClose={() => setShowChromeIconGuide(false)}
        />

        {pendingNavAction && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
            onClick={() => setPendingNavAction(null)}
          >
            <div
              className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">
                    มีไฟล์ที่แก้ไขแล้วยังไม่ได้บันทึก
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    หากออกจากหน้าเปิดอ่าน PDF ไฟล์ที่แก้ไขแล้วยังไม่ได้บันทึกจะสูญหาย:
                  </p>
                  {unsavedReaderInfo.fileNames.length > 0 && (
                    <ul className="mt-1.5 list-disc pl-5 text-xs text-slate-700 max-h-24 overflow-y-auto space-y-0.5">
                      {unsavedReaderInfo.fileNames.map((name, idx) => (
                        <li key={`${name}-${idx}`} className="truncate">
                          {name}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPendingNavAction(null)}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#F05A3C] hover:bg-[#e0482a] rounded-lg cursor-pointer"
                >
                  กลับไปหน้าเปิดอ่านเพื่อบันทึก
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const action = pendingNavAction;
                    setPendingNavAction(null);
                    setUnsavedReaderInfo({ hasUnsaved: false, fileNames: [] });
                    action();
                  }}
                  className="px-3.5 py-2 text-xs sm:text-sm font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg cursor-pointer"
                >
                  ออกโดยไม่บันทึก
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ToolNavigationContext.Provider>
  );
}
