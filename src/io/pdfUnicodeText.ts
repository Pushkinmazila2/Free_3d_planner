import { jsPDF } from 'jspdf';

export interface PdfTextOptions {
  fontSize?: number; // pt
  color?: string; // hex e.g. '#0f172a'
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
}

const ASCII_ONLY_RE = /^[\x20-\x7E]*$/;

/**
 * Draw text in jsPDF with full Unicode/Cyrillic support.
 * Uses native vector text for pure ASCII and crisp high-DPI canvas rasterization
 * for Cyrillic / Unicode symbols (₽, Ø, ×, ², etc.) so built-in Helvetica never garbles Russian text.
 */
export function drawPdfText(
  doc: jsPDF,
  text: string,
  xMm: number,
  yMm: number,
  opts: PdfTextOptions = {}
): void {
  if (!text) return;
  const fontSize = opts.fontSize ?? 9;
  const color = opts.color ?? '#0f172a';
  const align = opts.align ?? 'left';

  if (ASCII_ONLY_RE.test(text)) {
    doc.setFontSize(fontSize);
    doc.setTextColor(color);
    doc.text(text, xMm, yMm, { align });
    return;
  }

  if (typeof document === 'undefined') {
    doc.setFontSize(fontSize);
    doc.text(text, xMm, yMm, { align });
    return;
  }

  // 1 pt = 0.352778 mm. Render at high pixel density for crisp print quality.
  const ptToMm = 0.352778;
  const heightMm = fontSize * ptToMm * 1.35;
  const pxPerMm = 12; // ~300 DPI equivalent
  const fontPx = fontSize * ptToMm * pxPerMm;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const fontSpec = `${opts.bold ? 'bold ' : ''}${fontPx.toFixed(1)}px Inter, "DejaVu Sans", Arial, sans-serif`;
  ctx.font = fontSpec;
  const metrics = ctx.measureText(text);
  const padPx = Math.ceil(pxPerMm * 0.6);
  const cw = Math.max(4, Math.ceil(metrics.width + padPx * 2));
  const ch = Math.max(4, Math.ceil(heightMm * pxPerMm));

  canvas.width = cw;
  canvas.height = ch;
  ctx.font = fontSpec;
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, padPx, ch * 0.78);

  const wMm = cw / pxPerMm;
  const hMm = ch / pxPerMm;
  const drawX =
    align === 'center' ? xMm - wMm / 2 : align === 'right' ? xMm - wMm + padPx / pxPerMm : xMm - padPx / pxPerMm;
  const drawY = yMm - hMm * 0.78;

  const dataUrl = canvas.toDataURL('image/png');
  doc.addImage(dataUrl, 'PNG', drawX, drawY, wMm, hMm);
}
