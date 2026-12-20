export type UnitSystem = 'mm' | 'cm' | 'm' | 'ft';

export type ToolType =
  | 'select'
  | 'wall'
  | 'rect'
  | 'door'
  | 'window'
  | 'dimension'
  | 'text'
  | 'furniture'
  | 'led'
  | 'panel'
  | 'junction'
  | 'outlet'
  | 'switch'
  | 'low_voltage'
  | 'calibrate'
  | 'eraser';

export type ViewMode = '2d' | 'split' | '3d';

export interface Point {
  x: number;
  y: number;
}

export interface Wall {
  id: string;
  label?: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number; // mm
  height: number; // mm
  price?: number;
  comment?: string;
}

export interface Opening {
  id: string;
  wallId: string;
  type: 'door' | 'window';
  label?: string;
  offset: number; // 0..1 along wall
  width: number; // mm
  height: number; // mm
  sillHeight: number; // mm
  swingDir: 1 | -1;
  flipHinge?: boolean;
  price?: number;
  comment?: string;
}

export type FurnitureSymbolType =
  | 'bed_double'
  | 'bed_single'
  | 'sofa'
  | 'armchair'
  | 'table_rect'
  | 'table_round'
  | 'desk'
  | 'chair'
  | 'kitchen_sink'
  | 'stove'
  | 'fridge'
  | 'toilet'
  | 'bathtub'
  | 'shower'
  | 'bath_sink'
  | 'wardrobe'
  | 'washer'
  | 'stairs_straight'
  | 'stairs_spiral'
  | 'elevator'
  | 'ac_indoor'
  | 'ac_outdoor'
  | 'radiator'
  | 'convector'
  | 'fan'
  | 'pipe_vertical'
  | 'pipe_horizontal'
  | 'manifold'
  | 'plant_pot'
  | 'plant_box'
  | 'irrigation_ctrl'
  | 'irrigation_tank'
  | 'tv'
  | 'microwave'
  | 'water_filter'
  | 'dishwasher'
  | 'oven'
  | 'router'
  | 'custom_rect'
  | 'custom_round';

export interface ObjectPart {
  label?: string;
  shape: 'rect' | 'round';
  offsetX: number; // mm relative to object center
  offsetY: number; // mm relative to object center
  offsetZ: number; // mm height from floor
  width: number; // mm
  depth: number; // mm
  height: number; // mm
  rotation?: number; // degrees
  color?: string;
}

export interface DrillHole {
  id: string;
  x: number; // mm relative to object center
  y: number; // mm relative to object center
  z: number; // mm height from floor
  diameterMm: number; // e.g. 5, 8, 15, 35
  depthMm: number; // e.g. 12, 16, 30
  axis: 'x' | 'y' | 'z';
  label?: string;
}

export interface FurnitureItem {
  id: string;
  symbol: FurnitureSymbolType;
  label: string;
  x: number;
  y: number;
  width: number; // mm
  depth: number; // mm
  height: number; // mm
  rotation: number; // degrees
  elevationMm?: number; // height from floor in mm
  color?: string;
  parts?: ObjectPart[];
  holes?: DrillHole[];
  powerWatts?: number; // electrical consumption in Watts
  price?: number;
  currency?: string;
  comment?: string;
}

export interface LedStrip {
  id: string;
  label: string;
  points: Point[]; // mm polyline
  wattsPerMeter: number; // W/m
  voltage: 12 | 24;
  color: string;
  brightnessPercent?: number; // 1..100
  lumensPerMeter?: number; // lm/m
  rollLengthM?: number; // standard roll/imported strip length in meters (e.g. 5)
  elevationMm?: number; // default height from floor in 3D
  pointElevationsMm?: number[]; // per-vertex height Z from floor in mm (for vertical bends)
  pricePerMeter?: number;
  price?: number;
  comment?: string;
}

export type ElectricalNodeKind = 'panel' | 'junction' | 'outlet' | 'switch' | 'low_voltage';

export interface ElectricalNode {
  id: string;
  kind: ElectricalNodeKind;
  label: string;
  x: number;
  y: number;
  elevationMm?: number;
  powerWatts?: number;
  cableType?: string; // 'auto' or explicit e.g. 'ВВГнг-LS 3×2.5'
  groupName?: string;
  price?: number;
  comment?: string;
}

export interface ElectricalRoute {
  id: string;
  kind: 'power' | 'low_voltage';
  fromId: string;
  toId: string;
  points: Point[];
  cableType: string;
  lengthM: number;
}

export interface DimensionLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  offset: number; // mm
}

export interface TextLabel {
  id: string;
  x: number;
  y: number;
  text: string;
  price?: number;
  comment?: string;
}

export interface UnderlayImage {
  dataUrl: string;
  name: string;
  x: number;
  y: number;
  widthMm: number;
  heightMm: number;
  opacity: number;
  visible: boolean;
}

export interface LayerVisibility {
  grid: boolean;
  dimensions: boolean;
  autoDimensions: boolean;
  furniture: boolean;
  ledStrips: boolean;
  electrical: boolean;
  labels: boolean;
  underlay: boolean;
  rooms: boolean;
}

export interface DetectedRoom {
  id: string;
  points: Point[];
  areaSqM: number;
  perimeterM: number;
  centroid: Point;
  label?: string;
}

export interface FloorLevel {
  id: string;
  name: string;
  elevationMm: number; // base height of floor
  ceilingHeightMm: number;
  walls: Wall[];
  openings: Opening[];
  furniture: FurnitureItem[];
  ledStrips?: LedStrip[];
  dimensions: DimensionLine[];
  labels: TextLabel[];
  underlay: UnderlayImage | null;
}

export interface FloorPlanState {
  name: string;
  units: UnitSystem;
  walls: Wall[];
  openings: Opening[];
  furniture: FurnitureItem[];
  ledStrips?: LedStrip[];
  electricalNodes?: ElectricalNode[];
  electricalRoutes?: ElectricalRoute[];
  dimensions: DimensionLine[];
  labels: TextLabel[];
  underlay: UnderlayImage | null;
  floors?: FloorLevel[];
  activeFloorId?: string;
}

export type SelectionItem =
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'furniture'; id: string }
  | { kind: 'led'; id: string }
  | { kind: 'electrical'; id: string }
  | { kind: 'dimension'; id: string }
  | { kind: 'label'; id: string };

export type SelectionTarget = SelectionItem | null;

export interface ExportOptions {
  showWalls: boolean;
  showOpenings: boolean;
  showFurniture: boolean;
  showLabels: boolean;
  showRooms: boolean;
  showGrid: boolean;
  showManualDimensions: boolean;
  showWallLengths: boolean;
  showFurnitureClearances: boolean;
  showOpeningDistances: boolean;
  dimensionsOutsidePlan?: boolean;
  gostMode?: boolean;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  showWalls: true,
  showOpenings: true,
  showFurniture: true,
  showLabels: true,
  showRooms: true,
  showGrid: false,
  showManualDimensions: true,
  showWallLengths: true,
  showFurnitureClearances: false,
  showOpeningDistances: true,
  dimensionsOutsidePlan: true,
  gostMode: false,
};
