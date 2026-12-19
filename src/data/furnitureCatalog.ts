import { DrillHole, FurnitureSymbolType, ObjectPart } from '../types/cad';

export const FURNITURE_CATEGORIES = [
  'Спальня',
  'Гостиная',
  'Кухня',
  'Санузел',
  'Хранение и офис',
  'Лестницы и лифты',
  'Климат',
  'Трубы и узлы',
  'Растения и автополив',
  'Техника',
  'Мои объекты',
] as const;

export interface FurnitureCatalogEntry {
  symbol: FurnitureSymbolType;
  label: string;
  category: string;
  width: number; // mm
  depth: number; // mm
  height: number; // mm
  elevationMm?: number; // default height from floor in mm
  color?: string;
  parts?: ObjectPart[];
  holes?: DrillHole[];
  powerWatts?: number;
  price?: number;
  currency?: string;
}

export const FURNITURE_CATALOG: FurnitureCatalogEntry[] = [
  // Спальня
  { symbol: 'bed_double', label: 'Двуспальная кровать', category: 'Спальня', width: 1600, depth: 2000, height: 550 },
  { symbol: 'bed_single', label: 'Односпальная кровать', category: 'Спальня', width: 900, depth: 2000, height: 550 },

  // Гостиная
  { symbol: 'sofa', label: 'Диван 3-местный', category: 'Гостиная', width: 2200, depth: 950, height: 800 },
  { symbol: 'armchair', label: 'Кресло', category: 'Гостиная', width: 850, depth: 850, height: 800 },
  { symbol: 'table_rect', label: 'Обеденный стол', category: 'Гостиная', width: 1600, depth: 900, height: 750 },
  { symbol: 'table_round', label: 'Круглый стол', category: 'Гостиная', width: 1100, depth: 1100, height: 750 },
  { symbol: 'chair', label: 'Стул', category: 'Гостиная', width: 450, depth: 450, height: 850 },

  // Хранение и офис
  { symbol: 'wardrobe', label: 'Шкаф-купе', category: 'Хранение и офис', width: 1800, depth: 600, height: 2200 },
  { symbol: 'desk', label: 'Рабочий стол', category: 'Хранение и офис', width: 1400, depth: 700, height: 750 },

  // Кухня
  { symbol: 'kitchen_sink', label: 'Кухонная мойка', category: 'Кухня', width: 800, depth: 600, height: 850 },
  { symbol: 'stove', label: 'Плита (4 конф.)', category: 'Кухня', width: 600, depth: 600, height: 850, powerWatts: 6500 },
  { symbol: 'fridge', label: 'Холодильник', category: 'Кухня', width: 650, depth: 650, height: 1900, powerWatts: 250 },
  { symbol: 'dishwasher', label: 'Посудомоечная маш.', category: 'Кухня', width: 600, depth: 600, height: 850, powerWatts: 2200 },
  { symbol: 'oven', label: 'Духовой шкаф', category: 'Кухня', width: 600, depth: 560, height: 600, elevationMm: 600, powerWatts: 3200 },

  // Санузел
  { symbol: 'toilet', label: 'Унитаз', category: 'Санузел', width: 400, depth: 650, height: 780 },
  { symbol: 'bath_sink', label: 'Раковина', category: 'Санузел', width: 600, depth: 480, height: 850 },
  { symbol: 'bathtub', label: 'Ванна', category: 'Санузел', width: 1700, depth: 750, height: 550 },
  { symbol: 'shower', label: 'Душевая кабина', category: 'Санузел', width: 900, depth: 900, height: 2100 },
  { symbol: 'washer', label: 'Стиральная машина', category: 'Санузел', width: 600, depth: 600, height: 850, powerWatts: 2100 },

  // Лестницы и лифты
  { symbol: 'stairs_straight', label: 'Прямая лестница', category: 'Лестницы и лифты', width: 1000, depth: 3000, height: 2700 },
  { symbol: 'stairs_spiral', label: 'Круговая лестница', category: 'Лестницы и лифты', width: 1600, depth: 1600, height: 2700 },
  { symbol: 'elevator', label: 'Лифт', category: 'Лестницы и лифты', width: 1500, depth: 1500, height: 2700 },

  // Климат
  { symbol: 'ac_indoor', label: 'Кондиционер (внутр.)', category: 'Климат', width: 900, depth: 220, height: 300, elevationMm: 2200, color: '#e2e8f0', powerWatts: 1200 },
  { symbol: 'ac_outdoor', label: 'Внешний блок (AC)', category: 'Климат', width: 850, depth: 350, height: 600, elevationMm: 1000, color: '#cbd5e1', powerWatts: 1500 },
  { symbol: 'radiator', label: 'Батарея / радиатор', category: 'Климат', width: 1000, depth: 120, height: 550, elevationMm: 150, color: '#f1f5f9' },
  { symbol: 'convector', label: 'Конвектор', category: 'Климат', width: 1200, depth: 160, height: 120, elevationMm: 0, color: '#94a3b8', powerWatts: 1500 },
  { symbol: 'fan', label: 'Вентилятор / вытяжка', category: 'Климат', width: 300, depth: 300, height: 180, elevationMm: 2400, color: '#cbd5e1', powerWatts: 45 },

  // Трубы и узлы (настраиваемый диаметр)
  { symbol: 'pipe_vertical', label: 'Труба вертикальная', category: 'Трубы и узлы', width: 110, depth: 110, height: 2700, elevationMm: 0, color: '#64748b' },
  { symbol: 'pipe_horizontal', label: 'Труба горизонтальная', category: 'Трубы и узлы', width: 1500, depth: 50, height: 50, elevationMm: 300, color: '#64748b' },
  { symbol: 'manifold', label: 'Коллектор / гребёнка', category: 'Трубы и узлы', width: 500, depth: 120, height: 400, elevationMm: 600, color: '#475569' },

  // Растения и автополив
  { symbol: 'plant_pot', label: 'Растение в горшке', category: 'Растения и автополив', width: 450, depth: 450, height: 1200, color: '#16a34a' },
  { symbol: 'plant_box', label: 'Фитобокс / кашпо', category: 'Растения и автополив', width: 1200, depth: 350, height: 600, color: '#15803d' },
  { symbol: 'irrigation_ctrl', label: 'Контроллер автополива', category: 'Растения и автополив', width: 220, depth: 100, height: 250, elevationMm: 1400, color: '#0284c7' },
  { symbol: 'irrigation_tank', label: 'Бак / узел автополива', category: 'Растения и автополив', width: 400, depth: 400, height: 700, color: '#0ea5e9' },

  // Техника
  { symbol: 'tv', label: 'Телевизор (ТВ)', category: 'Техника', width: 1400, depth: 80, height: 800, elevationMm: 1000, color: '#1e293b', powerWatts: 150 },
  { symbol: 'microwave', label: 'Микроволновка', category: 'Техника', width: 500, depth: 380, height: 300, elevationMm: 900, color: '#334155', powerWatts: 1400 },
  { symbol: 'water_filter', label: 'Фильтр для воды', category: 'Техника', width: 350, depth: 200, height: 420, elevationMm: 50, color: '#38bdf8' },
  { symbol: 'router', label: 'Wi-Fi роутер', category: 'Техника', width: 240, depth: 160, height: 50, elevationMm: 1500, color: '#475569', powerWatts: 20 },
];
