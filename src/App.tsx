import { useEffect, useState } from 'react';
import { CategoryId, TOOLS, ToolId } from './types/tools';
import { ToolNavigationContext } from './contexts/ToolNavigationContext';
import { GeminiKeyProvider } from './contexts/GeminiKeyContext';
import { ApiKeySettingsModal } from './components/ApiKeySettingsModal';
import { TopBar } from './components/TopBar';
import { Dashboard } from './components/Dashboard';
import { OfflineBanner } from './components/OfflineBanner';
import { PdfReaderTool } from './components/tools/organize/PdfReaderTool';
import { MergeTool } from './components/tools/organize/MergeTool';
import { SplitTool } from './components/tools/organize/SplitTool';
import { RemovePagesTool } from './components/tools/organize/RemovePagesTool';
import { ExtractPagesTool } from './components/tools/organize/ExtractPagesTool';
import { OrganizePagesTool } from './components/tools/organize/OrganizePagesTool';
import { SplitHalfPageTool } from './components/tools/organize/SplitHalfPageTool';
import { NupTool } from './components/tools/organize/NupTool';
import { ScanToPdfTool } from './components/tools/organize/ScanToPdfTool';
import { JpgToPdfTool } from './components/tools/convert/JpgToPdfTool';
import { PdfToJpgTool } from './components/tools/convert/PdfToJpgTool';
import { ScanToWordTool } from './components/tools/convert/ScanToWordTool';
import { RotateTool } from './components/tools/edit/RotateTool';
import { PageNumbersTool } from './components/tools/edit/PageNumbersTool';
import { WatermarkTool } from './components/tools/edit/WatermarkTool';
import { CropPdfTool } from './components/tools/edit/CropPdfTool';
import { EditPdfTool } from './components/tools/edit/EditPdfTool';
import { PdfFormTool } from './components/tools/edit/PdfFormTool';

interface LaunchParams {
  files?: ReadonlyArray<{
    kind?: string;
    name?: string;
    getFile: () => Promise<File>;
  }>;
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
  const [forwardedFiles, setForwardedFiles] = useState<File[] | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('launchQueue' in window) || !window.launchQueue) {
      return;
    }

    window.launchQueue.setConsumer(async (launchParams) => {
      try {
        if (!launchParams?.files || launchParams.files.length === 0) {
          return;
        }
        const loaded = await Promise.all(launchParams.files.map((handle) => handle.getFile()));
        const pdfFiles = loaded.filter(
          (file) => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'),
        );

        if (pdfFiles.length === 0) {
          setLaunchError('ไม่สามารถเปิดไฟล์ได้ กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
          return;
        }

        setLaunchError(null);
        setForwardedFile(null);
        setForwardedFiles(pdfFiles);
        setActiveToolId('pdf-reader');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        console.error('Failed to open PDF from launchQueue:', err);
        setLaunchError('ไม่สามารถเปิดไฟล์ PDF จากระบบปฏิบัติการได้ กรุณาลองใหม่อีกครั้ง');
      }
    });
  }, []);

  const activeTool = activeToolId ? TOOLS.find((t) => t.id === activeToolId) ?? null : null;

  const navigateCategory = (cat: CategoryId | 'all') => {
    setForwardedFile(null);
    setForwardedFiles(null);
    setActiveToolId(null);
    setSelectedCategory(cat);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openTool = (id: ToolId, initialFile?: File | null) => {
    setForwardedFile(initialFile ?? null);
    setForwardedFiles(null);
    setActiveToolId(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderActiveTool = () => {
    if (!activeTool) return null;
    const goBack = () => {
      setForwardedFile(null);
      setForwardedFiles(null);
      setActiveToolId(null);
    };

    switch (activeTool.id) {
      case 'pdf-reader':
        return (
          <PdfReaderTool
            tool={activeTool}
            onBack={goBack}
            initialFile={forwardedFile}
            initialFiles={forwardedFiles}
            onForwardFile={(targetId, file) => openTool(targetId, file)}
          />
        );
      case 'merge':
        return <MergeTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'split':
        return <SplitTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'remove-pages':
        return <RemovePagesTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'extract-pages':
        return <ExtractPagesTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'organize':
        return <OrganizePagesTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'split-half':
        return <SplitHalfPageTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'n-up':
        return <NupTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'scan-to-pdf':
        return <ScanToPdfTool tool={activeTool} onBack={goBack} />;
      case 'jpg-to-pdf':
        return <JpgToPdfTool tool={activeTool} onBack={goBack} />;
      case 'pdf-to-jpg':
        return <PdfToJpgTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'scan-to-word':
        return <ScanToWordTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'rotate':
        return <RotateTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'page-numbers':
        return <PageNumbersTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'watermark':
        return <WatermarkTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'crop':
        return <CropPdfTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'edit-pdf':
        return <EditPdfTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
      case 'pdf-form':
        return <PdfFormTool tool={activeTool} onBack={goBack} initialFile={forwardedFile} />;
    }
  };

  return (
    <GeminiKeyProvider>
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
            <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-slate-500">
              <p>
                My PDF Toolkit · ประมวลผลเอกสาร PDF บนเบราว์เซอร์ของคุณ 100% (Offline Client-Side)
              </p>
              <p>ไฟล์เอกสารทั้งหมดไม่ถูกอัปโหลดไปยังเซิร์ฟเวอร์ภายนอก</p>
            </div>
          </footer>
        )}
        <OfflineBanner />
        <ApiKeySettingsModal />
      </div>
    </ToolNavigationContext.Provider>
    </GeminiKeyProvider>
  );
}
