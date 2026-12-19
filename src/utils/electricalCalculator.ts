import { ElectricalNode, ElectricalNodeKind, ElectricalRoute, FurnitureItem, Point } from '../types/cad';
import { dist, uid } from './geometry';

export const CABLE_OPTIONS = [
  'auto',
  'ВВГнг-LS 3×1.5',
  'ВВГнг-LS 3×2.5',
  'ВВГнг-LS 3×4.0',
  'ВВГнг-LS 3×6.0',
  'UTP Cat6 (витая пара)',
  'RG-6 (коаксиал ТВ)',
] as const;

export function pickMinCableType(
  watts: number,
  kind: ElectricalNodeKind,
  userOverride?: string
): string {
  if (userOverride && userOverride !== 'auto') {
    return userOverride;
  }
  if (kind === 'low_voltage') return 'UTP Cat6 (витая пара)';
  if (kind === 'switch' || watts <= 2200) return 'ВВГнг-LS 3×1.5';
  if (watts <= 4600) return 'ВВГнг-LS 3×2.5';
  if (watts <= 7000) return 'ВВГнг-LS 3×4.0';
  return 'ВВГнг-LS 3×6.0';
}

function orthogonalPath(a: Point, b: Point): Point[] {
  if (Math.abs(a.x - b.x) < 20 || Math.abs(a.y - b.y) < 20) {
    return [{ ...a }, { ...b }];
  }
  return [{ ...a }, { x: b.x, y: a.y }, { ...b }];
}

function pathLengthM(pts: Point[], elevFromMm = 1500, elevToMm = 300, ceilingRunMm = 2550): number {
  let horizMm = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    horizMm += dist(pts[i], pts[i + 1]);
  }
  const vertMm = Math.abs(ceilingRunMm - elevFromMm) + Math.abs(ceilingRunMm - elevToMm);
  return Number(((horizMm + vertMm) / 1000).toFixed(2));
}

export function inferNodePowerWatts(
  node: ElectricalNode,
  furniture: FurnitureItem[]
): number {
  if (node.kind === 'low_voltage') return 0;
  if (node.powerWatts !== undefined && node.powerWatts > 0) return node.powerWatts;
  if (node.kind === 'switch') return 300;
  if (node.kind === 'outlet') {
    // Check nearest appliance within 900mm
    let nearestWatts = 0;
    let bestD = 900;
    for (const f of furniture) {
      if (!f.powerWatts || f.powerWatts <= 0) continue;
      const d = dist({ x: node.x, y: node.y }, { x: f.x, y: f.y });
      if (d < bestD) {
        bestD = d;
        nearestWatts = f.powerWatts;
      }
    }
    return nearestWatts > 0 ? nearestWatts : 2000;
  }
  return 0;
}

/**
 * Automatically route power & low-voltage wiring from the electrical panel
 * through nearest junction boxes to every outlet, switch, and low-voltage point.
 */
export function autoRouteElectrical(
  nodes: ElectricalNode[],
  furniture: FurnitureItem[]
): ElectricalRoute[] {
  const panel = nodes.find((n) => n.kind === 'panel');
  if (!panel) return [];

  const junctions = nodes.filter((n) => n.kind === 'junction');
  const endpoints = nodes.filter(
    (n) => n.kind === 'outlet' || n.kind === 'switch' || n.kind === 'low_voltage'
  );

  const routes: ElectricalRoute[] = [];
  const connectedJunctions = new Set<string>();

  for (const ep of endpoints) {
    const isLow = ep.kind === 'low_voltage';
    const watts = inferNodePowerWatts(ep, furniture);
    const cableType = pickMinCableType(watts, ep.kind, ep.cableType);

    // Find nearest junction box for power/switch (or all if junctions exist)
    let nearestJunction: ElectricalNode | null = null;
    if (junctions.length > 0) {
      let bestD = Infinity;
      for (const j of junctions) {
        const d = dist({ x: ep.x, y: ep.y }, { x: j.x, y: j.y });
        if (d < bestD) {
          bestD = d;
          nearestJunction = j;
        }
      }
    }

    if (nearestJunction && !isLow) {
      // Trunk from panel -> junction (once per junction)
      if (!connectedJunctions.has(nearestJunction.id)) {
        connectedJunctions.add(nearestJunction.id);
        const trunkPts = orthogonalPath(
          { x: panel.x, y: panel.y },
          { x: nearestJunction.x, y: nearestJunction.y }
        );
        // Trunk uses at least 3x2.5 (or higher if any attached endpoint needs > 4.6kW)
        const trunkCable = pickMinCableType(Math.max(3500, watts), 'outlet');
        routes.push({
          id: uid('route'),
          kind: 'power',
          fromId: panel.id,
          toId: nearestJunction.id,
          points: trunkPts,
          cableType: trunkCable,
          lengthM: pathLengthM(
            trunkPts,
            panel.elevationMm ?? 1500,
            nearestJunction.elevationMm ?? 2500
          ),
        });
      }

      // Branch from junction -> endpoint
      const branchPts = orthogonalPath(
        { x: nearestJunction.x, y: nearestJunction.y },
        { x: ep.x, y: ep.y }
      );
      routes.push({
        id: uid('route'),
        kind: 'power',
        fromId: nearestJunction.id,
        toId: ep.id,
        points: branchPts,
        cableType,
        lengthM: pathLengthM(
          branchPts,
          nearestJunction.elevationMm ?? 2500,
          ep.elevationMm ?? (ep.kind === 'switch' ? 900 : 300)
        ),
      });
    } else {
      // Direct from panel -> endpoint (low-voltage or no junction boxes)
      const directPts = orthogonalPath({ x: panel.x, y: panel.y }, { x: ep.x, y: ep.y });
      routes.push({
        id: uid('route'),
        kind: isLow ? 'low_voltage' : 'power',
        fromId: panel.id,
        toId: ep.id,
        points: directPts,
        cableType,
        lengthM: pathLengthM(
          directPts,
          panel.elevationMm ?? 1500,
          ep.elevationMm ?? (ep.kind === 'switch' ? 900 : 300)
        ),
      });
    }
  }

  return routes;
}

