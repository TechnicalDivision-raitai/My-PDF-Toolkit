export type CategoryId = 'organize' | 'convert' | 'edit';

export type ToolId =
  | 'merge'
  | 'split'
  | 'remove-pages'
  | 'extract-pages'
  | 'organize'
  | 'split-half'
  | 'n-up'
  | 'scan-to-pdf'
  | 'jpg-to-pdf'
  | 'pdf-to-jpg'
  | 'scan-to-word'
  | 'rotate'
  | 'page-numbers'
  | 'watermark'
  | 'crop'
  | 'edit-pdf'
  | 'pdf-form'
  | 'pdf-reader';

export interface CategoryMeta {
  id: CategoryId;
  title: string;
  subtitle: string;
  accentText: string;
  accentBg: string;
  accentBgSoft: string;
  accentBorder: string;
  accentButton: string;
  accentRing: string;
}

export interface ToolDefinition {
  id: ToolId;
  category: CategoryId;
  name: string;
  englishName: string;
  description: string;
  guide: string[];
  iconName: string;
}

export const CATEGORIES: Record<CategoryId, CategoryMeta> = {
  organize: {
    id: 'organize',
    title: 'จัดระเบียบ PDF',
    subtitle: 'รวม แยก สลับหน้า แบ่งครึ่งหน้า และจัดหน้ากระดาษ',
    accentText: 'text-orange-700',
    accentBg: 'bg-orange-600',
    accentBgSoft: 'bg-orange-50',
    accentBorder: 'border-orange-200',
    accentButton: 'bg-orange-600 hover:bg-orange-700 text-white',
    accentRing: 'focus-visible:ring-orange-500',
  },
  convert: {
    id: 'convert',
    title: 'แปลงไฟล์ PDF',
    subtitle: 'แปลงรูปภาพเป็น PDF และแปลงหน้า PDF เป็นรูปภาพ',
    accentText: 'text-amber-700',
    accentBg: 'bg-amber-500',
    accentBgSoft: 'bg-amber-50',
    accentBorder: 'border-amber-200',
    accentButton: 'bg-amber-600 hover:bg-amber-700 text-white',
    accentRing: 'focus-visible:ring-amber-500',
  },
  edit: {
    id: 'edit',
    title: 'แก้ไข PDF',
    subtitle: 'หมุนหน้า ใส่เลขหน้า ลายน้ำ ตัดขอบ เพิ่มข้อความ และกรอกฟอร์ม',
    accentText: 'text-violet-700',
    accentBg: 'bg-violet-600',
    accentBgSoft: 'bg-violet-50',
    accentBorder: 'border-violet-200',
    accentButton: 'bg-violet-600 hover:bg-violet-700 text-white',
    accentRing: 'focus-visible:ring-violet-500',
  },
};

