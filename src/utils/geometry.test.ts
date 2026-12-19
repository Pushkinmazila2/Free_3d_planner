import { describe, expect, it } from 'vitest';
import {
  collectAutoDimensionRays,
  computeNearestClearances,
  computeOpeningWallDistances,
  computeRelativeWallAngle,
  detectRooms,
  formatLength,
  getFurnitureAabb,
  getRoomContents,
  getSplitWallSegments,
  recomputeOpeningsForUpdatedWalls,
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

  it('computes distances from door/window edges to adjacent wall corners', () => {
    const wall = { id: 'w1', x1: 0, y1: 0, x2: 4000, y2: 0, thickness: 150, height: 2700 };
    const door = { id: 'd1', wallId: 'w1', type: 'door' as const, offset: 0.5, width: 1000, height: 2100, sillHeight: 0, swingDir: 1 as const };
    const rays = computeOpeningWallDistances(door, wall);
    expect(rays).toHaveLength(2);
    expect(rays[0].distanceMm).toBe(1500);
    expect(rays[1].distanceMm).toBe(1500);
  });

  it('collects auto dimension rays according to export options', () => {
    const rays = collectAutoDimensionRays(
      SAMPLE_APARTMENT.walls,
      SAMPLE_APARTMENT.openings,
      SAMPLE_APARTMENT.furniture,
      { showWallLengths: true, showOpeningDistances: true, showFurnitureClearances: false }
    );
    expect(rays.length).toBeGreaterThan(SAMPLE_APARTMENT.walls.length);
  });

  it('keeps door position and width unchanged when host wall is resized', () => {
    const oldWalls: Wall[] = [
      { id: 'w1', x1: 0, y1: 0, x2: 4000, y2: 0, thickness: 150, height: 2700 },
    ];
    const nextWalls: Wall[] = [
      { id: 'w1', x1: 0, y1: 0, x2: 6000, y2: 0, thickness: 150, height: 2700 },
    ];
    // Door centered at x = 1000mm (offset 0.25 of 4000mm), width 900mm
    const openings = [
      { id: 'd1', wallId: 'w1', type: 'door' as const, offset: 0.25, width: 900, height: 2100, sillHeight: 0, swingDir: 1 as const },
    ];
    const updated = recomputeOpeningsForUpdatedWalls(oldWalls, nextWalls, openings);
    expect(updated[0].width).toBe(900);
    // Center in world coords should remain 1000mm -> 1000 / 6000 = 1/6
    expect(updated[0].offset * 6000).toBeCloseTo(1000, 1);
  });

  it('keeps adjacent rooms separate even with T-junctions or overlapping walls', () => {
    const walls: Wall[] = [
      // Room 1: 0..4000 x 0..3000
      { id: 'w1', x1: 0, y1: 0, x2: 4000, y2: 0, thickness: 150, height: 2700 },
      { id: 'w2', x1: 4000, y1: 0, x2: 4000, y2: 3000, thickness: 150, height: 2700 },
      { id: 'w3', x1: 4000, y1: 3000, x2: 0, y2: 3000, thickness: 150, height: 2700 },
      { id: 'w4', x1: 0, y1: 3000, x2: 0, y2: 0, thickness: 150, height: 2700 },
      // Room 2 sharing right wall via T-junction (4000..7000 x 0..2000)
      { id: 'w5', x1: 4000, y1: 0, x2: 7000, y2: 0, thickness: 150, height: 2700 },
      { id: 'w6', x1: 7000, y1: 0, x2: 7000, y2: 2000, thickness: 150, height: 2700 },
      { id: 'w7', x1: 7000, y1: 2000, x2: 4000, y2: 2000, thickness: 150, height: 2700 },
    ];
    const rooms = detectRooms(walls);
    expect(rooms).toHaveLength(2);
    const areas = rooms.map((r) => r.areaSqM).sort((a, b) => a - b);
    expect(areas[0]).toBeCloseTo(6, 1);
    expect(areas[1]).toBeCloseTo(12, 1);
  });

  it('detects two separate rooms placed next to each other without shared wall', () => {
    const walls: Wall[] = [
      // Room 1
      { id: 'a1', x1: 0, y1: 0, x2: 3000, y2: 0, thickness: 150, height: 2700 },
      { id: 'a2', x1: 3000, y1: 0, x2: 3000, y2: 3000, thickness: 150, height: 2700 },
      { id: 'a3', x1: 3000, y1: 3000, x2: 0, y2: 3000, thickness: 150, height: 2700 },
      { id: 'a4', x1: 0, y1: 3000, x2: 0, y2: 0, thickness: 150, height: 2700 },
      // Room 2 (200mm gap, no shared wall)
      { id: 'b1', x1: 3200, y1: 0, x2: 6200, y2: 0, thickness: 150, height: 2700 },
      { id: 'b2', x1: 6200, y1: 0, x2: 6200, y2: 3000, thickness: 150, height: 2700 },
      { id: 'b3', x1: 6200, y1: 3000, x2: 3200, y2: 3000, thickness: 150, height: 2700 },
      { id: 'b4', x1: 3200, y1: 3000, x2: 3200, y2: 0, thickness: 150, height: 2700 },
    ];
    const rooms = detectRooms(walls);
    expect(rooms).toHaveLength(2);
    expect(rooms[0].areaSqM).toBeCloseTo(9, 1);
    expect(rooms[1].areaSqM).toBeCloseTo(9, 1);
  });

  it('splits intersecting wall into two measured segments', () => {
    const walls: Wall[] = [
      { id: 'w1', x1: 0, y1: 0, x2: 9000, y2: 0, thickness: 150, height: 2700 },
      { id: 'w2', x1: 3800, y1: 0, x2: 3800, y2: 4000, thickness: 150, height: 2700 },
    ];
    const segs = getSplitWallSegments(walls).filter((s) => s.wallId === 'w1');
    expect(segs).toHaveLength(2);
    expect(Math.hypot(segs[0].x2 - segs[0].x1, segs[0].y2 - segs[0].y1)).toBeCloseTo(3800, 0);
    expect(Math.hypot(segs[1].x2 - segs[1].x1, segs[1].y2 - segs[1].y1)).toBeCloseTo(5200, 0);
  });
});
