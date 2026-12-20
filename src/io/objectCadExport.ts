import { jsPDF } from 'jspdf';
import { DrillHole, ObjectPart } from '../types/cad';
import { drawPdfText } from './pdfUnicodeText';

export interface ObjectBlueprintData {
  name: string;
  category: string;
  width: number;
  depth: number;
  height: number;
  parts: ObjectPart[];
  holes: DrillHole[];
  price?: number;
  modules?: ObjectBlueprintData[];
}

function computeObjectBounds(parts: ObjectPart[]) {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let maxZ = 0;
  for (const p of parts) {
    minX = Math.min(minX, p.offsetX - p.width / 2);
    maxX = Math.max(maxX, p.offsetX + p.width / 2);
    minY = Math.min(minY, p.offsetY - p.depth / 2);
    maxY = Math.max(maxY, p.offsetY + p.depth / 2);
    maxZ = Math.max(maxZ, p.offsetZ + p.height);
  }
  if (!Number.isFinite(minX)) {
    return { minX: -300, maxX: 300, minY: -300, maxY: 300, maxZ: 800, w: 600, d: 600, h: 800 };
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    maxZ,
    w: Math.max(10, maxX - minX),
    d: Math.max(10, maxY - minY),
    h: Math.max(10, maxZ),
  };
}

