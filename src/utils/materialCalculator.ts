import { DetectedRoom, FloorPlanState, LedStrip } from '../types/cad';
import { MaterialPackVariant } from './customObjectParser';
import { getOpeningWorldGeometry, pointInPolygon, wallLength } from './geometry';

export type CalculatorScope =
  | { mode: 'all' }
  | { mode: 'room'; roomId: string }
  | { mode: 'rooms'; roomIds: string[] }
  | { mode: 'wall'; wallId: string; bothSides: boolean };

export type SurfaceKind = 'walls' | 'ceiling' | 'floor';

export interface SurfaceMaterialConfig {
  enabled: boolean;
  label: string;
  primerLayers: number;
  primerConsumptionPerSqM: number; // liters per m² per layer
  primerPricePerUnit: number; // currency per liter
  primerPackVolume?: number; // liters per bucket/can
  primerPackVariants?: MaterialPackVariant[];
  finishMode?: 'standard' | 'wallpaper';
  finishName: string;
  finishUnit: string; // e.g. 'л' or 'м²'
  finishLayers: number;
  finishConsumptionPerSqM: number; // units per m² per layer
  finishPricePerUnit: number; // currency per unit
  finishPackVolume?: number; // units per bucket/pack
  finishPackVariants?: MaterialPackVariant[];
  // Wallpaper-specific settings (when finishMode === 'wallpaper')
  wallpaperRollWidthM?: number;
  wallpaperRollLengthM?: number;
  wallpaperPatternRepeatMm?: number;
  wallpaperRollPrice?: number;
  wallpaperNeedsGlue?: boolean;
  wallpaperGlueCoverageSqM?: number;
  wallpaperGluePackPrice?: number;
}

export interface BaseboardConfig {
  enabled: boolean;
  name: string;
  plankLengthM: number;
  pricePerPlank: number;
  subtractDoors: boolean;
  reservePercent: number;
}

export const DEFAULT_BASEBOARD_CONFIG: BaseboardConfig = {
  enabled: false,
  name: 'Плинтус (2.4 м)',
  plankLengthM: 2.4,
  pricePerPlank: 690,
  subtractDoors: true,
  reservePercent: 5,
};

export interface BaseboardEstimate {
  enabled: boolean;
  netPerimeterM: number;
  withReserveM: number;
  planksNeeded: number;
  remainderM: number;
  totalCost: number;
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

