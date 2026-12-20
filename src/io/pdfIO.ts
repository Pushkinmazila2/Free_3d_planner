import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { DEFAULT_EXPORT_OPTIONS, DetectedRoom, ExportOptions, FloorPlanState, UnderlayImage } from '../types/cad';
import {
  BaseboardConfig,
  BaseboardEstimate,
  calculateLedPowerSummary,
  calculateMaterialEstimates,
  CalculatorConfig,
  CalculatorScope,
  CalculatorSummary,
  computeBaseboardEstimate,
  ledStripLengthM,
} from '../utils/materialCalculator';
import { getRoomContents, pointInPolygon } from '../utils/geometry';
import { ElectricalPanelSummary } from '../utils/electricalCalculator';
import { formatPrice } from '../utils/customObjectParser';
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

export interface CalculatorPdfReportData {
  plan: FloorPlanState;
  rooms: DetectedRoom[];
  scope: CalculatorScope;
  config: CalculatorConfig;
  summary: CalculatorSummary;
  baseboardConfig?: BaseboardConfig;
  baseboardSummary?: BaseboardEstimate;
  roomConfigs?: Record<string, CalculatorConfig>;
  roomBaseboards?: Record<string, BaseboardConfig>;
  ledSummary: ReturnType<typeof calculateLedPowerSummary>;
  electricalSummary: ElectricalPanelSummary;
}

