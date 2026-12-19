import { FurnitureSymbolType, ObjectPart } from '../types/cad';

export interface FurnitureCatalogEntry {
  symbol: FurnitureSymbolType;
  label: string;
  category: 'Спальня' | 'Гостиная' | 'Кухня' | 'Санузел' | 'Хранение и офис' | 'Лестницы и лифты' | 'Мои объекты';
  width: number; // mm
  depth: number; // mm
  height: number; // mm
  color?: string;
  parts?: ObjectPart[];
  price?: number;
  currency?: string;
}

export const FURNITURE_CATALOG: FurnitureCatalogEntry[] = [
  { symbol: 'bed_double', label: 'Двуспальная кровать', category: 'Спальня', width: 1600, depth: 2000, height: 550 },
  { symbol: 'bed_single', label: 'Односпальная кровать', category: 'Спальня', width: 900, depth: 2000, height: 550 },
  { symbol: 'wardrobe', label: 'Шкаф-купе', category: 'Хранение и офис', width: 1800, depth: 600, height: 2200 },
  { symbol: 'sofa', label: 'Диван 3-местный', category: 'Гостиная', width: 2200, depth: 950, height: 800 },
  { symbol: 'armchair', label: 'Кресло', category: 'Гостиная', width: 850, depth: 850, height: 800 },
  { symbol: 'table_rect', label: 'Обеденный стол', category: 'Гостиная', width: 1600, depth: 900, height: 750 },
  { symbol: 'table_round', label: 'Круглый стол', category: 'Гостиная', width: 1100, depth: 1100, height: 750 },
  { symbol: 'desk', label: 'Рабочий стол', category: 'Хранение и офис', width: 1400, depth: 700, height: 750 },
  { symbol: 'chair', label: 'Стул', category: 'Гостиная', width: 450, depth: 450, height: 850 },
  { symbol: 'kitchen_sink', label: 'Кухонная мойка', category: 'Кухня', width: 800, depth: 600, height: 850 },
  { symbol: 'stove', label: 'Плита (4 конф.)', category: 'Кухня', width: 600, depth: 600, height: 850 },
  { symbol: 'fridge', label: 'Холодильник', category: 'Кухня', width: 650, depth: 650, height: 1900 },
  { symbol: 'toilet', label: 'Унитаз', category: 'Санузел', width: 400, depth: 650, height: 780 },
  { symbol: 'bath_sink', label: 'Раковина', category: 'Санузел', width: 600, depth: 480, height: 850 },
  { symbol: 'bathtub', label: 'Ванна', category: 'Санузел', width: 1700, depth: 750, height: 550 },
  { symbol: 'shower', label: 'Душевая кабина', category: 'Санузел', width: 900, depth: 900, height: 2100 },
  { symbol: 'washer', label: 'Стиральная машина', category: 'Санузел', width: 600, depth: 600, height: 850 },
  { symbol: 'stairs_straight', label: 'Прямая лестница', category: 'Лестницы и лифты', width: 1000, depth: 3000, height: 2700 },
  { symbol: 'stairs_spiral', label: 'Круговая лестница', category: 'Лестницы и лифты', width: 1600, depth: 1600, height: 2700 },
  { symbol: 'elevator', label: 'Лифт', category: 'Лестницы и лифты', width: 1500, depth: 1500, height: 2700 },
];
