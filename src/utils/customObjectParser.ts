import { FurnitureCatalogEntry } from '../data/furnitureCatalog';
import { DrillHole, ObjectPart } from '../types/cad';
import { uid } from './geometry';

export const EXTERNAL_AI_OBJECT_PROMPT = `Analyze the image or product URL I provide and extract its real-world physical dimensions, shape, structure, and price (if visible/listed) for a 2D/3D apartment floor plan CAD editor.
Convert all dimensions to integer millimeters (mm). If exact dimensions are not explicitly listed, estimate realistic standard dimensions in mm.

1) For furniture/appliances/stairs/elevators (simple or multi-part):
Return ONLY valid JSON matching:
{
  "type": "object",
  "name": "Short object name (2-4 words)",
  "category": "Гостиная",
  "widthMm": 1600,
  "depthMm": 900,
  "heightMm": 750,
  "shape": "rect",
  "color": "#64748b",
  "powerWatts": 1500,
  "price": 24990,
  "currency": "RUB",
  "parts": [
    { "shape": "rect", "offsetX": 0, "offsetY": 0, "offsetZ": 700, "widthMm": 1600, "depthMm": 900, "heightMm": 50, "rotation": 0, "color": "#a8a29e" }
  ]
}
Available categories: "Спальня", "Гостиная", "Кухня", "Санузел", "Хранение и офис", "Лестницы и лифты", "Климат", "Трубы и узлы", "Растения и автополив", "Техника", "Мои объекты".

2) If the item is an LED strip light:
Return ONLY valid JSON matching:
{
  "type": "led",
  "name": "LED Strip Name",
  "lengthMm": 5000,
  "wattsPerMeter": 14.4,
  "voltage": 24,
  "lumensPerMeter": 1400,
  "brightnessPercent": 100,
  "color": "#fde047",
  "pricePerMeter": 450,
  "price": 2250,
  "currency": "RUB"
}

3) If the item is a paint, primer, wallpaper, or baseboard (краска / грунтовка / обои / плинтус):
Return ONLY valid JSON matching:
- Paint or primer:
{
  "type": "material",
  "materialRole": "paint",
  "surface": "walls",
  "name": "Dulux Vinyl Matt",
  "consumptionPerSqM": 0.12,
  "recommendedLayers": 2,
  "packVolume": 5,
  "unit": "л",
  "price": 3200,
  "pricePerUnit": 640,
  "packVariants": [
    { "volume": 1, "price": 850 },
    { "volume": 5, "price": 3200 }
  ],
  "currency": "RUB"
}
- Wallpaper (обои + клей при необходимости):
{
  "type": "material",
  "materialRole": "wallpaper",
  "surface": "walls",
  "name": "Виниловые обои 1.06x10м",
  "rollWidthM": 1.06,
  "rollLengthM": 10.05,
  "patternRepeatMm": 640,
  "needsGlue": true,
  "glueCoverageSqM": 25,
  "gluePackPrice": 450,
  "price": 2400,
  "currency": "RUB"
}
- Baseboard (плинтус):
{
  "type": "material",
  "materialRole": "baseboard",
  "name": "Плинтус МДФ 80мм",
  "plankLengthM": 2.4,
  "heightMm": 80,
  "price": 690,
  "currency": "RUB"
}
(Check the product page for ALL available container/bucket sizes and their prices for paint/primer; for wallpaper extract roll width/length in meters, pattern repeat in mm, roll price, and whether glue is needed).`;

