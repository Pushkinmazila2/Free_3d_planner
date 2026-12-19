import { DetectedRoom, FloorPlanState, LedStrip } from '../types/cad';
import { getOpeningWorldGeometry, pointInPolygon, wallLength } from './geometry';

export type CalculatorScope =
  | { mode: 'all' }
  | { mode: 'room'; roomId: string }
  | { mode: 'wall'; wallId: string; bothSides: boolean };

export type SurfaceKind = 'walls' | 'ceiling' | 'floor';

export interface SurfaceMaterialConfig {
  enabled: boolean;
  label: string;
  primerLayers: number;
  primerConsumptionPerSqM: number; // liters per m² per layer
  primerPricePerUnit: number; // currency per liter
  primerPackVolume?: number; // liters per bucket/can
  finishName: string;
  finishUnit: string; // e.g. 'л' or 'м²'
  finishLayers: number;
  finishConsumptionPerSqM: number; // units per m² per layer
  finishPricePerUnit: number; // currency per unit
  finishPackVolume?: number; // units per bucket/pack
}

export type CalculatorConfig = Record<SurfaceKind, SurfaceMaterialConfig>;

export const DEFAULT_CALCULATOR_CONFIG: CalculatorConfig = {
  walls: {
    enabled: true,
    label: 'Стены',
    primerLayers: 2,
    primerConsumptionPerSqM: 0.15,
    primerPricePerUnit: 120,
    finishName: 'Краска / штукатурка',
    finishUnit: 'л',
    finishLayers: 2,
    finishConsumptionPerSqM: 0.12,
    finishPricePerUnit: 650,
  },
  ceiling: {
    enabled: true,
    label: 'Потолок',
    primerLayers: 1,
    primerConsumptionPerSqM: 0.15,
    primerPricePerUnit: 120,
    finishName: 'Краска потолочная',
    finishUnit: 'л',
    finishLayers: 2,
    finishConsumptionPerSqM: 0.11,
    finishPricePerUnit: 580,
  },
  floor: {
    enabled: true,
    label: 'Пол',
    primerLayers: 1,
    primerConsumptionPerSqM: 0.2,
    primerPricePerUnit: 140,
    finishName: 'Напольное покрытие (с запасом)',
    finishUnit: 'м²',
    finishLayers: 1,
    finishConsumptionPerSqM: 1.08,
    finishPricePerUnit: 1450,
  },
};

export interface PlanSurfaceAreas {
  floorAreaSqM: number;
  ceilingAreaSqM: number;
  grossWallAreaSqM: number;
  openingsAreaSqM: number;
  netWallAreaSqM: number;
}

export function computePlanSurfaceAreas(
  plan: FloorPlanState,
  rooms: DetectedRoom[],
  scope: CalculatorScope = { mode: 'all' }
): PlanSurfaceAreas {
  const avgWallHeightM =
    plan.walls.length > 0
      ? plan.walls.reduce((s, w) => s + w.height, 0) / plan.walls.length / 1000
      : 2.7;

  if (scope.mode === 'wall') {
    const wall = plan.walls.find((w) => w.id === scope.wallId);
    if (!wall) {
      return { floorAreaSqM: 0, ceilingAreaSqM: 0, grossWallAreaSqM: 0, openingsAreaSqM: 0, netWallAreaSqM: 0 };
    }
    const sides = scope.bothSides ? 2 : 1;
    const grossWallAreaSqM = (wallLength(wall) / 1000) * (wall.height / 1000) * sides;
    const openingsAreaSqM =
      plan.openings
        .filter((op) => op.wallId === wall.id)
        .reduce((sum, op) => sum + (op.width / 1000) * (op.height / 1000), 0) * sides;
    return {
      floorAreaSqM: 0,
      ceilingAreaSqM: 0,
      grossWallAreaSqM,
      openingsAreaSqM,
      netWallAreaSqM: Math.max(0, grossWallAreaSqM - openingsAreaSqM),
    };
  }

  if (scope.mode === 'room') {
    const room = rooms.find((r) => r.id === scope.roomId);
    if (!room) {
      return { floorAreaSqM: 0, ceilingAreaSqM: 0, grossWallAreaSqM: 0, openingsAreaSqM: 0, netWallAreaSqM: 0 };
    }
    const grossWallAreaSqM = room.perimeterM * avgWallHeightM;
    // Subtract openings that sit on walls adjacent to this room (within 300mm of room polygon)
    const openingsAreaSqM = plan.openings.reduce((sum, op) => {
      const w = plan.walls.find((x) => x.id === op.wallId);
      if (!w) return sum;
      const g = getOpeningWorldGeometry(op, w);
      const probeA = { x: g.cx + g.nx * 250, y: g.cy + g.ny * 250 };
      const probeB = { x: g.cx - g.nx * 250, y: g.cy - g.ny * 250 };
      if (pointInPolygon(probeA, room.points) || pointInPolygon(probeB, room.points)) {
        return sum + (op.width / 1000) * (op.height / 1000);
      }
      return sum;
    }, 0);
    return {
      floorAreaSqM: room.areaSqM,
      ceilingAreaSqM: room.areaSqM,
      grossWallAreaSqM,
      openingsAreaSqM,
      netWallAreaSqM: Math.max(0, grossWallAreaSqM - openingsAreaSqM),
    };
  }

  const floorAreaSqM = rooms.reduce((sum, r) => sum + r.areaSqM, 0);
  const ceilingAreaSqM = floorAreaSqM;

  let grossWallAreaSqM = 0;
  if (rooms.length > 0) {
    grossWallAreaSqM = rooms.reduce((sum, r) => sum + r.perimeterM * avgWallHeightM, 0);
  } else {
    grossWallAreaSqM = plan.walls.reduce(
      (sum, w) => sum + (wallLength(w) / 1000) * (w.height / 1000),
      0
    );
  }

  const openingsAreaSqM = plan.openings.reduce(
    (sum, op) => sum + (op.width / 1000) * (op.height / 1000),
    0
  );

  const netWallAreaSqM = Math.max(0, grossWallAreaSqM - openingsAreaSqM);

  return {
    floorAreaSqM,
    ceilingAreaSqM,
    grossWallAreaSqM,
    openingsAreaSqM,
    netWallAreaSqM,
  };
}

