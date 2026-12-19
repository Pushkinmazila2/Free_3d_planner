import { describe, expect, it } from 'vitest';
import {
  calculateMaterialEstimates,
  computePlanSurfaceAreas,
  DEFAULT_CALCULATOR_CONFIG,
} from './materialCalculator';
import { SAMPLE_APARTMENT } from '../data/sampleApartment';
import { detectRooms } from './geometry';

describe('materialCalculator', () => {
  it('computes floor, ceiling, and net wall areas subtracting openings', () => {
    const rooms = detectRooms(SAMPLE_APARTMENT.walls);
    const areas = computePlanSurfaceAreas(SAMPLE_APARTMENT, rooms);
    expect(areas.floorAreaSqM).toBeCloseTo(58.5, 1);
    expect(areas.ceilingAreaSqM).toBeCloseTo(58.5, 1);
    expect(areas.openingsAreaSqM).toBeGreaterThan(0);
    expect(areas.netWallAreaSqM).toBeLessThan(areas.grossWallAreaSqM);
  });

  it('calculates primer liters and total cost based on area and layers', () => {
    const rooms = detectRooms(SAMPLE_APARTMENT.walls);
    const summary = calculateMaterialEstimates(SAMPLE_APARTMENT, rooms, DEFAULT_CALCULATOR_CONFIG);
    expect(summary.totalPrimerLiters).toBeGreaterThan(0);
    expect(summary.totalPrimerCost).toBeGreaterThan(0);
    expect(summary.totalMaterialsCost).toBeCloseTo(
      summary.totalPrimerCost + summary.totalFinishCost,
      2
    );
  });
});
