import { describe, expect, it } from 'vitest';
import {
  autoRouteElectrical,
  computePanelSchedule,
  pickMinCableType,
} from './electricalCalculator';
import { ElectricalNode } from '../types/cad';

describe('electricalCalculator', () => {
  it('picks minimum cable type based on wattage and kind when set to auto', () => {
    expect(pickMinCableType(1500, 'outlet')).toBe('ВВГнг-LS 3×1.5');
    expect(pickMinCableType(3500, 'outlet')).toBe('ВВГнг-LS 3×2.5');
    expect(pickMinCableType(6500, 'outlet')).toBe('ВВГнг-LS 3×4.0');
    expect(pickMinCableType(0, 'low_voltage')).toBe('UTP Cat6 (витая пара)');
    expect(pickMinCableType(3500, 'outlet', 'ВВГнг-LS 3×4.0')).toBe('ВВГнг-LS 3×4.0');
  });

  it('routes power wiring through nearest junction box and computes panel schedule', () => {
    const nodes: ElectricalNode[] = [
      { id: 'p1', kind: 'panel', label: 'ЩР 1', x: 0, y: 0 },
      { id: 'j1', kind: 'junction', label: 'РК 1', x: 2000, y: 0 },
      { id: 'o1', kind: 'outlet', label: 'Розетка 1', x: 3000, y: 1000, powerWatts: 3200 },
      { id: 's1', kind: 'switch', label: 'Выкл 1', x: 2500, y: 500 },
      { id: 'lv1', kind: 'low_voltage', label: 'RJ-45', x: 4000, y: 1000 },
    ];
    const routes = autoRouteElectrical(nodes, []);
    // Trunk p1->j1, branch j1->o1, branch j1->s1, direct p1->lv1
    expect(routes.length).toBe(4);
    expect(routes.some((r) => r.fromId === 'j1' && r.toId === 'o1')).toBe(true);
    expect(routes.some((r) => r.kind === 'low_voltage' && r.cableType === 'UTP Cat6 (витая пара)')).toBe(true);

    const schedule = computePanelSchedule(nodes, routes, []);
    expect(schedule.totalConnectedWatts).toBe(3500);
    expect(schedule.recommendedEnclosureModules).toBeGreaterThanOrEqual(12);
    expect(schedule.breakers.length).toBeGreaterThanOrEqual(4);
  });
});
