import { DEFAULT_EXPORT_OPTIONS, ExportOptions, FloorPlanState, Point, TextLabel, Wall } from '../types/cad';
import { collectAutoDimensionRays, formatLength, getOpeningWorldGeometry, uid, wallLength } from '../utils/geometry';

function dxfLine(layer: string, x1: number, y1: number, x2: number, y2: number): string {
  // Invert Y for standard CAD Y-up coordinate system
  return [
    '0', 'LINE',
    '8', layer,
    '10', x1.toFixed(2),
    '20', (-y1).toFixed(2),
    '30', '0.0',
    '11', x2.toFixed(2),
    '21', (-y2).toFixed(2),
    '31', '0.0',
  ].join('\n');
}

function encodeDxfUnicode(txt: string): string {
  return txt.replace(/[^\x20-\x7E]/g, (ch) => {
    const hex = ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
    return `\\U+${hex}`;
  });
}

function decodeDxfUnicode(txt: string): string {
  return txt.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function dxfText(layer: string, x: number, y: number, text: string, height = 180): string {
  return [
    '0', 'TEXT',
    '8', layer,
    '10', x.toFixed(2),
    '20', (-y).toFixed(2),
    '30', '0.0',
    '40', height.toFixed(1),
    '1', encodeDxfUnicode(text),
  ].join('\n');
}

export function exportToDxf(
  plan: FloorPlanState,
  options: ExportOptions = DEFAULT_EXPORT_OPTIONS
): string {
  const entities: string[] = [];

  // Walls as double-line architectural walls on WALLS layer
  if (options.showWalls) {
    for (const w of plan.walls) {
      const len = wallLength(w);
      if (len < 1) continue;
      const ux = (w.x2 - w.x1) / len;
      const uy = (w.y2 - w.y1) / len;
      const nx = (-uy * w.thickness) / 2;
      const ny = (ux * w.thickness) / 2;
      entities.push(dxfLine('WALLS', w.x1 + nx, w.y1 + ny, w.x2 + nx, w.y2 + ny));
      entities.push(dxfLine('WALLS', w.x1 - nx, w.y1 - ny, w.x2 - nx, w.y2 - ny));
      entities.push(dxfLine('WALLS', w.x1 + nx, w.y1 + ny, w.x1 - nx, w.y1 - ny));
      entities.push(dxfLine('WALLS', w.x2 + nx, w.y2 + ny, w.x2 - nx, w.y2 - ny));
    }
  }

  // Openings
  if (options.showOpenings) {
    for (const op of plan.openings) {
      const wall = plan.walls.find((w) => w.id === op.wallId);
      if (!wall) continue;
      const g = getOpeningWorldGeometry(op, wall);
      const layer = op.type === 'door' ? 'DOORS' : 'WINDOWS';
      entities.push(dxfLine(layer, g.p1.x, g.p1.y, g.p2.x, g.p2.y));
      if (op.type === 'door') {
        const hinge = op.flipHinge ? g.p2 : g.p1;
        const openEnd: Point = {
          x: hinge.x + g.nx * op.width * op.swingDir,
          y: hinge.y + g.ny * op.width * op.swingDir,
        };
        entities.push(dxfLine(layer, hinge.x, hinge.y, openEnd.x, openEnd.y));
      }
    }
  }

  // Furniture bounding boxes
  if (options.showFurniture) {
    for (const f of plan.furniture) {
      const rad = (f.rotation * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const hw = f.width / 2;
      const hd = f.depth / 2;
      const corners: Point[] = [
        { x: -hw, y: -hd },
        { x: hw, y: -hd },
        { x: hw, y: hd },
        { x: -hw, y: hd },
      ].map((c) => ({
        x: f.x + c.x * cos - c.y * sin,
        y: f.y + c.x * sin + c.y * cos,
      }));
      for (let i = 0; i < 4; i++) {
        const a = corners[i];
        const b = corners[(i + 1) % 4];
        entities.push(dxfLine('FURNITURE', a.x, a.y, b.x, b.y));
      }
      entities.push(dxfText('FURNITURE', f.x, f.y, f.label, 120));
    }
  }

  // Dimensions (manual + auto)
  if (options.showManualDimensions) {
    for (const d of plan.dimensions) {
      const len = wallLength(d);
      if (len < 1) continue;
      const nx = -(d.y2 - d.y1) / len;
      const ny = (d.x2 - d.x1) / len;
      const ax = d.x1 + nx * d.offset;
      const ay = d.y1 + ny * d.offset;
      const bx = d.x2 + nx * d.offset;
      const by = d.y2 + ny * d.offset;
      entities.push(dxfLine('DIMENSIONS', ax, ay, bx, by));
      entities.push(dxfText('DIMENSIONS', (ax + bx) / 2, (ay + by) / 2 - 60, formatLength(len, plan.units), 140));
    }
  }
  const autoRays = collectAutoDimensionRays(plan.walls, plan.openings, plan.furniture, options);
  for (const r of autoRays) {
    entities.push(dxfLine('DIMENSIONS', r.from.x, r.from.y, r.to.x, r.to.y));
    entities.push(dxfText('DIMENSIONS', (r.from.x + r.to.x) / 2, (r.from.y + r.to.y) / 2 - 40, formatLength(r.distanceMm, plan.units), 120));
  }

  // Labels
  if (options.showLabels) {
    for (const l of plan.labels) {
      entities.push(dxfText('TEXT', l.x, l.y, l.text, 200));
    }
  }

  const layers = ['WALLS', 'DOORS', 'WINDOWS', 'FURNITURE', 'DIMENSIONS', 'TEXT'];
  const layerTable = layers
    .map((name, idx) =>
      ['0', 'LAYER', '2', name, '70', '0', '62', String((idx % 6) + 1), '6', 'CONTINUOUS'].join('\n')
    )
    .join('\n');

  return [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1009',
    '9', '$DWGCODEPAGE', '3', 'ANSI_1251',
    '9', '$INSUNITS', '70', '4', // 4 = millimeters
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

export function importFromDxf(dxfText: string): { walls: Wall[]; labels: TextLabel[] } {
  const rawLines = dxfText.replace(/\r\n/g, '\n').split('\n');
  const pairs: Array<{ code: number; val: string }> = [];
  for (let i = 0; i + 1 < rawLines.length; i += 2) {
    const code = parseInt(rawLines[i].trim(), 10);
    const val = rawLines[i + 1].trim();
    if (!Number.isNaN(code)) {
      pairs.push({ code, val });
    }
  }

  let inEntities = false;
  let currentType = '';
  let currentLayer = '';
  let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
  let textVal = '';
  let polyPts: Point[] = [];
  let polyClosed = false;
  let insUnits = 4; // default mm

  const rawSegs: Array<{ a: Point; b: Point; layer: string }> = [];
  const rawLabels: TextLabel[] = [];

  const flushEntity = () => {
    if (currentType === 'LINE') {
      if (Math.hypot(x2 - x1, y2 - y1) > 1e-3) {
        rawSegs.push({ a: { x: x1, y: -y1 }, b: { x: x2, y: -y2 }, layer: currentLayer });
      }
    } else if (currentType === 'LWPOLYLINE' && polyPts.length >= 2) {
      for (let i = 0; i < polyPts.length - 1; i++) {
        rawSegs.push({ a: polyPts[i], b: polyPts[i + 1], layer: currentLayer });
      }
      if (polyClosed && polyPts.length > 2) {
        rawSegs.push({ a: polyPts[polyPts.length - 1], b: polyPts[0], layer: currentLayer });
      }
    } else if ((currentType === 'TEXT' || currentType === 'MTEXT') && textVal.trim()) {
      rawLabels.push({ id: uid('lbl'), x: x1, y: -y1, text: decodeDxfUnicode(textVal.trim()) });
    }
    currentType = '';
    currentLayer = '';
    x1 = y1 = x2 = y2 = 0;
    textVal = '';
    polyPts = [];
    polyClosed = false;
  };

  for (let i = 0; i < pairs.length; i++) {
    const { code, val } = pairs[i];
    if (code === 9 && val === '$INSUNITS' && i + 1 < pairs.length) {
      insUnits = parseInt(pairs[i + 1].val, 10) || 4;
    }
    if (code === 2 && val === 'ENTITIES') {
      inEntities = true;
      continue;
    }
    if (inEntities && code === 0 && val === 'ENDSEC') {
      flushEntity();
      break;
    }
    if (!inEntities) continue;

    if (code === 0) {
      flushEntity();
      currentType = val;
      continue;
    }
    if (code === 8) currentLayer = val.toUpperCase();

    if (currentType === 'LINE' || currentType === 'TEXT' || currentType === 'MTEXT') {
      if (code === 10) x1 = parseFloat(val) || 0;
      else if (code === 20) y1 = parseFloat(val) || 0;
      else if (code === 11) x2 = parseFloat(val) || 0;
      else if (code === 21) y2 = parseFloat(val) || 0;
      else if (code === 1) textVal = val;
    } else if (currentType === 'LWPOLYLINE') {
      if (code === 70) polyClosed = (parseInt(val, 10) & 1) === 1;
      else if (code === 10) polyPts.push({ x: parseFloat(val) || 0, y: 0 });
      else if (code === 20 && polyPts.length > 0) polyPts[polyPts.length - 1].y = -(parseFloat(val) || 0);
    }
  }

  // Filter out non-wall decorative layers if we have WALLS
  const hasWallLayer = rawSegs.some((s) => s.layer.includes('WALL'));
  const filtered = hasWallLayer
    ? rawSegs.filter((s) => s.layer.includes('WALL') || s.layer === '' || s.layer === '0')
    : rawSegs;

  // Unit conversion to mm
  let scale = 1;
  if (insUnits === 6) scale = 1000; // meters
  else if (insUnits === 5) scale = 10; // cm
  else if (insUnits === 1) scale = 25.4; // inches
  else if (insUnits === 2) scale = 304.8; // feet
  else {
    // Heuristic: if max extent < 50, likely meters
    let minX = Infinity, maxX = -Infinity;
    for (const s of filtered) {
      minX = Math.min(minX, s.a.x, s.b.x);
      maxX = Math.max(maxX, s.a.x, s.b.x);
    }
    if (Number.isFinite(minX) && maxX - minX > 0 && maxX - minX < 60) {
      scale = 1000;
    }
  }

  // Deduplicate identical segments
  const walls: Wall[] = [];
  const seen = new Set<string>();
  for (const s of filtered) {
    const ax = Math.round(s.a.x * scale);
    const ay = Math.round(s.a.y * scale);
    const bx = Math.round(s.b.x * scale);
    const by = Math.round(s.b.y * scale);
    if (Math.hypot(bx - ax, by - ay) < 50) continue;
    const key1 = `${ax},${ay}-${bx},${by}`;
    const key2 = `${bx},${by}-${ax},${ay}`;
    if (seen.has(key1) || seen.has(key2)) continue;
    seen.add(key1);
    walls.push({
      id: uid('w'),
      x1: ax,
      y1: ay,
      x2: bx,
      y2: by,
      thickness: 150,
      height: 2700,
    });
  }

  const labels: TextLabel[] = rawLabels.map((l) => ({
    ...l,
    x: Math.round(l.x * scale),
    y: Math.round(l.y * scale),
  }));

  return { walls, labels };
}