  if (scope.mode === 'rooms') {
    const selectedRooms = rooms.filter((r) => scope.roomIds.includes(r.id));
    if (selectedRooms.length === 0) {
      return { floorAreaSqM: 0, ceilingAreaSqM: 0, grossWallAreaSqM: 0, openingsAreaSqM: 0, netWallAreaSqM: 0 };
    }
    let floorAreaSqM = 0;
    let grossWallAreaSqM = 0;
    let openingsAreaSqM = 0;
    for (const room of selectedRooms) {
      floorAreaSqM += room.areaSqM;
      grossWallAreaSqM += room.perimeterM * avgWallHeightM;
      openingsAreaSqM += plan.openings.reduce((sum, op) => {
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
    }
    return {
      floorAreaSqM,
      ceilingAreaSqM: floorAreaSqM,
      grossWallAreaSqM,
      openingsAreaSqM,
      netWallAreaSqM: Math.max(0, grossWallAreaSqM - openingsAreaSqM),
    };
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

export interface OptimalPackPlan {
  items: Array<{ volume: number; price: number; count: number }>;
  totalVolume: number;
  totalCost: number;
  remainder: number;
  summaryText: string;
}

export function pickOptimalPackCombination(
  amount: number,
  variants: MaterialPackVariant[] | undefined,
  unit = 'л'
): OptimalPackPlan | undefined {
  if (amount <= 0 || !variants || variants.length === 0) return undefined;
  const sorted = [...variants]
    .filter((v) => v.volume > 0 && v.price >= 0)
    .sort((a, b) => b.volume - a.volume);
  if (sorted.length === 0) return undefined;

  // Pre-allocate bulk using the cheapest-per-liter large container if amount >> maxVol
  const maxVol = sorted[0].volume;
  const bestRatioVar = [...sorted].sort((a, b) => a.price / a.volume - b.price / b.volume)[0];
  let baseCount = 0;
  let remAmount = amount;
  if (amount > maxVol * 3) {
    baseCount = Math.floor((amount - maxVol * 2) / bestRatioVar.volume);
    remAmount = amount - baseCount * bestRatioVar.volume;
  }

  let bestCost = Infinity;
  let bestRem = Infinity;
  let bestCounts: number[] = new Array(sorted.length).fill(0);

  const curCounts = new Array(sorted.length).fill(0);
  const search = (idx: number, covered: number, cost: number) => {
    if (cost > bestCost + 1e-6) return;
    if (covered >= remAmount - 1e-4) {
      const rem = Math.max(0, covered - remAmount);
      if (cost < bestCost - 1e-6 || (Math.abs(cost - bestCost) < 1e-6 && rem < bestRem)) {
        bestCost = cost;
        bestRem = rem;
        bestCounts = [...curCounts];
      }
      return;
    }
    if (idx >= sorted.length) return;
    const v = sorted[idx];
    const maxN = Math.ceil((remAmount - covered) / v.volume);
    for (let n = maxN; n >= 0; n--) {
      curCounts[idx] = n;
      search(idx + 1, covered + n * v.volume, cost + n * v.price);
    }
    curCounts[idx] = 0;
  };
  search(0, 0, 0);

  const items: Array<{ volume: number; price: number; count: number }> = [];
  let totalVolume = 0;
  let totalCost = 0;
  sorted.forEach((v, i) => {
    const count = bestCounts[i] + (v === bestRatioVar ? baseCount : 0);
    if (count > 0) {
      items.push({ volume: v.volume, price: v.price, count });
      totalVolume += count * v.volume;
      totalCost += count * v.price;
    }
  });
  const remainder = Math.max(0, totalVolume - amount);
  const summaryText = items.map((it) => `${it.count}×${it.volume} ${unit}`).join(' + ');
  return { items, totalVolume, totalCost, remainder, summaryText };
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
  primerOptimal?: OptimalPackPlan;
  finishAmount: number;
  finishCost: number;
  finishPacks?: number;
  finishRemainder?: number;
  finishOptimal?: OptimalPackPlan;
  wallpaperRolls?: number;
  wallpaperCost?: number;
  gluePacks?: number;
  glueCost?: number;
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
      const primerOptimal = pickOptimalPackCombination(primerAmount, cfg.primerPackVariants, 'л');
      const primerCost = primerOptimal ? primerOptimal.totalCost : primerAmount * cfg.primerPricePerUnit;
      const primerPacks =
        primerOptimal
          ? primerOptimal.items.reduce((acc, x) => acc + x.count, 0)
          : cfg.primerPackVolume && cfg.primerPackVolume > 0 && primerAmount > 0
          ? Math.ceil(primerAmount / cfg.primerPackVolume)
          : undefined;
      const primerRemainder =
        primerOptimal
          ? primerOptimal.remainder
          : primerPacks !== undefined && cfg.primerPackVolume
          ? Math.max(0, primerPacks * cfg.primerPackVolume - primerAmount)
          : undefined;

      const isWallpaper = kind === 'walls' && cfg.finishMode === 'wallpaper';
      let finishAmount = area * cfg.finishLayers * cfg.finishConsumptionPerSqM;
      let finishOptimal = isWallpaper ? undefined : pickOptimalPackCombination(finishAmount, cfg.finishPackVariants, cfg.finishUnit);
      let finishCost = finishOptimal ? finishOptimal.totalCost : finishAmount * cfg.finishPricePerUnit;
      let finishPacks =
        finishOptimal
          ? finishOptimal.items.reduce((acc, x) => acc + x.count, 0)
          : cfg.finishPackVolume && cfg.finishPackVolume > 0 && finishAmount > 0
          ? Math.ceil(finishAmount / cfg.finishPackVolume)
          : undefined;
      let finishRemainder =
        finishOptimal
          ? finishOptimal.remainder
          : finishPacks !== undefined && cfg.finishPackVolume
          ? Math.max(0, finishPacks * cfg.finishPackVolume - finishAmount)
          : undefined;
      let wallpaperRolls: number | undefined;
      let wallpaperCost: number | undefined;
      let gluePacks: number | undefined;
      let glueCost: number | undefined;

      if (isWallpaper) {
        const avgH =
          plan.walls.length > 0
            ? plan.walls.reduce((s, w) => s + w.height, 0) / plan.walls.length / 1000
            : 2.7;
        const rollW = Math.max(0.2, cfg.wallpaperRollWidthM ?? 1.06);
        const rollL = Math.max(1, cfg.wallpaperRollLengthM ?? 10.05);
        const repeatM = Math.max(0, (cfg.wallpaperPatternRepeatMm ?? 0) / 1000);
        const stripH = avgH + repeatM;
        const stripsPerRoll = Math.max(1, Math.floor(rollL / stripH));
        const effectiveRollArea = Math.max(0.5, rollW * stripsPerRoll * avgH);
        wallpaperRolls = area > 0 ? Math.ceil(area / effectiveRollArea) : 0;
        wallpaperCost = wallpaperRolls * (cfg.wallpaperRollPrice ?? 2400);
        gluePacks =
          cfg.wallpaperNeedsGlue !== false && area > 0
            ? Math.ceil(area / Math.max(1, cfg.wallpaperGlueCoverageSqM ?? 25))
            : 0;
        glueCost = gluePacks * (cfg.wallpaperGluePackPrice ?? 450);
        finishAmount = wallpaperRolls;
        finishCost = wallpaperCost + glueCost;
        finishPacks = undefined;
        finishRemainder = undefined;
        finishOptimal = undefined;
      }

      return {
        kind,
        label: cfg.label,
        enabled: cfg.enabled,
        areaSqM: area,
        primerAmount,
        primerCost,
        primerPacks,
        primerRemainder,
        primerOptimal,
        finishAmount,
        finishCost,
        finishPacks,
        finishRemainder,
        finishOptimal,
        wallpaperRolls,
        wallpaperCost,
        gluePacks,
        glueCost,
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

export function computeBaseboardEstimate(
  plan: FloorPlanState,
  rooms: DetectedRoom[],
  scope: CalculatorScope,
  cfg: BaseboardConfig
): BaseboardEstimate {
  if (!cfg.enabled) {
    return { enabled: false, netPerimeterM: 0, withReserveM: 0, planksNeeded: 0, remainderM: 0, totalCost: 0 };
  }

  let rawPerimM = 0;
  let doorWidthM = 0;

  const isDoor = (op: FloorPlanState['openings'][number]) => op.type === 'door' && op.sillHeight < 150;

  if (scope.mode === 'wall') {
    const w = plan.walls.find((x) => x.id === scope.wallId);
    if (w) {
      const sides = scope.bothSides ? 2 : 1;
      rawPerimM = (wallLength(w) / 1000) * sides;
      if (cfg.subtractDoors) {
        doorWidthM =
          plan.openings
            .filter((op) => op.wallId === w.id && isDoor(op))
            .reduce((s, op) => s + op.width / 1000, 0) * sides;
      }
    }
  } else {
    const targetRooms =
      scope.mode === 'all'
        ? rooms
        : scope.mode === 'room'
        ? rooms.filter((r) => r.id === scope.roomId)
        : rooms.filter((r) => scope.roomIds.includes(r.id));

    for (const room of targetRooms) {
      rawPerimM += room.perimeterM;
      if (cfg.subtractDoors) {
        for (const op of plan.openings) {
          if (!isDoor(op)) continue;
          const w = plan.walls.find((x) => x.id === op.wallId);
          if (!w) continue;
          const g = getOpeningWorldGeometry(op, w);
          const probeA = { x: g.cx + g.nx * 250, y: g.cy + g.ny * 250 };
          const probeB = { x: g.cx - g.nx * 250, y: g.cy - g.ny * 250 };
          if (pointInPolygon(probeA, room.points) || pointInPolygon(probeB, room.points)) {
            doorWidthM += op.width / 1000;
          }
        }
      }
    }
    if (targetRooms.length === 0 && scope.mode === 'all') {
      rawPerimM = plan.walls.reduce((s, w) => s + wallLength(w) / 1000, 0);
      if (cfg.subtractDoors) {
        doorWidthM = plan.openings.filter(isDoor).reduce((s, op) => s + op.width / 1000, 0);
      }
    }
  }

  const netPerimeterM = Math.max(0, rawPerimM - doorWidthM);
  const withReserveM = netPerimeterM * (1 + Math.max(0, cfg.reservePercent) / 100);
  const plankL = Math.max(0.5, cfg.plankLengthM || 2.4);
  const planksNeeded = withReserveM > 0.01 ? Math.ceil(withReserveM / plankL) : 0;
  const remainderM = Math.max(0, planksNeeded * plankL - withReserveM);
  const totalCost = planksNeeded * Math.max(0, cfg.pricePerPlank || 0);

  return {
    enabled: true,
    netPerimeterM,
    withReserveM,
    planksNeeded,
    remainderM,
    totalCost,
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

export interface MultiRoomEstimateResult {
  perRoom: Array<{
    roomId: string;
    summary: CalculatorSummary;
    baseboard: BaseboardEstimate;
  }>;
  totalPrimerLiters: number;
  totalPrimerCost: number;
  totalFinishCost: number;
  totalBaseboardCost: number;
  totalMaterialsCost: number;
}

export function calculateMultiRoomEstimates(
  plan: FloorPlanState,
  rooms: DetectedRoom[],
  roomIds: string[],
  configsByRoom: Record<string, CalculatorConfig>,
  fallbackConfig: CalculatorConfig,
  baseboardsByRoom: Record<string, BaseboardConfig>,
  fallbackBaseboard: BaseboardConfig
): MultiRoomEstimateResult {
  const perRoom = rooms
    .filter((r) => roomIds.includes(r.id))
    .map((r) => {
      const cfg = configsByRoom[r.id] ?? fallbackConfig;
      const bbCfg = baseboardsByRoom[r.id] ?? fallbackBaseboard;
      return {
        roomId: r.id,
        summary: calculateMaterialEstimates(plan, rooms, cfg, { mode: 'room', roomId: r.id }),
        baseboard: computeBaseboardEstimate(plan, rooms, { mode: 'room', roomId: r.id }, bbCfg),
      };
    });

  const totalPrimerLiters = perRoom.reduce((s, x) => s + x.summary.totalPrimerLiters, 0);
  const totalPrimerCost = perRoom.reduce((s, x) => s + x.summary.totalPrimerCost, 0);
  const totalFinishCost = perRoom.reduce((s, x) => s + x.summary.totalFinishCost, 0);
  const totalBaseboardCost = perRoom.reduce((s, x) => s + x.baseboard.totalCost, 0);
  const totalMaterialsCost = totalPrimerCost + totalFinishCost + totalBaseboardCost;

  return {
    perRoom,
    totalPrimerLiters,
    totalPrimerCost,
    totalFinishCost,
    totalBaseboardCost,
    totalMaterialsCost,
  };
}