export interface SurfaceCostResult {
  kind: SurfaceKind;
  label: string;
  enabled: boolean;
  areaSqM: number;
  primerAmount: number; // liters
  primerCost: number;
  primerPacks?: number;
  primerRemainder?: number;
  finishAmount: number;
  finishCost: number;
  finishPacks?: number;
  finishRemainder?: number;
  totalCost: number;
}

export interface CalculatorSummary {
  areas: PlanSurfaceAreas;
  surfaces: SurfaceCostResult[];
  totalPrimerLiters: number;
  totalPrimerCost: number;
  totalFinishCost: number;
  totalMaterialsCost: number;
  totalFurnitureCost: number;
  grandTotalCost: number;
}

export function calculateMaterialEstimates(
  plan: FloorPlanState,
  rooms: DetectedRoom[],
  config: CalculatorConfig,
  scope: CalculatorScope = { mode: 'all' }
): CalculatorSummary {
  const areas = computePlanSurfaceAreas(plan, rooms, scope);
  const areaByKind: Record<SurfaceKind, number> = {
    walls: areas.netWallAreaSqM,
    ceiling: areas.ceilingAreaSqM,
    floor: areas.floorAreaSqM,
  };

  const surfaces: SurfaceCostResult[] = (['walls', 'ceiling', 'floor'] as SurfaceKind[]).map(
    (kind) => {
      const cfg = config[kind];
      const area = cfg.enabled ? areaByKind[kind] : 0;
      const primerAmount = area * cfg.primerLayers * cfg.primerConsumptionPerSqM;
      const primerCost = primerAmount * cfg.primerPricePerUnit;
      const primerPacks =
        cfg.primerPackVolume && cfg.primerPackVolume > 0 && primerAmount > 0
          ? Math.ceil(primerAmount / cfg.primerPackVolume)
          : undefined;
      const primerRemainder =
        primerPacks !== undefined && cfg.primerPackVolume
          ? Math.max(0, primerPacks * cfg.primerPackVolume - primerAmount)
          : undefined;

      const finishAmount = area * cfg.finishLayers * cfg.finishConsumptionPerSqM;
      const finishCost = finishAmount * cfg.finishPricePerUnit;
      const finishPacks =
        cfg.finishPackVolume && cfg.finishPackVolume > 0 && finishAmount > 0
          ? Math.ceil(finishAmount / cfg.finishPackVolume)
          : undefined;
      const finishRemainder =
        finishPacks !== undefined && cfg.finishPackVolume
          ? Math.max(0, finishPacks * cfg.finishPackVolume - finishAmount)
          : undefined;

      return {
        kind,
        label: cfg.label,
        enabled: cfg.enabled,
        areaSqM: area,
        primerAmount,
        primerCost,
        primerPacks,
        primerRemainder,
        finishAmount,
        finishCost,
        finishPacks,
        finishRemainder,
        totalCost: primerCost + finishCost,
      };
    }
  );

  const totalPrimerLiters = surfaces.reduce((s, x) => s + x.primerAmount, 0);
  const totalPrimerCost = surfaces.reduce((s, x) => s + x.primerCost, 0);
  const totalFinishCost = surfaces.reduce((s, x) => s + x.finishCost, 0);
  const totalMaterialsCost = totalPrimerCost + totalFinishCost;
  const totalFurnitureCost = plan.furniture.reduce((s, f) => s + (f.price ?? 0), 0);

  return {
    areas,
    surfaces,
    totalPrimerLiters,
    totalPrimerCost,
    totalFinishCost,
    totalMaterialsCost,
    totalFurnitureCost,
    grandTotalCost: totalMaterialsCost + totalFurnitureCost,
  };
}

