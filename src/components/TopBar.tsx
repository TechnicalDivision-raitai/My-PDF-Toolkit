import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Menu, Settings, X } from 'lucide-react';
import { CATEGORIES, CategoryId, TOOLS, ToolId } from '../types/tools';
import { useGeminiKey } from '../contexts/GeminiKeyContext';
import { ToolIcon } from './ToolIcon';

interface TopBarProps {
  activeToolId: ToolId | null;
  onGoHome: () => void;
  onSelectCategory: (cat: CategoryId | 'all') => void;
  onSelectTool: (id: ToolId) => void;
}

type OpenMenu = 'none' | 'convert' | 'all' | 'mobile';

export function TopBar({
  activeToolId,
  onGoHome,
  onSelectCategory,
  onSelectTool,
}: TopBarProps) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>('none');
  const { hasKey, openSettings } = useGeminiKey();
  const headerRef = useRef<HTMLElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const organizeTools = TOOLS.filter((t) => t.category === 'organize');
  const convertTools = TOOLS.filter((t) => t.category === 'convert');
  const editTools = TOOLS.filter((t) => t.category === 'edit');

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu('none');
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu('none');
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const cancelCloseTimer = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenMenu((prev) => (prev === 'mobile' ? 'mobile' : 'none'));
    }, 160);
  };

  const handlePickTool = (id: ToolId) => {
    setOpenMenu('none');
    onSelectTool(id);
  };

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 bg-white border-b border-slate-200"
    >
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6 relative">
        {/* Left: App Logo / Brand */}
        <button
          type="button"
          onClick={() => {
            setOpenMenu('none');
            onGoHome();
          }}
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#F05A3C] text-white text-xs font-bold tracking-normal">
            PDF
          </span>
          <span>My PDF Toolkit</span>
        </button>

        {/* Center: Frequent Quick Links + Mega Dropdowns */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-700">
          <button
            type="button"
            onClick={() => handlePickTool('pdf-reader')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeToolId === 'pdf-reader'
                ? 'text-[#F05A3C] font-semibold'
                : 'hover:text-[#F05A3C]'
            }`}
          >
            เปิดอ่าน PDF
          </button>

          <button
            type="button"
            onClick={() => handlePickTool('merge')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeToolId === 'merge'
                ? 'text-[#F05A3C] font-semibold'
                : 'hover:text-[#F05A3C]'
            }`}
          >
            รวม PDF
          </button>

          <button
            type="button"
            onClick={() => handlePickTool('split')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeToolId === 'split'
                ? 'text-[#F05A3C] font-semibold'
                : 'hover:text-[#F05A3C]'
            }`}
          >
            แยก PDF
          </button>

          <button
            type="button"
            onClick={() => handlePickTool('organize')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeToolId === 'organize'
                ? 'text-[#F05A3C] font-semibold'
                : 'hover:text-[#F05A3C]'
            }`}
          >
            จัดระเบียบ PDF
          </button>

          {/* Convert PDF Dropdown */}
          <div
            className="relative"
            onMouseEnter={() => {
              cancelCloseTimer();
              setOpenMenu('convert');
            }}
            onMouseLeave={scheduleClose}
          >
            <button
              type="button"
              aria-expanded={openMenu === 'convert'}
              onClick={() =>
                setOpenMenu((prev) => (prev === 'convert' ? 'none' : 'convert'))
              }
              className={`inline-flex items-center gap-1 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                openMenu === 'convert' ||
                activeToolId === 'jpg-to-pdf' ||
                activeToolId === 'pdf-to-jpg' ||
                activeToolId === 'scan-to-word'
                  ? 'text-amber-600 font-semibold'
                  : 'hover:text-slate-900'
              }`}
            >
              <span>แปลง PDF</span>
              {openMenu === 'convert' ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            {openMenu === 'convert' && (
              <div
                onMouseEnter={cancelCloseTimer}
                onMouseLeave={scheduleClose}
                className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-68 bg-white border border-slate-200/90 rounded-2xl shadow-[0_18px_45px_rgba(15,23,42,0.12)] p-4 z-50"
              >
                <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white border-l border-t border-slate-200 rotate-45" />
                <p className="text-xs font-semibold text-slate-400 px-2.5 mb-2">
                  แปลงไฟล์ PDF
                </p>
                <div className="space-y-1">
                  {convertTools.map((t) => {
                    const isActive = activeToolId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handlePickTool(t.id)}
                        className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-amber-50 text-amber-800 font-semibold'
                            : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        <ToolIcon id={t.id} name={t.iconName} className="w-6 h-6 shrink-0" />
                        <span className="text-sm">{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* All PDF Tools Mega-Menu Trigger */}
          <div
            onMouseEnter={() => {
              cancelCloseTimer();
              setOpenMenu('all');
            }}
            onMouseLeave={scheduleClose}
          >
            <button
              type="button"
              aria-expanded={openMenu === 'all'}
              onClick={() => setOpenMenu((prev) => (prev === 'all' ? 'none' : 'all'))}
              className={`inline-flex items-center gap-1 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                openMenu === 'all'
                  ? 'text-[#F05A3C] font-semibold'
                  : 'hover:text-[#F05A3C]'
              }`}
            >
              <span>เครื่องมือ PDF ทั้งหมด</span>
              {openMenu === 'all' ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
          </div>
        </nav>

        {/* Right: BYOK Gemini API Key button, back button inside tool, mobile menu toggle */}
        <div className="flex items-center gap-2 shrink-0 min-w-[40px] justify-end">
          {activeToolId && (
            <button
              type="button"
              onClick={() => {
                setOpenMenu('none');
                onGoHome();
              }}
              className="hidden md:inline-flex px-3.5 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              กลับหน้าหลัก
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setOpenMenu('none');
              openSettings();
            }}
            title={
              hasKey
                ? 'ตั้งค่า API Key (บันทึกคีย์ไว้แล้ว)'
                : 'ตั้งค่า API Key (ยังไม่ได้ใส่คีย์)'
            }
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="relative inline-flex items-center">
              <Settings className="w-4 h-4 text-slate-600" />
              <span
                aria-hidden="true"
                className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-white ${
                  hasKey ? 'bg-emerald-500' : 'bg-red-500'
                }`}
              />
            </span>
            <span className="hidden sm:inline">ตั้งค่า API Key</span>
          </button>

          <button
            type="button"
            aria-label="เปิดเมนูเครื่องมือ"
            onClick={() => setOpenMenu((prev) => (prev === 'mobile' ? 'none' : 'mobile'))}
            className="md:hidden p-2 text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            {openMenu === 'mobile' ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Floating Mega-Menu Box (Desktop) */}
        {openMenu === 'all' && (
          <div
            onMouseEnter={cancelCloseTimer}
            onMouseLeave={scheduleClose}
            className="hidden md:block absolute left-1/2 -translate-x-1/2 top-full mt-2.5 w-[min(95vw,920px)] bg-white border border-slate-200/90 rounded-2xl shadow-[0_20px_50px_rgba(15,23,42,0.12)] p-7 z-50"
          >
            {/* Upward Pointer Arrow Centered */}
            <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white border-l border-t border-slate-200 rotate-45" />

            <div className="grid grid-cols-12 gap-6">
              {/* Organize PDF */}
              <div className="col-span-6 pr-5 border-r border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('none');
                    onSelectCategory('organize');
                  }}
                  className="text-xs font-semibold text-slate-400 hover:text-[#F05A3C] mb-3 block cursor-pointer"
                >
                  {CATEGORIES.organize.title}
                </button>
                <div className="grid grid-cols-2 gap-1.5">
                  {organizeTools.map((t) => {
                    const isActive = activeToolId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handlePickTool(t.id)}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-orange-50 text-[#F05A3C] font-semibold'
                            : 'text-slate-700 hover:bg-slate-50 hover:text-[#F05A3C]'
                        }`}
                      >
                        <ToolIcon id={t.id} name={t.iconName} className="w-6 h-6 shrink-0" />
                        <span className="text-sm truncate">{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Convert PDF */}
              <div className="col-span-3 pr-5 border-r border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('none');
                    onSelectCategory('convert');
                  }}
                  className="text-xs font-semibold text-slate-400 hover:text-amber-600 mb-3 block cursor-pointer"
                >
                  {CATEGORIES.convert.title}
                </button>
                <div className="space-y-1.5">
                  {convertTools.map((t) => {
                    const isActive = activeToolId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handlePickTool(t.id)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-amber-50 text-amber-700 font-semibold'
                            : 'text-slate-700 hover:bg-slate-50 hover:text-amber-700'
                        }`}
                      >
                        <ToolIcon id={t.id} name={t.iconName} className="w-6 h-6 shrink-0" />
                        <span className="text-sm truncate">{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Edit PDF */}
              <div className="col-span-3">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('none');
                    onSelectCategory('edit');
                  }}
                  className="text-xs font-semibold text-slate-400 hover:text-[#A54A91] mb-3 block cursor-pointer"
                >
                  {CATEGORIES.edit.title}
                </button>
                <div className="space-y-1.5">
                  {editTools.map((t) => {
                    const isActive = activeToolId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handlePickTool(t.id)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-fuchsia-50 text-[#A54A91] font-semibold'
                            : 'text-slate-700 hover:bg-slate-50 hover:text-[#A54A91]'
                        }`}
                      >
                        <ToolIcon id={t.id} name={t.iconName} className="w-6 h-6 shrink-0" />
                        <span className="text-sm truncate">{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Drawer */}
      {openMenu === 'mobile' && (
        <div className="md:hidden border-t border-slate-200 bg-white shadow-xl max-h-[75vh] overflow-y-auto px-4 py-4 space-y-5">
          {(['organize', 'convert', 'edit'] as const).map((catId) => {
            const cat = CATEGORIES[catId];
            const catTools = TOOLS.filter((t) => t.category === catId);
            return (
              <div key={catId}>
                <p className={`text-xs font-semibold mb-2 ${cat.accentText}`}>
                  {cat.title}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {catTools.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handlePickTool(t.id)}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-sm ${
                        activeToolId === t.id
                          ? 'bg-slate-100 font-semibold text-slate-900'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <ToolIcon id={t.id} name={t.iconName} className="w-6 h-6 shrink-0" />
                      <span className="truncate">{t.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </header>
  );
}
