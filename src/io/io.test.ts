import { describe, expect, it } from 'vitest';
import { exportToDxf, importFromDxf } from './dxfIO';
import { exportToSvg } from './svgIO';
import { SAMPLE_APARTMENT } from '../data/sampleApartment';
import { DEFAULT_EXPORT_OPTIONS } from '../types/cad';

describe('SVG & DXF round-trip', () => {
  it('exports valid SVG with walls, openings, and furniture', () => {
    const svg = exportToSvg(SAMPLE_APARTMENT);
    expect(svg).toContain('<svg');
    expect(svg).toContain('id="walls"');
    expect(svg).toContain('id="openings"');
    expect(svg).toContain('id="furniture"');
    expect(svg).toContain('Спальня');
  });

  it('exports and re-imports DXF walls and labels', () => {
    const dxf = exportToDxf(SAMPLE_APARTMENT);
    expect(dxf).toContain('SECTION');
    expect(dxf).toContain('WALLS');
    expect(dxf).toContain('EOF');

    const imported = importFromDxf(dxf);
    expect(imported.walls.length).toBeGreaterThanOrEqual(8);
    expect(imported.labels.some((l) => l.text === 'Спальня')).toBe(true);
  });

  it('respects ExportOptions visibility toggles in SVG', () => {
    const svgNoFurn = exportToSvg(SAMPLE_APARTMENT, {
      ...DEFAULT_EXPORT_OPTIONS,
      showFurniture: false,
      showLabels: false,
    });
    expect(svgNoFurn).not.toContain('id="furniture"');
    expect(svgNoFurn).not.toContain('Спальня');
  });
});
