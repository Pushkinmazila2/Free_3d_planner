import { describe, expect, it } from 'vitest';
import {
  calculateLedPowerSummary,
  calculateMaterialEstimates,
  computePlanSurfaceAreas,
  DEFAULT_CALCULATOR_CONFIG,
  pickStandardPsuWatts,
  splitLedStripIntoSegments,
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

  it('calculates LED strip PSU wattage with 25% safety reserve', () => {
    const summary = calculateLedPowerSummary(
      [
        {
          id: 'led1',
          label: 'Кухня ниша',
          points: [
            { x: 0, y: 0 },
            { x: 5000, y: 0 },
          ],
          wattsPerMeter: 14.4,
          voltage: 24,
          color: '#fde047',
          pricePerMeter: 450,
        },
      ],
      25
    );
    expect(summary.totalLengthM).toBeCloseTo(5, 2);
    expect(summary.totalRawWatts).toBeCloseTo(72, 1);
    expect(summary.totalRecommendedWatts).toBeCloseTo(90, 1);
    expect(summary.psu24VNominal).toBe(100);
    expect(pickStandardPsuWatts(90)).toBe(100);
    expect(summary.totalCost).toBeCloseTo(2250, 1);
  });

  it('splits a 6m LED strip into 5m + 1m segments based on rollLengthM', () => {
    const segments = splitLedStripIntoSegments({
      id: 'led2',
      label: 'Подсветка потолка',
      points: [
        { x: 0, y: 0 },
        { x: 6000, y: 0 },
      ],
      wattsPerMeter: 14.4,
      voltage: 24,
      color: '#fde047',
      rollLengthM: 5,
    });
    expect(segments).toHaveLength(2);
    expect(segments[0].lengthM).toBe(5);
    expect(segments[1].lengthM).toBe(1);
  });
});