export function exportCalculatorReportToPdf(data: CalculatorPdfReportData): void {
  const { plan, rooms, scope, config, summary, baseboardConfig, baseboardSummary, roomConfigs, roomBaseboards, ledSummary, electricalSummary } = data;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const left = 14;
  const right = pageW - 14;
  let y = 16;

  const ensureSpace = (needMm: number) => {
    if (y + needMm > pageH - 16) {
      doc.addPage('a4', 'portrait');
      y = 16;
    }
  };

  const sectionTitle = (title: string) => {
    ensureSpace(14);
    y += 3;
    doc.setFillColor(241, 245, 249);
    doc.rect(left, y - 4.5, right - left, 7, 'F');
    drawPdfText(doc, title, left + 2, y, { fontSize: 10, color: '#0f172a', bold: true });
    y += 6.5;
  };

  const rowLine = (leftTxt: string, rightTxt: string, opts?: { bold?: boolean; color?: string; size?: number }) => {
    ensureSpace(6);
    drawPdfText(doc, leftTxt, left + 2, y, {
      fontSize: opts?.size ?? 8.5,
      color: opts?.color ?? '#1e293b',
      bold: opts?.bold,
    });
    drawPdfText(doc, rightTxt, right - 2, y, {
      fontSize: opts?.size ?? 8.5,
      color: opts?.color ?? '#0f172a',
      bold: opts?.bold,
      align: 'right',
    });
    y += 5;
  };

  // Header
  drawPdfText(doc, `Смета и расчёт площадей — ${plan.name}`, left, y, {
    fontSize: 13.5,
    color: '#0f172a',
    bold: true,
  });
  y += 6;
  const scopeLabel =
    scope.mode === 'all'
      ? 'Вся квартира'
      : scope.mode === 'rooms'
      ? `Выбранные комнаты (${scope.roomIds.length} шт.)`
      : scope.mode === 'room'
      ? `Комната: ${rooms.findIndex((r) => r.id === scope.roomId) + 1}`
      : `Отдельная стена (${scope.bothSides ? '2 стороны' : '1 сторона'})`;
  drawPdfText(
    doc,
    `Объект расчёта: ${scopeLabel}  •  Дата: ${new Date().toLocaleDateString('ru-RU')}`,
    left,
    y,
    { fontSize: 8.5, color: '#475569' }
  );
  y += 4;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(left, y, right, y);
  y += 5;

  // 1. Rooms & Area breakdown
  sectionTitle('1. Обоснование площадей (помещения, стены и проёмы)');
  if (rooms.length > 0) {
    rooms.forEach((r, idx) => {
      const lbl = plan.labels.find((l) => {
        const dx = l.x - r.centroid.x;
        const dy = l.y - r.centroid.y;
        return Math.hypot(dx, dy) < 2500;
      });
      const rName = lbl?.text || `Помещение ${idx + 1}`;
      rowLine(
        `${idx + 1}. ${rName} (периметр ${r.perimeterM.toFixed(2)} м)`,
        `${r.areaSqM.toFixed(2)} м²`,
        { size: 8.5 }
      );
    });
  }
  y += 1.5;
  rowLine('Площадь пола / потолка (в расчёте):', `${summary.areas.floorAreaSqM.toFixed(2)} м² / ${summary.areas.ceilingAreaSqM.toFixed(2)} м²`);
  rowLine('Стены брутто (периметр × высота):', `${summary.areas.grossWallAreaSqM.toFixed(2)} м²`);
  rowLine('Вычет проёмов (окна и двери):', `−${summary.areas.openingsAreaSqM.toFixed(2)} м²`, { color: '#b45309' });
  rowLine('Чистая площадь стен (Нетто):', `${summary.areas.netWallAreaSqM.toFixed(2)} м²`, { bold: true });

  // 2. Materials breakdown
  sectionTitle('2. Отделочные материалы (грунтовка и финишное покрытие)');
  for (const s of summary.surfaces) {
    if (!s.enabled) continue;
    const cfg = config[s.kind];
    ensureSpace(16);
    rowLine(`${s.label} — расчётная площадь ${s.areaSqM.toFixed(2)} м²`, formatPrice(s.totalCost, 'RUB'), { bold: true });
    rowLine(
      `   Грунтовка: ${s.areaSqM.toFixed(2)} м² × ${cfg.primerLayers} сл. × ${cfg.primerConsumptionPerSqM} л/м² = ${s.primerAmount.toFixed(2)} л × ${formatPrice(cfg.primerPricePerUnit, 'RUB')}/л`,
      formatPrice(s.primerCost, 'RUB'),
      { size: 8, color: '#475569' }
    );
    if (s.primerOptimal) {
      const remTxt =
        s.primerOptimal.remainder > 0.05
          ? ` — остаток ${s.primerOptimal.remainder.toFixed(2)} л`
          : ' — без остатка';
      rowLine(
        `      Оптимальный набор тары (грунтовка): ${s.primerOptimal.summaryText}${remTxt}`,
        formatPrice(s.primerOptimal.totalCost, 'RUB'),
        { size: 7.5, color: s.primerOptimal.remainder > 0.05 ? '#b45309' : '#0369a1' }
      );
    } else if (s.primerPacks !== undefined && cfg.primerPackVolume) {
      const remTxt =
        s.primerRemainder !== undefined && s.primerRemainder > 0.05
          ? ` — остаток ${s.primerRemainder.toFixed(2)} л (возможно, есть меньшая тара в магазине)`
          : ' — без остатка';
      rowLine(
        `      К покупке (грунтовка): ${s.primerPacks} вед./уп. по ${cfg.primerPackVolume} л${remTxt}`,
        `${s.primerPacks} шт.`,
        { size: 7.5, color: s.primerRemainder && s.primerRemainder > 0.05 ? '#b45309' : '#0369a1' }
      );
    }
    if (s.kind === 'walls' && cfg.finishMode === 'wallpaper') {
      rowLine(
        `   Обои (${cfg.finishName}): ${s.wallpaperRolls ?? 0} рул. (${cfg.wallpaperRollWidthM ?? 1.06}×${cfg.wallpaperRollLengthM ?? 10.05} м, раппорт ${cfg.wallpaperPatternRepeatMm ?? 0} мм)`,
        formatPrice(s.wallpaperCost ?? 0, 'RUB'),
        { size: 8, color: '#475569' }
      );
      if ((s.gluePacks ?? 0) > 0) {
        rowLine(
          `   Клей для обоев: ${s.gluePacks} пач. (расход ~${cfg.wallpaperGlueCoverageSqM ?? 25} м²/пач.)`,
          formatPrice(s.glueCost ?? 0, 'RUB'),
          { size: 8, color: '#475569' }
        );
      }
    } else {
      rowLine(
        `   ${cfg.finishName}: ${s.areaSqM.toFixed(2)} м² × ${cfg.finishLayers} сл. × ${cfg.finishConsumptionPerSqM} ${cfg.finishUnit}/м² = ${s.finishAmount.toFixed(2)} ${cfg.finishUnit} × ${formatPrice(cfg.finishPricePerUnit, 'RUB')}/${cfg.finishUnit}`,
        formatPrice(s.finishCost, 'RUB'),
        { size: 8, color: '#475569' }
      );
      if (s.finishOptimal) {
        const remTxt =
          s.finishOptimal.remainder > 0.05
            ? ` — остаток ${s.finishOptimal.remainder.toFixed(2)} ${cfg.finishUnit}`
            : ' — без остатка';
        rowLine(
          `      Оптимальный набор тары (${cfg.finishName}): ${s.finishOptimal.summaryText}${remTxt}`,
          formatPrice(s.finishOptimal.totalCost, 'RUB'),
          { size: 7.5, color: s.finishOptimal.remainder > 0.05 ? '#b45309' : '#0369a1' }
        );
      } else if (s.finishPacks !== undefined && cfg.finishPackVolume) {
        const remTxt =
          s.finishRemainder !== undefined && s.finishRemainder > 0.05
            ? ` — остаток ${s.finishRemainder.toFixed(2)} ${cfg.finishUnit} (возможно, есть меньшая тара в магазине)`
            : ' — без остатка';
        rowLine(
          `      К покупке (${cfg.finishName}): ${s.finishPacks} вед./уп. по ${cfg.finishPackVolume} ${cfg.finishUnit}${remTxt}`,
          `${s.finishPacks} шт.`,
          { size: 7.5, color: s.finishRemainder && s.finishRemainder > 0.05 ? '#b45309' : '#0369a1' }
        );
      }
    }
  }
  if (baseboardConfig?.enabled && baseboardSummary) {
    rowLine(
      `   Плинтус (${baseboardConfig.name}): ${baseboardSummary.netPerimeterM.toFixed(2)} м (+${baseboardConfig.reservePercent}% = ${baseboardSummary.withReserveM.toFixed(2)} м) → ${baseboardSummary.planksNeeded} планок по ${baseboardConfig.plankLengthM} м (ост. ${baseboardSummary.remainderM.toFixed(2)} м)`,
      formatPrice(baseboardSummary.totalCost, 'RUB'),
      { size: 8, color: '#0f172a' }
    );
  }
  const materialsPlusBaseboard = summary.totalMaterialsCost + (baseboardSummary?.enabled ? baseboardSummary.totalCost : 0);
  rowLine('Итого отделка (материалы + плинтус):', formatPrice(materialsPlusBaseboard, 'RUB'), { bold: true, color: '#0369a1' });

  // 3. LED & PSU
  if (ledSummary.items.length > 0) {
    sectionTitle('3. Светодиодные ленты и блоки питания');
    for (const item of ledSummary.items) {
      rowLine(
        `${item.label} (${item.lengthM.toFixed(2)} м, ${item.voltage}V, ${item.rawWatts.toFixed(0)} Вт)`,
        item.cost > 0 ? formatPrice(item.cost, 'RUB') : '—',
        { size: 8 }
      );
    }
    if (ledSummary.psu12VNominal > 0 || ledSummary.psu24VNominal > 0) {
      const psuTxt = [
        ledSummary.psu12VNominal > 0 ? `12V: ${ledSummary.psu12VNominal} Вт` : '',
        ledSummary.psu24VNominal > 0 ? `24V: ${ledSummary.psu24VNominal} Вт` : '',
      ].filter(Boolean).join('  |  ');
      rowLine(`Рекомендуемый блок питания (+запас): ${psuTxt}`, formatPrice(ledSummary.totalCost, 'RUB'), { bold: true });
    }
  }

  // 4. Electrical
  if ((plan.electricalNodes || []).length > 0) {
    sectionTitle('4. Электрика, кабель и наполнение электрощитка');
    rowLine(
      `Установленная мощность: ${(electricalSummary.totalConnectedWatts / 1000).toFixed(2)} кВт  |  Расчётная (Кс=0.7): ${(electricalSummary.demandWatts / 1000).toFixed(2)} кВт`,
      `Щиток ${electricalSummary.recommendedEnclosureModules} DIN`,
      { size: 8 }
    );
    for (const b of electricalSummary.breakers) {
      rowLine(`   ${b.name} (${b.spec})`, `${b.qty} шт.`, { size: 8, color: '#475569' });
    }
    for (const c of electricalSummary.cableTotals) {
      rowLine(`   Кабель ${c.cableType}`, `${c.lengthM.toFixed(1)} м`, { size: 8, color: '#475569' });
    }
  }

  // 5. Priced Objects, Openings, Walls, Electrical
  const pricedRows: Array<{ title: string; price: number }> = [];
  for (const f of plan.furniture) {
    if (f.price && f.price > 0) {
      pricedRows.push({ title: `${f.label} (${Math.round(f.width / 10)}×${Math.round(f.depth / 10)} см)`, price: f.price });
    }
  }
  for (const o of plan.openings) {
    if (o.price && o.price > 0) {
      pricedRows.push({ title: `${o.label || (o.type === 'door' ? 'Дверь' : 'Окно')} (${Math.round(o.width / 10)}×${Math.round(o.height / 10)} см)`, price: o.price });
    }
  }
  for (const w of plan.walls) {
    if (w.price && w.price > 0) {
      pricedRows.push({ title: `${w.label || 'Стена'}`, price: w.price });
    }
  }
  for (const n of plan.electricalNodes || []) {
    if (n.price && n.price > 0) {
      pricedRows.push({ title: `Электрика: ${n.label}`, price: n.price });
    }
  }

  const pricedObjectsTotal = pricedRows.reduce((s, r) => s + r.price, 0);
  if (pricedRows.length > 0) {
    sectionTitle('5. Объекты, окна, двери, стены и электрика с ценами');
    for (const r of pricedRows) {
      rowLine(r.title, formatPrice(r.price, 'RUB'), { size: 8 });
    }
    rowLine('Итого по объектам и комплектующим:', formatPrice(pricedObjectsTotal, 'RUB'), { bold: true });
  }

  // Grand Total
  ensureSpace(18);
  y += 3;
  doc.setDrawColor(2, 132, 199);
  doc.setFillColor(240, 249, 255);
  doc.setLineWidth(0.4);
  doc.rect(left, y - 4, right - left, 13, 'FD');
  const fullGrandTotal =
    summary.totalMaterialsCost +
    (baseboardSummary?.enabled ? baseboardSummary.totalCost : 0) +
    ledSummary.totalCost +
    pricedObjectsTotal;
  drawPdfText(doc, 'ОБЩАЯ ИТОГОВАЯ СМЕТА:', left + 3, y + 3.5, { fontSize: 11, color: '#0f172a', bold: true });
  drawPdfText(doc, formatPrice(fullGrandTotal, 'RUB'), right - 3, y + 3.5, {
    fontSize: 12,
    color: '#0369a1',
    bold: true,
    align: 'right',
  });

  const safeName = (plan.name || 'estimate').replace(/[^\wа-яА-ЯёЁ-]+/g, '_');

  // When report is generated for all rooms or multiple selected rooms, append an individual breakdown page per room
  const targetRoomsForPages =
    scope.mode === 'all'
      ? rooms
      : scope.mode === 'rooms'
      ? rooms.filter((r) => scope.roomIds.includes(r.id))
      : [];

  if (targetRoomsForPages.length > 0) {
    targetRoomsForPages.forEach((room, rIdx) => {
      doc.addPage('a4', 'portrait');
      y = 16;

      const { name: roomLabel, items: roomItems, ledStrips: roomLeds, openings: roomOpenings } =
        getRoomContents(room, plan.furniture, plan.labels, plan.ledStrips || [], plan.walls, plan.openings);
      const roomTitle = roomLabel || `Помещение ${rIdx + 1}`;
      const rCfg = roomConfigs?.[room.id] ?? config;
      const rBbCfg = roomBaseboards?.[room.id] ?? baseboardConfig;
      const roomSummary = calculateMaterialEstimates(plan, rooms, rCfg, { mode: 'room', roomId: room.id });

      drawPdfText(doc, `${roomTitle} — индивидуальный расчёт`, left, y, {
        fontSize: 13,
        color: '#0f172a',
        bold: true,
      });
      y += 6;
      drawPdfText(
        doc,
        `Проект: ${plan.name}  •  Площадь: ${room.areaSqM.toFixed(2)} м²  •  Периметр: ${room.perimeterM.toFixed(2)} м`,
        left,
        y,
        { fontSize: 8.5, color: '#475569' }
      );
      y += 4;
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.3);
      doc.line(left, y, right, y);
      y += 5;

      sectionTitle('1. Площади помещения');
      rowLine('Площадь пола / потолка:', `${roomSummary.areas.floorAreaSqM.toFixed(2)} м² / ${roomSummary.areas.ceilingAreaSqM.toFixed(2)} м²`);
      rowLine('Стены брутто (периметр × высота):', `${roomSummary.areas.grossWallAreaSqM.toFixed(2)} м²`);
      rowLine('Вычет проёмов (окна и двери):', `−${roomSummary.areas.openingsAreaSqM.toFixed(2)} м²`, { color: '#b45309' });
      rowLine('Чистая площадь стен (Нетто):', `${roomSummary.areas.netWallAreaSqM.toFixed(2)} м²`, { bold: true });

      sectionTitle('2. Отделка помещения');
      for (const s of roomSummary.surfaces) {
        if (!s.enabled) continue;
        const cfg = rCfg[s.kind];
        ensureSpace(16);
        rowLine(`${s.label} — ${s.areaSqM.toFixed(2)} м²`, formatPrice(s.totalCost, 'RUB'), { bold: true });
        rowLine(
          `   Грунтовка: ${s.areaSqM.toFixed(2)} м² × ${cfg.primerLayers} сл. × ${cfg.primerConsumptionPerSqM} л/м² = ${s.primerAmount.toFixed(2)} л`,
          formatPrice(s.primerCost, 'RUB'),
          { size: 8, color: '#475569' }
        );
        if (s.primerPacks !== undefined && cfg.primerPackVolume) {
          const remTxt =
            s.primerRemainder !== undefined && s.primerRemainder > 0.05
              ? ` (ост. ${s.primerRemainder.toFixed(2)} л — можно меньшую тару)`
              : '';
          rowLine(`      Ведер/упаковок грунтовки: ${s.primerPacks} × ${cfg.primerPackVolume} л${remTxt}`, `${s.primerPacks} шт.`, { size: 7.5, color: '#b45309' });
        }
        if (s.kind === 'walls' && cfg.finishMode === 'wallpaper') {
          rowLine(
            `   Обои (${cfg.finishName}): ${s.wallpaperRolls ?? 0} рул.`,
            formatPrice(s.wallpaperCost ?? 0, 'RUB'),
            { size: 8, color: '#475569' }
          );
          if ((s.gluePacks ?? 0) > 0) {
            rowLine(
              `   Клей для обоев: ${s.gluePacks} пач.`,
              formatPrice(s.glueCost ?? 0, 'RUB'),
              { size: 8, color: '#475569' }
            );
          }
        } else {
          rowLine(
            `   ${cfg.finishName}: ${s.areaSqM.toFixed(2)} м² × ${cfg.finishLayers} сл. × ${cfg.finishConsumptionPerSqM} ${cfg.finishUnit}/м² = ${s.finishAmount.toFixed(2)} ${cfg.finishUnit}`,
            formatPrice(s.finishCost, 'RUB'),
            { size: 8, color: '#475569' }
          );
          if (s.finishPacks !== undefined && cfg.finishPackVolume) {
            const remTxt =
              s.finishRemainder !== undefined && s.finishRemainder > 0.05
                ? ` (ост. ${s.finishRemainder.toFixed(2)} ${cfg.finishUnit} — можно меньшую тару)`
                : '';
            rowLine(`      Ведер/упаковок (${cfg.finishName}): ${s.finishPacks} × ${cfg.finishPackVolume} ${cfg.finishUnit}${remTxt}`, `${s.finishPacks} шт.`, { size: 7.5, color: '#b45309' });
          }
        }
      }
      const roomBaseboard = rBbCfg?.enabled
        ? computeBaseboardEstimate(plan, rooms, { mode: 'room', roomId: room.id }, rBbCfg)
        : undefined;
      if (roomBaseboard?.enabled && rBbCfg) {
        rowLine(
          `   Плинтус (${rBbCfg.name}): ${roomBaseboard.netPerimeterM.toFixed(2)} м → ${roomBaseboard.planksNeeded} планок`,
          formatPrice(roomBaseboard.totalCost, 'RUB'),
          { size: 8, color: '#0f172a' }
        );
      }
      const roomMaterialsTotal = roomSummary.totalMaterialsCost + (roomBaseboard?.enabled ? roomBaseboard.totalCost : 0);
      rowLine('Итого отделка по помещению:', formatPrice(roomMaterialsTotal, 'RUB'), { bold: true, color: '#0369a1' });

      const roomElecNodes = (plan.electricalNodes || []).filter((n) =>
        pointInPolygon({ x: n.x, y: n.y }, room.points)
      );
      const roomPriced: Array<{ title: string; price: number }> = [];
      for (const f of roomItems) {
        if (f.price && f.price > 0) {
          roomPriced.push({ title: `${f.label} (${Math.round(f.width / 10)}×${Math.round(f.depth / 10)} см)`, price: f.price });
        }
      }
      for (const op of roomOpenings) {
        if (op.price && op.price > 0) {
          roomPriced.push({ title: `${op.label || (op.type === 'door' ? 'Дверь' : 'Окно')} (${Math.round(op.width / 10)}×${Math.round(op.height / 10)} см)`, price: op.price });
        }
      }
      for (const led of roomLeds) {
        const lenM = ledStripLengthM(led);
        const ledCost = led.price ?? (led.pricePerMeter ? lenM * led.pricePerMeter : 0);
        if (ledCost > 0) {
          roomPriced.push({ title: `LED: ${led.label} (${lenM.toFixed(2)} м)`, price: ledCost });
        }
      }
      for (const n of roomElecNodes) {
        if (n.price && n.price > 0) {
          roomPriced.push({ title: `Электрика: ${n.label}`, price: n.price });
        }
      }

      const roomObjectsTotal = roomPriced.reduce((s, x) => s + x.price, 0);
      if (roomPriced.length > 0) {
        sectionTitle('3. Объекты, проёмы и оснащение в помещении');
        for (const item of roomPriced) {
          rowLine(item.title, formatPrice(item.price, 'RUB'), { size: 8 });
        }
        rowLine('Итого оснащение помещения:', formatPrice(roomObjectsTotal, 'RUB'), { bold: true });
      }

      ensureSpace(16);
      y += 3;
      doc.setDrawColor(2, 132, 199);
      doc.setFillColor(240, 249, 255);
      doc.setLineWidth(0.4);
      doc.rect(left, y - 4, right - left, 12, 'FD');
      drawPdfText(doc, `ИТОГО ПО ПОМЕЩЕНИЮ «${roomTitle}»:`, left + 3, y + 3, { fontSize: 10, color: '#0f172a', bold: true });
      drawPdfText(doc, formatPrice(roomMaterialsTotal + roomObjectsTotal, 'RUB'), right - 3, y + 3, {
        fontSize: 11,
        color: '#0369a1',
        bold: true,
        align: 'right',
      });
    });
  }

  doc.save(`${safeName}_smeta.pdf`);
}
