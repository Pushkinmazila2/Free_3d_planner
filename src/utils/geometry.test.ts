import { describe, expect, it } from 'vitest';
import { detectRooms, formatLength, snapPoint } from './geometry';
import { SAMPLE_APARTMENT } from '../data/sampleApartment';
import { Wall } from '../types/cad';

describe('geometry utilities', () => {
  it('detects closed rooms in sample apartment', () => {
    const rooms = detectRooms(SAMPLE_APARTMENT.walls);
    expect(rooms.length).toBeGreaterThanOrEqual(3);
    const totalArea = rooms.reduce((acc, r) => acc + r.areaSqM, 0);
    // 9m * 6.5m = 58.5 m²
    expect(totalArea).toBeCloseTo(58.5, 1);
  });

  it('snaps to nearby wall endpoint', () => {
    const walls: Wall[] = [
      { id: 'w1', x1: 1000, y1: 1000, x2: 5000, y2: 1000, thickness: 150, height: 2700 },
    ];
    const res = snapPoint({ x: 1040, y: 1030 }, walls, {
      snapGrid: true,
      gridSizeMm: 100,
      snapEndpoints: true,
      endpointRadiusMm: 150,
    });
    expect(res.snappedTo).toBe('endpoint');
    expect(res.point).toEqual({ x: 1000, y: 1000 });
  });

  it('formats lengths across unit systems', () => {
    expect(formatLength(3500, 'mm')).toBe('3500 мм');
    expect(formatLength(3500, 'cm')).toBe('350 см');
    expect(formatLength(3500, 'm')).toBe('3.50 м');
  });
});
