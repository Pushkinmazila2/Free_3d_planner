import { FloorPlanState } from '../types/cad';

export const SAMPLE_APARTMENT: FloorPlanState = {
  name: 'Евро-2к квартира (образец)',
  units: 'm',
  walls: [
    // Outer perimeter (9000 x 6500 mm)
    { id: 'w1', x1: 0, y1: 0, x2: 9000, y2: 0, thickness: 250, height: 2700 },
    { id: 'w2', x1: 9000, y1: 0, x2: 9000, y2: 6500, thickness: 250, height: 2700 },
    { id: 'w3', x1: 9000, y1: 6500, x2: 0, y2: 6500, thickness: 250, height: 2700 },
    { id: 'w4', x1: 0, y1: 6500, x2: 0, y2: 0, thickness: 250, height: 2700 },

    // Bedroom partition (left: 0..3800, top: 0..4000)
    { id: 'w5', x1: 3800, y1: 0, x2: 3800, y2: 4000, thickness: 150, height: 2700 },
    { id: 'w6', x1: 0, y1: 4000, x2: 3800, y2: 4000, thickness: 150, height: 2700 },

    // Bathroom (bottom-left: 0..2300, 4000..6500)
    { id: 'w7', x1: 2300, y1: 4000, x2: 2300, y2: 6500, thickness: 150, height: 2700 },

    // Hallway partition
    { id: 'w8', x1: 3800, y1: 4000, x2: 5600, y2: 4000, thickness: 150, height: 2700 },
  ],
  openings: [
    // Entry door
    { id: 'o1', wallId: 'w3', type: 'door', offset: 0.35, width: 900, height: 2100, sillHeight: 0, swingDir: -1 },
    // Bedroom door
    { id: 'o2', wallId: 'w5', type: 'door', offset: 0.78, width: 800, height: 2100, sillHeight: 0, swingDir: -1 },
    // Bathroom door
    { id: 'o3', wallId: 'w7', type: 'door', offset: 0.35, width: 700, height: 2100, sillHeight: 0, swingDir: -1 },
    // Bedroom window
    { id: 'o4', wallId: 'w1', type: 'window', offset: 0.21, width: 1500, height: 1400, sillHeight: 850, swingDir: 1 },
    // Living / Kitchen windows
    { id: 'o5', wallId: 'w1', type: 'window', offset: 0.72, width: 1800, height: 1400, sillHeight: 850, swingDir: 1 },
    { id: 'o6', wallId: 'w2', type: 'window', offset: 0.48, width: 1500, height: 1400, sillHeight: 850, swingDir: 1 },
  ],
  furniture: [
    { id: 'f1', symbol: 'bed_double', label: 'Кровать', x: 1400, y: 1300, width: 1600, depth: 2000, height: 550, rotation: 0 },
    { id: 'f2', symbol: 'wardrobe', label: 'Шкаф', x: 950, y: 3550, width: 1600, depth: 600, height: 2200, rotation: 0 },
    { id: 'f3', symbol: 'sofa', label: 'Диван', x: 6400, y: 1500, width: 2200, depth: 950, height: 800, rotation: 0 },
    { id: 'f4', symbol: 'table_rect', label: 'Обеденный стол', x: 6600, y: 4600, width: 1500, depth: 850, height: 750, rotation: 0 },
    { id: 'f5', symbol: 'kitchen_sink', label: 'Мойка', x: 8400, y: 5400, width: 800, depth: 600, height: 850, rotation: -90 },
    { id: 'f6', symbol: 'stove', label: 'Плита', x: 7500, y: 6050, width: 600, depth: 600, height: 850, rotation: 0 },
    { id: 'f7', symbol: 'fridge', label: 'Холодильник', x: 6600, y: 6050, width: 650, depth: 650, height: 1900, rotation: 0 },
    { id: 'f8', symbol: 'bathtub', label: 'Ванна', x: 980, y: 5980, width: 1700, depth: 750, height: 550, rotation: 0 },
    { id: 'f9', symbol: 'toilet', label: 'Унитаз', x: 520, y: 4550, width: 400, depth: 650, height: 780, rotation: 90 },
    { id: 'f10', symbol: 'bath_sink', label: 'Раковина', x: 1450, y: 4380, width: 600, depth: 480, height: 850, rotation: 0 },
  ],
  dimensions: [
    { id: 'd1', x1: 0, y1: 0, x2: 9000, y2: 0, offset: -650 },
    { id: 'd2', x1: 0, y1: 0, x2: 0, y2: 6500, offset: -650 },
  ],
  labels: [
    { id: 'l1', x: 2400, y: 2400, text: 'Спальня' },
    { id: 'l2', x: 6300, y: 2900, text: 'Кухня-гостиная' },
    { id: 'l3', x: 1200, y: 5200, text: 'Санузел' },
    { id: 'l4', x: 3400, y: 5300, text: 'Прихожая' },
  ],
  underlay: null,
};