function renderBlueprintPage(
  doc: jsPDF,
  data: ObjectBlueprintData,
  pageNum: number,
  totalPages: number
): void {
  const pageW = 420;
  const pageH = 297;
  const b = computeObjectBounds(data.parts);

  // GOST Sheet border (20mm left, 5mm other sides)
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.rect(20, 5, pageW - 25, pageH - 10);

  // Left drawing zone (245 x 235 mm) for 3 orthographic views
  const zoneX = 28;
  const zoneY = 14;
  const gapMm = 22;
  const availW = 240;
  const availH = 235;
  const scale = Math.min(
    (availW - gapMm) / (b.w + b.d),
    (availH - gapMm) / (b.h + b.d),
    0.18
  );

  const frontOriginX = zoneX;
  const frontOriginY = zoneY + b.h * scale + 8; // bottom of front view
  const sideOriginX = zoneX + b.w * scale + gapMm;
  const sideOriginY = frontOriginY;
  const topOriginX = zoneX;
  const topOriginY = frontOriginY + gapMm;

  // View Titles
  drawPdfText(doc, `Вид спереди (X-Z)  ${Math.round(b.w)} × ${Math.round(b.h)} мм`, frontOriginX, zoneY + 4, {
    fontSize: 8.5,
    color: '#1e293b',
    bold: true,
  });
  drawPdfText(doc, `Вид сбоку (Y-Z)  ${Math.round(b.d)} × ${Math.round(b.h)} мм`, sideOriginX, zoneY + 4, {
    fontSize: 8.5,
    color: '#1e293b',
    bold: true,
  });
  drawPdfText(doc, `Вид сверху (X-Y)  ${Math.round(b.w)} × ${Math.round(b.d)} мм`, topOriginX, topOriginY - 3, {
    fontSize: 8.5,
    color: '#1e293b',
    bold: true,
  });

  // Draw parts across all 3 orthographic projections
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.25);
  for (const p of data.parts) {
    // Front (X vs Z)
    const fx = frontOriginX + (p.offsetX - p.width / 2 - b.minX) * scale;
    const fz = frontOriginY - (p.offsetZ + p.height) * scale;
    doc.rect(fx, fz, p.width * scale, p.height * scale);

    // Side (Y vs Z)
    const sy = sideOriginX + (p.offsetY - p.depth / 2 - b.minY) * scale;
    const sz = sideOriginY - (p.offsetZ + p.height) * scale;
    doc.rect(sy, sz, p.depth * scale, p.height * scale);

    // Top (X vs Y)
    const tx = topOriginX + (p.offsetX - p.width / 2 - b.minX) * scale;
    const ty = topOriginY + (p.offsetY - p.depth / 2 - b.minY) * scale;
    if (p.shape === 'round') {
      doc.ellipse(tx + (p.width * scale) / 2, ty + (p.depth * scale) / 2, (p.width * scale) / 2, (p.depth * scale) / 2);
    } else {
      doc.rect(tx, ty, p.width * scale, p.depth * scale);
    }
  }

  // Draw drill holes across views
  doc.setDrawColor(220, 38, 38);
  data.holes.forEach((h, idx) => {
    const r = Math.max(0.8, (h.diameterMm / 2) * scale);
    const fx = frontOriginX + (h.x - b.minX) * scale;
    const fz = frontOriginY - h.z * scale;
    doc.circle(fx, fz, r);
    drawPdfText(doc, `${idx + 1}`, fx + r + 0.8, fz - 0.5, { fontSize: 6.5, color: '#dc2626' });

    const sy = sideOriginX + (h.y - b.minY) * scale;
    const sz = sideOriginY - h.z * scale;
    doc.circle(sy, sz, r);

    const tx = topOriginX + (h.x - b.minX) * scale;
    const ty = topOriginY + (h.y - b.minY) * scale;
    doc.circle(tx, ty, r);
  });

  // Overall dimension callouts (Front W & H, Top D)
  doc.setDrawColor(2, 132, 199);
  doc.setLineWidth(0.2);
  // Front bottom width
  doc.line(frontOriginX, frontOriginY + 5, frontOriginX + b.w * scale, frontOriginY + 5);
  drawPdfText(doc, `${Math.round(b.w)} мм`, frontOriginX + (b.w * scale) / 2, frontOriginY + 4, {
    fontSize: 7.5,
    color: '#0284c7',
    align: 'center',
  });
  // Top left depth
  doc.line(topOriginX - 4, topOriginY, topOriginX - 4, topOriginY + b.d * scale);
  drawPdfText(doc, `${Math.round(b.d)}`, topOriginX - 5, topOriginY + (b.d * scale) / 2, {
    fontSize: 7.5,
    color: '#0284c7',
    align: 'right',
  });

  // Right Specification Zone (Parts table + Holes table)
  const specX = 278;
  let curY = 14;
  drawPdfText(doc, `Спецификация деталей (${data.parts.length} шт.)`, specX, curY, {
    fontSize: 9.5,
    color: '#0f172a',
    bold: true,
  });
  curY += 5;

  doc.setDrawColor(148, 163, 184);
  drawPdfText(doc, '№   Деталь (форма)          Ш × Г × В (мм)      X, Y, Z (мм)', specX, curY, {
    fontSize: 7,
    color: '#475569',
    bold: true,
  });
  curY += 2;
  doc.line(specX, curY, pageW - 10, curY);
  curY += 4;

  data.parts.slice(0, 24).forEach((p, idx) => {
    const shapeTxt = p.shape === 'round' ? 'Цил.' : 'Плита';
    const rawName = p.label ? `${p.label} (${shapeTxt})` : shapeTxt;
    const nameCol = rawName.slice(0, 20).padEnd(20, ' ');
    const dimTxt = `${Math.round(p.width)}×${Math.round(p.depth)}×${Math.round(p.height)}`.padEnd(16, ' ');
    const posTxt = `${Math.round(p.offsetX)}, ${Math.round(p.offsetY)}, ${Math.round(p.offsetZ)}`;
    drawPdfText(doc, `${String(idx + 1).padStart(2, ' ')}. ${nameCol} ${dimTxt} ${posTxt}`, specX, curY, {
      fontSize: 6.8,
      color: '#0f172a',
    });
    curY += 4.3;
  });
  if (data.parts.length > 24) {
    drawPdfText(doc, `... и ещё ${data.parts.length - 24} деталей`, specX, curY, {
      fontSize: 7,
      color: '#64748b',
    });
    curY += 5;
  }

  curY += 4;
  drawPdfText(doc, `Карта присадки / отверстия (${data.holes.length} шт.)`, specX, curY, {
    fontSize: 9.5,
    color: '#0f172a',
    bold: true,
  });
  curY += 5;
  drawPdfText(doc, '№   Назначение          Ø×Глуб.  Ось   X, Y, Z (мм)', specX, curY, {
    fontSize: 7,
    color: '#475569',
    bold: true,
  });
  curY += 2;
  doc.line(specX, curY, pageW - 10, curY);
  curY += 4;

  data.holes.slice(0, 18).forEach((h, idx) => {
    const lbl = (h.label || 'Отв.').slice(0, 15).padEnd(15, ' ');
    const spec = `Ø${h.diameterMm}×${h.depthMm}`.padEnd(8, ' ');
    const pos = `${Math.round(h.x)}, ${Math.round(h.y)}, ${Math.round(h.z)}`;
    drawPdfText(doc, `${idx + 1}.  ${lbl} ${spec}  ${h.axis.toUpperCase()}    ${pos}`, specX, curY, {
      fontSize: 7,
      color: '#0f172a',
    });
    curY += 4.3;
  });

  // GOST Title Block at bottom-right
  const tbW = 185;
  const tbH = 34;
  const tbX = pageW - 5 - tbW;
  const tbY = pageH - 5 - tbH;
  doc.setDrawColor(15, 23, 42);
  doc.setFillColor(255, 255, 255);
  doc.setLineWidth(0.4);
  doc.rect(tbX, tbY, tbW, tbH, 'FD');
  doc.line(tbX, tbY + 12, tbX + tbW, tbY + 12);
  doc.line(tbX, tbY + 23, tbX + tbW, tbY + 23);
  doc.line(tbX + 125, tbY + 12, tbX + 125, tbY + tbH);

  drawPdfText(doc, data.name, tbX + 5, tbY + 8, { fontSize: 10.5, color: '#0f172a', bold: true });
  const priceStr = data.price !== undefined ? ` • ${data.price} ₽` : '';
  drawPdfText(
    doc,
    `${data.category} • ${Math.round(b.w)}×${Math.round(b.d)}×${Math.round(b.h)} мм${priceStr}`,
    tbX + 5,
    tbY + 19,
    { fontSize: 8.5, color: '#0f172a' }
  );
  drawPdfText(doc, `Деталей: ${data.parts.length} • Отверстий: ${data.holes.length}`, tbX + 5, tbY + 30, {
    fontSize: 8.5,
    color: '#0f172a',
  });
  drawPdfText(doc, `М 1:${Math.max(1, Math.round(1 / scale))}`, tbX + 155, tbY + 19, {
    fontSize: 8.5,
    color: '#0f172a',
    align: 'center',
  });
  drawPdfText(doc, `Лист ${pageNum}/${totalPages}`, tbX + 155, tbY + 30, {
    fontSize: 8.5,
    color: '#0f172a',
    align: 'center',
  });
}

