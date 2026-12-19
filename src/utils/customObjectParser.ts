import { FurnitureCatalogEntry } from '../data/furnitureCatalog';

export const EXTERNAL_AI_OBJECT_PROMPT = `Analyze the image or product URL I provide and extract its real-world physical dimensions for a 2D/3D apartment floor plan CAD editor.
Convert all dimensions to integer millimeters (mm). If exact dimensions are not explicitly listed, estimate realistic standard furniture/appliance dimensions in mm.

Return ONLY valid JSON (no explanations, no extra text) matching this exact schema:
{
  "name": "Short object name (2-4 words)",
  "widthMm": 1200,
  "depthMm": 600,
  "heightMm": 750,
  "shape": "rect",
  "color": "#64748b"
}

Rules:
- "widthMm": front width (left-to-right) in millimeters (integer, 100..6000)
- "depthMm": depth (front-to-back) in millimeters (integer, 100..6000)
- "heightMm": total height from floor in millimeters (integer, 50..4000)
- "shape": "rect" for rectangular objects or "round" for circular/oval objects
- "color": hex color string representing the object's main finish`;

export interface ParsedCustomObject extends FurnitureCatalogEntry {
  color?: string;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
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

export function parseCustomObjectJson(raw: string): ParsedCustomObject[] {
  const cleaned = extractJsonString(raw);
  const parsed = JSON.parse(cleaned);
  const list = Array.isArray(parsed) ? parsed : [parsed];

  const results: ParsedCustomObject[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name || obj.label || obj.title || 'Свой объект').trim().slice(0, 48);
    const width = clampInt(obj.widthMm ?? obj.width, 100, 6000, 800);
    const depth = clampInt(obj.depthMm ?? obj.depth ?? obj.lengthMm ?? obj.length, 100, 6000, 600);
    const height = clampInt(obj.heightMm ?? obj.height, 50, 4000, 750);
    const shape = String(obj.shape || 'rect').toLowerCase() === 'round' ? 'custom_round' : 'custom_rect';
    const rawColor = typeof obj.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.color.trim())
      ? obj.color.trim()
      : '#64748b';

    results.push({
      symbol: shape,
      label: name || 'Свой объект',
      category: 'Мои объекты',
      width,
      depth,
      height,
      color: rawColor,
    });
  }

  if (results.length === 0) {
    throw new Error('JSON не содержит описания объекта');
  }
  return results;
}
