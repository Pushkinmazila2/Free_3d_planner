import { describe, expect, it } from 'vitest';
import {
  computeNearestClearances,
  computeRelativeWallAngle,
  detectRooms,
  formatLength,
  getFurnitureAabb,
  getRoomContents,
  snapPoint,
} from './geometry';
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

  it('snaps to existing wall segment (T-junction)', () => {
    const walls: Wall[] = [
      { id: 'w1', x1: 0, y1: 1000, x2: 5000, y2: 1000, thickness: 150, height: 2700 },
    ];
    const res = snapPoint({ x: 2500, y: 1050 }, walls, {
      snapGrid: true,
      gridSizeMm: 100,
      snapEndpoints: true,
      endpointRadiusMm: 150,
    });
    expect(res.snappedTo).toBe('wall');
    expect(res.point).toEqual({ x: 2500, y: 1000 });
  });

  it('computes relative wall angle to adjacent wall', () => {
    const walls: Wall[] = [
      { id: 'w1', x1: 0, y1: 0, x2: 4000, y2: 0, thickness: 150, height: 2700 },
    ];
    const rel = computeRelativeWallAngle({ x: 4000, y: 0 }, { x: 4000, y: 2500 }, walls);
    expect(rel.isRelative).toBe(true);
    expect(rel.angleDeg).toBeCloseTo(90, 1);
  });

  it('computes nearest straight-line clearances to walls and furniture', () => {
    const bed = SAMPLE_APARTMENT.furniture[0];
    const rays = computeNearestClearances(
      getFurnitureAabb(bed),
      SAMPLE_APARTMENT.walls,
      SAMPLE_APARTMENT.furniture,
      bed.id
    );
    expect(rays.length).toBeGreaterThanOrEqual(2);
    expect(rays.every((r) => r.distanceMm > 0)).toBe(true);
  });

  it('lists furniture objects inside each detected room', () => {
    const rooms = detectRooms(SAMPLE_APARTMENT.walls);
    const allMatched = rooms.flatMap((r) => getRoomContents(r, SAMPLE_APARTMENT.furniture, SAMPLE_APARTMENT.labels).items);
    expect(allMatched.length).toBe(SAMPLE_APARTMENT.furniture.length);
  });
});
