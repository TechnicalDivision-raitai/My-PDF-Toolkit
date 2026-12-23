export class GeminiOcrError extends Error {
  isServerConfigError: boolean;
  constructor(message: string, isServerConfigError = false) {
    super(message);
    this.name = 'GeminiOcrError';
    this.isServerConfigError = isServerConfigError;
  }
}

export async function extractThaiTextFromPngDataUrl(pngDataUrl: string): Promise<string> {
  const base64Data = pngDataUrl.includes(',') ? pngDataUrl.split(',')[1] : pngDataUrl;
  const mimeType = pngDataUrl.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png';

  let response: Response;
  try {
    response = await fetch('/api/gemini/ocr-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mimeType, base64Data }),
    });
  } catch {
    throw new GeminiOcrError(
      'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ AI OCR ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง',
      false,
    );
  }

  let data: { text?: string; error?: string } = {};
  try {
    data = (await response.json()) as { text?: string; error?: string };
  } catch {
    // ignore malformed json body
  }

  if (!response.ok) {
    const isConfigErr = response.status === 401 || response.status === 403 || response.status === 503;
    throw new GeminiOcrError(
      data.error || `เกิดข้อผิดพลาดในการถอดข้อความจากเซิร์ฟเวอร์ (${response.status})`,
      isConfigErr,
    );
  }

  return typeof data.text === 'string' ? data.text.trim() : '';
}
