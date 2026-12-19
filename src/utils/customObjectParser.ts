import { FurnitureCatalogEntry } from '../data/furnitureCatalog';
import { ObjectPart } from '../types/cad';

export const EXTERNAL_AI_OBJECT_PROMPT = `Analyze the image or product URL I provide and extract its real-world physical dimensions, shape, structure, and price (if visible/listed) for a 2D/3D apartment floor plan CAD editor.
Convert all dimensions to integer millimeters (mm). If exact dimensions are not explicitly listed, estimate realistic standard dimensions in mm.

For simple objects, provide top-level widthMm, depthMm, heightMm, shape.
For complex or multi-part objects (e.g. L-shaped sofa, table with legs, bunk bed, kitchen set with upper/lower cabinets, appliances with different heights/shapes), include a "parts" array where each part has its own shape, position offset from object center, elevation from floor (offsetZ), size, and color.

Return ONLY valid JSON (no explanations, no extra text) matching this schema:
{
  "name": "Short object name (2-4 words)",
  "widthMm": 1600,
  "depthMm": 900,
  "heightMm": 750,
  "shape": "rect",
  "color": "#64748b",
  "price": 24990,
  "currency": "RUB",
  "parts": [
    {
      "shape": "rect",
      "offsetX": 0,
      "offsetY": 0,
      "offsetZ": 700,
      "widthMm": 1600,
      "depthMm": 900,
      "heightMm": 50,
      "rotation": 0,
      "color": "#a8a29e"
    }
  ]
}

Rules:
- "widthMm", "depthMm", "heightMm": overall bounding box in integer mm (100..10000)
- "shape": "rect" or "round"
- "color": hex color string (e.g. "#64748b")
- "price": numeric price if present on the image/page, or omit/null if unknown
- "currency": currency code/symbol (e.g. "RUB", "USD", "EUR") if price is present
- "parts" (optional): array of sub-components; "offsetX"/"offsetY" are relative to object center (0,0) in mm, "offsetZ" is height from the floor in mm (>= 0).`;

export interface ParsedCustomObject extends FurnitureCatalogEntry {
  color?: string;
  parts?: ObjectPart[];
  price?: number;
  currency?: string;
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

    // Derive overall bounding box if parts are provided and top-level dims were omitted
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

    results.push({
      symbol: shape,
      label: name || 'Свой объект',
      category: 'Мои объекты',
      width,
      depth,
      height,
      color: mainColor,
      parts,
      price,
      currency,
    });
  }

  if (results.length === 0) {
    throw new Error('JSON не содержит описания объекта');
  }
  return results;
}
