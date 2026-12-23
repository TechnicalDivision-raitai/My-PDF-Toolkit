import { useState } from 'react';
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  rgb,
} from 'pdf-lib';
import { ClipboardList, FilePlus, Save } from 'lucide-react';
import { ToolDefinition } from '../../../types/tools';
import {
  closePdfJsDocument,
  loadPdfJsDocument,
  loadPdfLibDocument,
  readFileAsBytes,
  renderPdfJsPageToDataUrl,
  stripExtension,
} from '../../../utils/pdfCore';
import { FileDropzone } from '../../FileDropzone';
import { ProcessedResult, ToolWorkspaceLayout } from '../../ToolWorkspaceLayout';
import { useInitialFile } from '../../../hooks/useInitialFile';

interface FormFieldItem {
  name: string;
  type: 'text' | 'checkbox' | 'dropdown' | 'radio' | 'optionlist';
  options?: string[];
  value: string | boolean;
}

interface Props {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function PdfFormTool({ tool, onBack, initialFile }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [fields, setFields] = useState<FormFieldItem[]>([]);
  const [flatten, setFlatten] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedResult | null>(null);

  const inspectPdfBytes = async (data: Uint8Array, fileObj: File) => {
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(20);
    setProgressLabel('กำลังตรวจสอบช่องแบบฟอร์มในไฟล์ PDF...');

    try {
      const pdfDoc = await loadPdfLibDocument(data);
      const form = pdfDoc.getForm();
      const rawFields = form.getFields();

      const extracted: FormFieldItem[] = [];
      for (const f of rawFields) {
        const name = f.getName();
        if (f instanceof PDFTextField) {
          extracted.push({ name, type: 'text', value: f.getText() ?? '' });
        } else if (f instanceof PDFCheckBox) {
          extracted.push({ name, type: 'checkbox', value: f.isChecked() });
        } else if (f instanceof PDFDropdown) {
          const selected = f.getSelected();
          extracted.push({
            name,
            type: 'dropdown',
            options: f.getOptions(),
            value: selected[0] ?? '',
          });
        } else if (f instanceof PDFOptionList) {
          const selected = f.getSelected();
          extracted.push({
            name,
            type: 'optionlist',
            options: f.getOptions(),
            value: selected[0] ?? '',
          });
        } else if (f instanceof PDFRadioGroup) {
          extracted.push({
            name,
            type: 'radio',
            options: f.getOptions(),
            value: f.getSelected() ?? '',
          });
        }
      }

      const pdfJsDoc = await loadPdfJsDocument(data);
      const { dataUrl } = await renderPdfJsPageToDataUrl(pdfJsDoc, 1, 0.85);
      await closePdfJsDocument(pdfJsDoc);

      setFile(fileObj);
      setBytes(data);
      setPreviewSrc(dataUrl);
      setFields(extracted);
      setProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านแบบฟอร์ม PDF ได้');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFile = async (files: File[]) => {
    const f = files[0];
    if (!f || (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf')) {
      setError('กรุณาเลือกไฟล์นามสกุล .pdf เท่านั้น');
      return;
    }
    const data = await readFileAsBytes(f);
    await inspectPdfBytes(data, f);
  };

  useInitialFile(initialFile, handleFile);

  const createSampleFormPdf = async () => {
    setError(null);
    setIsProcessing(true);
    setProgress(30);
    setProgressLabel('กำลังสร้างแบบฟอร์ม PDF ตัวอย่าง...');

    try {
      const pdfDoc = await PDFDocument.create();
      const page = pdfDoc.addPage([595, 842]);
      const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const bodyFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

      page.drawText('Application Form (Sample Interactive PDF)', {
        x: 50,
        y: 770,
        size: 18,
        font,
        color: rgb(0.1, 0.1, 0.18),
      });

      const form = pdfDoc.getForm();

      page.drawText('Full Name:', { x: 50, y: 710, size: 12, font: bodyFont });
      const nameField = form.createTextField('full_name');
      nameField.setText('Somchai Jaidee');
      nameField.addToPage(page, { x: 160, y: 700, width: 320, height: 24 });

      page.drawText('Email Address:', { x: 50, y: 660, size: 12, font: bodyFont });
      const emailField = form.createTextField('email');
      emailField.addToPage(page, { x: 160, y: 650, width: 320, height: 24 });

      page.drawText('Department:', { x: 50, y: 610, size: 12, font: bodyFont });
      const deptField = form.createDropdown('department');
      deptField.addOptions(['Engineering', 'Design', 'Operations', 'Finance']);
      deptField.select('Engineering');
      deptField.addToPage(page, { x: 160, y: 600, width: 220, height: 24 });

      page.drawText('Accept Terms & Conditions:', { x: 85, y: 558, size: 12, font: bodyFont });
      const agreeCheck = form.createCheckBox('accept_terms');
      agreeCheck.check();
      agreeCheck.addToPage(page, { x: 50, y: 552, width: 20, height: 20 });

      const sampleBytes = await pdfDoc.save();
      const sampleFile = new File([sampleBytes.slice().buffer], 'sample-interactive-form.pdf', {
        type: 'application/pdf',
      });
      await inspectPdfBytes(sampleBytes, sampleFile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างไฟล์ตัวอย่างได้');
      setIsProcessing(false);
    }
  };

  const updateFieldValue = (name: string, value: string | boolean) => {
    setFields((prev) => prev.map((f) => (f.name === name ? { ...f, value } : f)));
    setResult(null);
  };

  const handleSave = async () => {
    if (!bytes || !file) return;
    setError(null);
    setResult(null);
    setIsProcessing(true);
    setProgress(25);
    setProgressLabel('กำลังบันทึกข้อมูลลงในแบบฟอร์ม PDF...');

    try {
      const pdfDoc = await loadPdfLibDocument(bytes);
      const form = pdfDoc.getForm();

      for (const item of fields) {
        try {
          if (item.type === 'text') {
            const tf = form.getTextField(item.name);
            tf.setText(String(item.value));
          } else if (item.type === 'checkbox') {
            const cb = form.getCheckBox(item.name);
            if (item.value) cb.check();
            else cb.uncheck();
          } else if (item.type === 'dropdown') {
            const dd = form.getDropdown(item.name);
            if (item.value) dd.select(String(item.value));
          } else if (item.type === 'optionlist') {
            const ol = form.getOptionList(item.name);
            if (item.value) ol.select(String(item.value));
          } else if (item.type === 'radio') {
            const rg = form.getRadioGroup(item.name);
            if (item.value) rg.select(String(item.value));
          }
        } catch {
          // Continue updating remaining fields if an individual field fails
        }
      }

      if (flatten) {
        form.flatten();
      }

      const outBytes = await pdfDoc.save();
      setProgress(100);
      setResult({
        data: outBytes,
        filename: `${stripExtension(file.name)}_filled.pdf`,
        mimeType: 'application/pdf',
        summary: `บันทึกข้อมูล ${fields.length} ช่อง${flatten ? ' (ล็อกแบบฟอร์มแล้ว)' : ''}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('WinAnsi')) {
        setError(
          'ฟอนต์ดั้งเดิมในไฟล์ PDF นี้ไม่รองรับอักษรภาษาไทยในช่อง AcroForm กรุณากรอกเป็นภาษาอังกฤษ/ตัวเลข หรือใช้เครื่องมือ "แก้ไข PDF" เพื่อพิมพ์ข้อความภาษาไทยลงบนหน้าเอกสารแทน',
        );
      } else {
        setError(msg || 'ไม่สามารถบันทึกแบบฟอร์ม PDF ได้');
      }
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
              setFields([]);
              setPreviewSrc(null);
              setResult(null);
              setError(null);
            }
          : undefined
      }
    >
      {!file ? (
        <div className="space-y-4">
          <FileDropzone
            accept=".pdf,application/pdf"
            category={tool.category}
            title="วางไฟล์ PDF ที่มีช่องแบบฟอร์ม (Interactive PDF Form)"
            onFilesSelected={handleFile}
          />
          <div className="flex justify-center">
            <button
              type="button"
              onClick={createSampleFormPdf}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 rounded-lg cursor-pointer"
            >
              <FilePlus className="w-4 h-4" />
              <span>ยังไม่มีไฟล์ฟอร์ม? คลิกเพื่อสร้างไฟล์แบบฟอร์มตัวอย่างมาทดสอบ</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Preview */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">
              ตัวอย่างหน้าแรก ({file.name})
            </h2>
            <div className="bg-slate-100 rounded-xl p-4 flex justify-center border border-slate-200">
              {previewSrc && (
                <img
                  src={previewSrc}
                  alt="ตัวอย่างหน้าแบบฟอร์ม"
                  className="max-h-[450px] w-auto object-contain bg-white shadow-sm"
                />
              )}
            </div>
          </div>

          {/* Form Fields */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-violet-600" />
                <h2 className="text-base font-semibold text-slate-900">
                  ช่องกรอกข้อมูลที่ตรวจพบ ({fields.length} ช่อง)
                </h2>
              </div>
            </div>

            {fields.length === 0 ? (
              <div className="py-10 px-4 text-center bg-slate-50 rounded-xl border border-dashed border-slate-300 space-y-3">
                <p className="text-sm font-semibold text-slate-800">
                  ไม่พบช่องแบบฟอร์ม (AcroForm Fields) ในไฟล์ PDF นี้
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  ไฟล์ PDF ทั่วไปที่สแกนหรือสร้างเป็นเอกสารปกติจะไม่มีช่องกรอกข้อมูลอัตโนมัติ หากต้องการพิมพ์ข้อความลงบนเอกสารแนะนำให้ใช้เครื่องมือ "แก้ไข PDF"
                </p>
                <button
                  type="button"
                  onClick={createSampleFormPdf}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 rounded-lg cursor-pointer"
                >
                  <FilePlus className="w-4 h-4" />
                  <span>ทดลองโหลดแบบฟอร์ม PDF ตัวอย่าง</span>
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
                  {fields.map((field) => (
                    <div
                      key={field.name}
                      className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <label className="text-sm font-semibold text-slate-800">
                          {field.name}
                        </label>
                        <span className="text-xs font-mono text-slate-400">
                          {field.type}
                        </span>
                      </div>

                      {field.type === 'text' && (
                        <input
                          type="text"
                          value={String(field.value)}
                          onChange={(e) => updateFieldValue(field.name, e.target.value)}
                          placeholder="กรอกข้อความ..."
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-500"
                        />
                      )}

                      {field.type === 'checkbox' && (
                        <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(field.value)}
                            onChange={(e) => updateFieldValue(field.name, e.target.checked)}
                            className="rounded border-slate-300 text-violet-600 focus:ring-violet-500"
                          />
                          <span>เลือก / ติ๊กถูก (Checked)</span>
                        </label>
                      )}

                      {(field.type === 'dropdown' || field.type === 'optionlist') && (
                        <select
                          value={String(field.value)}
                          onChange={(e) => updateFieldValue(field.name, e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-500"
                        >
                          <option value="">-- เลือกตัวเลือก --</option>
                          {field.options?.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      )}

                      {field.type === 'radio' && (
                        <div className="flex flex-wrap gap-3">
                          {field.options?.map((opt) => (
                            <label
                              key={opt}
                              className="inline-flex items-center gap-1.5 text-sm text-slate-700 cursor-pointer"
                            >
                              <input
                                type="radio"
                                name={`radio-${field.name}`}
                                checked={field.value === opt}
                                onChange={() => updateFieldValue(field.name, opt)}
                                className="text-violet-600 focus:ring-violet-500"
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={flatten}
                    onChange={(e) => setFlatten(e.target.checked)}
                    className="rounded border-slate-300 text-violet-600 focus:ring-violet-500"
                  />
                  <span>ล็อกแบบฟอร์มหลังบันทึก (Flatten) เพื่อป้องกันการแก้ไขภายหลัง</span>
                </label>

                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleSave}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 rounded-lg shadow-xs cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>บันทึกแบบฟอร์ม PDF</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </ToolWorkspaceLayout>
  );
}
