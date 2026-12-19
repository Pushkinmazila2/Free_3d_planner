import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { DEFAULT_EXPORT_OPTIONS, DetectedRoom, ExportOptions, FloorPlanState, UnderlayImage } from '../types/cad';
import { collectAutoDimensionRays, computeExteriorGostDimensions, formatArea, formatLength, getOpeningWorldGeometry, wallLength } from '../utils/geometry';
import { drawPdfText } from './pdfUnicodeText';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export function exportToPdf(
  plan: FloorPlanState,
  rooms: DetectedRoom[],
  options: ExportOptions = DEFAULT_EXPORT_OPTIONS
): void {
  // A3 landscape in mm (420 x 297)
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
  const pageW = 420;
  const pageH = 297;
  const margin = 15;
  const drawW = pageW - margin * 2;
  const drawH = pageH - margin * 2 - 22; // reserve bottom title block

  // Compute plan bounds in mm
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (x: number, y: number, pad = 0) => {
    minX = Math.min(minX, x - pad);
    minY = Math.min(minY, y - pad);
    maxX = Math.max(maxX, x + pad);
    maxY = Math.max(maxY, y + pad);
  };
  for (const w of plan.walls) {
    expand(w.x1, w.y1, w.thickness);
    expand(w.x2, w.y2, w.thickness);
  }
  for (const f of plan.furniture) {
    expand(f.x, f.y, Math.max(f.width, f.depth));
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 10000; maxY = 8000;
  }

  const outside = options.dimensionsOutsidePlan ?? true;
  const worldPad = outside ? 1500 : 600;
  const worldW = Math.max(1000, maxX - minX + worldPad * 2);
  const worldH = Math.max(1000, maxY - minY + worldPad * 2);
  const scale = Math.min(drawW / worldW, drawH / worldH);
  const offsetX = margin + (drawW - worldW * scale) / 2 - (minX - worldPad) * scale;
  const offsetY = margin + (drawH - worldH * scale) / 2 - (minY - worldPad) * scale;

  const tx = (x: number) => offsetX + x * scale;
  const ty = (y: number) => offsetY + y * scale;

  // Sheet border
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.4);
  doc.rect(margin - 4, margin - 4, pageW - (margin - 4) * 2, pageH - (margin - 4) * 2);

  // Furniture
  if (options.showFurniture) {
    doc.setDrawColor(100, 116, 139);
    doc.setFillColor(248, 250, 252);
    doc.setLineWidth(0.25);
    for (const f of plan.furniture) {
      const rad = (f.rotation * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const hw = f.width / 2;
      const hd = f.depth / 2;
      const pts = [
        { x: -hw, y: -hd },
        { x: hw, y: -hd },
        { x: hw, y: hd },
        { x: -hw, y: hd },
      ].map((c) => ({
        x: tx(f.x + c.x * cos - c.y * sin),
        y: ty(f.y + c.x * sin + c.y * cos),
      }));
      for (let i = 0; i < 4; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % 4];
        doc.line(a.x, a.y, b.x, b.y);
      }
    }
  }

  // Walls
  if (options.showWalls) {
    doc.setDrawColor(15, 23, 42);
    for (const w of plan.walls) {
      doc.setLineWidth(Math.max(0.6, w.thickness * scale));
      doc.line(tx(w.x1), ty(w.y1), tx(w.x2), ty(w.y2));
    }
  }

  // Openings
  if (options.showOpenings) {
    for (const op of plan.openings) {
      const wall = plan.walls.find((w) => w.id === op.wallId);
      if (!wall) continue;
      const g = getOpeningWorldGeometry(op, wall);
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(Math.max(0.8, (wall.thickness + 20) * scale));
      doc.line(tx(g.p1.x), ty(g.p1.y), tx(g.p2.x), ty(g.p2.y));

      if (op.type === 'window') {
        doc.setDrawColor(2, 132, 199);
        doc.setLineWidth(Math.max(0.5, wall.thickness * 0.4 * scale));
        doc.line(tx(g.p1.x), ty(g.p1.y), tx(g.p2.x), ty(g.p2.y));
      } else {
        const hinge = op.flipHinge ? g.p2 : g.p1;
        const openEnd = {
          x: hinge.x + g.nx * op.width * op.swingDir,
          y: hinge.y + g.ny * op.width * op.swingDir,
        };
        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.45);
        doc.line(tx(hinge.x), ty(hinge.y), tx(openEnd.x), ty(openEnd.y));
      }
    }
  }

  // Dimensions (manual + auto)
  if (options.showManualDimensions) {
    doc.setDrawColor(2, 132, 199);
    doc.setTextColor(2, 132, 199);
    doc.setFontSize(8);
    for (const d of plan.dimensions) {
      const len = wallLength(d);
      if (len < 1) continue;
      const ux = (d.x2 - d.x1) / len;
      const uy = (d.y2 - d.y1) / len;
      const nx = -uy;
      const ny = ux;
      const ax = tx(d.x1 + nx * d.offset);
      const ay = ty(d.y1 + ny * d.offset);
      const bx = tx(d.x2 + nx * d.offset);
      const by = ty(d.y2 + ny * d.offset);
      doc.setLineWidth(0.25);
      doc.line(ax, ay, bx, by);
      drawPdfText(doc, formatLength(len, plan.units), (ax + bx) / 2, (ay + by) / 2 - 1.5, { fontSize: 8, color: '#0284c7', align: 'center' });
    }
  }

  // Exterior GOST dimensions (walls + opening chains)
  if (outside) {
    const extDims = computeExteriorGostDimensions(plan.walls, plan.openings, {
      includeWalls: options.showWallLengths,
      includeOpeningChains: options.showOpeningDistances,
    });
    for (const d of extDims) {
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.15);
      doc.line(tx(d.ext1Start.x), ty(d.ext1Start.y), tx(d.ext1End.x), ty(d.ext1End.y));
      doc.line(tx(d.ext2Start.x), ty(d.ext2Start.y), tx(d.ext2End.x), ty(d.ext2End.y));

      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.25);
      const x1 = tx(d.p1.x);
      const y1 = ty(d.p1.y);
      const x2 = tx(d.p2.x);
      const y2 = ty(d.p2.y);
      doc.line(x1, y1, x2, y2);

      // GOST 45° tick marks
      const dx = x2 - x1;
      const dy = y2 - y1;
      const segLen = Math.hypot(dx, dy);
      if (segLen > 0.5) {
        const ux = dx / segLen;
        const uy = dy / segLen;
        const txVec = (ux - uy) * 1.1;
        const tyVec = (ux + uy) * 1.1;
        doc.setLineWidth(0.35);
        doc.line(x1 - txVec, y1 - tyVec, x1 + txVec, y1 + tyVec);
        doc.line(x2 - txVec, y2 - tyVec, x2 + txVec, y2 + tyVec);
      }

      const label = options.gostMode ? String(d.distanceMm) : formatLength(d.distanceMm, plan.units);
      const isVert = Math.abs(dy) > Math.abs(dx);
      drawPdfText(
        doc,
        label,
        (x1 + x2) / 2 - (isVert ? 2.5 : 0),
        (y1 + y2) / 2 - (isVert ? 0 : 1.6),
        { fontSize: d.kind === 'wall' ? 7.5 : 6.5, color: '#0f172a', align: isVert ? 'right' : 'center' }
      );
    }
  }

  const autoRays = collectAutoDimensionRays(plan.walls, plan.openings, plan.furniture, {
    ...options,
    showWallLengths: outside ? false : options.showWallLengths,
    showOpeningDistances: outside ? false : options.showOpeningDistances,
  });
  if (autoRays.length > 0) {
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.2);
    for (const r of autoRays) {
      const x1 = tx(r.from.x);
      const y1 = ty(r.from.y);
      const x2 = tx(r.to.x);
      const y2 = ty(r.to.y);
      doc.line(x1, y1, x2, y2);
      drawPdfText(doc, formatLength(r.distanceMm, plan.units), (x1 + x2) / 2, (y1 + y2) / 2 - 1, { fontSize: 7, color: '#d97706', align: 'center' });
    }
  }

  // Room areas & labels
  if (options.showLabels) {
    for (const l of plan.labels) {
      drawPdfText(doc, l.text, tx(l.x), ty(l.y), { fontSize: 9, color: '#0f172a', align: 'center', bold: true });
    }
  }
  if (options.showRooms) {
    for (const r of rooms) {
      drawPdfText(doc, formatArea(r.areaSqM, plan.units), tx(r.centroid.x), ty(r.centroid.y + 220), { fontSize: 8, color: '#0369a1', align: 'center' });
    }
  }

  // Title block at bottom (GOST 21.1101 style when gostMode is enabled)
  const totalArea = rooms.reduce((acc, r) => acc + r.areaSqM, 0);
  const scaleRatio = Math.round(1 / scale);

  if (options.gostMode) {
    // Outer binding frame (20mm left, 5mm other sides)
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.6);
    doc.rect(20, 5, pageW - 25, pageH - 10);

    // GOST 21.1101 main title block (185 x 55 mm at bottom-right)
    const tbW = 185;
    const tbH = 38;
    const tbX = pageW - 5 - tbW;
    const tbY = pageH - 5 - tbH;
    doc.setFillColor(255, 255, 255);
    doc.rect(tbX, tbY, tbW, tbH, 'FD');
    doc.setLineWidth(0.35);
    doc.line(tbX, tbY + 14, tbX + tbW, tbY + 14);
    doc.line(tbX, tbY + 26, tbX + tbW, tbY + 26);
    doc.line(tbX + 125, tbY + 14, tbX + 125, tbY + tbH);

    drawPdfText(doc, plan.name, tbX + 5, tbY + 9, { fontSize: 11, color: '#0f172a', bold: true });
    drawPdfText(doc, `План этажа • Помещений: ${rooms.length} • S = ${formatArea(totalArea, plan.units)}`, tbX + 5, tbY + 21, { fontSize: 9, color: '#0f172a' });
    drawPdfText(doc, `ГОСТ 21.501-2018`, tbX + 5, tbY + 33, { fontSize: 9, color: '#0f172a' });
    drawPdfText(doc, `М 1:${scaleRatio}`, tbX + 155, tbY + 21, { fontSize: 9, color: '#0f172a', align: 'center' });
    drawPdfText(doc, `Лист 1`, tbX + 155, tbY + 33, { fontSize: 9, color: '#0f172a', align: 'center' });
  } else {
    const tbY = pageH - margin - 16;
    doc.setDrawColor(30, 41, 59);
    doc.setLineWidth(0.35);
    doc.line(margin - 4, tbY, pageW - margin + 4, tbY);
    drawPdfText(doc, `PlanDraft CAD — ${plan.name}`, margin, tbY + 7, { fontSize: 11, color: '#0f172a', bold: true });

    drawPdfText(
      doc,
      `Масштаб ~ 1:${scaleRatio}  |  Помещений: ${rooms.length}  |  Общая площадь: ${formatArea(totalArea, plan.units)}  |  Стен: ${plan.walls.length}`,
      margin,
      tbY + 13,
      { fontSize: 9, color: '#475569' }
    );
  }

  const safeName = (plan.name || 'floor-plan').replace(/[^\wа-яА-ЯёЁ-]+/g, '_');
  doc.save(`${safeName}.pdf`);
}

export async function importPdfAsUnderlay(file: File): Promise<UnderlayImage> {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2.0 });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  await page.render({ canvasContext: ctx, viewport }).promise;
  const dataUrl = canvas.toDataURL('image/png');
  const widthMm = 12000;
  const heightMm = Math.round((canvas.height / Math.max(1, canvas.width)) * widthMm);

  return {
    dataUrl,
    name: file.name,
    x: widthMm / 2,
    y: heightMm / 2,
    widthMm,
    heightMm,
    opacity: 0.45,
    visible: true,
  };
}