function moduleSignature(m: ObjectBlueprintData): string {
  const partsSig = m.parts
    .map((p) => `${p.shape}:${Math.round(p.width)}x${Math.round(p.depth)}x${Math.round(p.height)}@${Math.round(p.offsetX)},${Math.round(p.offsetY)},${Math.round(p.offsetZ)}`)
    .sort()
    .join('|');
  const holesSig = m.holes
    .map((h) => `${h.axis}:${h.diameterMm}x${h.depthMm}@${Math.round(h.x)},${Math.round(h.y)},${Math.round(h.z)}`)
    .sort()
    .join('|');
  return `${m.name}|${Math.round(m.width)}x${Math.round(m.depth)}x${Math.round(m.height)}|${partsSig}|${holesSig}`;
}

export function exportObjectToPdf(data: ObjectBlueprintData): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
  const uniqueModules: Array<{ mod: ObjectBlueprintData; count: number }> = [];
  if (data.modules && data.modules.length > 1) {
    const bySig = new Map<string, { mod: ObjectBlueprintData; count: number }>();
    for (const m of data.modules) {
      const sig = moduleSignature(m);
      const existing = bySig.get(sig);
      if (existing) {
        existing.count += 1;
      } else {
        const entry = { mod: m, count: 1 };
        bySig.set(sig, entry);
        uniqueModules.push(entry);
      }
    }
  }
  const totalPages = 1 + uniqueModules.length;

  renderBlueprintPage(doc, data, 1, totalPages);

  uniqueModules.forEach(({ mod, count }, idx) => {
    doc.addPage('a3', 'landscape');
    const pageMod = count > 1 ? { ...mod, name: `${mod.name} (×${count} шт.)` } : mod;
    renderBlueprintPage(doc, pageMod, idx + 2, totalPages);
  });

  const safeName = (data.name || 'object-blueprint').replace(/[^\wа-яА-ЯёЁ-]+/g, '_');
  doc.save(`${safeName}_blueprint.pdf`);
}

function dxfRect(layer: string, x: number, y: number, w: number, h: number): string {
  const seg = (x1: number, y1: number, x2: number, y2: number) =>
    ['0', 'LINE', '8', layer, '10', x1.toFixed(2), '20', y1.toFixed(2), '30', '0', '11', x2.toFixed(2), '21', y2.toFixed(2), '31', '0'].join('\n');
  return [
    seg(x, y, x + w, y),
    seg(x + w, y, x + w, y + h),
    seg(x + w, y + h, x, y + h),
    seg(x, y + h, x, y),
  ].join('\n');
}

