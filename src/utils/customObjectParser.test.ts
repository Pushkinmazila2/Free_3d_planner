import { describe, expect, it } from 'vitest';
import { EXTERNAL_AI_OBJECT_PROMPT, formatPrice, parseCustomObjectJson } from './customObjectParser';

describe('customObjectParser', () => {
  it('contains clear English instructions for external AI', () => {
    expect(EXTERNAL_AI_OBJECT_PROMPT).toContain('widthMm');
    expect(EXTERNAL_AI_OBJECT_PROMPT).toContain('depthMm');
    expect(EXTERNAL_AI_OBJECT_PROMPT).toContain('heightMm');
    expect(EXTERNAL_AI_OBJECT_PROMPT).toContain('Return ONLY valid JSON');
  });

  it('parses fenced markdown JSON from external AI', () => {
    const raw = 'Here is the object:\n```json\n{"name": "Coffee Table", "widthMm": 1100, "depthMm": 600, "heightMm": 450, "shape": "round", "color": "#a8a29e"}\n```';
    const items = parseCustomObjectJson(raw);
    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('Coffee Table');
    expect(items[0].width).toBe(1100);
    expect(items[0].depth).toBe(600);
    expect(items[0].height).toBe(450);
    expect(items[0].symbol).toBe('custom_round');
    expect(items[0].color).toBe('#a8a29e');
  });

  it('parses compound multi-part objects with elevations and price', () => {
    const raw = JSON.stringify({
      name: 'Kitchen Island Set',
      price: 89500,
      currency: 'RUB',
      parts: [
        { shape: 'rect', offsetX: 0, offsetY: 0, offsetZ: 0, widthMm: 2000, depthMm: 900, heightMm: 850, color: '#334155' },
        { shape: 'round', offsetX: -600, offsetY: 200, offsetZ: 850, widthMm: 450, depthMm: 450, heightMm: 300, color: '#94a3b8' },
      ],
    });
    const items = parseCustomObjectJson(raw);
    expect(items).toHaveLength(1);
    expect(items[0].parts).toHaveLength(2);
    expect(items[0].width).toBe(2000);
    expect(items[0].height).toBe(1150);
    expect(items[0].price).toBe(89500);
    expect(items[0].currency).toBe('RUB');
    expect(formatPrice(items[0].price, items[0].currency)).toContain('₽');
  });
});
