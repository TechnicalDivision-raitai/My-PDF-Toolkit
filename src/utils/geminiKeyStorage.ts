import { GoogleGenAI } from '@google/genai';

export const GEMINI_API_KEY_STORAGE_KEY = 'gemini_api_key';
export const GEMINI_OCR_MODEL = 'gemini-3.5-flash-lite';

export const THAI_OCR_PROMPT =
  'ถอดข้อความภาษาไทยทั้งหมดจากรูปภาพนี้ให้ตรงตามต้นฉบับทุกตัวอักษร รักษาการเว้นบรรทัดและโครงสร้างเอกสาร ไม่ต้องสรุป ไม่ต้องอธิบายเพิ่ม';

export function getStoredGeminiApiKey(): string {
  try {
    return (localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveGeminiApiKey(apiKey: string): void {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
    return;
  }
  localStorage.setItem(GEMINI_API_KEY_STORAGE_KEY, trimmed);
}

export function removeGeminiApiKey(): void {
  try {
    localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function hasStoredGeminiApiKey(): boolean {
  return getStoredGeminiApiKey().length > 0;
}

export class GeminiOcrError extends Error {
  isKeyError: boolean;
  constructor(message: string, isKeyError = false) {
    super(message);
    this.name = 'GeminiOcrError';
    this.isKeyError = isKeyError;
  }
}

export function formatGeminiApiError(err: unknown): GeminiOcrError {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('401') ||
    (lower.includes('400') && lower.includes('key'))
  ) {
    return new GeminiOcrError(
      'API Key ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบและอัปเดต Gemini API Key ของคุณใหม่',
      true,
    );
  }

  if (lower.includes('permission_denied') || lower.includes('403')) {
    return new GeminiOcrError(
      'API Key ไม่มีสิทธิ์ใช้งานหรือถูกจำกัดสิทธิ์ กรุณาตรวจสอบคีย์ใน Google AI Studio',
      true,
    );
  }

  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('429')
  ) {
    return new GeminiOcrError(
      'โควตาการใช้งาน Gemini API เต็มชั่วคราว (Rate Limit / Quota Exceeded) กรุณารอสักครู่หรือเปลี่ยน API Key',
      true,
    );
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network')
  ) {
    return new GeminiOcrError(
      'ไม่สามารถเชื่อมต่อ Gemini API ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง',
      false,
    );
  }

  return new GeminiOcrError(
    raw ? `เกิดข้อผิดพลาดจาก Gemini API: ${raw}` : 'เกิดข้อผิดพลาดในการเชื่อมต่อ Gemini API',
    false,
  );
}

function extractInteractionText(interaction: {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.length > 0) {
    return interaction.output_text;
  }
  if (Array.isArray(interaction.steps)) {
    const parts: string[] = [];
    for (const step of interaction.steps) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block.type === 'text' && typeof block.text === 'string') {
            parts.push(block.text);
          }
        }
      }
    }
    return parts.join('');
  }
  return '';
}

export async function testGeminiApiKeyConnection(apiKey: string): Promise<void> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new GeminiOcrError('กรุณากรอก Gemini API Key ก่อนทดสอบการเชื่อมต่อ', true);
  }
  try {
    const ai = new GoogleGenAI({ apiKey: trimmed });
    await ai.interactions.create({
      model: GEMINI_OCR_MODEL,
      input: 'Reply with OK.',
      store: false,
    });
  } catch (err) {
    throw formatGeminiApiError(err);
  }
}

export async function extractThaiTextFromPngDataUrl(
  apiKey: string,
  pngDataUrl: string,
): Promise<string> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new GeminiOcrError('ยังไม่ได้ตั้งค่า Gemini API Key กรุณาตั้งค่าคีย์ก่อนใช้งาน', true);
  }

  const base64Data = pngDataUrl.includes(',') ? pngDataUrl.split(',')[1] : pngDataUrl;

  try {
    const ai = new GoogleGenAI({ apiKey: trimmed });
    const interaction = await ai.interactions.create({
      model: GEMINI_OCR_MODEL,
      input: [
        {
          type: 'image',
          mime_type: 'image/png',
          data: base64Data,
        },
        {
          type: 'text',
          text: THAI_OCR_PROMPT,
        },
      ],
      store: false,
    });
    return extractInteractionText(interaction as Parameters<typeof extractInteractionText>[0]).trim();
  } catch (err) {
    throw formatGeminiApiError(err);
  }
}