function dxfCircle(layer: string, cx: number, cy: number, r: number): string {
  return ['0', 'CIRCLE', '8', layer, '10', cx.toFixed(2), '20', cy.toFixed(2), '30', '0', '40', r.toFixed(2)].join('\n');
}

function encodeDxfUnicode(txt: string): string {
  return txt.replace(/[^\x20-\x7E]/g, (ch) => {
    const hex = ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
    return `\\U+${hex}`;
  });
}

function dxfText(layer: string, x: number, y: number, txt: string, h = 40): string {
  return ['0', 'TEXT', '8', layer, '10', x.toFixed(2), '20', y.toFixed(2), '30', '0', '40', String(h), '1', encodeDxfUnicode(txt)].join('\n');
}

export function exportObjectToDxf(data: ObjectBlueprintData): string {
  const b = computeObjectBounds(data.parts);
  const entities: string[] = [];
  const gap = 400;

  // 1. Front View (X vs Z) at origin (0, 0)
  entities.push(dxfText('TEXT', 0, b.maxZ + 80, `FRONT (X-Z) ${data.name}`, 45));
  for (const p of data.parts) {
    entities.push(dxfRect('FRONT_PARTS', p.offsetX - p.width / 2 - b.minX, p.offsetZ, p.width, p.height));
  }
  for (const h of data.holes) {
    entities.push(dxfCircle('FRONT_HOLES', h.x - b.minX, h.z, h.diameterMm / 2));
  }

  // 2. Side View (Y vs Z) to the right
  const sideX = b.w + gap;
  entities.push(dxfText('TEXT', sideX, b.maxZ + 80, 'SIDE (Y-Z)', 45));
  for (const p of data.parts) {
    entities.push(dxfRect('SIDE_PARTS', sideX + p.offsetY - p.depth / 2 - b.minY, p.offsetZ, p.depth, p.height));
  }
  for (const h of data.holes) {
    entities.push(dxfCircle('SIDE_HOLES', sideX + h.y - b.minY, h.z, h.diameterMm / 2));
  }

  // 3. Top View (X vs Y) below Front View (CAD Y-down offset negative)
  const topY = -(b.d + gap);
  entities.push(dxfText('TEXT', 0, topY + b.d + 50, 'TOP (X-Y)', 45));
  for (const p of data.parts) {
    if (p.shape === 'round') {
      entities.push(dxfCircle('TOP_PARTS', p.offsetX - b.minX, topY + (p.offsetY - b.minY), p.width / 2));
    } else {
      entities.push(dxfRect('TOP_PARTS', p.offsetX - p.width / 2 - b.minX, topY + (p.offsetY - p.depth / 2 - b.minY), p.width, p.depth));
    }
  }
  for (const h of data.holes) {
    entities.push(dxfCircle('TOP_HOLES', h.x - b.minX, topY + (h.y - b.minY), h.diameterMm / 2));
  }

  const layers = ['FRONT_PARTS', 'FRONT_HOLES', 'SIDE_PARTS', 'SIDE_HOLES', 'TOP_PARTS', 'TOP_HOLES', 'TEXT'];
  const layerTable = layers
    .map((name, idx) => ['0', 'LAYER', '2', name, '70', '0', '62', String((idx % 6) + 1), '6', 'CONTINUOUS'].join('\n'))
    .join('\n');

  return [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1009',
    '9', '$DWGCODEPAGE', '3', 'ANSI_1251',
    '9', '$INSUNITS', '70', '4',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', String(layers.length),
    layerTable,
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    entities.join('\n'),
    '0', 'ENDSEC',
    '0', 'EOF',
  ].join('\n');
}

/**
 * Generate a Bazis-Mebelshchik JavaScript macro (.js) that creates parametric panels
 * via Bazis API (AddHorizPanel / AddVertPanel / AddFrontPanel).
 */
