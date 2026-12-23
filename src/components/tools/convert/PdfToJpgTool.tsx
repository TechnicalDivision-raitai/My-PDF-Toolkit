import { useState } from 'react';
import JSZip from 'jszip';
import { Download, FileText, Images } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  dataUrlToUint8Array,
  formatFileSize,
  loadPdfJsDocument,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  stripExtension,
  triggerDownload,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { useInitialFile } from '../../../hooks/useInitialFile';

interface RenderedImage {
  pageNumber: number;
  dataUrl: string;
  filename: string;
}

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function PdfToJpgTool({ tool, onBack, initialFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [dpi, setDpi] = useState<72 | 150 | 300>(150);
  const [quality, setQuality] = useState(90);
  const [renderedImages, setRenderedImages] = useState<RenderedImage[]>([]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);

  const handleFile = async (files: File[]) => {
    const f = files[0];
    if (!f || (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf')) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      return;
    }

    setError(null);
    setResult(null);
    setRenderedImages([]);
    setIsProcessing(true);
    setProgress(25);
    setProgressLabel('กำลังอ่านข้อมูลไฟล์ PDF...');

    try {
      const data = await readFileAsBytes(f);
      const pdfJsDoc = await loadPdfJsDocument(data);
      const total = pdfJsDoc.numPages;
      await closePdfJsDocument(pdfJsDoc);

      setFile(f);
      setBytes(data);
      setNumPages(total);
      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  useInitialFile(initialFile, handleFile);

  const handleConvert = async () => {
    if (!bytes || !file) return;
    setError(null);
    setResult(null);
    setRenderedImages([]);
    setIsProcessing(true);
    setProgress(5);
    setProgressLabel(`กำลังแปลงหน้าเอกสารที่ความละเอียด ${dpi} DPI...`);

    try {
      const pdfJsDoc = await loadPdfJsDocument(bytes);
      const scale = dpi / 72;
      const baseName = stripExtension(file.name);
      const zip = new JSZip();
      const outputs: RenderedImage[] = [];

      for (let p = 1; p <= pdfJsDoc.numPages; p++) {
        setProgressLabel(`กำลังแปลงหน้า ${p} จาก ${pdfJsDoc.numPages}...`);
        const { dataUrl } = await renderPdfJsPageToDataUrl(
          pdfJsDoc,
          p,
          scale,
          'image/jpeg',
          quality / 100,
        );
        const imgFilename = `${baseName}_page_${String(p).padStart(3, '0')}.jpg`;
        const imgBytes = await dataUrlToUint8Array(dataUrl);
        zip.file(imgFilename, imgBytes);
        outputs.push({ pageNumber: p, dataUrl, filename: imgFilename });
        setProgress(5 + (p / pdfJsDoc.numPages) * 85);
      }

      await closePdfJsDocument(pdfJsDoc);
      setProgressLabel('กำลังบีบอัดรูปภาพทั้งหมดเป็น .ZIP...');
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      setProgress(100);

      setRenderedImages(outputs);
      setResult({
        data: zipBlob,
        filename: `${baseName}_jpg_${dpi}dpi.zip`,
        mimeType: 'application/zip',
        summary: `แปลงเป็นภาพ JPG ${outputs.length} รูป (${dpi} DPI)`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถแปลง PDF เป็นรูปภาพได้');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <ToolWorkspaceLayout
      tool={tool}
      onBack={onBack}
      isProcessing={isProcessing}
      progress={progress}
      progressLabel={progressLabel}
      error={error}
      onDismissError={() => setError(null)}
      result={result}
      onReset={
        file
          ? () => {
              setFile(null);
              setBytes(null);
              setRenderedImages([]);
              setResult(null);
              setError(null);
            }
          : undefined
      }
    >
      {!file ? (
        <FileDropzone
          accept=".pdf,application/pdf"
          category={tool.category}
          title="วางไฟล์ PDF เพื่อแปลงเป็นรูปภาพ JPG"
          onFilesSelected={handleFile}
        />
      ) : (
        <div className="space-y-6">
          {/* Controls */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-4 flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-lg bg-amber-50 text-amber-700 shrink-0">
                <FileText className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 truncate">{file.name}</p>
                <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                  {numPages} หน้า · {formatFileSize(file.size)}
                </p>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  ความละเอียด (DPI)
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg text-xs font-medium">
                  {([72, 150, 300] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDpi(d)}
                      className={`py-1.5 rounded-md font-mono cursor-pointer ${
                        dpi === d ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label className="font-medium text-slate-600">คุณภาพ JPG</label>
                  <span className="font-mono text-slate-800">{quality}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={100}
                  step={5}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="w-full accent-amber-600"
                />
              </div>
            </div>

            <div className="lg:col-span-3 flex justify-end">
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleConvert}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
              >
                <Images className="w-4 h-4" />
                <span>แปลงเป็น JPG ({numPages} หน้า)</span>
              </button>
            </div>
          </div>

          {/* Preview Results */}
          {renderedImages.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {renderedImages.map((img) => (
                <div
                  key={img.pageNumber}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="aspect-[3/4] bg-slate-100 p-2 flex items-center justify-center">
                    <img
                      src={img.dataUrl}
                      alt={img.filename}
                      className="max-w-full max-h-full object-contain bg-white shadow-2xs"
                    />
                  </div>
                  <div className="p-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-xs font-mono text-slate-600">
                      หน้า {img.pageNumber}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const b = await dataUrlToUint8Array(img.dataUrl);
                        await triggerDownload(b, img.filename, 'image/jpeg');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-md cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>โหลด</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
