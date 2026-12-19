import { describe, expect, it } from 'vitest';
import { EXTERNAL_AI_OBJECT_PROMPT, parseCustomObjectJson } from './customObjectParser';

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
});