export const CABINET_AI_PROMPT = `Design a detailed kitchen cabinet or modular furniture assembly for a 3D CAD Object Editor, including all structural panels ("parts") and screw/hinge/dowel drilling holes ("holes") in millimeters (mm).

Return ONLY valid JSON matching this schema:
{
  "type": "object",
  "name": "Kitchen Base Cabinet 600",
  "category": "Кухня",
  "color": "#cbd5e1",
  "price": 12500,
  "currency": "RUB",
  "parts": [
    { "shape": "rect", "offsetX": 0, "offsetY": 0, "offsetZ": 100, "widthMm": 600, "depthMm": 560, "heightMm": 16, "color": "#e2e8f0" },
    { "shape": "rect", "offsetX": -292, "offsetY": 0, "offsetZ": 116, "widthMm": 16, "depthMm": 560, "heightMm": 720, "color": "#e2e8f0" },
    { "shape": "rect", "offsetX": 292, "offsetY": 0, "offsetZ": 116, "widthMm": 16, "depthMm": 560, "heightMm": 720, "color": "#e2e8f0" }
  ],
  "holes": [
    { "x": -292, "y": -200, "z": 108, "diameterMm": 7, "depthMm": 50, "axis": "x", "label": "Конфирмат 7x50" },
    { "x": -284, "y": 260, "z": 220, "diameterMm": 35, "depthMm": 12, "axis": "x", "label": "Петля Ø35" }
  ]
}

Rules:
- All coordinates and dimensions are in integer millimeters (mm).
- "offsetZ" and "z" are heights from the floor (0 = floor).
- "axis" for holes is "x", "y", or "z".`;

export interface MaterialPackVariant {
  volume: number;
  price: number;
}

export interface ParsedCustomObject extends FurnitureCatalogEntry {
  kind?: 'object' | 'led' | 'material';
  color?: string;
  parts?: ObjectPart[];
  holes?: DrillHole[];
  powerWatts?: number;
  price?: number;
  currency?: string;
  /** Non-empty when loaded from a shared external Git repository */
  sourceRepoId?: string;
  sourceRepoName?: string;
  // LED-specific fields when kind === 'led'
  lengthMm?: number;
  wattsPerMeter?: number;
  voltage?: 12 | 24;
  lumensPerMeter?: number;
  brightnessPercent?: number;
  pricePerMeter?: number;
  // Material-specific fields when kind === 'material'
  materialRole?: 'paint' | 'primer' | 'wallpaper' | 'baseboard';
  surface?: 'walls' | 'ceiling' | 'floor';
  consumptionPerSqM?: number;
  recommendedLayers?: number;
  packVolume?: number;
  packVariants?: MaterialPackVariant[];
  unit?: string;
  pricePerUnit?: number;
  // Wallpaper fields
  rollWidthM?: number;
  rollLengthM?: number;
  patternRepeatMm?: number;
  needsGlue?: boolean;
  glueCoverageSqM?: number;
  gluePackPrice?: number;
  // Baseboard fields
  plankLengthM?: number;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function parseHexColor(val: unknown, fallback = '#64748b'): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const firstBracket = trimmed.indexOf('[');
  let start = -1;
  if (firstBrace !== -1 && firstBracket !== -1) start = Math.min(firstBrace, firstBracket);
  else start = Math.max(firstBrace, firstBracket);
  if (start > 0) {
    return trimmed.slice(start);
  }
  return trimmed;
}

export function formatPrice(price?: number, currency?: string): string {
  if (price === undefined || !Number.isFinite(price)) return '';
  const formatted = new Intl.NumberFormat('ru-RU').format(Math.round(price));
  const cur = (currency || 'RUB').toUpperCase();
  const sym = cur === 'RUB' ? '₽' : cur === 'USD' ? '$' : cur === 'EUR' ? '€' : cur;
  return `${formatted} ${sym}`;
}