export const TOOLS: ToolDefinition[] = [
  // 1. Organize PDF
  {
    id: 'pdf-reader',
    category: 'organize',
    name: 'เปิดอ่าน PDF',
    englishName: 'PDF Reader',
    description: 'เปิดอ่านเอกสาร PDF ซูมขยาย หมุนมุมมอง และดูสารบัญทุกหน้าได้อย่างคมชัด',
    guide: [
      'เลือกหรือวางไฟล์ PDF ที่ต้องการเปิดอ่าน',
      'คลิกเลือกหน้าจากแถบสารบัญ ซูมเข้า-ออก หรือสลับโหมดอ่านต่อเนื่อง',
      'สามารถหมุนมุมมองหรือสั่งพิมพ์เอกสารได้ทันที',
    ],
    iconName: 'BookOpen',
  },
  {
    id: 'merge',
    category: 'organize',
    name: 'รวม PDF',
    englishName: 'Merge PDF',
    description: 'รวมไฟล์ PDF หลายไฟล์เข้าด้วยกัน พร้อมลากสลับลำดับไฟล์ได้ก่อนรวม',
    guide: [
      'เลือกหรือวางไฟล์ PDF อย่างน้อย 2 ไฟล์ลงในพื้นที่อัปโหลด',
      'ลากการ์ดไฟล์เพื่อสลับลำดับก่อน-หลังตามต้องการ',
      'กดปุ่ม "รวมไฟล์ PDF" เพื่อสร้างและดาวน์โหลดไฟล์ใหม่',
    ],
    iconName: 'Combine',
  },
  {
    id: 'split',
    category: 'organize',
    name: 'แยก PDF',
    englishName: 'Split PDF',
    description: 'แยกไฟล์ตามช่วงหน้าที่กำหนด (เช่น 1-3, 4-6) หรือแยกออกทุกหน้า',
    guide: [
      'อัปโหลดไฟล์ PDF ที่ต้องการแยก',
      'เลือกวิธีแยก: กำหนดช่วงหน้าเอง หรือแยกทุกหน้าเป็นไฟล์เดี่ยว',
      'กดปุ่ม "แยกไฟล์ PDF" แล้วดาวน์โหลดไฟล์หรือไฟล์ .ZIP',
    ],
    iconName: 'Scissors',
  },
  {
    id: 'remove-pages',
    category: 'organize',
    name: 'ลบหน้าออก',
    englishName: 'Remove Pages',
    description: 'ดูภาพตัวอย่างทุกหน้า แล้วคลิกเลือกหน้าที่ไม่ต้องการลบออก',
    guide: [
      'อัปโหลดไฟล์ PDF เพื่อโหลดภาพตัวอย่างทุกหน้า',
      'คลิกที่หน้ากระดาษที่ต้องการลบ (สามารถเลือกหลายหน้าพร้อมกันได้)',
      'กดปุ่ม "บันทึกไฟล์ PDF ใหม่" โดยหน้าดังกล่าวจะถูกลบออก',
    ],
    iconName: 'Trash2',
  },
  {
    id: 'extract-pages',
    category: 'organize',
    name: 'แยกหน้า',
    englishName: 'Extract Pages',
    description: 'เลือกเฉพาะบางหน้าเพื่อดึงออกมาเป็นไฟล์ PDF ใหม่หรือแยกเป็นไฟล์ย่อย',
    guide: [
      'อัปโหลดไฟล์ PDF เพื่อดูภาพตัวอย่างทุกหน้า',
      'คลิกเลือกเฉพาะหน้าที่ต้องการดึงออกมา',
      'เลือกว่าจะรวมเป็น 1 ไฟล์ หรือแยกเป็นไฟล์ละหน้า (.ZIP) แล้วกดบันทึก',
    ],
    iconName: 'FileOutput',
  },
  {
    id: 'organize',
    category: 'organize',
    name: 'จัดระเบียบ PDF',
    englishName: 'Organize PDF',
    description: 'ลากสลับหน้า หมุน ลบ แยกหน้า แทรก แทนที่หน้า หรือแบ่งไฟล์ PDF ได้ครบในหน้าเดียว',
    guide: [
      'คลิกเลือกหน้า (กด Ctrl/Shift หรือเลือกจากช่วงหน้า) แล้วสั่งหมุนซ้าย-ขวา ลบ หรือลากสลับตำแหน่ง',
      'ใช้แถบเครื่องมือด้านบนเพื่อ แยกหน้า, แทรกไฟล์/หน้าว่าง, แทนที่หน้า หรือแบ่งไฟล์ได้ทันที',
      'กด "บันทึกไฟล์ PDF" เพื่อดาวน์โหลดเอกสารที่จัดระเบียบแล้ว',
    ],
    iconName: 'LayoutGrid',
  },
  {
    id: 'split-half',
    category: 'organize',
    name: 'แบ่งครึ่งหน้า',
    englishName: 'Split Half Page',
    description: 'ตัดแบ่งครึ่งหน้ากระดาษคู่ (เช่น A3 สแกนซ้าย-ขวา) เป็นหน้าเดี่ยวเรียงลำดับ',
    guide: [
      'อัปโหลดไฟล์ PDF ที่มีหน้าคู่ หรือต้องการแบ่งครึ่งกระดาษ',
      'เลือกแนวการแบ่ง (ซ้าย-ขวา หรือ บน-ล่าง) และดูเส้นแบ่งจากตัวอย่าง',
      'กด "แบ่งครึ่งหน้า" เพื่อสร้างไฟล์ PDF หน้าเดี่ยวเรียงลำดับอัตโนมัติ',
    ],
    iconName: 'SplitSquareHorizontal',
  },
  {
    id: 'n-up',
    category: 'organize',
    name: 'รวมหลายหน้าในหน้าเดียว',
    englishName: 'N-up / Combine Pages',
    description: 'ย่อและจัดวางกี่หน้าก็ได้ลงในกระดาษ A4 แผ่นเดียวกัน รองรับทั้งไฟล์เดียวและหลายไฟล์',
    guide: [
      'อัปโหลดไฟล์ PDF (เลือกได้ 1 ไฟล์หรือหลายไฟล์พร้อมกัน)',
      'กำหนดจำนวนหน้าต่อแผ่นได้เอง หรือเลือกจัดวางแบบคอลัมน์ × แถว',
      'ปรับแนวกระดาษ ระยะขอบ และระยะห่าง แล้วกด "สร้างไฟล์ PDF"',
    ],
    iconName: 'Grid2x2',
  },
  {
    id: 'scan-to-pdf',
    category: 'organize',
    name: 'สแกนเป็น PDF',
    englishName: 'Scan to PDF',
    description: 'เปิดกล้องถ่ายเอกสารหรือเลือกรูปภาพ ปรับความคมชัด แล้วรวมเป็น PDF',
    guide: [
      'กด "เปิดกล้องถ่ายภาพ" หรือเลือกไฟล์ภาพเอกสารจากเครื่อง',
      'เลือกโหมดปรับภาพ (ต้นฉบับ / เอกสารคมชัด / ขาวดำ) และจัดลำดับภาพ',
      'กด "สร้างไฟล์ PDF" เพื่อบันทึกเอกสารสแกนทั้งหมดเป็นไฟล์เดียว',
    ],
    iconName: 'Camera',
  },

  // 2. Convert PDF (2 tools)
  {
    id: 'jpg-to-pdf',
    category: 'convert',
    name: 'JPG เป็น PDF',
    englishName: 'JPG to PDF',
    description: 'อัปโหลดรูปภาพ JPG/PNG หลายรูป ตั้งค่าขนาดกระดาษและขอบ แล้วแปลงเป็น PDF',
    guide: [
      'เลือกรูปภาพ (JPG, PNG, WebP) ได้ครั้งละหลายรูป',
      'ลากสลับลำดับภาพ ตั้งค่าขนาดกระดาษ (A4 / พอดีภาพ) และระยะขอบ',
      'กด "แปลงเป็น PDF" เพื่อดาวน์โหลดไฟล์',
    ],
    iconName: 'ImagePlus',
  },
  {
    id: 'pdf-to-jpg',
    category: 'convert',
    name: 'PDF เป็น JPG',
    englishName: 'PDF to JPG',
    description: 'แปลงทุกหน้าของ PDF เป็นรูปภาพ JPG เลือกความละเอียดได้ โหลดเป็น .ZIP',
    guide: [
      'อัปโหลดไฟล์ PDF ที่ต้องการแปลงเป็นรูปภาพ',
      'เลือกความละเอียด (72 / 150 / 300 DPI) และคุณภาพของภาพ JPG',
      'กด "แปลงเป็นรูปภาพ" แล้วดาวน์โหลดทั้งหมดเป็น .ZIP หรือแยกรายภาพ',
    ],
    iconName: 'Images',
  },
  {
    id: 'scan-to-word',
    category: 'convert',
    name: 'PDF สแกนเป็น Word (AI OCR)',
    englishName: 'Scanned PDF to Word (AI OCR)',
    description: 'ถอดข้อความภาษาไทยจากไฟล์ PDF สแกนด้วย Gemini AI แล้วส่งออกเป็นไฟล์ Word (.docx)',
    guide: [
      'อัปโหลดไฟล์ PDF สแกน เพื่อให้ AI อ่านและถอดข้อความภาษาไทยทีละหน้าอัตโนมัติ',
      'ตรวจสอบหรือแก้ไขคำผิดในกล่องข้อความหรือคัดลอกข้อความออกมาใช้งานได้ทันที',
      'กด "ดาวน์โหลดไฟล์ Word (.docx)" เพื่อบันทึกเอกสารเป็นไฟล์ Word ฟอนต์ TH Sarabun New',
    ],
    iconName: 'FileTextSparkles',
  },

  // 3. Edit PDF (6 tools)
  {
    id: 'rotate',
    category: 'edit',
    name: 'หมุน PDF',
    englishName: 'Rotate PDF',
    description: 'หมุนหน้าเอกสาร 90, 180, 270 องศา เลือกหมุนทั้งไฟล์หรือเฉพาะหน้าได้',
    guide: [
      'อัปโหลดไฟล์ PDF เพื่อดูตัวอย่างทุกหน้า',
      'เลือกหมุนทั้งเอกสาร หรือกดปุ่มหมุนบนหน้าที่ต้องการทีละหน้า',
      'กด "บันทึกการหมุนหน้า" เพื่อดาวน์โหลดไฟล์ใหม่',
    ],
    iconName: 'RotateCw',
  },
  {
    id: 'page-numbers',
    category: 'edit',
    name: 'ใส่หมายเลขหน้า',
    englishName: 'Page Numbers',
    description: 'เพิ่มเลขหน้าในตำแหน่งมุมหรือกลางกระดาษ รองรับรูปแบบภาษาไทยและอังกฤษ',
    guide: [
      'อัปโหลดไฟล์ PDF แล้วดูตัวอย่างหน้าแรก',
      'เลือกตำแหน่ง (บน/ล่าง ซ้าย/กลาง/ขวา) รูปแบบตัวเลข และขนาดตัวอักษร',
      'กด "ใส่หมายเลขหน้า" เพื่อสร้างไฟล์ PDF ใหม่',
    ],
    iconName: 'Hash',
  },
  {
    id: 'watermark',
    category: 'edit',
    name: 'ใส่ลายน้ำ',
    englishName: 'Watermark',
    description: 'เพิ่มข้อความลายน้ำภาษาไทย/อังกฤษ ปรับความโปร่งใส มุมเอียง ขนาด และสี',
    guide: [
      'อัปโหลดไฟล์ PDF แล้วพิมพ์ข้อความลายน้ำที่ต้องการ',
      'ปรับความโปร่งใส มุมเอียง สี ขนาด และดูตัวอย่างสดบนหน้ากระดาษ',
      'กด "ใส่ลายน้ำ" เพื่อดาวน์โหลดไฟล์ PDF ที่มีลายน้ำ',
    ],
    iconName: 'Stamp',
  },
  {
    id: 'crop',
    category: 'edit',
    name: 'ครอบตัด PDF',
    englishName: 'Crop PDF',
    description: 'ตัดขอบกระดาษ PDF ด้านบน ล่าง ซ้าย ขวา ตามระยะที่กำหนด',
    guide: [
      'อัปโหลดไฟล์ PDF เพื่อแสดงหน้าตัวอย่างพร้อมกรอบครอบตัด',
      'กำหนดระยะตัดขอบ (มม.) ทั้ง 4 ด้าน และเลือกว่าใช้กับทุกหน้าหรือเฉพาะหน้า',
      'กด "ครอบตัด PDF" เพื่อบันทึกไฟล์ที่ตัดขอบแล้ว',
    ],
    iconName: 'Crop',
  },
  {
    id: 'edit-pdf',
    category: 'edit',
    name: 'แก้ไข PDF',
    englishName: 'Edit PDF',
    description: 'คลิกเพิ่มข้อความ แทรกรูปภาพ หรือวาดลายเซ็นลงบนหน้า PDF ที่ต้องการ',
    guide: [
      'อัปโหลดไฟล์ PDF และเลือกหน้าที่ต้องการแก้ไข',
      'เลือกเครื่องมือ "เพิ่มข้อความ", "แทรกรูปภาพ" หรือ "วาดลายเซ็น" แล้ววางลงบนหน้า',
      'ลากปรับตำแหน่งและขนาดได้อิสระ จากนั้นกด "บันทึกไฟล์ PDF"',
    ],
    iconName: 'PenTool',
  },
  {
    id: 'pdf-form',
    category: 'edit',
    name: 'แบบฟอร์ม PDF',
    englishName: 'PDF Form',
    description: 'อ่านช่องกรอกข้อมูล (AcroForm) ใน PDF ให้กรอกและบันทึกไฟล์ได้ทันที',
    guide: [
      'อัปโหลดไฟล์ PDF ที่มีช่องแบบฟอร์ม (หรือกดสร้างไฟล์ตัวอย่างเพื่อทดลอง)',
      'กรอกข้อความ ติ๊กช่องเลือก หรือเลือกตัวเลือกในฟอร์มให้ครบถ้วน',
      'กด "บันทึกแบบฟอร์ม PDF" เพื่อดาวน์โหลดไฟล์ที่กรอกข้อมูลแล้ว',
    ],
    iconName: 'ClipboardList',
  },
];
