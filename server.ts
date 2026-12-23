import 'dotenv/config';
import process from 'node:process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_OCR_MODEL = 'gemini-helium';

const THAI_OCR_PROMPT =
  'ถอดข้อความภาษาไทยทั้งหมดจากรูปภาพนี้ให้ตรงตามต้นฉบับทุกตัวอักษร รักษาการเว้นบรรทัดและโครงสร้างเอกสาร ไม่ต้องสรุป ไม่ต้องอธิบายเพิ่ม';

const OCR_BLOCKS_PROMPT =
  'Read every line or distinct text field in this scanned document page (including Thai text, Thai numerals, Arabic numerals, and English). Return a JSON object with a "blocks" array. Each item must have: "text" (exact string read), "box_2d" ([ymin, xmin, ymax, xmax] normalized from 0 to 1000 relative to image height and width), and "bold" (boolean).';

function getServerGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์ กรุณาตรวจสอบคีย์ในแผง Settings > Secrets ของ Google AI Studio',
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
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

function formatServerGeminiError(err: unknown): { status: number; message: string } {
  if (err && typeof err === 'object' && 'statusCode' in err) {
    const statusCode = Number((err as { statusCode?: number }).statusCode);
    const msg = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการตั้งค่า Gemini API';
    if (statusCode >= 400 && statusCode < 600) {
      return { status: statusCode, message: msg };
    }
  }

  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('401') ||
    (lower.includes('400') && lower.includes('key'))
  ) {
    return {
      status: 401,
      message:
        'GEMINI_API_KEY ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบคีย์ในแผง Settings > Secrets ของ Google AI Studio',
    };
  }

  if (lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message:
        'GEMINI_API_KEY ไม่มีสิทธิ์ใช้งานหรือถูกจำกัดสิทธิ์ กรุณาตรวจสอบคีย์ในแผง Settings > Secrets',
    };
  }

  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('429')
  ) {
    return {
      status: 429,
      message:
        'โควตาการใช้งาน Gemini API เต็มชั่วคราว (Rate Limit / Quota Exceeded) กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
    };
  }

  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 502,
      message: `ไม่พบโมเดลหรือจุดเชื่อมต่อ Gemini API: ${raw}`,
    };
  }

  return {
    status: 500,
    message: raw
      ? `เกิดข้อผิดพลาดจาก Gemini API: ${raw}`
      : 'เกิดข้อผิดพลาดในการประมวลผล Gemini API บนเซิร์ฟเวอร์',
  };
}

function validateImagePayload(body: unknown): { mimeType: string; base64Data: string } | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  const rawMime = typeof record.mimeType === 'string' ? record.mimeType.trim().toLowerCase() : '';
  const rawData = typeof record.base64Data === 'string' ? record.base64Data.trim() : '';

  const allowedMimes = new Set(['image/png', 'image/jpeg', 'image/webp']);
  if (!allowedMimes.has(rawMime) || !rawData) {
    return null;
  }

  const base64Data = rawData.includes(',') ? rawData.split(',')[1] : rawData;
  if (!base64Data || base64Data.length > 20 * 1024 * 1024) {
    return null;
  }

  return { mimeType: rawMime, base64Data };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.post('/api/gemini/ocr-text', async (req: Request, res: Response) => {
    const payload = validateImagePayload(req.body);
    if (!payload) {
      res.status(400).json({ error: 'ข้อมูลรูปภาพสำหรับ OCR ไม่ถูกต้อง' });
      return;
    }

    try {
      const ai = getServerGeminiClient();
      const interaction = await ai.interactions.create({
        model: GEMINI_OCR_MODEL,
        input: [
          {
            type: 'image',
            mime_type: payload.mimeType,
            data: payload.base64Data,
          },
          {
            type: 'text',
            text: THAI_OCR_PROMPT,
          },
        ],
        store: false,
      });

      const text = extractInteractionText(
        interaction as Parameters<typeof extractInteractionText>[0],
      ).trim();

      res.json({ text });
    } catch (err) {
      const formatted = formatServerGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/gemini/ocr-blocks', async (req: Request, res: Response) => {
    const payload = validateImagePayload(req.body);
    if (!payload) {
      res.status(400).json({ error: 'ข้อมูลรูปภาพสำหรับสแกนหาข้อความไม่ถูกต้อง' });
      return;
    }

    try {
      const ai = getServerGeminiClient();
      const interaction = await ai.interactions.create({
        model: GEMINI_OCR_MODEL,
        input: [
          {
            type: 'image',
            mime_type: payload.mimeType,
            data: payload.base64Data,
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
      });

      const rawText = extractInteractionText(
        interaction as Parameters<typeof extractInteractionText>[0],
      );

      res.json({ rawText });
    } catch (err) {
      const formatted = formatServerGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: {
          server: httpServer,
        },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void createServer();