export function parseCustomObjectJson(raw: string): ParsedCustomObject[] {
  const cleaned = extractJsonString(raw);
  const parsed = JSON.parse(cleaned);
  const list = Array.isArray(parsed) ? parsed : [parsed];

  const results: ParsedCustomObject[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name || obj.label || obj.title || 'Свой объект').trim().slice(0, 48);

    let price: number | undefined;
    if (obj.price !== null && obj.price !== undefined && obj.price !== '') {
      const numericPrice = typeof obj.price === 'string'
        ? Number(obj.price.replace(/[^\d.,]/g, '').replace(',', '.'))
        : Number(obj.price);
      if (Number.isFinite(numericPrice) && numericPrice >= 0) {
        price = numericPrice;
      }
    }
    const currency = typeof obj.currency === 'string' && obj.currency.trim()
      ? obj.currency.trim().toUpperCase().slice(0, 6)
      : price !== undefined ? 'RUB' : undefined;

    const rawRole = String(obj.materialRole || '').toLowerCase();
    const isMaterial =
      String(obj.type || '').toLowerCase() === 'material' ||
      rawRole === 'paint' ||
      rawRole === 'primer' ||
      rawRole === 'wallpaper' ||
      rawRole === 'baseboard';

    if (isMaterial) {
      const materialRole: 'paint' | 'primer' | 'wallpaper' | 'baseboard' =
        rawRole === 'primer'
          ? 'primer'
          : rawRole === 'wallpaper'
          ? 'wallpaper'
          : rawRole === 'baseboard'
          ? 'baseboard'
          : 'paint';
      const rawSurface = String(obj.surface || 'walls').toLowerCase();
      const surface: 'walls' | 'ceiling' | 'floor' =
        rawSurface === 'ceiling' ? 'ceiling' : rawSurface === 'floor' ? 'floor' : 'walls';

      if (materialRole === 'wallpaper') {
        const rollWidthM = Math.max(0.2, Number(obj.rollWidthM ?? obj.widthM) || 1.06);
        const rollLengthM = Math.max(1, Number(obj.rollLengthM ?? obj.lengthM) || 10.05);
        const patternRepeatMm = Math.max(0, Number(obj.patternRepeatMm ?? obj.rapportMm) || 0);
        const needsGlue = obj.needsGlue !== undefined ? Boolean(obj.needsGlue) : true;
        const glueCoverageSqM = Math.max(1, Number(obj.glueCoverageSqM) || 25);
        const gluePackPrice = Math.max(0, Number(obj.gluePackPrice) || 450);
        results.push({
          kind: 'material',
          symbol: 'custom_rect',
          label: name || 'Обои',
          category: 'Мои объекты',
          width: 300,
          depth: 300,
          height: 400,
          color: parseHexColor(obj.color, '#e2e8f0'),
          materialRole: 'wallpaper',
          surface: 'walls',
          rollWidthM,
          rollLengthM,
          patternRepeatMm,
          needsGlue,
          glueCoverageSqM,
          gluePackPrice,
          price,
          currency,
        });
        continue;
      }

      if (materialRole === 'baseboard') {
        const plankLengthM = Math.max(0.5, Number(obj.plankLengthM ?? obj.lengthM) || 2.4);
        const heightMm = clampInt(obj.heightMm ?? obj.height, 20, 300, 80);
        results.push({
          kind: 'material',
          symbol: 'custom_rect',
          label: name || 'Плинтус',
          category: 'Мои объекты',
          width: Math.round(plankLengthM * 1000),
          depth: 20,
          height: heightMm,
          color: parseHexColor(obj.color, '#e2e8f0'),
          materialRole: 'baseboard',
          plankLengthM,
          price,
          pricePerUnit: price !== undefined ? Math.round(price / plankLengthM) : undefined,
          currency,
        });
        continue;
      }
      const coverage = Number(obj.coverageSqMPerLiter ?? obj.coverage);
      const consumptionPerSqM =
        obj.consumptionPerSqM !== undefined && Number(obj.consumptionPerSqM) > 0
          ? Number(obj.consumptionPerSqM)
          : Number.isFinite(coverage) && coverage > 0
          ? Number((1 / coverage).toFixed(3))
          : materialRole === 'primer'
          ? 0.15
          : 0.12;
      const recommendedLayers = clampInt(obj.recommendedLayers ?? obj.layers, 1, 10, materialRole === 'primer' ? 1 : 2);
      const packVariants: MaterialPackVariant[] = [];
      if (Array.isArray(obj.packVariants)) {
        for (const pv of obj.packVariants) {
          if (!pv || typeof pv !== 'object') continue;
          const pvo = pv as Record<string, unknown>;
          const v = Number(pvo.volume);
          const p = Number(pvo.price);
          if (Number.isFinite(v) && v > 0 && Number.isFinite(p) && p >= 0) {
            packVariants.push({ volume: v, price: p });
          }
        }
      }
      const packVolume =
        obj.packVolume !== undefined && Number(obj.packVolume) > 0
          ? Number(obj.packVolume)
          : packVariants[0]?.volume;
      if (packVolume && price !== undefined && !packVariants.some((x) => Math.abs(x.volume - packVolume) < 1e-3)) {
        packVariants.push({ volume: packVolume, price });
      }
      packVariants.sort((a, b) => a.volume - b.volume);

      const unit = typeof obj.unit === 'string' && obj.unit.trim() ? obj.unit.trim().slice(0, 8) : 'л';
      const pricePerUnit =
        obj.pricePerUnit !== undefined && Number.isFinite(Number(obj.pricePerUnit))
          ? Math.max(0, Number(obj.pricePerUnit))
          : price !== undefined && packVolume
          ? Math.round(price / packVolume)
          : packVariants[0]
          ? Math.round(packVariants[0].price / packVariants[0].volume)
          : price;

      results.push({
        kind: 'material',
        symbol: 'custom_rect',
        label: name || (materialRole === 'primer' ? 'Грунтовка' : 'Краска'),
        category: 'Мои объекты',
        width: 300,
        depth: 300,
        height: 400,
        color: parseHexColor(obj.color, '#e2e8f0'),
        materialRole,
        surface,
        consumptionPerSqM,
        recommendedLayers,
        packVolume,
        packVariants: packVariants.length > 0 ? packVariants : undefined,
        unit,
        pricePerUnit,
        price,
        currency,
      });
      continue;
    }

    const isLed =
      String(obj.type || '').toLowerCase() === 'led' ||
      String(obj.shape || '').toLowerCase() === 'led' ||
      obj.wattsPerMeter !== undefined;

    if (isLed) {
      const lengthMm = clampInt(obj.lengthMm ?? obj.length, 500, 50000, 4000);
      const wattsPerMeter = Math.max(1, Number(obj.wattsPerMeter) || 14.4);
      const voltage: 12 | 24 = Number(obj.voltage) === 12 ? 12 : 24;
      const lumensPerMeter = obj.lumensPerMeter !== undefined ? clampInt(obj.lumensPerMeter, 50, 10000, 1200) : 1200;
      const brightnessPercent = clampInt(obj.brightnessPercent ?? obj.brightness, 1, 100, 100);
      const pricePerMeter = obj.pricePerMeter !== undefined ? Math.max(0, Number(obj.pricePerMeter) || 0) : undefined;
      const ledColor = parseHexColor(obj.color, '#fde047');

      results.push({
        kind: 'led',
        symbol: 'custom_rect',
        label: name || 'LED-лента',
        category: 'Мои объекты',
        width: lengthMm,
        depth: 40,
        height: 20,
        color: ledColor,
        lengthMm,
        wattsPerMeter,
        voltage,
        lumensPerMeter,
        brightnessPercent,
        pricePerMeter,
        price,
        currency,
      });
      continue;
    }

    const mainColor = parseHexColor(obj.color, '#64748b');

    let parts: ObjectPart[] | undefined;
    if (Array.isArray(obj.parts) && obj.parts.length > 0) {
      const parsedParts: ObjectPart[] = [];
      for (const p of obj.parts) {
        if (!p || typeof p !== 'object') continue;
        const po = p as Record<string, unknown>;
        parsedParts.push({
          shape: String(po.shape || 'rect').toLowerCase() === 'round' ? 'round' : 'rect',
          offsetX: clampInt(po.offsetX ?? po.x, -5000, 5000, 0),
          offsetY: clampInt(po.offsetY ?? po.y, -5000, 5000, 0),
          offsetZ: clampInt(po.offsetZ ?? po.z, 0, 5000, 0),
          width: clampInt(po.widthMm ?? po.width, 30, 8000, 400),
          depth: clampInt(po.depthMm ?? po.depth ?? po.lengthMm ?? po.length, 30, 8000, 400),
          height: clampInt(po.heightMm ?? po.height, 20, 5000, 400),
          rotation: Number.isFinite(Number(po.rotation)) ? Number(po.rotation) : 0,
          color: parseHexColor(po.color, mainColor),
        });
      }
      if (parsedParts.length > 0) parts = parsedParts;
    }

    let width = clampInt(obj.widthMm ?? obj.width, 50, 10000, 800);
    let depth = clampInt(obj.depthMm ?? obj.depth ?? obj.lengthMm ?? obj.length, 50, 10000, 600);
    let height = clampInt(obj.heightMm ?? obj.height, 30, 5000, 750);

    if (parts && parts.length > 0) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, maxZ = 0;
      for (const pt of parts) {
        minX = Math.min(minX, pt.offsetX - pt.width / 2);
        maxX = Math.max(maxX, pt.offsetX + pt.width / 2);
        minY = Math.min(minY, pt.offsetY - pt.depth / 2);
        maxY = Math.max(maxY, pt.offsetY + pt.depth / 2);
        maxZ = Math.max(maxZ, pt.offsetZ + pt.height);
      }
      if (!obj.widthMm && !obj.width) width = Math.max(100, Math.round(maxX - minX));
      if (!obj.depthMm && !obj.depth) depth = Math.max(100, Math.round(maxY - minY));
      if (!obj.heightMm && !obj.height) height = Math.max(50, Math.round(maxZ));
    }

    const shape = String(obj.shape || 'rect').toLowerCase() === 'round' ? 'custom_round' : 'custom_rect';
    const category =
      typeof obj.category === 'string' && obj.category.trim()
        ? obj.category.trim().slice(0, 40)
        : 'Мои объекты';

    let holes: DrillHole[] | undefined;
    if (Array.isArray(obj.holes) && obj.holes.length > 0) {
      const parsedHoles: DrillHole[] = [];
      for (const h of obj.holes) {
        if (!h || typeof h !== 'object') continue;
        const ho = h as Record<string, unknown>;
        const axisRaw = String(ho.axis || 'z').toLowerCase();
        const axis: 'x' | 'y' | 'z' = axisRaw === 'x' ? 'x' : axisRaw === 'y' ? 'y' : 'z';
        parsedHoles.push({
          id: uid('hole'),
          x: clampInt(ho.x, -5000, 5000, 0),
          y: clampInt(ho.y, -5000, 5000, 0),
          z: clampInt(ho.z, 0, 5000, 100),
          diameterMm: clampInt(ho.diameterMm ?? ho.diameter, 2, 100, 7),
          depthMm: clampInt(ho.depthMm ?? ho.depth, 2, 200, 16),
          axis,
          label: typeof ho.label === 'string' ? ho.label.slice(0, 32) : undefined,
        });
      }
      if (parsedHoles.length > 0) holes = parsedHoles;
    }

    const powerWatts =
      obj.powerWatts !== undefined && obj.powerWatts !== null && obj.powerWatts !== ''
        ? Math.max(0, Math.round(Number(obj.powerWatts) || 0))
        : undefined;

    results.push({
      kind: 'object',
      symbol: shape,
      label: name || 'Свой объект',
      category,
      width,
      depth,
      height,
      color: mainColor,
      parts,
      holes,
      powerWatts,
      price,
      currency,
    });
  }

  if (results.length === 0) {
    throw new Error('JSON не содержит описания объекта');
  }
  return results;
}
