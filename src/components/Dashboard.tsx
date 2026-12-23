import { useMemo } from 'react';
import { CategoryId, TOOLS, ToolId } from '../types/tools';
import { ToolIcon } from './ToolIcon';

interface DashboardProps {
  selectedCategory: CategoryId | 'all';
  onSelectCategory: (cat: CategoryId | 'all') => void;
  onSelectTool: (toolId: ToolId) => void;
}

const FILTER_PILLS: { id: CategoryId | 'all'; label: string }[] = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'organize', label: 'จัดระเบียบ PDF' },
  { id: 'convert', label: 'แปลง PDF' },
  { id: 'edit', label: 'แก้ไข PDF' },
];

export function Dashboard({
  selectedCategory,
  onSelectCategory,
  onSelectTool,
}: DashboardProps) {
  const visibleTools = useMemo(() => {
    if (selectedCategory === 'all') return TOOLS;
    return TOOLS.filter((t) => t.category === selectedCategory);
  }, [selectedCategory]);

  return (
    <div className="relative overflow-hidden">
      {/* Subtle minimal pale pink/gray curved graphic backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[460px] overflow-hidden"
      >
        <svg
          viewBox="0 0 1440 460"
          fill="none"
          preserveAspectRatio="none"
          className="w-full h-full"
        >
          <path
            d="M0 0H1440V270C1220 385 960 430 680 390C410 352 190 225 0 285V0Z"
            fill="#FDF3F4"
            fillOpacity="0.85"
          />
          <path
            d="M0 70C260 190 520 265 820 220C1080 180 1280 95 1440 135V0H0V70Z"
            fill="#F8FAFC"
            fillOpacity="0.7"
          />
          <circle cx="1280" cy="95" r="210" fill="#FCE7EA" fillOpacity="0.45" />
          <circle cx="150" cy="140" r="170" fill="#F1F5F9" fillOpacity="0.65" />
        </svg>
      </div>

      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-16 sm:pt-14 sm:pb-20">
        {/* Centered Hero Section */}
        <section className="text-center max-w-3xl mx-auto">
          <h1 className="text-2xl sm:text-4xl font-bold text-slate-800 tracking-tight leading-snug">
            รวมทุกเครื่องมือที่คุณต้องใช้กับ PDF ไว้ในที่เดียว
          </h1>
          <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
            ประมวลผลบนเบราว์เซอร์ของคุณเอง ปลอดภัย 100% ไม่อัปโหลดไฟล์ขึ้นเซิร์ฟเวอร์
          </p>

          {/* Category Filter Pills */}
          <div
            role="tablist"
            aria-label="กรองตามหมวดหมู่เครื่องมือ"
            className="mt-7 flex flex-wrap items-center justify-center gap-2.5"
          >
            {FILTER_PILLS.map((pill) => {
              const isActive = selectedCategory === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelectCategory(pill.id)}
                  className={`px-5 py-2 text-sm font-medium rounded-full border transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#1F2937] text-white border-[#1F2937] shadow-xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Responsive Tool Cards Grid */}
        <section className="mt-10 sm:mt-12">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4 sm:gap-5">
            {visibleTools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectTool(tool.id)}
                className="group text-left bg-white border border-slate-200/90 hover:border-slate-300 rounded-xl p-5 flex flex-col items-start transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_10px_28px_rgba(15,23,42,0.07)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-800 cursor-pointer"
              >
                <ToolIcon
                  id={tool.id}
                  name={tool.iconName}
                  className="w-10 h-10 shrink-0 mb-4 transition-transform duration-150 group-hover:scale-105"
                />
                <h2 className="text-base font-bold text-slate-800 group-hover:text-slate-950 leading-snug">
                  {tool.name}
                </h2>
                <p className="mt-1.5 text-xs sm:text-[13px] text-slate-500 leading-relaxed line-clamp-3">
                  {tool.description}
                </p>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
