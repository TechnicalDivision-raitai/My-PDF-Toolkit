export const GEMINI_API_KEY_STORAGE_KEY = 'my_pdf_toolkit_gemini_api_key';
export const GEMINI_OCR_MODEL = 'gemini-helium';
const GEMINI_INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';

const THAI_OCR_PROMPT =
  'ถอดข้อความภาษาไทยทั้งหมดจากรูปภาพนี้ให้ตรงตามต้นฉบับทุกตัวอักษร รักษาการเว้นบรรทัดและโครงสร้างเอกสาร ไม่ต้องสรุป ไม่ต้องอธิบายเพิ่ม';

const OCR_BLOCKS_PROMPT =
  'Read every line or distinct text field in this scanned document page (including Thai text, Thai numerals, Arabic numerals, and English). Return a JSON object with a "blocks" array. Each item must have: "text" (exact string read), "box_2d" ([ymin, xmin, ymax, xmax] normalized from 0 to 1000 relative to image height and width), and "bold" (boolean).';

export type GeminiOcrErrorCode =
  | 'MISSING_KEY'
  | 'INVALID_KEY'
  | 'QUOTA'
  | 'NETWORK'
  | 'API_ERROR';

export class GeminiOcrError extends Error {
  isKeyError: boolean;
  code: GeminiOcrErrorCode;

  constructor(
    message: string,
    isKeyError = false,
    code: GeminiOcrErrorCode = isKeyError ? 'INVALID_KEY' : 'API_ERROR',
  ) {
    super(message);
    this.name = 'GeminiOcrError';
    this.isKeyError = isKeyError;
    this.code = code;
  }
}

export function getSavedGeminiApiKey(): string {
  try {
    return (window.localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveGeminiApiKey(apiKey: string): void {
  const cleaned = apiKey.trim();
  try {
    if (cleaned) {
      window.localStorage.setItem(GEMINI_API_KEY_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors (e.g., private browsing quota)
  }
}

export function clearGeminiApiKey(): void {
  try {
    window.localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function hasGeminiApiKey(): boolean {
  return getSavedGeminiApiKey().length > 0;
}

export function maskGeminiApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••${trimmed.slice(-4)}`;
}

interface InteractionResponseShape {
  output_text?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
  error?: {
    message?: string;
    code?: number | string;
    status?: string;
  };
}

function extractInteractionText(interaction: InteractionResponseShape): string {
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

function formatGeminiHttpError(status: number, rawMessage: string): GeminiOcrError {
  const lower = rawMessage.toLowerCase();

  if (
    status === 401 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    (status === 400 && lower.includes('key'))
  ) {
    return new GeminiOcrError(
      'Gemini API Key ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบและบันทึกคีย์ใหม่อีกครั้ง',
      true,
      'INVALID_KEY',
    );
  }

  if (status === 403 || lower.includes('permission_denied')) {
    return new GeminiOcrError(
      'Gemini API Key ไม่มีสิทธิ์ใช้งานหรือถูกจำกัดสิทธิ์ กรุณาตรวจสอบการตั้งค่าคีย์ใน Google AI Studio',
      true,
      'INVALID_KEY',
    );
  }

  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return new GeminiOcrError(
      'โควตาการใช้งาน Gemini API Key ของคุณเต็มชั่วคราว กรุณารอสักครู่หรือตรวจสอบโควตาใน Google AI Studio',
      false,
      'QUOTA',
    );
  }

  if (status === 404 || lower.includes('not_found')) {
    return new GeminiOcrError(
      `ไม่พบโมเดลหรือจุดเชื่อมต่อ Gemini API (${GEMINI_OCR_MODEL}): ${rawMessage || '404'}`,
      false,
      'API_ERROR',
    );
  }

  return new GeminiOcrError(
    rawMessage
      ? `เกิดข้อผิดพลาดจาก Gemini API (${status}): ${rawMessage}`
      : `เกิดข้อผิดพลาดในการเชื่อมต่อ Gemini API (${status})`,
    false,
    'API_ERROR',
  );
}

async function callGeminiInteractions(
  body: Record<string, unknown>,
  apiKeyOverride?: string,
): Promise<InteractionResponseShape> {
  const apiKey = (apiKeyOverride ?? getSavedGeminiApiKey()).trim();
  if (!apiKey) {
    throw new GeminiOcrError(
      'กรุณากรอก Gemini API Key ของคุณก่อนใช้งาน AI OCR',
      true,
      'MISSING_KEY',
    );
  }

  let response: Response;
  try {
    response = await fetch(GEMINI_INTERACTIONS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new GeminiOcrError(
      'ไม่สามารถเชื่อมต่อ Google Gemini API ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง',
      false,
      'NETWORK',
    );
  }

  let data: InteractionResponseShape = {};
  let rawFallback = '';
  try {
    rawFallback = await response.text();
    const parsed: unknown = rawFallback ? JSON.parse(rawFallback) : {};
    if (Array.isArray(parsed)) {
      data = (parsed[0] as InteractionResponseShape | undefined) ?? {};
    } else if (parsed && typeof parsed === 'object') {
      data = parsed as InteractionResponseShape;
    }
  } catch {
    data = {};
  }

  if (!response.ok) {
    const errMsg = data?.error?.message || rawFallback.slice(0, 300) || '';
    throw formatGeminiHttpError(response.status, errMsg);
  }

  return data;
}

export async function extractThaiTextFromPngDataUrl(
  pngDataUrl: string,
  apiKeyOverride?: string,
): Promise<string> {
  const base64Data = pngDataUrl.includes(',') ? pngDataUrl.split(',')[1] : pngDataUrl;
  const mimeType = pngDataUrl.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png';

  const interaction = await callGeminiInteractions(
    {
      model: GEMINI_OCR_MODEL,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: base64Data,
        },
        {
          type: 'text',
          text: THAI_OCR_PROMPT,
        },
      ],
      store: false,
    },
    apiKeyOverride,
  );

  return extractInteractionText(interaction).trim();
}

export async function detectOcrBlocksRawText(
  mimeType: string,
  base64Data: string,
  apiKeyOverride?: string,
): Promise<string> {
  const interaction = await callGeminiInteractions(
    {
      model: GEMINI_OCR_MODEL,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: base64Data,
        },
        {
          type: 'text',
          text: OCR_BLOCKS_PROMPT,
        },
      ],
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            blocks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  box_2d: {
                    type: 'array',
                    items: { type: 'number' },
                  },
                  bold: { type: 'boolean' },
                },
                required: ['text', 'box_2d'],
              },
            },
          },
          required: ['blocks'],
        },
      },
      store: false,
    },
    apiKeyOverride,
  );

  return extractInteractionText(interaction);
}
