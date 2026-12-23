import { ToolId } from '../types/tools';

interface ToolIconProps {
  id?: ToolId;
  name: string;
  className?: string;
}

export function ToolIcon({ id, name, className = 'w-10 h-10' }: ToolIconProps) {
  const key = id ?? name;

  switch (key) {
    case 'pdf-reader':
    case 'BookOpen':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="5" width="22" height="28" rx="4.5" fill="#FAD2C8" />
          <rect x="10" y="7" width="22" height="28" rx="4.5" fill="#F05A3C" />
          <path
            d="M15 14H27M15 19H27M15 24H22"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="28" cy="27" r="6" fill="#FFFFFF" stroke="#E0482A" strokeWidth="2" />
          <path d="M32.5 31.5L36 35" stroke="#E0482A" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    // 1. Organize PDF — Coral / Orange-Red
    case 'merge':
    case 'Combine':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="4" width="19" height="19" rx="4" fill="#F05A3C" />
          <path
            d="M10 10L16 16M16 16H11.5M16 16V11.5"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="17" y="17" width="19" height="19" rx="4" fill="#E0482A" />
          <path
            d="M30 30L24 24M24 24H28.5M24 24V28.5"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'split':
    case 'Scissors':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="4" width="19" height="19" rx="4" fill="#F05A3C" />
          <path
            d="M16 16L10 10M10 10H14.5M10 10V14.5"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="17" y="17" width="19" height="19" rx="4" fill="#E0482A" />
          <path
            d="M24 24L30 30M30 30H25.5M30 30V25.5"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'remove-pages':
    case 'Trash2':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="7" y="7" width="28" height="28" rx="6" fill="#FAD2C8" />
          <rect x="5" y="5" width="28" height="28" rx="6" fill="#F05A3C" />
          <path
            d="M13.5 13.5L24.5 24.5M24.5 13.5L13.5 24.5"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'extract-pages':
    case 'FileOutput':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="8" width="24" height="27" rx="5" fill="#FAD2C8" />
          <rect x="8" y="5" width="26" height="26" rx="5.5" fill="#F05A3C" />
          <path
            d="M14 23C14 17.5 18 14.5 24 14.5H26.5M26.5 14.5L22.5 10.5M26.5 14.5L22.5 18.5"
            stroke="#FFFFFF"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'organize':
    case 'LayoutGrid':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="13.5" height="13.5" rx="3.5" fill="#F05A3C" />
          <rect x="21.5" y="5" width="13.5" height="13.5" rx="3.5" fill="#FAD2C8" />
          <rect x="5" y="21.5" width="13.5" height="13.5" rx="3.5" fill="#FAD2C8" />
          <rect x="21.5" y="21.5" width="13.5" height="13.5" rx="3.5" fill="#E0482A" />
          <path
            d="M9.5 11.75H14M26 28.25H30.5M28.25 26V30.5"
            stroke="#FFFFFF"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'split-half':
    case 'SplitSquareHorizontal':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="8" width="14" height="24" rx="3.5" fill="#F05A3C" />
          <rect x="22" y="8" width="14" height="24" rx="3.5" fill="#FAD2C8" />
          <path
            d="M20 4V36"
            stroke="#E0482A"
            strokeWidth="2.4"
            strokeDasharray="3.5 3.5"
            strokeLinecap="round"
          />
          <path d="M8.5 15H13.5M8.5 20H13.5M8.5 25H12" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'n-up':
    case 'Grid2x2':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="30" height="30" rx="6" fill="#F05A3C" />
          <rect x="9.5" y="9.5" width="9" height="9" rx="2" fill="#FFFFFF" />
          <rect x="21.5" y="9.5" width="9" height="9" rx="2" fill="#FAD2C8" />
          <rect x="9.5" y="21.5" width="9" height="9" rx="2" fill="#FAD2C8" />
          <rect x="21.5" y="21.5" width="9" height="9" rx="2" fill="#FFFFFF" />
        </svg>
      );

    case 'scan-to-pdf':
    case 'Camera':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="30" height="30" rx="6" fill="#F05A3C" />
          <path
            d="M11 15V12C11 11.45 11.45 11 12 11H15M25 11H28C28.55 11 29 11.45 29 12V15M29 25V28C29 28.55 28.55 29 28 29H25M15 29H12C11.45 29 11 28.55 11 28V25"
            stroke="#FFFFFF"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <rect x="14" y="15" width="12" height="10" rx="1.5" fill="#FAD2C8" />
          <path d="M10 20H30" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    // 2. Convert PDF — Warm Amber / Golden Yellow
    case 'jpg-to-pdf':
    case 'ImagePlus':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="16" y="16" width="19" height="19" rx="4" fill="#F8E7A2" />
          <path
            d="M23.5 23.5L28.5 28.5M28.5 28.5H24.5M28.5 28.5V24.5"
            stroke="#C7980C"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="5" y="5" width="20" height="20" rx="4" fill="#E3B317" />
          <text
            x="15"
            y="17.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="7.5"
            fontWeight="700"
            fontFamily="sans-serif"
          >
            JPG
          </text>
        </svg>
      );

    case 'pdf-to-jpg':
    case 'Images':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="19" height="19" rx="4" fill="#F8E7A2" />
          <path
            d="M11 11L16 16M16 16H12M16 16V12"
            stroke="#C7980C"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="15" y="15" width="20" height="20" rx="4" fill="#E3B317" />
          <circle cx="29" cy="21" r="2.2" fill="#FFFFFF" />
          <path
            d="M18 31L23 24.5L26.5 28.5L29 25.5L32 31H18Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'scan-to-word':
    case 'FileTextSparkles':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="20" height="22" rx="4" fill="#E3B317" />
          <path
            d="M10 12H20M10 16H20M10 20H16"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <rect x="15" y="15" width="20" height="20" rx="4.5" fill="#F8E7A2" stroke="#E3B317" strokeWidth="1.5" />
          <text
            x="25"
            y="27.5"
            textAnchor="middle"
            fill="#9A7206"
            fontSize="7.5"
            fontWeight="700"
            fontFamily="sans-serif"
          >
            DOC
          </text>
        </svg>
      );

    // 3. Edit PDF — Plum / Royal Violet
    case 'rotate':
    case 'RotateCw':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="7" y="7" width="28" height="28" rx="6" fill="#EAD4E5" />
          <rect x="5" y="5" width="28" height="28" rx="6" fill="#A54A91" />
          <path
            d="M25.5 17A7 7 0 1 0 24.5 23.5M25.5 12.5V17.5H20.5"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'page-numbers':
    case 'Hash':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="30" height="30" rx="6" fill="#A54A91" />
          <path d="M20 8V32M8 20H32" stroke="#EAD4E5" strokeWidth="1.5" strokeOpacity="0.65" />
          <text x="14" y="17" textAnchor="middle" fill="#FFFFFF" fontSize="8.5" fontWeight="700">1</text>
          <text x="26" y="17" textAnchor="middle" fill="#FFFFFF" fontSize="8.5" fontWeight="700">2</text>
          <text x="14" y="29" textAnchor="middle" fill="#FFFFFF" fontSize="8.5" fontWeight="700">3</text>
          <text x="26" y="29" textAnchor="middle" fill="#FFFFFF" fontSize="8.5" fontWeight="700">4</text>
        </svg>
      );

    case 'watermark':
    case 'Stamp':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="7" y="7" width="28" height="28" rx="6" fill="#EAD4E5" />
          <rect x="5" y="5" width="28" height="28" rx="6" fill="#A54A91" />
          <path
            d="M17.5 12.5C17.5 10.8 18.8 9.5 20.5 9.5C22.2 9.5 23.5 10.8 23.5 12.5C23.5 14 22 15.5 22 17.5V20H27C28.1 20 29 20.9 29 22V24.5H12V22C12 20.9 12.9 20 14 20H19V17.5C19 15.5 17.5 14 17.5 12.5Z"
            fill="#FFFFFF"
          />
          <rect x="11" y="26.5" width="19" height="2.4" rx="1.2" fill="#EAD4E5" />
        </svg>
      );

    case 'crop':
    case 'Crop':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="30" height="30" rx="6" fill="#A54A91" />
          <path
            d="M14 10V25C14 25.55 14.45 26 15 26H30M10 14H25C25.55 14 26 14.45 26 15V30"
            stroke="#FFFFFF"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'edit-pdf':
    case 'PenTool':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="30" height="30" rx="6" fill="#A54A91" />
          <rect
            x="11"
            y="12"
            width="16"
            height="16"
            rx="1.5"
            stroke="#FFFFFF"
            strokeWidth="1.6"
            strokeDasharray="2.5 2"
          />
          <path d="M16.5 16H21.5M19 16V24M16.5 24H21.5" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M23.5 21.5L29.5 15.5L31.5 17.5L25.5 23.5L22.5 24.5L23.5 21.5Z"
            fill="#FFFFFF"
            stroke="#A54A91"
            strokeWidth="0.8"
          />
        </svg>
      );

    case 'pdf-form':
    case 'ClipboardList':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="30" height="30" rx="6" fill="#A54A91" />
          <rect x="9.5" y="13.5" width="21" height="13" rx="2.5" fill="#FFFFFF" />
          <path d="M14 17.5V22.5M12.5 17.5H15.5M12.5 22.5H15.5" stroke="#A54A91" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M18.5 20H26.5" stroke="#EAD4E5" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="5" y="5" width="30" height="30" rx="6" fill="#F05A3C" />
        </svg>
      );
  }
}
