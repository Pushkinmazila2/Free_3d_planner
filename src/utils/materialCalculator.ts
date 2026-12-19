import { DetectedRoom, FloorPlanState } from '../types/cad';
import { wallLength } from './geometry';

export type SurfaceKind = 'walls' | 'ceiling' | 'floor';

export interface SurfaceMaterialConfig {
  enabled: boolean;
  label: string;
  primerLayers: number;
  primerConsumptionPerSqM: number; // liters per m² per layer
  primerPricePerUnit: number; // currency per liter
  finishName: string;
  finishUnit: string; // e.g. 'л' or 'м²'
  finishLayers: number;
  finishConsumptionPerSqM: number; // units per m² per layer
  finishPricePerUnit: number; // currency per unit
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
  rooms: DetectedRoom[]
): PlanSurfaceAreas {
  const floorAreaSqM = rooms.reduce((sum, r) => sum + r.areaSqM, 0);
  const ceilingAreaSqM = floorAreaSqM;

  const avgWallHeightM =
    plan.walls.length > 0
      ? plan.walls.reduce((s, w) => s + w.height, 0) / plan.walls.length / 1000
      : 2.7;

  // Use closed room perimeters when rooms exist (exact interior wall surface);
  // otherwise fall back to total wall lengths * height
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
  finishAmount: number;
  finishCost: number;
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
  config: CalculatorConfig
): CalculatorSummary {
  const areas = computePlanSurfaceAreas(plan, rooms);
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
      const finishAmount = area * cfg.finishLayers * cfg.finishConsumptionPerSqM;
      const finishCost = finishAmount * cfg.finishPricePerUnit;
      return {
        kind,
        label: cfg.label,
        enabled: cfg.enabled,
        areaSqM: area,
        primerAmount,
        primerCost,
        finishAmount,
        finishCost,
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