export function exportObjectToBazisScript(data: ObjectBlueprintData): string {
  const b = computeObjectBounds(data.parts);
  const lines: string[] = [
    `// Скрипт для БАЗИС-Мебельщик: ${data.name}`,
    `// Запуск: Файл -> Скрипты -> Выполнить скрипт`,
    `// Габариты изделия: ${Math.round(b.w)} x ${Math.round(b.d)} x ${Math.round(b.h)} мм`,
    `Undo.Changing(Model);`,
    `var root = AddBlock(${JSON.stringify(data.name || 'Модуль')});`,
    '',
  ];

  data.parts.forEach((p, idx) => {
    const partName = p.label || `Деталь ${idx + 1}`;
    const x1 = Math.round(p.offsetX - p.width / 2 - b.minX);
    const x2 = Math.round(p.offsetX + p.width / 2 - b.minX);
    const y1 = Math.round(p.offsetY - p.depth / 2 - b.minY);
    const y2 = Math.round(p.offsetY + p.depth / 2 - b.minY);
    const z1 = Math.round(p.offsetZ);
    const z2 = Math.round(p.offsetZ + p.height);

    // Determine panel orientation by thinnest axis
    const minDim = Math.min(p.width, p.depth, p.height);
    lines.push(`// ${idx + 1}. ${partName} (${Math.round(p.width)}x${Math.round(p.depth)}x${Math.round(p.height)} мм)`);
    lines.push(`ActiveMaterial.Make(${JSON.stringify(partName)}, ${Math.round(minDim)});`);

    if (p.height === minDim) {
      // Horizontal panel (shelf, top, bottom)
      lines.push(`var p${idx} = AddHorizPanel(${x1}, ${y1}, ${x2}, ${y2}, ${z1});`);
    } else if (p.width === minDim) {
      // Vertical side panel (left/right wall)
      lines.push(`var p${idx} = AddVertPanel(${z1}, ${y1}, ${z2}, ${y2}, ${x1});`);
    } else {
      // Front/back panel (facade, back wall)
      lines.push(`var p${idx} = AddFrontPanel(${x1}, ${z1}, ${x2}, ${z2}, ${y1});`);
    }
    lines.push(`p${idx}.Name = ${JSON.stringify(partName)};`);
    lines.push(`p${idx}.Owner = root;`);
    lines.push('');
  });

  if (data.holes.length > 0) {
    lines.push(`// Карта присадки (${data.holes.length} отв.) для справки:`);
    data.holes.forEach((h, idx) => {
      lines.push(
        `// ${idx + 1}. ${h.label || 'Отверстие'} | Ось ${h.axis.toUpperCase()} | Ø${h.diameterMm}x${h.depthMm} | X=${Math.round(h.x - b.minX)}, Y=${Math.round(h.y - b.minY)}, Z=${Math.round(h.z)}`
      );
    });
    lines.push('');
  }

  lines.push(`Action.Commit();`);
  return lines.join('\n');
}

/**
 * Generate a semicolon-delimited UTF-8 BOM CSV cutlist & drilling table
 * compatible with Bazis-Raskroy / Bazis-Smeta / Excel.
 */
export function exportObjectToCutlistCsv(data: ObjectBlueprintData): string {
  const b = computeObjectBounds(data.parts);
  const rows: string[] = [
    `Изделие;${data.name};Габариты (мм);${Math.round(b.w)}x${Math.round(b.d)}x${Math.round(b.h)}`,
    '',
    '№;Название детали;Форма;Длина (мм);Ширина (мм);Толщина (мм);Цвет;X (мм);Y (мм);Z (мм)',
  ];

  data.parts.forEach((p, idx) => {
    const dims = [Math.round(p.width), Math.round(p.depth), Math.round(p.height)].sort((a, c) => c - a);
    const shapeTxt = p.shape === 'round' ? 'Цилиндр' : 'Плита';
    rows.push(
      [
        idx + 1,
        p.label || `Деталь ${idx + 1}`,
        shapeTxt,
        dims[0],
        dims[1],
        dims[2],
        p.color || '#cbd5e1',
        Math.round(p.offsetX - b.minX),
        Math.round(p.offsetY - b.minY),
        Math.round(p.offsetZ),
      ].join(';')
    );
  });

  if (data.holes.length > 0) {
    rows.push('');
    rows.push('№;Назначение отверстия;Ось;Диаметр (мм);Глубина (мм);X (мм);Y (мм);Z (мм)');
    data.holes.forEach((h, idx) => {
      rows.push(
        [
          idx + 1,
          h.label || 'Отверстие',
          h.axis.toUpperCase(),
          h.diameterMm,
          h.depthMm,
          Math.round(h.x - b.minX),
          Math.round(h.y - b.minY),
          Math.round(h.z),
        ].join(';')
      );
    });
  }

  return '\uFEFF' + rows.join('\r\n');
}
