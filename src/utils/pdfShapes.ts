export type ShapeKind = 'rect' | 'rounded-rect' | 'circle' | 'triangle' | 'line' | 'arrow';

export interface NormalizedPoint {
  x: number;
  y: number;
}

export const SHAPE_COLOR_PRESETS = [
  '#0f172a', // slate-900
  '#ef4444', // red-500
  '#f97316', // orange-500
  '#eab308', // yellow-500
  '#22c55e', // green-500
  '#0ea5e9', // sky-500
  '#2563eb', // blue-600
  '#7c3aed', // violet-600
  '#ec4899', // pink-500
  '#ffffff', // white
];

export function buildSmoothSvgPath(
  points: NormalizedPoint[],
  width: number,
  height: number,
): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const x = points[0].x * width;
    const y = points[0].y * height;
    return `M ${x} ${y} L ${x + 0.1} ${y + 0.1}`;
  }
  const pts = points.map((p) => ({ x: p.x * width, y: p.y * height }));
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q ${pts[i].x.toFixed(2)} ${pts[i].y.toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}

function drawSmoothCanvasPath(
  ctx: CanvasRenderingContext2D,
  points: NormalizedPoint[],
  width: number,
  height: number,
) {
  if (points.length === 0) return;
  const pts = points.map((p) => ({ x: p.x * width, y: p.y * height }));
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) {
    ctx.lineTo(pts[0].x + 0.1, pts[0].y + 0.1);
    return;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('ไม่สามารถสร้างรูปภาพเวกเตอร์ได้'));
    }, 'image/png');
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function renderShapeToPng(opts: {
  shape: ShapeKind;
  ptWidth: number;
  ptHeight: number;
  fillColor: string | null;
  strokeColor: string | null;
  strokeWidth: number;
  opacity: number;
  rotation: number;
}): Promise<{ pngBytes: Uint8Array; drawWidthPt: number; drawHeightPt: number }> {
  const dpr = 3;
  const ptW = Math.max(4, opts.ptWidth);
  const ptH = Math.max(4, opts.ptHeight);
  const padPt = Math.max(8, opts.strokeWidth * 2.5 + 8);
  const rad = (opts.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));

  const drawWidthPt = ptW * cos + ptH * sin + padPt * 2;
  const drawHeightPt = ptW * sin + ptH * cos + padPt * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(drawWidthPt * dpr));
  canvas.height = Math.max(1, Math.ceil(drawHeightPt * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับรูปร่างได้');

  const w = ptW * dpr;
  const h = ptH * dpr;
  const strokePx = opts.strokeWidth * dpr;

  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0.05, opts.opacity));
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.translate(-w / 2, -h / 2);

  if (opts.shape === 'line' || opts.shape === 'arrow') {
    const lineColor = opts.strokeColor || opts.fillColor || '#ef4444';
    const cy = h / 2;
    ctx.strokeStyle = lineColor;
    ctx.fillStyle = lineColor;
    ctx.lineWidth = Math.max(1, strokePx);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (opts.shape === 'line') {
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.stroke();
    } else {
      const headLen = Math.min(w * 0.65, Math.max(10 * dpr, strokePx * 3.2));
      const headHalfW = Math.max(5 * dpr, strokePx * 1.7);
      const shaftEnd = Math.max(0, w - headLen * 0.72);
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(shaftEnd, cy);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(w, cy);
      ctx.lineTo(w - headLen, cy - headHalfW);
      ctx.lineTo(w - headLen, cy + headHalfW);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.beginPath();
    if (opts.shape === 'rect') {
      ctx.rect(0, 0, w, h);
    } else if (opts.shape === 'rounded-rect') {
      const r = Math.min(w, h) * 0.16;
      ctx.moveTo(r, 0);
      ctx.lineTo(w - r, 0);
      ctx.quadraticCurveTo(w, 0, w, r);
      ctx.lineTo(w, h - r);
      ctx.quadraticCurveTo(w, h, w - r, h);
      ctx.lineTo(r, h);
      ctx.quadraticCurveTo(0, h, 0, h - r);
      ctx.lineTo(0, r);
      ctx.quadraticCurveTo(0, 0, r, 0);
      ctx.closePath();
    } else if (opts.shape === 'circle') {
      ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else if (opts.shape === 'triangle') {
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
    }

    if (opts.fillColor) {
      ctx.fillStyle = opts.fillColor;
      ctx.fill();
    }
    if (opts.strokeColor && opts.strokeWidth > 0) {
      ctx.strokeStyle = opts.strokeColor;
      ctx.lineWidth = strokePx;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  ctx.restore();

  return {
    pngBytes: await canvasToPngBytes(canvas),
    drawWidthPt,
    drawHeightPt,
  };
}

export async function renderDrawingToPng(opts: {
  points: NormalizedPoint[];
  ptWidth: number;
  ptHeight: number;
  strokeColor: string;
  strokeWidth: number;
  opacity: number;
  rotation: number;
}): Promise<{ pngBytes: Uint8Array; drawWidthPt: number; drawHeightPt: number }> {
  const dpr = 3;
  const ptW = Math.max(4, opts.ptWidth);
  const ptH = Math.max(4, opts.ptHeight);
  const padPt = Math.max(8, opts.strokeWidth * 2 + 6);
  const rad = (opts.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));

  const drawWidthPt = ptW * cos + ptH * sin + padPt * 2;
  const drawHeightPt = ptW * sin + ptH * cos + padPt * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(drawWidthPt * dpr));
  canvas.height = Math.max(1, Math.ceil(drawHeightPt * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับลายเส้นได้');

  const w = ptW * dpr;
  const h = ptH * dpr;

  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0.05, opts.opacity));
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.translate(-w / 2, -h / 2);

  ctx.strokeStyle = opts.strokeColor;
  ctx.lineWidth = Math.max(1, opts.strokeWidth * dpr);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  drawSmoothCanvasPath(ctx, opts.points, w, h);
  ctx.stroke();
  ctx.restore();

  return {
    pngBytes: await canvasToPngBytes(canvas),
    drawWidthPt,
    drawHeightPt,
  };
}