const STANDARD_PSU_WATTS = [30, 60, 100, 150, 200, 250, 300, 400, 500, 600, 800, 1000];

export function pickStandardPsuWatts(requiredWatts: number): number {
  if (requiredWatts <= 0) return 0;
  for (const w of STANDARD_PSU_WATTS) {
    if (w >= requiredWatts) return w;
  }
  return Math.ceil(requiredWatts / 100) * 100;
}

export function ledStripLengthM(strip: LedStrip): number {
  let mm = 0;
  const defZ = strip.elevationMm ?? 2620;
  for (let i = 0; i < strip.points.length - 1; i++) {
    const z1 = strip.pointElevationsMm?.[i] ?? defZ;
    const z2 = strip.pointElevationsMm?.[i + 1] ?? defZ;
    mm += Math.hypot(
      strip.points[i + 1].x - strip.points[i].x,
      strip.points[i + 1].y - strip.points[i].y,
      z2 - z1
    );
  }
  return mm / 1000;
}

export interface LedStripPowerItem {
  id: string;
  label: string;
  lengthM: number;
  wattsPerMeter: number;
  voltage: 12 | 24;
  rawWatts: number;
  recommendedWatts: number;
  psuNominalWatts: number;
  amps: number;
  cost: number;
}

export interface LedPowerSummary {
  items: LedStripPowerItem[];
  totalLengthM: number;
  totalRawWatts: number;
  totalRecommendedWatts: number;
  watts12V: number;
  watts24V: number;
  psu12VNominal: number;
  psu24VNominal: number;
  totalCost: number;
}

export function calculateLedPowerSummary(
  strips: LedStrip[],
  reservePercent = 25
): LedPowerSummary {
  const mult = 1 + Math.max(0, reservePercent) / 100;
  const items: LedStripPowerItem[] = strips.map((s) => {
    const lengthM = ledStripLengthM(s);
    const rawWatts = lengthM * s.wattsPerMeter;
    const recommendedWatts = rawWatts * mult;
    const psuNominalWatts = pickStandardPsuWatts(recommendedWatts);
    const amps = recommendedWatts / s.voltage;
    const cost =
      s.price !== undefined
        ? s.price
        : s.pricePerMeter !== undefined
        ? lengthM * s.pricePerMeter
        : 0;
    return {
      id: s.id,
      label: s.label,
      lengthM,
      wattsPerMeter: s.wattsPerMeter,
      voltage: s.voltage,
      rawWatts,
      recommendedWatts,
      psuNominalWatts,
      amps,
      cost,
    };
  });

  const watts12V = items
    .filter((i) => i.voltage === 12)
    .reduce((s, i) => s + i.recommendedWatts, 0);
  const watts24V = items
    .filter((i) => i.voltage === 24)
    .reduce((s, i) => s + i.recommendedWatts, 0);

  return {
    items,
    totalLengthM: items.reduce((s, i) => s + i.lengthM, 0),
    totalRawWatts: items.reduce((s, i) => s + i.rawWatts, 0),
    totalRecommendedWatts: items.reduce((s, i) => s + i.recommendedWatts, 0),
    watts12V,
    watts24V,
    psu12VNominal: pickStandardPsuWatts(watts12V),
    psu24VNominal: pickStandardPsuWatts(watts24V),
    totalCost: items.reduce((s, i) => s + i.cost, 0),
  };
}

export interface LedStripSegment {
  index: number;
  label: string;
  lengthM: number;
  watts: number;
}

/**
 * Split a total LED strip run into discrete roll-sized segments (e.g. 6m -> 5m + 1m).
 */
export function splitLedStripIntoSegments(strip: LedStrip): LedStripSegment[] {
  const totalM = ledStripLengthM(strip);
  const rollM = Math.max(0.5, strip.rollLengthM ?? 5);
  if (totalM <= 0.01) return [];

  const segments: LedStripSegment[] = [];
  let remaining = totalM;
  let idx = 1;
  while (remaining > 0.02 && idx <= 50) {
    const segLen = Math.min(rollM, remaining);
    segments.push({
      index: idx,
      label: `${strip.label} #${idx}`,
      lengthM: Number(segLen.toFixed(2)),
      watts: Number((segLen * strip.wattsPerMeter).toFixed(1)),
    });
    remaining = Number((remaining - segLen).toFixed(4));
    idx++;
  }
  return segments;
}