export interface PanelBreakerItem {
  name: string;
  spec: string;
  modules: number;
  qty: number;
}

export interface CableTotalItem {
  cableType: string;
  lengthM: number;
}

export interface ElectricalPanelSummary {
  totalConnectedWatts: number;
  demandWatts: number; // with 0.7 demand factor
  mainBreakerAmps: number;
  breakers: PanelBreakerItem[];
  totalDinModules: number;
  recommendedEnclosureModules: number;
  cableTotals: CableTotalItem[];
  lowVoltagePorts: number;
}

export function computePanelSchedule(
  nodes: ElectricalNode[],
  routes: ElectricalRoute[],
  furniture: FurnitureItem[]
): ElectricalPanelSummary {
  const outlets = nodes.filter((n) => n.kind === 'outlet');
  const switches = nodes.filter((n) => n.kind === 'switch');
  const lowVoltages = nodes.filter((n) => n.kind === 'low_voltage');

  const outletPowers = outlets.map((o) => inferNodePowerWatts(o, furniture));
  const totalConnectedWatts =
    outletPowers.reduce((s, w) => s + w, 0) + switches.length * 300;
  const demandWatts = Math.round(totalConnectedWatts * 0.7);
  const demandAmps = demandWatts / 220;

  const mainBreakerAmps =
    demandAmps <= 28 ? 32 : demandAmps <= 36 ? 40 : demandAmps <= 46 ? 50 : 63;

  const heavyOutlets = outletPowers.filter((w) => w > 3500).length;
  const normalOutlets = outletPowers.length - heavyOutlets;
  const outletGroups = normalOutlets > 0 ? Math.max(1, Math.ceil(normalOutlets / 6)) : 0;
  const lightGroups = switches.length > 0 ? Math.max(1, Math.ceil(switches.length / 4)) : 0;
  const rcdCount = outletGroups > 0 || heavyOutlets > 0 ? Math.max(1, Math.ceil((outletGroups + heavyOutlets) / 3)) : 0;

  const breakers: PanelBreakerItem[] = [
    { name: 'Вводной автомат 2P', spec: `C${mainBreakerAmps}`, modules: 2, qty: 1 },
    { name: 'Реле напряжения', spec: 'УЗМ / 63А', modules: 2, qty: 1 },
  ];
  if (rcdCount > 0) {
    breakers.push({ name: 'УЗО (защита 30мА)', spec: '40А / 30мА 2P', modules: 2, qty: rcdCount });
  }
  if (lightGroups > 0) {
    breakers.push({ name: 'Освещение (3×1.5)', spec: 'B10 / C10 1P', modules: 1, qty: lightGroups });
  }
  if (outletGroups > 0) {
    breakers.push({ name: 'Розетки (3×2.5)', spec: 'C16 1P', modules: 1, qty: outletGroups });
  }
  if (heavyOutlets > 0) {
    breakers.push({ name: 'Силовые линии (>3.5кВт)', spec: 'C25 / C32 1P', modules: 1, qty: heavyOutlets });
  }
  if (lowVoltages.length > 0) {
    breakers.push({
      name: 'Слаботочный отсек (RJ-45)',
      spec: `${lowVoltages.length} порт(ов)`,
      modules: 2,
      qty: 1,
    });
  }

  const totalDinModules = breakers.reduce((s, b) => s + b.modules * b.qty, 0);
  const enclosures = [12, 18, 24, 36, 54, 72];
  const recommendedEnclosureModules =
    enclosures.find((e) => e >= totalDinModules + 2) ?? Math.ceil((totalDinModules + 4) / 12) * 12;

  const cableMap = new Map<string, number>();
  for (const r of routes) {
    cableMap.set(r.cableType, (cableMap.get(r.cableType) ?? 0) + r.lengthM);
  }
  const cableTotals: CableTotalItem[] = Array.from(cableMap.entries()).map(([cableType, len]) => ({
    cableType,
    lengthM: Number(len.toFixed(2)),
  }));

  return {
    totalConnectedWatts,
    demandWatts,
    mainBreakerAmps,
    breakers,
    totalDinModules,
    recommendedEnclosureModules,
    cableTotals,
    lowVoltagePorts: lowVoltages.length,
  };
}
