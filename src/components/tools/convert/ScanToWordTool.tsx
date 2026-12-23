import { useEffect, useRef, useState } from 'react';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileText,
  KeyRound,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import { useGeminiKey } from '../../../contexts/GeminiKeyContext';
import { useInitialFile } from '../../../hooks/useInitialFile';
import {
  extractThaiTextFromPngDataUrl,
  GeminiOcrError,
  getStoredGeminiApiKey,
} from '../../../utils/geminiKeyStorage';
import {
  closePdfJsDocument,
  formatFileSize,
  loadPdfJsDocument,
  PdfJsDoc,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  stripExtension,
  triggerDownload,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function ScanToWordTool({ tool, onBack, initialFile }: Props) {
  const { apiKey, hasKey, openSettings } = useGeminiKey();

  const [file, setFile] = useState<File | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [extractedText, setExtractedText] = useState('');
  const [completedPages, setCompletedPages] = useState(0);
  const [copied, setCopied] = useState(false);
  const [fontSizePt, setFontSizePt] = useState<14 | 16>(16);
  const [isExportingDocx, setIsExportingDocx] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isKeyError, setIsKeyError] = useState(false);

  const pdfJsRef = useRef<PdfJsDoc | null>(null);
  const cancelRunRef = useRef(false);

  useEffect(() => {
    return () => {
      cancelRunRef.current = true;
      void closePdfJsDocument(pdfJsRef.current);
    };
  }, []);

  const runOcrExtraction = async (doc: PdfJsDoc, overrideKey?: string) => {
    const activeKey = ((overrideKey ?? apiKey) || getStoredGeminiApiKey()).trim();
    if (!activeKey) {
      setError('ยังไม่ได้ตั้งค่า Gemini API Key กรุณาตั้งค่าคีย์ก่อนเริ่มถอดข้อความ');
      setIsKeyError(true);
      return;
    }

    cancelRunRef.current = false;
    setError(null);
    setIsKeyError(false);
    setExtractedText('');
    setCompletedPages(0);
    setIsProcessing(true);
    setProgress(5);
    setProgressLabel(`เตรียมประมวลผล PDF จำนวน ${doc.numPages} หน้า...`);

    const pageTexts: string[] = [];

    try {
      for (let p = 1; p <= doc.numPages; p++) {
        if (cancelRunRef.current) return;

        setProgressLabel(`กำลังแปลงหน้า ${p} / ${doc.numPages} เป็นภาพความละเอียดสูง...`);
        const { dataUrl } = await renderPdfJsPageToDataUrl(doc, p, 2.0);
        if (cancelRunRef.current) return;

        setProgress(Math.round(((p - 0.6) / doc.numPages) * 100));
        setProgressLabel(`กำลังถอดข้อความภาษาไทยด้วย AI หน้า ${p} / ${doc.numPages}...`);

        const pageText = await extractThaiTextFromPngDataUrl(activeKey, dataUrl);
        if (cancelRunRef.current) return;

        pageTexts.push(pageText);
        setCompletedPages(p);
        setExtractedText(pageTexts.join('\n\n'));
        setProgress(Math.round((p / doc.numPages) * 100));
      }
    } catch (err) {
      if (err instanceof GeminiOcrError) {
        setError(err.message);
        setIsKeyError(err.isKeyError);
      } else {
        setError(err instanceof Error ? err.message : 'ไม่สามารถถอดข้อความจาก PDF ได้');
        setIsKeyError(false);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFile = async (files: File[]) => {
    const f = files[0];
    if (!f || (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf')) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      setIsKeyError(false);
      return;
    }

    setError(null);
    setIsKeyError(false);
    setExtractedText('');
    setCompletedPages(0);
    setIsProcessing(true);
    setProgress(10);
    setProgressLabel('กำลังเปิดไฟล์ PDF...');

    try {
      await closePdfJsDocument(pdfJsRef.current);
      const bytes = await readFileAsBytes(f);
      const doc = await loadPdfJsDocument(bytes);
      pdfJsRef.current = doc;
      setFile(f);
      setNumPages(doc.numPages);

      const currentKey = (apiKey || getStoredGeminiApiKey()).trim();
      if (currentKey) {
        await runOcrExtraction(doc, currentKey);
      } else {
        setIsProcessing(false);
        setProgress(0);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์ PDF ได้');
      setIsKeyError(false);
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const handleCopyText = async () => {
    if (!extractedText) return;
    try {
      await navigator.clipboard.writeText(extractedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('ไม่สามารถคัดลอกข้อความอัตโนมัติได้ กรุณาเลือกและคัดลอกด้วยตนเอง');
    }
  };

  const handleDownloadWord = async () => {
    if (!extractedText.trim() || !file) return;
    setIsExportingDocx(true);
    setError(null);

    try {
      const sizeHalfPt = fontSizePt * 2;
      const lines = extractedText.split(/\r?\n/);

      const paragraphs = lines.map(
        (line) =>
          new Paragraph({
            spacing: { after: 80, line: 276 },
            children: [
              new TextRun({
                text: line,
                font: {
                  ascii: 'TH Sarabun New',
                  hAnsi: 'TH Sarabun New',
                  cs: 'TH Sarabun New',
                  eastAsia: 'TH Sarabun New',
                },
                size: sizeHalfPt,
              }),
            ],
          }),
      );

      const doc = new Document({
        styles: {
          default: {
            document: {
              run: {
                font: 'TH Sarabun New',
                size: sizeHalfPt,
              },
            },
          },
        },
        sections: [
          {
            properties: {},
            children: paragraphs,
          },
        ],
      });

      const blob = await Packer.toBlob(doc);
      triggerDownload(
        blob,
        `${stripExtension(file.name)}_ocr.docx`,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างไฟล์ Word (.docx) ได้');
    } finally {
      setIsExportingDocx(false);
    }
  };

  const handleReset = () => {
    cancelRunRef.current = true;
    void closePdfJsDocument(pdfJsRef.current);
    pdfJsRef.current = null;
    setFile(null);
    setNumPages(0);
    setExtractedText('');
    setCompletedPages(0);
    setProgress(0);
    setIsProcessing(false);
    setError(null);
    setIsKeyError(false);
  };

  const lineCount = extractedText ? extractedText.split(/\r?\n/).length : 0;

  return (
    <ToolWorkspaceLayout
      tool={tool}
      onBack={onBack}
      isProcessing={isProcessing}
      progress={progress}
      progressLabel={progressLabel}
      error={isKeyError ? null : error}
      onDismissError={() => setError(null)}
      result={null}
      onReset={file ? handleReset : undefined}
    >
      <div className="space-y-4">
        {/* Missing API Key Warning Banner */}
        {!hasKey && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold">ยังไม่ได้ตั้งค่า Gemini API Key</p>
                <p className="text-xs sm:text-sm text-amber-800 mt-0.5">
                  ฟีเจอร์ AI OCR ใช้คีย์ของคุณเอง (BYOK) เก็บในเบราว์เซอร์เท่านั้น กรุณาตั้งค่าคีย์ก่อนถอดข้อความ
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openSettings}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>ตั้งค่า API Key</span>
            </button>
          </div>
        )}

        {/* API Key / Quota Error Banner with quick Settings trigger */}
        {isKeyError && error && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-red-950"
          >
            <div className="flex items-start gap-3">
              <KeyRound className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold">ไม่สามารถใช้งาน Gemini API Key ได้</p>
                <p className="text-xs sm:text-sm text-red-700 mt-0.5">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={openSettings}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>แก้ไข API Key</span>
            </button>
          </div>
        )}

        {!file ? (
          <FileDropzone
            accept=".pdf,application/pdf"
            category={tool.category}
            title="วางไฟล์ PDF สแกน เพื่อถอดข้อความภาษาไทยเป็น Word (.docx)"
            subtitle="แปลง PDF แต่ละหน้าเป็นภาพความละเอียดสูงแล้วถอดข้อความด้วย Gemini AI"
            onFilesSelected={handleFile}
          />
        ) : (
          <div className="space-y-4">
            {/* Loaded File Summary & OCR Trigger Bar */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{file.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                    {numPages} หน้า · {formatFileSize(file.size)}
                    {completedPages > 0 && ` · ถอดข้อความแล้ว ${completedPages}/${numPages} หน้า`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => {
                    if (!hasKey) {
                      openSettings();
                      return;
                    }
                    if (pdfJsRef.current) {
                      void runOcrExtraction(pdfJsRef.current);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  {extractedText ? (
                    <RefreshCw className="w-4 h-4" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>
                    {isProcessing
                      ? 'กำลังอ่านเอกสาร...'
                      : extractedText
                        ? 'ถอดข้อความใหม่อีกครั้ง'
                        : 'เริ่มถอดข้อความ (AI OCR)'}
                  </span>
                </button>
              </div>
            </div>

            {/* Review & Edit Extracted Text + Word Export */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                    ตรวจสอบและแก้ไขข้อความที่ถอดได้
                  </h2>
                  <p className="text-xs text-slate-500">
                    {extractedText
                      ? `${lineCount} บรรทัด · ${extractedText.length.toLocaleString()} ตัวอักษร`
                      : isProcessing
                        ? 'ข้อความจากแต่ละหน้าจะทยอยแสดงที่นี่โดยอัตโนมัติ...'
                        : 'กดปุ่ม "เริ่มถอดข้อความ (AI OCR)" เพื่ออ่านข้อความจากไฟล์ PDF'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                    <span>ฟอนต์ Word:</span>
                    <strong className="text-slate-800">TH Sarabun New</strong>
                    <select
                      value={fontSizePt}
                      onChange={(e) => setFontSizePt(Number(e.target.value) === 14 ? 14 : 16)}
                      className="ml-1 bg-white border border-slate-200 rounded px-1.5 py-0.5 text-xs font-mono text-slate-800 cursor-pointer"
                    >
                      <option value={16}>16 pt</option>
                      <option value={14}>14 pt</option>
                    </select>
                  </label>

                  <button
                    type="button"
                    disabled={!extractedText.trim()}
                    onClick={handleCopyText}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">คัดลอกแล้ว</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>คัดลอกข้อความ</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <textarea
                rows={16}
                value={extractedText}
                onChange={(e) => setExtractedText(e.target.value)}
                placeholder="ผลลัพธ์ข้อความภาษาไทยที่ถอดได้จาก PDF สแกนจะแสดงที่นี่ คุณสามารถแก้ไขคำผิดก่อนส่งออกเป็นไฟล์ Word..."
                className="w-full px-4 py-3 text-sm sm:text-base leading-relaxed text-slate-800 bg-slate-50/50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white resize-y"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-slate-500">
                  ส่งออกเป็นไฟล์ Microsoft Word (.docx) ฟอนต์ TH Sarabun New ขนาด {fontSizePt} pt
                </span>
                <button
                  type="button"
                  disabled={!extractedText.trim() || isProcessing || isExportingDocx}
                  onClick={handleDownloadWord}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-xl shadow-xs transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {isExportingDocx ? 'กำลังสร้างไฟล์ .docx...' : 'ดาวน์โหลดไฟล์ Word (.docx)'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ToolWorkspaceLayout>
  );
}
