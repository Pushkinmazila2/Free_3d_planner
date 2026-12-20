import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Armchair,
  Box,
  Calculator,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Compass,
  Copy,
  DoorOpen,
  Download,
  Eraser,
  FilePlus,
  FolderOpen,
  GitBranch,
  Grid3x3,
  Layers,
  Lightbulb,
  Magnet,
  Maximize2,
  MousePointer,
  Pencil,
  PenTool,
  Plug,
  Plus,
  Redo2,
  RotateCw,
  Ruler,
  Sparkles,
  Square,
  ToggleLeft,
  Trash2,
  Type,
  Undo2,
  Upload,
  Wifi,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_EXPORT_OPTIONS,
  DetectedRoom,
  DimensionLine,
  ElectricalNode,
  ExportOptions,
  FloorLevel,
  FloorPlanState,
  Point,
  FurnitureItem,
  LayerVisibility,
  LedStrip,
  Point,
  SelectionItem,
  TextLabel,
  ToolType,
  UnitSystem,
  ViewMode,
  Wall,
} from './types/cad';
import { SAMPLE_APARTMENT } from './data/sampleApartment';
import { FURNITURE_CATALOG, FURNITURE_CATEGORIES, FurnitureCatalogEntry } from './data/furnitureCatalog';
import {
  EXTERNAL_AI_OBJECT_PROMPT,
  formatPrice,
  parseCustomObjectJson,
  ParsedCustomObject,
} from './utils/customObjectParser';
import {
  BaseboardConfig,
  calculateLedPowerSummary,
  calculateMaterialEstimates,
  calculateMultiRoomEstimates,
  CalculatorConfig,
  CalculatorScope,
  computeBaseboardEstimate,
  DEFAULT_BASEBOARD_CONFIG,
  DEFAULT_CALCULATOR_CONFIG,
  ledStripLengthM,
  pickStandardPsuWatts,
  splitLedStripIntoSegments,
  SurfaceKind,
} from './utils/materialCalculator';
import {
  autoRouteElectrical,
  CABLE_OPTIONS,
  computePanelSchedule,
  inferNodePowerWatts,
  pickMinCableType,
} from './utils/electricalCalculator';
import {
  detectRooms,
  formatArea,
  formatLength,
  getRoomContents,
  pointInPolygon,
  recomputeOpeningsForUpdatedWalls,
  uid,
  wallAngleDeg,
  wallLength,
} from './utils/geometry';
import { Canvas2D } from './components/Canvas2D';
import { Preview3D } from './components/Preview3D';
import { ObjectEditorModal } from './components/ObjectEditorModal';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { exportToSvg, importFromSvg } from './io/svgIO';
import { exportToDxf, importFromDxf } from './io/dxfIO';
import { exportToPng, importImageAsUnderlay } from './io/pngIO';
import { exportCalculatorReportToPdf, exportToPdf, importPdfAsUnderlay } from './io/pdfIO';
import {
  getLastActiveProjectId,
  hashPlanContent,
  isOfflineStandalone,
  loadProjectData,
  saveLocalProject,
  slugifyProjectName,
} from './io/projectStorage';
import {
  GitHubSyncConfig,
  GitSharedLibraryRepo,
  buildGitHubFilePath,
  fetchSharedLibraryCatalog,
  isGitHubConfigured,
  loadGitHubConfig,
  loadSharedLibraryRepos,
  publishItemToSharedLibrary,
  saveProjectToGitHub,
} from './io/githubSync';

const EMPTY_PLAN: FloorPlanState = {
  name: 'Новая квартира',
  units: 'm',
  walls: [],
  openings: [],
  furniture: [],
  dimensions: [],
  labels: [],
  underlay: null,
};

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function App() {
  const offlineMode = useMemo(() => isOfflineStandalone(), []);
  const [activeProjectId, setActiveProjectId] = useState<string>(() =>
    (!isOfflineStandalone() && getLastActiveProjectId()) || 'proj_default'
  );
  const [activeGithubPath, setActiveGithubPath] = useState<string | undefined>(undefined);
  const [projectModalTab, setProjectModalTab] = useState<'projects' | 'github' | 'history' | null>(() =>
    isOfflineStandalone() ? null : 'projects'
  );
  const [ghConfig, setGhConfig] = useState<GitHubSyncConfig>(() => loadGitHubConfig());
  const [sharedRepos, setSharedRepos] = useState<GitSharedLibraryRepo[]>(() =>
    isOfflineStandalone() ? [] : loadSharedLibraryRepos()
  );
  const [externalGitObjects, setExternalGitObjects] = useState<ParsedCustomObject[]>([]);
  const [externalGitMaterials, setExternalGitMaterials] = useState<ParsedCustomObject[]>([]);
  const [syncStatus, setSyncStatus] = useState<'local' | 'syncing' | 'synced' | 'error'>('local');
  const lastSyncedHashRef = useRef<string>('');

  const [plan, setPlan] = useState<FloorPlanState>(() => {
    if (!isOfflineStandalone()) {
      const lastId = getLastActiveProjectId();
      if (lastId) {
        const saved = loadProjectData(lastId);
        if (saved) return saved;
      }
    }
    return SAMPLE_APARTMENT;
  });
  const [history, setHistory] = useState<FloorPlanState[]>([]);
  const [future, setFuture] = useState<FloorPlanState[]>([]);

  const [tool, setTool] = useState<ToolType>('select');
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [drawerWidth, setDrawerWidth] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth <= 1560 ? 196 : 210
  );
  const [inspectorWidth, setInspectorWidth] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth <= 1560 ? 232 : 252
  );
  const [splitRatio, setSplitRatio] = useState<number>(50);
  const viewportAreaRef = useRef<HTMLElement>(null);

  const startZoneResize = (zone: 'drawer' | 'split' | 'inspector', e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startDrawer = drawerWidth;
    const startInspector = inspectorWidth;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      if (zone === 'drawer') {
        setDrawerWidth(Math.max(155, Math.min(400, startDrawer + dx)));
      } else if (zone === 'inspector') {
        setInspectorWidth(Math.max(190, Math.min(480, startInspector - dx)));
      } else if (zone === 'split' && viewportAreaRef.current) {
        const rect = viewportAreaRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          const pct = ((ev.clientX - rect.left) / rect.width) * 100;
          setSplitRatio(Math.max(20, Math.min(80, pct)));
        }
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  const [selection, setSelection] = useState<SelectionItem[]>([]);
  const [customObjects, setCustomObjects] = useState<ParsedCustomObject[]>(() => {
    try {
      const saved = localStorage.getItem('plandraft_custom_objects');
      return saved ? (JSON.parse(saved) as ParsedCustomObject[]) : [];
    } catch {
      return [];
    }
  });
  const [customMaterials, setCustomMaterials] = useState<ParsedCustomObject[]>(() => {
    try {
      const saved = localStorage.getItem('plandraft_custom_materials');
      return saved ? (JSON.parse(saved) as ParsedCustomObject[]) : [];
    } catch {
      return [];
    }
  });
  const [selectedFurnitureTemplate, setSelectedFurnitureTemplate] =
    useState<FurnitureCatalogEntry>(FURNITURE_CATALOG[0]);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [objectEditorOpen, setObjectEditorOpen] = useState(false);
  const [editorInitialObj, setEditorInitialObj] = useState<ParsedCustomObject | null>(null);
  const [editingPlanFurnitureId, setEditingPlanFurnitureId] = useState<string | null>(null);
  const [customJsonInput, setCustomJsonInput] = useState('');
  const [customCategory, setCustomCategory] = useState<string>('auto');
  const [customJsonError, setCustomJsonError] = useState<string | null>(null);
  const [roomCheckedIds, setRoomCheckedIds] = useState<string[]>([]);
  const [renamingRoomId, setRenamingRoomId] = useState<string | null>(null);
  const [bulkScaleW, setBulkScaleW] = useState<string>('');
  const [bulkScaleD, setBulkScaleD] = useState<string>('');

  const [snapGrid, setSnapGrid] = useState(true);
  const [snapEndpoints, setSnapEndpoints] = useState(true);
  const [orthoEnabled, setOrthoEnabled] = useState(true);
  const [gostMode, setGostMode] = useState(false);
  const [gridSizeMm] = useState(100);

  const [zoom, setZoom] = useState(0.065);
  const [pan, setPan] = useState<Point>({ x: 110, y: 110 });
  const [cursorWorld, setCursorWorld] = useState<Point>({ x: 0, y: 0 });

  const [layers, setLayers] = useState<LayerVisibility>({
    grid: true,
    dimensions: true,
    autoDimensions: true,
    furniture: true,
    ledStrips: true,
    electrical: true,
    labels: true,
    underlay: true,
    rooms: true,
  });

  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportModalFormat, setExportModalFormat] = useState<'svg' | 'dxf' | 'png_light' | 'png_blueprint' | 'pdf' | null>(null);
  const [exportOptions, setExportOptions] = useState<ExportOptions>(DEFAULT_EXPORT_OPTIONS);
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcConfig, setCalcConfig] = useState<CalculatorConfig>(DEFAULT_CALCULATOR_CONFIG);
  const [baseboardConfig, setBaseboardConfig] = useState<BaseboardConfig>(DEFAULT_BASEBOARD_CONFIG);
  const [calcTab, setCalcTab] = useState<'estimate' | 'registry'>('estimate');
  const [roomCalcConfigs, setRoomCalcConfigs] = useState<Record<string, CalculatorConfig>>({});
  const [roomBaseboardConfigs, setRoomBaseboardConfigs] = useState<Record<string, BaseboardConfig>>({});
  const [activeMultiRoomId, setActiveMultiRoomId] = useState<string | null>(null);
  const [calcScope, setCalcScope] = useState<CalculatorScope>({ mode: 'all' });
  const [ledReservePercent, setLedReservePercent] = useState<number>(25);
  const [expandedRoomIdx, setExpandedRoomIdx] = useState<number | null>(0);
  const [expandedRoomObjectId, setExpandedRoomObjectId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingImportKind = useRef<'svg' | 'dxf' | 'image' | 'pdf' | 'json'>('svg');

  const notify = useCallback((msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 3500);
  }, []);

  const updatePlan = useCallback(
    (updater: (prev: FloorPlanState) => FloorPlanState, recordHistory = true) => {
      setPlan((prev) => {
        const next = updater(prev);
        if (recordHistory) {
          setHistory((h) => [...h.slice(-39), prev]);
          setFuture([]);
        }
        return next;
      });
    },
    []
  );

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [plan, ...f]);
      setPlan(previous);
      return h.slice(0, -1);
    });
  }, [plan]);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h, plan]);
      setPlan(next);
      return f.slice(1);
    });
  }, [plan]);

  const rooms = useMemo(() => detectRooms(plan.walls), [plan.walls]);
  const totalAreaSqM = useMemo(
    () => rooms.reduce((acc, r) => acc + r.areaSqM, 0),
    [rooms]
  );
  const calcSummary = useMemo(
    () => calculateMaterialEstimates(plan, rooms, calcConfig, calcScope),
    [plan, rooms, calcConfig, calcScope]
  );
  const baseboardSummary = useMemo(
    () => computeBaseboardEstimate(plan, rooms, calcScope, baseboardConfig),
    [plan, rooms, calcScope, baseboardConfig]
  );
  const editingMultiRoomId =
    calcScope.mode === 'rooms'
      ? activeMultiRoomId && calcScope.roomIds.includes(activeMultiRoomId)
        ? activeMultiRoomId
        : calcScope.roomIds[0] ?? null
      : null;
  const activeCalcConfig = editingMultiRoomId
    ? roomCalcConfigs[editingMultiRoomId] ?? calcConfig
    : calcConfig;
  const activeBaseboardConfig = editingMultiRoomId
    ? roomBaseboardConfigs[editingMultiRoomId] ?? baseboardConfig
    : baseboardConfig;
  const activeCalcSummary = useMemo(
    () =>
      editingMultiRoomId
        ? calculateMaterialEstimates(plan, rooms, activeCalcConfig, { mode: 'room', roomId: editingMultiRoomId })
        : calcSummary,
    [editingMultiRoomId, plan, rooms, activeCalcConfig, calcSummary]
  );
  const activeBaseboardSummary = useMemo(
    () =>
      editingMultiRoomId
        ? computeBaseboardEstimate(plan, rooms, { mode: 'room', roomId: editingMultiRoomId }, activeBaseboardConfig)
        : baseboardSummary,
    [editingMultiRoomId, plan, rooms, activeBaseboardConfig, baseboardSummary]
  );
  const multiRoomSummary = useMemo(
    () =>
      calcScope.mode === 'rooms'
        ? calculateMultiRoomEstimates(
            plan,
            rooms,
            calcScope.roomIds,
            roomCalcConfigs,
            calcConfig,
            roomBaseboardConfigs,
            baseboardConfig
          )
        : null,
    [calcScope, plan, rooms, roomCalcConfigs, calcConfig, roomBaseboardConfigs, baseboardConfig]
  );
  const ledSummary = useMemo(
    () => calculateLedPowerSummary(plan.ledStrips || [], ledReservePercent),
    [plan.ledStrips, ledReservePercent]
  );
  const electricalSummary = useMemo(
    () => computePanelSchedule(plan.electricalNodes || [], plan.electricalRoutes || [], plan.furniture),
    [plan.electricalNodes, plan.electricalRoutes, plan.furniture]
  );

  const deleteSelectionItems = useCallback(
    (items: SelectionItem[]) => {
      if (items.length === 0) return;
      const wallIds = new Set(items.filter((i) => i.kind === 'wall').map((i) => i.id));
      const openingIds = new Set(items.filter((i) => i.kind === 'opening').map((i) => i.id));
      const furnIds = new Set(items.filter((i) => i.kind === 'furniture').map((i) => i.id));
      const ledIds = new Set(items.filter((i) => i.kind === 'led').map((i) => i.id));
      const elIds = new Set(items.filter((i) => i.kind === 'electrical').map((i) => i.id));
      const dimIds = new Set(items.filter((i) => i.kind === 'dimension').map((i) => i.id));
      const labelIds = new Set(items.filter((i) => i.kind === 'label').map((i) => i.id));
      updatePlan((prev) => {
        const nextNodes = (prev.electricalNodes || []).filter((n) => !elIds.has(n.id));
        return {
          ...prev,
          walls: prev.walls.filter((w) => !wallIds.has(w.id)),
          openings: prev.openings.filter((o) => !openingIds.has(o.id) && !wallIds.has(o.wallId)),
          furniture: prev.furniture.filter((f) => !furnIds.has(f.id)),
          ledStrips: (prev.ledStrips || []).filter((s) => !ledIds.has(s.id)),
          electricalNodes: nextNodes,
          electricalRoutes: autoRouteElectrical(nextNodes, prev.furniture),
          dimensions: prev.dimensions.filter((d) => !dimIds.has(d.id)),
          labels: prev.labels.filter((l) => !labelIds.has(l.id)),
        };
      });
      setSelection([]);
    },
    [updatePlan]
  );

  const clipboardRef = useRef<{
    walls: Wall[];
    furniture: FurnitureItem[];
    ledStrips: LedStrip[];
    electricalNodes: ElectricalNode[];
    dimensions: DimensionLine[];
    labels: TextLabel[];
    pasteCount: number;
  } | null>(null);

  const copySelection = useCallback(() => {
    if (selection.length === 0) return;
    const wallIds = new Set(selection.filter((i) => i.kind === 'wall').map((i) => i.id));
    const furnIds = new Set(selection.filter((i) => i.kind === 'furniture').map((i) => i.id));
    const ledIds = new Set(selection.filter((i) => i.kind === 'led').map((i) => i.id));
    const elIds = new Set(selection.filter((i) => i.kind === 'electrical').map((i) => i.id));
    const dimIds = new Set(selection.filter((i) => i.kind === 'dimension').map((i) => i.id));
    const labelIds = new Set(selection.filter((i) => i.kind === 'label').map((i) => i.id));

    clipboardRef.current = {
      walls: plan.walls.filter((w) => wallIds.has(w.id)).map((w) => ({ ...w })),
      furniture: plan.furniture.filter((f) => furnIds.has(f.id)).map((f) => ({ ...f })),
      ledStrips: (plan.ledStrips || []).filter((s) => ledIds.has(s.id)).map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })),
      electricalNodes: (plan.electricalNodes || []).filter((n) => elIds.has(n.id)).map((n) => ({ ...n })),
      dimensions: plan.dimensions.filter((d) => dimIds.has(d.id)).map((d) => ({ ...d })),
      labels: plan.labels.filter((l) => labelIds.has(l.id)).map((l) => ({ ...l })),
      pasteCount: 0,
    };
    notify(`Скопировано объектов: ${selection.length}`);
  }, [selection, plan, notify]);

  const pasteClipboard = useCallback(() => {
    const cb = clipboardRef.current;
    if (!cb) return;
    cb.pasteCount += 1;
    const off = cb.pasteCount * 300;
    const newSelection: SelectionItem[] = [];

    const newWalls: Wall[] = cb.walls.map((w) => {
      const id = uid('w');
      newSelection.push({ kind: 'wall', id });
      return { ...w, id, x1: w.x1 + off, y1: w.y1 + off, x2: w.x2 + off, y2: w.y2 + off };
    });
    const newFurniture: FurnitureItem[] = cb.furniture.map((f) => {
      const id = uid('furn');
      newSelection.push({ kind: 'furniture', id });
      return { ...f, id, x: f.x + off, y: f.y + off };
    });
    const newLeds: LedStrip[] = cb.ledStrips.map((s) => {
      const id = uid('led');
      newSelection.push({ kind: 'led', id });
      return { ...s, id, points: s.points.map((p) => ({ x: p.x + off, y: p.y + off })) };
    });
    const newEl: ElectricalNode[] = cb.electricalNodes.map((n) => {
      const id = uid('el');
      newSelection.push({ kind: 'electrical', id });
      return { ...n, id, label: `${n.label} (копия)`, x: n.x + off, y: n.y + off };
    });
    const newDims: DimensionLine[] = cb.dimensions.map((d) => {
      const id = uid('dim');
      newSelection.push({ kind: 'dimension', id });
      return { ...d, id, x1: d.x1 + off, y1: d.y1 + off, x2: d.x2 + off, y2: d.y2 + off };
    });
    const newLabels: TextLabel[] = cb.labels.map((l) => {
      const id = uid('lbl');
      newSelection.push({ kind: 'label', id });
      return { ...l, id, x: l.x + off, y: l.y + off };
    });

    if (newSelection.length === 0) return;

    updatePlan((prev) => {
      const nextNodes = [...(prev.electricalNodes || []), ...newEl];
      return {
        ...prev,
        walls: [...prev.walls, ...newWalls],
        furniture: [...prev.furniture, ...newFurniture],
        ledStrips: [...(prev.ledStrips || []), ...newLeds],
        electricalNodes: nextNodes,
        electricalRoutes:
          newEl.length > 0 ? autoRouteElectrical(nextNodes, [...prev.furniture, ...newFurniture]) : prev.electricalRoutes,
        dimensions: [...prev.dimensions, ...newDims],
        labels: [...prev.labels, ...newLabels],
      };
    });
    setSelection(newSelection);
    notify(`Вставлено объектов: ${newSelection.length}`);
  }, [updatePlan, notify]);

  // Global keyboard shortcuts (Ctrl+C, Ctrl+V, Ctrl+Z, Ctrl+Y, Delete — works in any keyboard layout)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && (e.code === 'KeyZ' || e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (isMod && (e.code === 'KeyY' || e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        redo();
      } else if (isMod && (e.code === 'KeyC' || e.key.toLowerCase() === 'c')) {
        if (selection.length > 0) {
          e.preventDefault();
          copySelection();
        }
      } else if (isMod && (e.code === 'KeyV' || e.key.toLowerCase() === 'v')) {
        if (clipboardRef.current) {
          e.preventDefault();
          pasteClipboard();
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection.length > 0 && tool === 'select') {
          deleteSelectionItems(selection);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, copySelection, pasteClipboard, selection, tool, deleteSelectionItems]);

  // Fit view to plan
  const fitToView = useCallback(() => {
    if (plan.walls.length === 0) {
      setZoom(0.065);
      setPan({ x: 120, y: 120 });
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const w of plan.walls) {
      minX = Math.min(minX, w.x1, w.x2);
      minY = Math.min(minY, w.y1, w.y2);
      maxX = Math.max(maxX, w.x1, w.x2);
      maxY = Math.max(maxY, w.y1, w.y2);
    }
    const spanW = Math.max(2000, maxX - minX);
    const spanH = Math.max(2000, maxY - minY);
    const nextZoom = Math.min(0.15, Math.min(620 / spanW, 480 / spanH));
    setZoom(nextZoom);
    setPan({
      x: 100 - minX * nextZoom,
      y: 100 - minY * nextZoom,
    });
  }, [plan.walls]);

  // Import triggers
  const triggerImport = (kind: 'svg' | 'dxf' | 'image' | 'pdf' | 'json') => {
    pendingImportKind.current = kind;
    setImportOpen(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      if (kind === 'svg') fileInputRef.current.accept = '.svg,image/svg+xml';
      else if (kind === 'dxf') fileInputRef.current.accept = '.dxf';
      else if (kind === 'image') fileInputRef.current.accept = 'image/png,image/jpeg,image/webp';
      else if (kind === 'pdf') fileInputRef.current.accept = '.pdf,application/pdf';
      else fileInputRef.current.accept = '.json,application/json';
      fileInputRef.current.click();
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const kind = pendingImportKind.current;
    try {
      if (kind === 'svg') {
        const text = await file.text();
        const res = importFromSvg(text);
        if (res.walls.length === 0) {
          notify('В SVG не найдено линий стен');
          return;
        }
        updatePlan((prev) => ({
          ...prev,
          name: file.name.replace(/\.svg$/i, ''),
          walls: res.walls,
          openings: [],
          labels: res.labels,
        }));
        notify(`Импортировано стен из SVG: ${res.walls.length}`);
      } else if (kind === 'dxf') {
        const text = await file.text();
        const res = importFromDxf(text);
        if (res.walls.length === 0) {
          notify('В DXF не найдено геометрии стен');
          return;
        }
        updatePlan((prev) => ({
          ...prev,
          name: file.name.replace(/\.dxf$/i, ''),
          walls: res.walls,
          openings: [],
          labels: res.labels,
        }));
        notify(`Импортировано стен из CAD (DXF): ${res.walls.length}`);
      } else if (kind === 'image') {
        const underlay = await importImageAsUnderlay(file);
        updatePlan((prev) => ({ ...prev, underlay }));
        setLayers((l) => ({ ...l, underlay: true }));
        notify('Подложка PNG/JPG загружена. Можно откалибровать масштаб.');
      } else if (kind === 'pdf') {
        const underlay = await importPdfAsUnderlay(file);
        updatePlan((prev) => ({ ...prev, underlay }));
        setLayers((l) => ({ ...l, underlay: true }));
        notify('PDF отрендерен как подложка. Можно откалибровать масштаб.');
      } else if (kind === 'json') {
        const text = await file.text();
        const parsed = JSON.parse(text) as FloorPlanState;
        if (!Array.isArray(parsed.walls)) throw new Error('Invalid JSON');
        updatePlan(() => parsed);
        notify('Проект JSON загружен');
      }
    } catch (err) {
      console.error(err);
      notify('Ошибка импорта файла');
    }
  };

  // Export handlers
  const safeBaseName = (plan.name || 'plan').replace(/[^\wа-яА-ЯёЁ-]+/g, '_');

  const openExportModal = (fmt: 'svg' | 'dxf' | 'png_light' | 'png_blueprint' | 'pdf') => {
    setExportOpen(false);
    setExportModalFormat(fmt);
  };

  const runConfirmedExport = async () => {
    const fmt = exportModalFormat;
    if (!fmt) return;
    setExportModalFormat(null);
    if (fmt === 'svg') {
      const svg = exportToSvg(plan, exportOptions, rooms);
      downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${safeBaseName}.svg`);
      notify('Экспортировано в SVG');
    } else if (fmt === 'dxf') {
      const dxf = exportToDxf(plan, exportOptions);
      downloadBlob(new Blob([dxf], { type: 'application/dxf;charset=utf-8' }), `${safeBaseName}.dxf`);
      notify('Экспортировано в AutoCAD DXF');
    } else if (fmt === 'png_light' || fmt === 'png_blueprint') {
      const blob = await exportToPng(plan, rooms, exportOptions, fmt === 'png_light' ? 'light' : 'blueprint');
      downloadBlob(blob, `${safeBaseName}.png`);
      notify('Экспортировано в PNG');
    } else if (fmt === 'pdf') {
      exportToPdf(plan, rooms, exportOptions);
      notify('Экспортировано в векторный PDF (A3)');
    }
  };

  const handleExportJson = () => {
    setExportOpen(false);
    const json = JSON.stringify(plan, null, 2);
    downloadBlob(new Blob([json], { type: 'application/json' }), `${safeBaseName}.json`);
    notify('Проект сохранён в JSON');
  };

  const handleFinishCalibrate = (measuredMm: number) => {
    const input = window.prompt('Введите реальную длину выбранного отрезка (в метрах, например 3.5):', '3.0');
    if (!input) {
      setTool('select');
      return;
    }
    const meters = parseFloat(input.replace(',', '.'));
    if (Number.isFinite(meters) && meters > 0 && plan.underlay) {
      const targetMm = meters * 1000;
      const ratio = targetMm / measuredMm;
      updatePlan((prev) =>
        prev.underlay
          ? {
              ...prev,
              underlay: {
                ...prev.underlay,
                widthMm: Math.round(prev.underlay.widthMm * ratio),
                heightMm: Math.round(prev.underlay.heightMm * ratio),
              },
            }
          : prev
      );
      notify(`Масштаб подложки откалиброван (×${ratio.toFixed(2)})`);
    }
    setTool('select');
  };

  // Selected entity references for inspector (single selection)
  const singleSel = selection.length === 1 ? selection[0] : null;
  const selectedWall =
    singleSel?.kind === 'wall' ? plan.walls.find((w) => w.id === singleSel.id) : undefined;
  const selectedOpening =
    singleSel?.kind === 'opening' ? plan.openings.find((o) => o.id === singleSel.id) : undefined;
  const selectedFurniture =
    singleSel?.kind === 'furniture' ? plan.furniture.find((f) => f.id === singleSel.id) : undefined;
  const selectedLed =
    singleSel?.kind === 'led' ? (plan.ledStrips || []).find((s) => s.id === singleSel.id) : undefined;
  const selectedElectrical =
    singleSel?.kind === 'electrical' ? (plan.electricalNodes || []).find((n) => n.id === singleSel.id) : undefined;
  const selectedLabel =
    singleSel?.kind === 'label' ? plan.labels.find((l) => l.id === singleSel.id) : undefined;

  const allCatalogItems = useMemo(() => {
    const seen = new Set<string>();
    const combined: Array<FurnitureCatalogEntry & Partial<ParsedCustomObject>> = [];
    for (const item of [...customObjects, ...externalGitObjects, ...FURNITURE_CATALOG]) {
      if (seen.has(item.label)) continue;
      seen.add(item.label);
      combined.push(item);
    }
    return combined;
  }, [customObjects, externalGitObjects]);

  const allMaterials = useMemo(() => {
    const seen = new Set<string>();
    const combined: ParsedCustomObject[] = [];
    for (const m of [...customMaterials, ...externalGitMaterials]) {
      const key = `${m.label}_${m.sourceRepoId || 'local'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(m);
    }
    return combined;
  }, [customMaterials, externalGitMaterials]);

  const furnitureCategories = useMemo(() => {
    const map = new Map<string, FurnitureCatalogEntry[]>();
    for (const item of allCatalogItems) {
      if (!map.has(item.category)) map.set(item.category, []);
      map.get(item.category)!.push(item);
    }
    return Array.from(map.entries());
  }, [allCatalogItems]);

  const handleAddCustomObjects = () => {
    try {
      setCustomJsonError(null);
      const parsed = parseCustomObjectJson(customJsonInput).map((item) => ({
        ...item,
        category: customCategory === 'auto' ? item.category : customCategory,
      }));
      const materialItems = parsed.filter((x) => x.kind === 'material');
      const ledItems = parsed.filter((x) => x.kind === 'led');
      const objItems = parsed.filter((x) => x.kind !== 'led' && x.kind !== 'material');

      if (materialItems.length > 0) {
        const nextMaterials = [...materialItems, ...customMaterials];
        setCustomMaterials(nextMaterials);
        localStorage.setItem('plandraft_custom_materials', JSON.stringify(nextMaterials));
        notify(`Материал «${materialItems[0].label}» добавлен в калькулятор отделки`);
      }

      if (objItems.length > 0) {
        const nextCustom = [...objItems, ...customObjects];
        setCustomObjects(nextCustom);
        localStorage.setItem('plandraft_custom_objects', JSON.stringify(nextCustom));
        setSelectedFurnitureTemplate(objItems[0]);
        setTool('furniture');
      }

      if (ledItems.length > 0) {
        const newStrips = ledItems.map((l, idx) => ({
          id: uid('led'),
          label: l.label,
          points: [
            { x: 1000, y: 1000 + idx * 400 },
            { x: 1000 + (l.lengthMm ?? 5000), y: 1000 + idx * 400 },
          ],
          wattsPerMeter: l.wattsPerMeter ?? 14.4,
          voltage: l.voltage ?? 24,
          color: l.color || '#fde047',
          brightnessPercent: l.brightnessPercent ?? 100,
          lumensPerMeter: l.lumensPerMeter ?? 1200,
          rollLengthM: (l.lengthMm ?? 5000) / 1000,
          elevationMm: 2620,
          pricePerMeter: l.pricePerMeter,
          price: l.price,
        }));
        updatePlan((prev) => ({
          ...prev,
          ledStrips: [...(prev.ledStrips || []), ...newStrips],
        }));
        setSelection([{ kind: 'led', id: newStrips[0].id }]);
      }

      setCustomJsonInput('');
      setCustomModalOpen(false);
      notify(
        ledItems.length > 0 && objItems.length === 0
          ? `Добавлено LED-лент на план: ${ledItems.length}`
          : `Добавлено объектов: ${parsed.length}`
      );
    } catch (err) {
      setCustomJsonError(err instanceof Error ? err.message : 'Некорректный JSON');
    }
  };

  // Multi-floor helpers
  const floorsList: FloorLevel[] = useMemo(() => {
    if (plan.floors && plan.floors.length > 0) return plan.floors;
    return [
      {
        id: 'floor_1',
        name: '1 этаж',
        elevationMm: 0,
        ceilingHeightMm: 2700,
        walls: plan.walls,
        openings: plan.openings,
        furniture: plan.furniture,
        ledStrips: plan.ledStrips || [],
        dimensions: plan.dimensions,
        labels: plan.labels,
        underlay: plan.underlay,
      },
    ];
  }, [plan]);
  const activeFloorId = plan.activeFloorId || floorsList[0].id;

  const syncCurrentToFloor = (p: FloorPlanState): FloorLevel[] => {
    const baseFloors = p.floors && p.floors.length > 0 ? p.floors : floorsList;
    const curId = p.activeFloorId || baseFloors[0].id;
    return baseFloors.map((fl) =>
      fl.id === curId
        ? {
            ...fl,
            walls: p.walls,
            openings: p.openings,
            furniture: p.furniture,
            ledStrips: p.ledStrips || [],
            dimensions: p.dimensions,
            labels: p.labels,
            underlay: p.underlay,
          }
        : fl
    );
  };

  const switchFloor = (targetId: string) => {
    if (targetId === activeFloorId) return;
    updatePlan((p) => {
      const updated = syncCurrentToFloor(p);
      const target = updated.find((fl) => fl.id === targetId);
      if (!target) return p;
      return {
        ...p,
        floors: updated,
        activeFloorId: target.id,
        walls: target.walls,
        openings: target.openings,
        furniture: target.furniture,
        ledStrips: target.ledStrips || [],
        dimensions: target.dimensions,
        labels: target.labels,
        underlay: target.underlay,
      };
    });
    setSelection([]);
  };

  const addFloor = () => {
    updatePlan((p) => {
      const updated = syncCurrentToFloor(p);
      const nextNum = updated.length + 1;
      const newFloor: FloorLevel = {
        id: uid('floor'),
        name: `${nextNum} этаж`,
        elevationMm: (nextNum - 1) * 2850,
        ceilingHeightMm: 2700,
        walls: [],
        openings: [],
        furniture: [],
        ledStrips: [],
        dimensions: [],
        labels: [],
        underlay: null,
      };
      return {
        ...p,
        floors: [...updated, newFloor],
        activeFloorId: newFloor.id,
        walls: [],
        openings: [],
        furniture: [],
        ledStrips: [],
        dimensions: [],
        labels: [],
        underlay: null,
      };
    });
    setSelection([]);
    notify('Добавлен новый этаж');
  };

  // Instant local autosave (web mode only)
  useEffect(() => {
    if (offlineMode) return;
    const t = setTimeout(() => {
      saveLocalProject(activeProjectId, plan, {
        source: activeGithubPath ? 'github' : 'local',
        githubPath: activeGithubPath,
      });
    }, 1000);
    return () => clearTimeout(t);
  }, [offlineMode, activeProjectId, activeGithubPath, plan]);

  const commitProjectToGitHub = useCallback(
    async (message: string) => {
      if (offlineMode || !isGitHubConfigured(ghConfig)) return;
      setSyncStatus('syncing');
      try {
        const filePath =
          activeGithubPath || buildGitHubFilePath(ghConfig, slugifyProjectName(plan.name, activeProjectId));
        await saveProjectToGitHub(ghConfig, filePath, plan, message);
        const h = hashPlanContent(plan);
        lastSyncedHashRef.current = h;
        setActiveGithubPath(filePath);
        saveLocalProject(activeProjectId, plan, {
          source: 'github',
          githubPath: filePath,
          lastSyncedHash: h,
        });
        setSyncStatus('synced');
      } catch (err) {
        setSyncStatus('error');
        throw err;
      }
    },
    [offlineMode, ghConfig, activeGithubPath, activeProjectId, plan]
  );

  // Periodic smart GitHub autosave when changes exist
  useEffect(() => {
    if (offlineMode || !isGitHubConfigured(ghConfig) || !ghConfig.autosaveEnabled) return;
    const intervalMs = Math.max(30, ghConfig.autosaveIntervalSec || 120) * 1000;
    const timer = setInterval(() => {
      const curHash = hashPlanContent(plan);
      if (curHash === lastSyncedHashRef.current) return;
      commitProjectToGitHub(`chore(autosave): Автосохранение «${plan.name || 'Проект'}»`).catch(() => {});
    }, intervalMs);
    return () => clearInterval(timer);
  }, [offlineMode, ghConfig, plan, commitProjectToGitHub]);

  const syncAllSharedLibraries = useCallback(async () => {
    if (offlineMode || sharedRepos.length === 0) {
      return { objectsCount: 0, materialsCount: 0 };
    }
    const results = await Promise.allSettled(sharedRepos.map((r) => fetchSharedLibraryCatalog(r)));
    const objs: ParsedCustomObject[] = [];
    const mats: ParsedCustomObject[] = [];
    for (const res of results) {
      if (res.status === 'fulfilled') {
        objs.push(...res.value.objects);
        mats.push(...res.value.materials);
      }
    }
    setExternalGitObjects(objs);
    setExternalGitMaterials(mats);
    return { objectsCount: objs.length, materialsCount: mats.length };
  }, [offlineMode, sharedRepos]);

  useEffect(() => {
    if (!offlineMode && sharedRepos.length > 0) {
      syncAllSharedLibraries().catch(() => {});
    }
  }, [offlineMode, sharedRepos, syncAllSharedLibraries]);

  const handlePublishToSharedGit = async (item: ParsedCustomObject) => {
    if (sharedRepos.length === 0) {
      notify('Сначала подключите общий GitHub-репозиторий (в меню Проекты → Общие базы)');
      return;
    }
    let targetRepo = sharedRepos[0];
    if (sharedRepos.length > 1) {
      const listTxt = sharedRepos.map((r, i) => `${i + 1}. ${r.name} (${r.owner}/${r.repo})`).join('\n');
      const pick = window.prompt(`Выберите номер общей Git-базы для сохранения «${item.label}»:\n${listTxt}`, '1');
      if (!pick) return;
      const idx = Math.max(0, Math.min(sharedRepos.length - 1, (Number(pick) || 1) - 1));
      targetRepo = sharedRepos[idx];
    }
    try {
      await publishItemToSharedLibrary(targetRepo, item);
      await syncAllSharedLibraries();
      notify(`«${item.label}» сохранён в общую Git-базу «${targetRepo.name}»`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ошибка записи в Git-базу');
    }
  };

  const findPointInsideRoom = (room: DetectedRoom): Point => {
    if (pointInPolygon(room.centroid, room.points)) {
      return { x: Math.round(room.centroid.x), y: Math.round(room.centroid.y) };
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const pt of room.points) {
      minX = Math.min(minX, pt.x);
      minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x);
      maxY = Math.max(maxY, pt.y);
    }
    for (let gx = 1; gx <= 6; gx++) {
      for (let gy = 1; gy <= 6; gy++) {
        const probe = {
          x: Math.round(minX + ((maxX - minX) * gx) / 7),
          y: Math.round(minY + ((maxY - minY) * gy) / 7),
        };
        if (pointInPolygon(probe, room.points)) return probe;
      }
    }
    return { x: Math.round(room.centroid.x), y: Math.round(room.centroid.y) };
  };

  const renameRoom = (room: DetectedRoom, nextText: string) => {
    updatePlan((p) => {
      const existing = p.labels.find((l) => pointInPolygon({ x: l.x, y: l.y }, room.points));
      if (existing) {
        return {
          ...p,
          labels: p.labels.map((l) => (l.id === existing.id ? { ...l, text: nextText } : l)),
        };
      }
      const pos = findPointInsideRoom(room);
      return {
        ...p,
        labels: [
          ...p.labels,
          {
            id: uid('lbl'),
            x: pos.x,
            y: pos.y,
            text: nextText,
            fontSize: 16,
          },
        ],
      };
    }, false);
  };

  return (
    <div className="app-shell">
      <input ref={fileInputRef} type="file" style={{ display: 'none' }} onChange={handleFileImport} />

      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-group">
          <div className="brand">
            <div className="brand-badge">PD</div>
            <span>PlanDraft CAD</span>
          </div>
          <input
            className="project-name-input"
            value={plan.name}
            onChange={(e) => updatePlan((p) => ({ ...p, name: e.target.value }), false)}
            title="Название проекта"
          />
          <button className="btn btn-icon" onClick={undo} disabled={history.length === 0} title="Отменить (Ctrl+Z)">
            <Undo2 size={14} />
          </button>
          <button className="btn btn-icon" onClick={redo} disabled={future.length === 0} title="Повторить (Ctrl+Y)">
            <Redo2 size={14} />
          </button>
          {!offlineMode && (
            <>
              <button
                className="btn"
                onClick={() => setProjectModalTab('projects')}
                title="Выбор и управление проектами"
              >
                <FolderOpen size={13} /> Проекты
              </button>
              <button
                className="btn"
                onClick={() => setProjectModalTab(isGitHubConfigured(ghConfig) ? 'history' : 'github')}
                title="Сохранение в GitHub и история изменений"
              >
                <GitBranch size={13} />
                <span>Git</span>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background:
                      syncStatus === 'synced'
                        ? '#22c55e'
                        : syncStatus === 'syncing'
                        ? '#eab308'
                        : syncStatus === 'error'
                        ? '#ef4444'
                        : '#64748b',
                  }}
                />
              </button>
            </>
          )}
        </div>

        <div className="topbar-group">
          <div className="segmented" title="Этажи">
            <select
              className="select-ctrl"
              style={{ height: 24, border: 'none', background: 'transparent' }}
              value={activeFloorId}
              onChange={(e) => switchFloor(e.target.value)}
            >
              {floorsList.map((fl) => (
                <option key={fl.id} value={fl.id} style={{ background: '#111827' }}>
                  {fl.name}
                </option>
              ))}
            </select>
            <button onClick={addFloor} title="Добавить этаж" style={{ padding: '0 7px' }}>
              + Этаж
            </button>
          </div>

          <div className="segmented" title="Режим просмотра">
            <button className={viewMode === '2d' ? 'active' : ''} onClick={() => setViewMode('2d')}>
              2D
            </button>
            <button className={viewMode === 'split' ? 'active' : ''} onClick={() => setViewMode('split')}>
              2D + 3D
            </button>
            <button className={viewMode === '3d' ? 'active' : ''} onClick={() => setViewMode('3d')}>
              3D
            </button>
          </div>

          <select
            className="select-ctrl"
            value={plan.units}
            onChange={(e) => updatePlan((p) => ({ ...p, units: e.target.value as UnitSystem }), false)}
            title="Единицы измерения"
          >
            <option value="mm">мм</option>
            <option value="cm">см</option>
            <option value="m">м</option>
            <option value="ft">ft-in</option>
          </select>

          <button
            className={`btn ${snapGrid ? 'btn-active' : ''}`}
            onClick={() => setSnapGrid((v) => !v)}
            title="Привязка к сетке"
          >
            <Grid3x3 size={14} /> Сетка
          </button>
          <button
            className={`btn ${snapEndpoints ? 'btn-active' : ''}`}
            onClick={() => setSnapEndpoints((v) => !v)}
            title="Привязка к узлам стен"
          >
            <Magnet size={14} /> Узлы
          </button>
          <button
            className={`btn ${orthoEnabled ? 'btn-active' : ''}`}
            onClick={() => setOrthoEnabled((v) => !v)}
            title="Ортогональное выравнивание (0°/45°/90°)"
          >
            <Compass size={14} /> Орто
          </button>
          <button
            className={`btn ${gostMode ? 'btn-active' : ''}`}
            onClick={() => {
              const next = !gostMode;
              setGostMode(next);
              setExportOptions((prev) => ({ ...prev, gostMode: next }));
              notify(next ? 'Включён режим ГОСТ 21.501' : 'Режим ГОСТ выключен');
            }}
            title="Режим оформления чертежей по ГОСТ 21.501 (белый лист, штриховка стен, рамка и штамп)"
          >
            ГОСТ
          </button>
          <button className="btn btn-icon" onClick={fitToView} title="Показать весь план">
            <Maximize2 size={14} />
          </button>
        </div>

        <div className="topbar-group">
          <button
            className="btn"
            onClick={() => {
              updatePlan(() => SAMPLE_APARTMENT);
              setSelection([]);
              notify('Загружен образец Евро-2к');
            }}
          >
            Образец
          </button>
          <button
            className="btn"
            onClick={() => {
              updatePlan(() => EMPTY_PLAN);
              setSelection([]);
              notify('Холст очищен');
            }}
            title="Новый пустой план"
          >
            <FilePlus size={14} /> Новый
          </button>
          <button
            className="btn"
            onClick={() => {
              setEditorInitialObj(null);
              setEditingPlanFurnitureId(null);
              setObjectEditorOpen(true);
            }}
            title="Открыть 3D-конструктор кухонных модулей и присадки"
          >
            <Wrench size={14} /> Конструктор
          </button>
          <button
            className="btn"
            onClick={() => {
              setCustomJsonError(null);
              setCustomModalOpen(true);
            }}
            title="Создать свой объект через внешний ИИ (JSON)"
          >
            <Sparkles size={14} /> Свой объект
          </button>
          <button
            className="btn"
            onClick={() => setCalcOpen(true)}
            title="Калькулятор отделки (стены, потолок, пол, грунт, стоимость)"
          >
            <Calculator size={14} /> Калькулятор
          </button>

          {/* Import Dropdown */}
          <div className="dropdown">
            <button
              className="btn"
              onClick={() => {
                setImportOpen((v) => !v);
                setExportOpen(false);
              }}
            >
              <Upload size={14} /> Импорт
            </button>
            {importOpen && (
              <div className="dropdown-menu">
                <button className="dropdown-item" onClick={() => triggerImport('svg')}>
                  <span>Векторный чертёж</span>
                  <span className="ext">SVG</span>
                </button>
                <button className="dropdown-item" onClick={() => triggerImport('dxf')}>
                  <span>AutoCAD чертёж</span>
                  <span className="ext">CAD / DXF</span>
                </button>
                <button className="dropdown-item" onClick={() => triggerImport('image')}>
                  <span>Подложка для обводки</span>
                  <span className="ext">PNG / JPG</span>
                </button>
                <button className="dropdown-item" onClick={() => triggerImport('pdf')}>
                  <span>Подложка из PDF</span>
                  <span className="ext">PDF</span>
                </button>
                <button className="dropdown-item" onClick={() => triggerImport('json')}>
                  <span>Проект PlanDraft</span>
                  <span className="ext">JSON</span>
                </button>
              </div>
            )}
          </div>

          {/* Export Dropdown */}
          <div className="dropdown">
            <button
              className="btn btn-accent"
              onClick={() => {
                setExportOpen((v) => !v);
                setImportOpen(false);
              }}
            >
              <Download size={14} /> Экспорт
            </button>
            {exportOpen && (
              <div className="dropdown-menu">
                <button className="dropdown-item" onClick={() => openExportModal('svg')}>
                  <span>Векторная графика</span>
                  <span className="ext">SVG</span>
                </button>
                <button className="dropdown-item" onClick={() => openExportModal('dxf')}>
                  <span>AutoCAD чертёж</span>
                  <span className="ext">CAD / DXF</span>
                </button>
                <button className="dropdown-item" onClick={() => openExportModal('png_light')}>
                  <span>Изображение (белый фон)</span>
                  <span className="ext">PNG</span>
                </button>
                <button className="dropdown-item" onClick={() => openExportModal('png_blueprint')}>
                  <span>Чертёж (тёмный фон)</span>
                  <span className="ext">PNG</span>
                </button>
                <button className="dropdown-item" onClick={() => openExportModal('pdf')}>
                  <span>Векторный лист A3</span>
                  <span className="ext">PDF</span>
                </button>
                <button className="dropdown-item" onClick={handleExportJson}>
                  <span>Сохранить проект</span>
                  <span className="ext">JSON</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="workspace">
        {/* Left Tool Dock */}
        <aside className="tool-dock">
          {[
            { id: 'select' as ToolType, label: 'Выбор', icon: <MousePointer size={18} /> },
            { id: 'wall' as ToolType, label: 'Стена', icon: <PenTool size={18} /> },
            { id: 'rect' as ToolType, label: 'Комната', icon: <Square size={18} /> },
            { id: 'door' as ToolType, label: 'Дверь', icon: <DoorOpen size={18} /> },
            { id: 'window' as ToolType, label: 'Окно', icon: <Box size={18} /> },
          ].map((t) => (
            <button
              key={t.id}
              className={`tool-btn ${tool === t.id ? 'active' : ''}`}
              onClick={() => setTool(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}

          <div className="dock-divider" />

          {[
            { id: 'dimension' as ToolType, label: 'Размер', icon: <Ruler size={18} /> },
            { id: 'text' as ToolType, label: 'Текст', icon: <Type size={18} /> },
            { id: 'furniture' as ToolType, label: 'Мебель', icon: <Armchair size={18} /> },
            { id: 'led' as ToolType, label: 'LED', icon: <Lightbulb size={18} /> },
          ].map((t) => (
            <button
              key={t.id}
              className={`tool-btn ${tool === t.id ? 'active' : ''}`}
              onClick={() => setTool(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}

          <button
            className={`tool-btn ${
              tool === 'panel' || tool === 'junction' || tool === 'outlet' || tool === 'switch' || tool === 'low_voltage'
                ? 'active'
                : ''
            }`}
            onClick={() => {
              if (
                tool !== 'panel' &&
                tool !== 'junction' &&
                tool !== 'outlet' &&
                tool !== 'switch' &&
                tool !== 'low_voltage'
              ) {
                setTool('outlet');
              }
            }}
            title="Электрика и слаботочка"
          >
            <Zap size={18} />
            <span>Электрика</span>
          </button>

          <button
            className={`tool-btn ${tool === 'eraser' ? 'active' : ''}`}
            onClick={() => setTool('eraser')}
          >
            <Eraser size={18} />
            <span>Удалить</span>
          </button>
        </aside>

        {/* Grouped Electrical Tools Drawer */}
        {(tool === 'panel' || tool === 'junction' || tool === 'outlet' || tool === 'switch' || tool === 'low_voltage') && (
          <>
          <aside className="furniture-drawer" style={{ width: drawerWidth }}>
            <div className="drawer-header">
              <span>Электрика и слаботочка</span>
            </div>
            <div className="drawer-scroll">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {[
                  { id: 'panel' as ToolType, label: 'Электрощиток (ЩР)', desc: 'Ввод и автоматы', icon: <Zap size={15} color="#ef4444" /> },
                  { id: 'junction' as ToolType, label: 'Распаечная коробка', desc: 'Узел разводки (РК)', icon: <CircleDot size={15} color="#f59e0b" /> },
                  { id: 'outlet' as ToolType, label: 'Розетка 220V', desc: 'Силовая точка', icon: <Plug size={15} color="#ef4444" /> },
                  { id: 'switch' as ToolType, label: 'Выключатель', desc: 'Линия освещения', icon: <ToggleLeft size={15} color="#eab308" /> },
                  { id: 'low_voltage' as ToolType, label: 'Слаботочка (RJ-45)', desc: 'Интернет / ТВ / Домофон', icon: <Wifi size={15} color="#a855f7" /> },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`furn-card ${tool === item.id ? 'active' : ''}`}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: '8px 9px' }}
                    onClick={() => setTool(item.id)}
                  >
                    {item.icon}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                      <span className="furn-card-name">{item.label}</span>
                      <span className="furn-card-size">{item.desc}</span>
                    </div>
                  </button>
                ))}
              </div>

              <div className="dock-divider" style={{ width: '100%', margin: '6px 0' }} />

              <button
                type="button"
                className="btn btn-accent"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => {
                  updatePlan((prev) => {
                    let nodes = prev.electricalNodes || [];
                    if (!nodes.some((n) => n.kind === 'panel')) {
                      nodes = [
                        { id: uid('el'), kind: 'panel', label: 'ЩР 1', x: 300, y: 300, elevationMm: 1500 },
                        ...nodes,
                      ];
                    }
                    const routes = autoRouteElectrical(nodes, prev.furniture);
                    return { ...prev, electricalNodes: nodes, electricalRoutes: routes };
                  });
                  notify('Проводка автоматически проложена от щитка через распаечные коробки');
                }}
              >
                <Zap size={13} /> Авто-проводка
              </button>
            </div>
          </aside>
          <div
            className="resize-splitter"
            onMouseDown={(e) => startZoneResize('drawer', e)}
            title="Потяните, чтобы изменить ширину левого меню"
          />
          </>
        )}

        {/* Furniture Catalog Drawer */}
        {tool === 'furniture' && (
          <>
          <aside className="furniture-drawer" style={{ width: drawerWidth }}>
            <div className="drawer-header">
              <span>Библиотека объектов</span>
              <button
                className="btn btn-icon"
                onClick={() => {
                  setCustomJsonError(null);
                  setCustomModalOpen(true);
                }}
                title="Добавить свой объект через ИИ (JSON)"
              >
                <Plus size={13} /> Свой
              </button>
            </div>
            <div className="drawer-scroll">
              {furnitureCategories.map(([cat, items]) => (
                <div key={cat}>
                  <div className="cat-title">{cat}</div>
                  <div className="furn-grid">
                    {items.map((item, idx) => {
                      const isCustom = customObjects.some((c) => c.label === item.label);
                      return (
                        <div
                          key={`${item.symbol}_${item.label}_${idx}`}
                          className={`furn-card ${
                            selectedFurnitureTemplate.label === item.label &&
                            selectedFurnitureTemplate.symbol === item.symbol
                              ? 'active'
                              : ''
                          }`}
                          style={{ position: 'relative' }}
                          onClick={() => setSelectedFurnitureTemplate(item)}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2 }}>
                            <span className="furn-card-name">{item.label}</span>
                            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="btn btn-icon"
                                style={{ height: 18, width: 18, padding: 0, justifyContent: 'center' }}
                                title="Редактировать объект в 3D-конструкторе"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditorInitialObj({
                                    kind: 'object',
                                    ...item,
                                  });
                                  setEditingPlanFurnitureId(null);
                                  setObjectEditorOpen(true);
                                }}
                              >
                                <Wrench size={10} />
                              </button>
                              {isCustom && (
                                <button
                                  type="button"
                                  className="btn btn-danger btn-icon"
                                  style={{ height: 18, width: 18, padding: 0, justifyContent: 'center' }}
                                  title="Удалить из каталога"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const next = customObjects.filter((c) => c.label !== item.label);
                                    setCustomObjects(next);
                                    localStorage.setItem('plandraft_custom_objects', JSON.stringify(next));
                                  }}
                                >
                                  <X size={10} />
                                </button>
                              )}
                              {!offlineMode && sharedRepos.length > 0 && (
                                <button
                                  type="button"
                                  className="btn btn-icon"
                                  style={{ height: 18, width: 18, padding: 0, justifyContent: 'center' }}
                                  title="Сохранить объект в общую Git-базу"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handlePublishToSharedGit({ kind: 'object', ...item });
                                  }}
                                >
                                  <Upload size={10} />
                                </button>
                              )}
                            </div>
                          </div>
                          {(item as ParsedCustomObject).sourceRepoName && (
                            <span style={{ fontSize: 9, color: '#38bdf8', fontWeight: 600 }}>
                              Внешний • Git: {(item as ParsedCustomObject).sourceRepoName}
                            </span>
                          )}
                          <span className="furn-card-size">
                            {item.width / 10}×{item.depth / 10} см
                            {item.parts && item.parts.length > 1 ? ` • ${item.parts.length} ч.` : ''}
                          </span>
                          {item.price !== undefined && (
                            <span style={{ fontSize: 10, color: 'var(--success)', fontWeight: 600 }}>
                              {formatPrice(item.price, item.currency)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </aside>
          <div
            className="resize-splitter"
            onMouseDown={(e) => startZoneResize('drawer', e)}
            title="Потяните, чтобы изменить ширину каталога"
          />
          </>
        )}

        {/* Center Viewport */}
        <main className="viewport-area" ref={viewportAreaRef}>
          {(viewMode === '2d' || viewMode === 'split') && (
            <div
              className="viewport-pane"
              style={viewMode === 'split' ? { flex: `0 0 ${splitRatio}%` } : undefined}
            >
              <div className="pane-badge">2D Чертёж</div>
              <Canvas2D
                plan={plan}
                rooms={rooms}
                layers={layers}
                tool={tool}
                selectedFurnitureTemplate={selectedFurnitureTemplate}
                selection={selection}
                onSelect={setSelection}
                onChangePlan={updatePlan}
                snapGrid={snapGrid}
                snapEndpoints={snapEndpoints}
                orthoEnabled={orthoEnabled}
                gostMode={gostMode}
                gridSizeMm={gridSizeMm}
                zoom={zoom}
                pan={pan}
                onZoomChange={setZoom}
                onPanChange={setPan}
                onCursorMove={setCursorWorld}
                onFinishCalibrate={handleFinishCalibrate}
              />
            </div>
          )}

          {viewMode === 'split' && (
            <div
              className="resize-splitter"
              onMouseDown={(e) => startZoneResize('split', e)}
              title="Потяните, чтобы изменить ширину зон 2D / 3D"
            />
          )}

          {(viewMode === '3d' || viewMode === 'split') && (
            <div className="viewport-pane" style={{ flex: 1 }}>
              <div className="pane-badge">3D Модель (Three.js)</div>
              <Preview3D plan={plan} rooms={rooms} />
            </div>
          )}
        </main>

        <div
          className="resize-splitter"
          onMouseDown={(e) => startZoneResize('inspector', e)}
          title="Потяните, чтобы изменить ширину правой панели свойств"
        />

        {/* Right Inspector */}
        <aside className="inspector" style={{ width: inspectorWidth }}>
          {/* Selected Element */}
          <div className="inspector-section">
            <div className="inspector-title">
              <span>Свойства {selection.length > 1 ? `(${selection.length})` : ''}</span>
              {selection.length > 0 && (
                <button
                  className="btn btn-danger btn-icon"
                  onClick={() => deleteSelectionItems(selection)}
                  title="Удалить выбранное"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>

            {selection.length === 0 && (
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                Кликните или обведите рамкой объекты. Ctrl+клик — мультивыделение.
              </div>
            )}

            {selection.length > 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Выбрано объектов: <strong style={{ color: 'var(--accent)' }}>{selection.length}</strong>
                </div>
                {selection.some((s) => s.kind === 'furniture') && (
                  <button
                    className="btn"
                    onClick={() => {
                      const ids = new Set(selection.filter((s) => s.kind === 'furniture').map((s) => s.id));
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          ids.has(f.id) ? { ...f, rotation: (f.rotation + 90) % 360 } : f
                        ),
                      }));
                    }}
                  >
                    <RotateCw size={13} /> Повернуть мебель на 90°
                  </button>
                )}
                <button
                  className="btn btn-danger"
                  onClick={() => deleteSelectionItems(selection)}
                >
                  <Trash2 size={13} /> Удалить все ({selection.length})
                </button>
              </div>
            )}

            {selectedWall && (
              <>
                <div className="field-row">
                  <label>Длина (мм)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={50}
                    min={100}
                    value={Math.round(wallLength(selectedWall))}
                    onChange={(e) => {
                      const newLen = Math.max(100, Number(e.target.value) || 1000);
                      const rad = (wallAngleDeg(selectedWall) * Math.PI) / 180;
                      updatePlan((p) => {
                        const nextWalls = p.walls.map((w) =>
                          w.id === selectedWall.id
                            ? {
                                ...w,
                                x2: Math.round(w.x1 + Math.cos(rad) * newLen),
                                y2: Math.round(w.y1 + Math.sin(rad) * newLen),
                              }
                            : w
                        );
                        return {
                          ...p,
                          walls: nextWalls,
                          openings: recomputeOpeningsForUpdatedWalls(p.walls, nextWalls, p.openings),
                        };
                      });
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Угол (°)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={1}
                    value={Number(wallAngleDeg(selectedWall).toFixed(1))}
                    onChange={(e) => {
                      const deg = Number(e.target.value);
                      if (!Number.isFinite(deg)) return;
                      const rad = (deg * Math.PI) / 180;
                      const len = wallLength(selectedWall);
                      updatePlan((p) => {
                        const nextWalls = p.walls.map((w) =>
                          w.id === selectedWall.id
                            ? {
                                ...w,
                                x2: Math.round(w.x1 + Math.cos(rad) * len),
                                y2: Math.round(w.y1 + Math.sin(rad) * len),
                              }
                            : w
                        );
                        return {
                          ...p,
                          walls: nextWalls,
                          openings: recomputeOpeningsForUpdatedWalls(p.walls, nextWalls, p.openings),
                        };
                      });
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Толщина (мм)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={10}
                    min={50}
                    max={600}
                    value={selectedWall.thickness}
                    onChange={(e) => {
                      const val = Math.max(50, Number(e.target.value) || 150);
                      updatePlan((p) => ({
                        ...p,
                        walls: p.walls.map((w) => (w.id === selectedWall.id ? { ...w, thickness: val } : w)),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Высота (мм)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={50}
                    min={500}
                    max={6000}
                    value={selectedWall.height}
                    onChange={(e) => {
                      const val = Math.max(500, Number(e.target.value) || 2700);
                      updatePlan((p) => ({
                        ...p,
                        walls: p.walls.map((w) => (w.id === selectedWall.id ? { ...w, height: val } : w)),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Название</label>
                  <input
                    className="field-input"
                    placeholder="Стена"
                    value={selectedWall.label ?? ''}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        walls: p.walls.map((w) => (w.id === selectedWall.id ? { ...w, label: e.target.value } : w)),
                      }))
                    }
                  />
                </div>
                <div className="field-row">
                  <label>Цена (₽)</label>
                  <input
                    className="field-input"
                    type="number"
                    min={0}
                    step={100}
                    placeholder="—"
                    value={selectedWall.price ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0);
                      updatePlan((p) => ({
                        ...p,
                        walls: p.walls.map((w) => (w.id === selectedWall.id ? { ...w, price: val } : w)),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Комментарий</label>
                  <input
                    className="field-input"
                    placeholder="Заметка..."
                    value={selectedWall.comment ?? ''}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        walls: p.walls.map((w) => (w.id === selectedWall.id ? { ...w, comment: e.target.value } : w)),
                      }))
                    }
                  />
                </div>
              </>
            )}

            {selectedOpening && (
              <>
                <div className="field-row">
                  <label>Тип</label>
                  <span>{selectedOpening.type === 'door' ? 'Дверь' : 'Окно'}</span>
                </div>
                <div className="field-row">
                  <label>Название</label>
                  <input
                    className="field-input"
                    placeholder={selectedOpening.type === 'door' ? 'Дверь' : 'Окно'}
                    value={selectedOpening.label ?? ''}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        openings: p.openings.map((o) =>
                          o.id === selectedOpening.id ? { ...o, label: e.target.value } : o
                        ),
                      }))
                    }
                  />
                </div>
                <div className="field-row">
                  <label>Ширина (мм)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={50}
                    min={400}
                    max={4000}
                    value={selectedOpening.width}
                    onChange={(e) => {
                      const val = Math.max(400, Number(e.target.value) || 850);
                      updatePlan((p) => ({
                        ...p,
                        openings: p.openings.map((o) => (o.id === selectedOpening.id ? { ...o, width: val } : o)),
                      }));
                    }}
                  />
                </div>
                {selectedOpening.type === 'door' && (
                  <div className="field-row">
                    <label>Открывание</label>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className="btn"
                        onClick={() =>
                          updatePlan((p) => ({
                            ...p,
                            openings: p.openings.map((o) =>
                              o.id === selectedOpening.id
                                ? { ...o, swingDir: o.swingDir === 1 ? -1 : 1 }
                                : o
                            ),
                          }))
                        }
                      >
                        Сторона
                      </button>
                      <button
                        className="btn"
                        onClick={() =>
                          updatePlan((p) => ({
                            ...p,
                            openings: p.openings.map((o) =>
                              o.id === selectedOpening.id ? { ...o, flipHinge: !o.flipHinge } : o
                            ),
                          }))
                        }
                      >
                        Петли
                      </button>
                    </div>
                  </div>
                )}
                <div className="field-row">
                  <label>Цена (₽)</label>
                  <input
                    className="field-input"
                    type="number"
                    min={0}
                    step={100}
                    placeholder="—"
                    value={selectedOpening.price ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0);
                      updatePlan((p) => ({
                        ...p,
                        openings: p.openings.map((o) => (o.id === selectedOpening.id ? { ...o, price: val } : o)),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Комментарий</label>
                  <input
                    className="field-input"
                    placeholder="Заметка..."
                    value={selectedOpening.comment ?? ''}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        openings: p.openings.map((o) => (o.id === selectedOpening.id ? { ...o, comment: e.target.value } : o)),
                      }))
                    }
                  />
                </div>
              </>
            )}

            {selectedFurniture && (
              <>
                <div className="field-row">
                  <label>Название</label>
                  <input
                    className="field-input"
                    value={selectedFurniture.label}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          f.id === selectedFurniture.id ? { ...f, label: e.target.value } : f
                        ),
                      }))
                    }
                  />
                </div>
                <div className="field-row">
                  <label>Ширина (мм)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={10}
                    min={10}
                    value={selectedFurniture.width}
                    onChange={(e) => {
                      const val = Math.max(10, Number(e.target.value) || 600);
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          f.id === selectedFurniture.id ? { ...f, width: val } : f
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Глубина (мм)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={10}
                    min={10}
                    value={selectedFurniture.depth}
                    onChange={(e) => {
                      const val = Math.max(10, Number(e.target.value) || 600);
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          f.id === selectedFurniture.id ? { ...f, depth: val } : f
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Высота (мм)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={10}
                    min={10}
                    value={selectedFurniture.height}
                    onChange={(e) => {
                      const val = Math.max(10, Number(e.target.value) || 750);
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          f.id === selectedFurniture.id ? { ...f, height: val } : f
                        ),
                      }));
                    }}
                  />
                </div>
                {(selectedFurniture.symbol === 'pipe_vertical' || selectedFurniture.symbol === 'pipe_horizontal') && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div className="field-row">
                      <label>Диаметр трубы (мм)</label>
                      <input
                        className="field-input"
                        type="number"
                        min={10}
                        step={2}
                        value={
                          selectedFurniture.symbol === 'pipe_vertical'
                            ? selectedFurniture.width
                            : selectedFurniture.depth
                        }
                        onChange={(e) => {
                          const d = Math.max(10, Number(e.target.value) || 50);
                          updatePlan((p) => ({
                            ...p,
                            furniture: p.furniture.map((f) => {
                              if (f.id !== selectedFurniture.id) return f;
                              return f.symbol === 'pipe_vertical'
                                ? { ...f, width: d, depth: d }
                                : { ...f, depth: d, height: d };
                            }),
                          }));
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {[16, 20, 25, 32, 50, 110].map((d) => (
                        <button
                          key={d}
                          type="button"
                          className="btn"
                          style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                          onClick={() =>
                            updatePlan((p) => ({
                              ...p,
                              furniture: p.furniture.map((f) => {
                                if (f.id !== selectedFurniture.id) return f;
                                return f.symbol === 'pipe_vertical'
                                  ? { ...f, width: d, depth: d }
                                  : { ...f, depth: d, height: d };
                              }),
                            }))
                          }
                        >
                          Ø{d}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="field-row">
                  <label>От пола (мм)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={50}
                    min={0}
                    value={selectedFurniture.elevationMm ?? 0}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          f.id === selectedFurniture.id ? { ...f, elevationMm: val } : f
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Цвет</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {['#64748b', '#a8a29e', '#92400e', '#1e40af', '#065f46', '#9f1239'].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() =>
                          updatePlan((p) => ({
                            ...p,
                            furniture: p.furniture.map((f) =>
                              f.id === selectedFurniture.id ? { ...f, color: hex } : f
                            ),
                          }))
                        }
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: 3,
                          background: hex,
                          border: selectedFurniture.color === hex ? '2px solid #38bdf8' : '1px solid var(--border-strong)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                        title={hex}
                      />
                    ))}
                    <input
                      type="color"
                      value={selectedFurniture.color || '#64748b'}
                      onChange={(e) => {
                        const hex = e.target.value;
                        updatePlan((p) => ({
                          ...p,
                          furniture: p.furniture.map((f) =>
                            f.id === selectedFurniture.id ? { ...f, color: hex } : f
                          ),
                        }));
                      }}
                      style={{ width: 22, height: 22, border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                    />
                  </div>
                </div>
                <div className="field-row">
                  <label>Мощность (Вт)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={50}
                    min={0}
                    placeholder="0"
                    value={selectedFurniture.powerWatts ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const val = raw === '' ? undefined : Math.max(0, Number(raw) || 0);
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          f.id === selectedFurniture.id ? { ...f, powerWatts: val } : f
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Поворот (°)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={15}
                    value={selectedFurniture.rotation}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          f.id === selectedFurniture.id ? { ...f, rotation: val } : f
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Цена ({selectedFurniture.currency || '₽'})</label>
                  <input
                    className="field-input"
                    type="number"
                    step={100}
                    min={0}
                    placeholder="—"
                    value={selectedFurniture.price ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const val = raw === '' ? undefined : Math.max(0, Number(raw) || 0);
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          f.id === selectedFurniture.id ? { ...f, price: val } : f
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Комментарий</label>
                  <input
                    className="field-input"
                    placeholder="Заметка..."
                    value={selectedFurniture.comment ?? ''}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        furniture: p.furniture.map((f) =>
                          f.id === selectedFurniture.id ? { ...f, comment: e.target.value } : f
                        ),
                      }))
                    }
                  />
                </div>
                {selectedFurniture.parts && selectedFurniture.parts.length > 0 && (
                  <div className="field-row">
                    <label>Состав</label>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>
                      {selectedFurniture.parts.length} эл.{selectedFurniture.holes?.length ? ` • ${selectedFurniture.holes.length} отв.` : ''}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setEditorInitialObj({
                      kind: 'object',
                      symbol: selectedFurniture.symbol,
                      label: selectedFurniture.label,
                      category: allCatalogItems.find((c) => c.label === selectedFurniture.label)?.category || 'Мои объекты',
                      width: selectedFurniture.width,
                      depth: selectedFurniture.depth,
                      height: selectedFurniture.height,
                      color: selectedFurniture.color,
                      parts: selectedFurniture.parts,
                      holes: selectedFurniture.holes,
                      price: selectedFurniture.price,
                      currency: selectedFurniture.currency,
                    });
                    setEditingPlanFurnitureId(selectedFurniture.id);
                    setObjectEditorOpen(true);
                  }}
                >
                  <Wrench size={13} /> Редактировать в 3D-конструкторе
                </button>
              </>
            )}

            {selectedLed && (
              <>
                <div className="field-row">
                  <label>Название</label>
                  <input
                    className="field-input"
                    value={selectedLed.label}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        ledStrips: (p.ledStrips || []).map((s) =>
                          s.id === selectedLed.id ? { ...s, label: e.target.value } : s
                        ),
                      }))
                    }
                  />
                </div>
                <div className="field-row">
                  <label>Длина</label>
                  <span className="mono">{ledStripLengthM(selectedLed).toFixed(2)} м</span>
                </div>
                <div className="field-row">
                  <label>Бухта / шаг (м)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={0.5}
                    min={0.5}
                    value={selectedLed.rollLengthM ?? 5}
                    onChange={(e) => {
                      const val = Math.max(0.5, Number(e.target.value) || 5);
                      updatePlan((p) => ({
                        ...p,
                        ledStrips: (p.ledStrips || []).map((s) =>
                          s.id === selectedLed.id ? { ...s, rollLengthM: val } : s
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Сегменты</label>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>
                    {splitLedStripIntoSegments(selectedLed)
                      .map((seg) => `${seg.lengthM}м`)
                      .join(' + ')}
                  </span>
                </div>
                <div className="field-row">
                  <label>Мощность (Вт/м)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={0.6}
                    min={1}
                    value={selectedLed.wattsPerMeter}
                    onChange={(e) => {
                      const val = Math.max(1, Number(e.target.value) || 14.4);
                      updatePlan((p) => ({
                        ...p,
                        ledStrips: (p.ledStrips || []).map((s) =>
                          s.id === selectedLed.id ? { ...s, wattsPerMeter: val } : s
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Напряжение</label>
                  <select
                    className="select-ctrl"
                    value={selectedLed.voltage}
                    onChange={(e) => {
                      const v = Number(e.target.value) === 12 ? 12 : 24;
                      updatePlan((p) => ({
                        ...p,
                        ledStrips: (p.ledStrips || []).map((s) =>
                          s.id === selectedLed.id ? { ...s, voltage: v } : s
                        ),
                      }));
                    }}
                  >
                    <option value={12}>12V</option>
                    <option value={24}>24V</option>
                  </select>
                </div>
                <div className="field-row">
                  <label>Блок питания (+25%)</label>
                  <span className="mono" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                    {pickStandardPsuWatts(ledStripLengthM(selectedLed) * selectedLed.wattsPerMeter * 1.25)} Вт
                  </span>
                </div>
                <div className="field-row">
                  <label>Цвет свечения</label>
                  <input
                    type="color"
                    value={selectedLed.color}
                    onChange={(e) => {
                      const hex = e.target.value;
                      updatePlan((p) => ({
                        ...p,
                        ledStrips: (p.ledStrips || []).map((s) =>
                          s.id === selectedLed.id ? { ...s, color: hex } : s
                        ),
                      }));
                    }}
                    style={{ width: 28, height: 24, border: 'none', background: 'transparent', cursor: 'pointer' }}
                  />
                </div>
                <div className="field-row">
                  <label>Яркость ({selectedLed.brightnessPercent ?? 100}%)</label>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={selectedLed.brightnessPercent ?? 100}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 100;
                      updatePlan((p) => ({
                        ...p,
                        ledStrips: (p.ledStrips || []).map((s) =>
                          s.id === selectedLed.id ? { ...s, brightnessPercent: val } : s
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Поток (лм/м)</label>
                  <input
                    className="field-input"
                    type="number"
                    min={50}
                    step={50}
                    value={selectedLed.lumensPerMeter ?? 1200}
                    onChange={(e) => {
                      const val = Math.max(50, Number(e.target.value) || 1200);
                      updatePlan((p) => ({
                        ...p,
                        ledStrips: (p.ledStrips || []).map((s) =>
                          s.id === selectedLed.id ? { ...s, lumensPerMeter: val } : s
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Цена / м (₽)</label>
                  <input
                    className="field-input"
                    type="number"
                    min={0}
                    step={50}
                    placeholder="—"
                    value={selectedLed.pricePerMeter ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0);
                      updatePlan((p) => ({
                        ...p,
                        ledStrips: (p.ledStrips || []).map((s) =>
                          s.id === selectedLed.id ? { ...s, pricePerMeter: val } : s
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Комментарий</label>
                  <input
                    className="field-input"
                    placeholder="Заметка..."
                    value={selectedLed.comment ?? ''}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        ledStrips: (p.ledStrips || []).map((s) =>
                          s.id === selectedLed.id ? { ...s, comment: e.target.value } : s
                        ),
                      }))
                    }
                  />
                </div>
                <div style={{ marginTop: 4, borderTop: '1px solid var(--border-subtle)', paddingTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }}>
                      Точки и вертикальный изгиб (Z)
                    </span>
                    <button
                      type="button"
                      className="btn"
                      style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                      onClick={() => {
                        updatePlan((p) => ({
                          ...p,
                          ledStrips: (p.ledStrips || []).map((s) => {
                            if (s.id !== selectedLed.id || s.points.length < 2) return s;
                            const last = s.points.length - 1;
                            const midPt = {
                              x: Math.round((s.points[last - 1].x + s.points[last].x) / 2),
                              y: Math.round((s.points[last - 1].y + s.points[last].y) / 2),
                            };
                            const nextPts = [...s.points];
                            nextPts.splice(last, 0, midPt);
                            const baseElevs = s.points.map((_, i) => s.pointElevationsMm?.[i] ?? s.elevationMm ?? 2620);
                            baseElevs.splice(last, 0, Math.round((baseElevs[last - 1] + baseElevs[last]) / 2));
                            return { ...s, points: nextPts, pointElevationsMm: baseElevs };
                          }),
                        }));
                      }}
                    >
                      + Изгиб
                    </button>
                  </div>
                  {selectedLed.points.map((_, pIdx) => {
                    const zVal = selectedLed.pointElevationsMm?.[pIdx] ?? selectedLed.elevationMm ?? 2620;
                    return (
                      <div key={pIdx} className="field-row" style={{ fontSize: 11 }}>
                        <label>Точка {pIdx + 1} (Z мм)</label>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <input
                            className="field-input"
                            style={{ width: 78, height: 24, fontSize: 11 }}
                            type="number"
                            step={50}
                            min={0}
                            max={6000}
                            value={zVal}
                            onChange={(e) => {
                              const newZ = Math.max(0, Number(e.target.value) || 0);
                              updatePlan((p) => ({
                                ...p,
                                ledStrips: (p.ledStrips || []).map((s) => {
                                  if (s.id !== selectedLed.id) return s;
                                  const nextElevs = s.points.map((__, i) => s.pointElevationsMm?.[i] ?? s.elevationMm ?? 2620);
                                  nextElevs[pIdx] = newZ;
                                  return { ...s, pointElevationsMm: nextElevs };
                                }),
                              }));
                            }}
                          />
                          {selectedLed.points.length > 2 && (
                            <button
                              type="button"
                              className="btn btn-danger btn-icon"
                              style={{ height: 24 }}
                              title="Удалить точку"
                              onClick={() => {
                                updatePlan((p) => ({
                                  ...p,
                                  ledStrips: (p.ledStrips || []).map((s) => {
                                    if (s.id !== selectedLed.id || s.points.length <= 2) return s;
                                    const nextPts = s.points.filter((__, i) => i !== pIdx);
                                    const nextElevs = s.pointElevationsMm?.filter((__, i) => i !== pIdx);
                                    return { ...s, points: nextPts, pointElevationsMm: nextElevs };
                                  }),
                                }));
                              }}
                            >
                              <X size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {selectedLabel && (
              <>
                <div className="field-row">
                  <label>Текст</label>
                  <input
                    className="field-input"
                    value={selectedLabel.text}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        labels: p.labels.map((l) =>
                          l.id === selectedLabel.id ? { ...l, text: e.target.value } : l
                        ),
                      }))
                    }
                  />
                </div>
                <div className="field-row">
                  <label>Цена (₽)</label>
                  <input
                    className="field-input"
                    type="number"
                    min={0}
                    step={100}
                    placeholder="—"
                    value={selectedLabel.price ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0);
                      updatePlan((p) => ({
                        ...p,
                        labels: p.labels.map((l) =>
                          l.id === selectedLabel.id ? { ...l, price: val } : l
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Комментарий</label>
                  <input
                    className="field-input"
                    placeholder="Заметка..."
                    value={selectedLabel.comment ?? ''}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        labels: p.labels.map((l) =>
                          l.id === selectedLabel.id ? { ...l, comment: e.target.value } : l
                        ),
                      }))
                    }
                  />
                </div>
              </>
            )}

            {selectedElectrical && (
              <>
                <div className="field-row">
                  <label>Название</label>
                  <input
                    className="field-input"
                    value={selectedElectrical.label}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        electricalNodes: (p.electricalNodes || []).map((n) =>
                          n.id === selectedElectrical.id ? { ...n, label: e.target.value } : n
                        ),
                      }))
                    }
                  />
                </div>
                <div className="field-row">
                  <label>Мощность (Вт)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={100}
                    min={0}
                    value={selectedElectrical.powerWatts ?? inferNodePowerWatts(selectedElectrical, plan.furniture)}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      updatePlan((p) => {
                        const nextNodes = (p.electricalNodes || []).map((n) =>
                          n.id === selectedElectrical.id ? { ...n, powerWatts: val } : n
                        );
                        return {
                          ...p,
                          electricalNodes: nextNodes,
                          electricalRoutes: autoRouteElectrical(nextNodes, p.furniture),
                        };
                      });
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Кабель</label>
                  <select
                    className="select-ctrl"
                    value={selectedElectrical.cableType || 'auto'}
                    onChange={(e) => {
                      const ct = e.target.value;
                      updatePlan((p) => {
                        const nextNodes = (p.electricalNodes || []).map((n) =>
                          n.id === selectedElectrical.id ? { ...n, cableType: ct } : n
                        );
                        return {
                          ...p,
                          electricalNodes: nextNodes,
                          electricalRoutes: autoRouteElectrical(nextNodes, p.furniture),
                        };
                      });
                    }}
                  >
                    {CABLE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt === 'auto'
                          ? `Авто (${pickMinCableType(inferNodePowerWatts(selectedElectrical, plan.furniture), selectedElectrical.kind)})`
                          : opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-row">
                  <label>От пола (мм)</label>
                  <input
                    className="field-input"
                    type="number"
                    step={50}
                    min={0}
                    value={selectedElectrical.elevationMm ?? 300}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      updatePlan((p) => {
                        const nextNodes = (p.electricalNodes || []).map((n) =>
                          n.id === selectedElectrical.id ? { ...n, elevationMm: val } : n
                        );
                        return {
                          ...p,
                          electricalNodes: nextNodes,
                          electricalRoutes: autoRouteElectrical(nextNodes, p.furniture),
                        };
                      });
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Цена (₽)</label>
                  <input
                    className="field-input"
                    type="number"
                    min={0}
                    step={50}
                    placeholder="—"
                    value={selectedElectrical.price ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0);
                      updatePlan((p) => ({
                        ...p,
                        electricalNodes: (p.electricalNodes || []).map((n) =>
                          n.id === selectedElectrical.id ? { ...n, price: val } : n
                        ),
                      }));
                    }}
                  />
                </div>
                <div className="field-row">
                  <label>Комментарий</label>
                  <input
                    className="field-input"
                    placeholder="Заметка..."
                    value={selectedElectrical.comment ?? ''}
                    onChange={(e) =>
                      updatePlan((p) => ({
                        ...p,
                        electricalNodes: (p.electricalNodes || []).map((n) =>
                          n.id === selectedElectrical.id ? { ...n, comment: e.target.value } : n
                        ),
                      }))
                    }
                  />
                </div>
              </>
            )}
          </div>

          {/* Underlay Controls */}
          {plan.underlay && (
            <div className="inspector-section">
              <div className="inspector-title">
                <span>Подложка ({plan.underlay.name})</span>
                <button
                  className="btn btn-danger btn-icon"
                  onClick={() => updatePlan((p) => ({ ...p, underlay: null }))}
                  title="Удалить подложку"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="field-row">
                <label>Прозрачность</label>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={plan.underlay.opacity}
                  onChange={(e) => {
                    const op = Number(e.target.value);
                    updatePlan(
                      (p) => (p.underlay ? { ...p, underlay: { ...p.underlay, opacity: op } } : p),
                      false
                    );
                  }}
                />
              </div>
              <button
                className={`btn ${tool === 'calibrate' ? 'btn-active' : ''}`}
                onClick={() => setTool('calibrate')}
              >
                <Ruler size={14} /> Калибровать масштаб (2 точки)
              </button>
            </div>
          )}

          {/* Layers */}
          <div className="inspector-section">
            <div className="inspector-title">
              <span>Слои</span>
              <Layers size={13} />
            </div>
            {(
              [
                ['grid', 'Координатная сетка'],
                ['rooms', 'Заливка и площади'],
                ['dimensions', 'Размерные линии'],
                ['autoDimensions', 'Авто-размеры между объектами'],
                ['furniture', 'Мебель и сантехника'],
                ['ledStrips', 'Светодиодные ленты'],
                ['electrical', 'Электрика и слаботочка'],
                ['labels', 'Подписи помещений'],
                ['underlay', 'Подложка для обводки'],
              ] as Array<[keyof LayerVisibility, string]>
            ).map(([key, label]) => (
              <label key={key} className="layer-toggle">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={layers[key]}
                  onChange={(e) => setLayers((prev) => ({ ...prev, [key]: e.target.checked }))}
                />
              </label>
            ))}
          </div>

          {/* Room Schedule */}
          <div className="inspector-section">
            <div className="inspector-title">
              <span>Помещения ({rooms.length})</span>
              <span style={{ color: 'var(--accent)' }}>{formatArea(totalAreaSqM, plan.units)}</span>
            </div>
            {rooms.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                Замкните контур из стен для расчёта площади.
              </div>
            ) : (
              rooms.map((r, idx) => {
                const { name, items, ledStrips: roomLeds, openings: roomOpenings } = getRoomContents(
                  r,
                  plan.furniture,
                  plan.labels,
                  plan.ledStrips || [],
                  plan.walls,
                  plan.openings
                );
                const totalCount = items.length + roomLeds.length + roomOpenings.length;
                const isOpen = expandedRoomIdx === idx;
                const isRenaming = renamingRoomId === r.id;
                return (
                  <div key={r.id} className="room-card">
                    <div className="room-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                      <button
                        type="button"
                        className="room-row-btn"
                        style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', color: 'inherit', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                        onClick={() => setExpandedRoomIdx(isOpen ? null : idx)}
                      >
                        <span className="room-title-wrap" style={{ flex: 1, minWidth: 0 }}>
                          {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          {isRenaming ? (
                            <input
                              autoFocus
                              className="field-input"
                              style={{ height: 22, fontSize: 11, flex: 1, minWidth: 60 }}
                              placeholder={`Помещение ${idx + 1}`}
                              value={name ?? ''}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => renameRoom(r, e.target.value)}
                              onBlur={() => setRenamingRoomId(null)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === 'Escape') {
                                  setRenamingRoomId(null);
                                }
                              }}
                            />
                          ) : (
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {name || `Помещение ${idx + 1}`}
                            </span>
                          )}
                          <span className="room-count">({totalCount})</span>
                        </span>
                      </button>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        <span className="room-area">{formatArea(r.areaSqM, plan.units)}</span>
                        <button
                          type="button"
                          className="btn btn-icon"
                          style={{ height: 20, width: 20, padding: 0, justifyContent: 'center' }}
                          title="Переименовать помещение"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenamingRoomId(isRenaming ? null : r.id);
                          }}
                        >
                          <Pencil size={10} />
                        </button>
                      </div>
                    </div>
                    {isOpen && (
                      <div className="room-items">
                        <div className="field-row" style={{ marginBottom: 4 }}>
                          <label style={{ fontSize: 11 }}>Название</label>
                          <input
                            className="field-input"
                            style={{ flex: 1, width: 'auto', height: 24, fontSize: 11 }}
                            placeholder={`Помещение ${idx + 1}`}
                            value={name ?? ''}
                            onChange={(e) => renameRoom(r, e.target.value)}
                          />
                        </div>
                        {totalCount === 0 ? (
                          <div className="room-empty">Нет объектов внутри</div>
                        ) : (
                          <>
                            <div className="room-bulk-bar">
                              <button
                                type="button"
                                className="btn"
                                style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                                onClick={() => {
                                  const allChecked = items.every((i) => roomCheckedIds.includes(i.id));
                                  if (allChecked) {
                                    setRoomCheckedIds((prev) => prev.filter((id) => !items.some((i) => i.id === id)));
                                  } else {
                                    setRoomCheckedIds((prev) => Array.from(new Set([...prev, ...items.map((i) => i.id)])));
                                    setSelection(items.map((i) => ({ kind: 'furniture', id: i.id })));
                                  }
                                }}
                              >
                                {items.every((i) => roomCheckedIds.includes(i.id)) ? 'Снять все' : 'Выбрать все'}
                              </button>

                              {(() => {
                                const targetIds = items
                                  .filter((i) => roomCheckedIds.includes(i.id))
                                  .map((i) => i.id);
                                const activeIds = targetIds.length > 0 ? targetIds : items.map((i) => i.id);
                                return (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-icon"
                                      style={{ height: 24 }}
                                      title="Повернуть отмеченные (или все) на 90°"
                                      onClick={() => {
                                        const set = new Set(activeIds);
                                        updatePlan((p) => ({
                                          ...p,
                                          furniture: p.furniture.map((f) =>
                                            set.has(f.id) ? { ...f, rotation: (f.rotation + 90) % 360 } : f
                                          ),
                                        }));
                                      }}
                                    >
                                      <RotateCw size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-icon"
                                      style={{ height: 24 }}
                                      title="Удалить отмеченные (или все в комнате)"
                                      onClick={() => {
                                        const set = new Set(activeIds);
                                        updatePlan((p) => ({
                                          ...p,
                                          furniture: p.furniture.filter((f) => !set.has(f.id)),
                                        }));
                                        setRoomCheckedIds((prev) => prev.filter((id) => !set.has(id)));
                                        setSelection((prev) => prev.filter((s) => !(s.kind === 'furniture' && set.has(s.id))));
                                      }}
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </>
                                );
                              })()}
                            </div>

                            <div className="room-bulk-resize">
                              <input
                                className="field-input"
                                style={{ width: 62, height: 24, fontSize: 11 }}
                                type="number"
                                placeholder="Ш мм"
                                value={bulkScaleW}
                                onChange={(e) => setBulkScaleW(e.target.value)}
                              />
                              <input
                                className="field-input"
                                style={{ width: 62, height: 24, fontSize: 11 }}
                                type="number"
                                placeholder="Г мм"
                                value={bulkScaleD}
                                onChange={(e) => setBulkScaleD(e.target.value)}
                              />
                              <button
                                type="button"
                                className="btn"
                                style={{ height: 24, padding: '0 7px', fontSize: 11 }}
                                onClick={() => {
                                  const wVal = Number(bulkScaleW);
                                  const dVal = Number(bulkScaleD);
                                  if (!wVal && !dVal) return;
                                  const checkedInRoom = items.filter((i) => roomCheckedIds.includes(i.id));
                                  const set = new Set(
                                    (checkedInRoom.length > 0 ? checkedInRoom : items).map((i) => i.id)
                                  );
                                  updatePlan((p) => ({
                                    ...p,
                                    furniture: p.furniture.map((f) =>
                                      set.has(f.id)
                                        ? {
                                            ...f,
                                            width: wVal >= 100 ? wVal : f.width,
                                            depth: dVal >= 100 ? dVal : f.depth,
                                          }
                                        : f
                                    ),
                                  }));
                                }}
                              >
                                Применить
                              </button>
                            </div>

                            {items.map((item) => {
                              const checked = roomCheckedIds.includes(item.id);
                              const isSel = selection.some((s) => s.kind === 'furniture' && s.id === item.id);
                              const isItemOpen = expandedRoomObjectId === item.id;
                              return (
                                <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                  <div className={`room-item-btn ${isSel ? 'active' : ''}`}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', flex: 1 }}>
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setRoomCheckedIds((prev) => [...prev, item.id]);
                                          } else {
                                            setRoomCheckedIds((prev) => prev.filter((id) => id !== item.id));
                                          }
                                        }}
                                      />
                                      <span
                                        onClick={(e) => {
                                          e.preventDefault();
                                          setTool('select');
                                          if (e.ctrlKey || e.metaKey) {
                                            setSelection((prev) =>
                                              prev.some((s) => s.kind === 'furniture' && s.id === item.id)
                                                ? prev.filter((s) => !(s.kind === 'furniture' && s.id === item.id))
                                                : [...prev, { kind: 'furniture', id: item.id }]
                                            );
                                          } else {
                                            setSelection([{ kind: 'furniture', id: item.id }]);
                                          }
                                        }}
                                      >
                                        {item.label}
                                      </span>
                                    </label>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                      <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 10 }}>
                                        {item.price !== undefined ? formatPrice(item.price, item.currency) : `${item.width / 10}×${item.depth / 10}`}
                                      </span>
                                      <button
                                        type="button"
                                        className="btn"
                                        style={{ height: 20, padding: '0 5px', fontSize: 10 }}
                                        title="Раскрыть параметры объекта"
                                        onClick={() => setExpandedRoomObjectId(isItemOpen ? null : item.id)}
                                      >
                                        {isItemOpen ? 'Скрыть' : 'Раскрыть'}
                                      </button>
                                    </div>
                                  </div>
                                  {isItemOpen && (
                                    <div
                                      style={{
                                        padding: '6px 8px',
                                        background: 'var(--bg-app)',
                                        border: '1px solid var(--border-strong)',
                                        borderRadius: 5,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 4,
                                        fontSize: 11,
                                      }}
                                    >
                                      <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                        <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Название</span>
                                        <input
                                          className="field-input"
                                          style={{ width: '100%', height: 22, fontSize: 11 }}
                                          value={item.label}
                                          onChange={(e) => {
                                            const v = e.target.value;
                                            updatePlan((p) => ({
                                              ...p,
                                              furniture: p.furniture.map((f) =>
                                                f.id === item.id ? { ...f, label: v } : f
                                              ),
                                            }));
                                          }}
                                        />
                                      </label>
                                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4 }}>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Ш (мм)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            step={50}
                                            value={item.width}
                                            onChange={(e) => {
                                              const v = Math.max(100, Number(e.target.value) || 600);
                                              updatePlan((p) => ({
                                                ...p,
                                                furniture: p.furniture.map((f) => (f.id === item.id ? { ...f, width: v } : f)),
                                              }));
                                            }}
                                          />
                                        </label>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Г (мм)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            step={50}
                                            value={item.depth}
                                            onChange={(e) => {
                                              const v = Math.max(100, Number(e.target.value) || 600);
                                              updatePlan((p) => ({
                                                ...p,
                                                furniture: p.furniture.map((f) => (f.id === item.id ? { ...f, depth: v } : f)),
                                              }));
                                            }}
                                          />
                                        </label>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>В (мм)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            step={50}
                                            value={item.height}
                                            onChange={(e) => {
                                              const v = Math.max(50, Number(e.target.value) || 750);
                                              updatePlan((p) => ({
                                                ...p,
                                                furniture: p.furniture.map((f) => (f.id === item.id ? { ...f, height: v } : f)),
                                              }));
                                            }}
                                          />
                                        </label>
                                      </div>
                                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4 }}>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>От пола (мм)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            step={50}
                                            min={0}
                                            value={item.elevationMm ?? 0}
                                            onChange={(e) => {
                                              const v = Math.max(0, Number(e.target.value) || 0);
                                              updatePlan((p) => ({
                                                ...p,
                                                furniture: p.furniture.map((f) => (f.id === item.id ? { ...f, elevationMm: v } : f)),
                                              }));
                                            }}
                                          />
                                        </label>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Поворот (°)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            step={15}
                                            value={item.rotation}
                                            onChange={(e) => {
                                              const v = Number(e.target.value) || 0;
                                              updatePlan((p) => ({
                                                ...p,
                                                furniture: p.furniture.map((f) => (f.id === item.id ? { ...f, rotation: v } : f)),
                                              }));
                                            }}
                                          />
                                        </label>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Стоимость (₽)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            min={0}
                                            step={100}
                                            placeholder="—"
                                            value={item.price ?? ''}
                                            onChange={(e) => {
                                              const raw = e.target.value;
                                              const v = raw === '' ? undefined : Math.max(0, Number(raw) || 0);
                                              updatePlan((p) => ({
                                                ...p,
                                                furniture: p.furniture.map((f) => (f.id === item.id ? { ...f, price: v } : f)),
                                              }));
                                            }}
                                          />
                                        </label>
                                      </div>
                                      <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                        <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Комментарий</span>
                                        <input
                                          className="field-input"
                                          style={{ width: '100%', height: 22, fontSize: 11 }}
                                          placeholder="Заметка по объекту..."
                                          value={item.comment ?? ''}
                                          onChange={(e) =>
                                            updatePlan((p) => ({
                                              ...p,
                                              furniture: p.furniture.map((f) =>
                                                f.id === item.id ? { ...f, comment: e.target.value } : f
                                              ),
                                            }))
                                          }
                                        />
                                      </label>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {roomLeds.map((strip) => {
                              const segments = splitLedStripIntoSegments(strip);
                              const isLedSel = selection.some((s) => s.kind === 'led' && s.id === strip.id);
                              const isLedOpen = expandedRoomObjectId === strip.id;
                              return (
                                <div
                                  key={strip.id}
                                  style={{
                                    border: '1px solid var(--border-subtle)',
                                    borderRadius: 5,
                                    padding: '4px 5px',
                                    background: isLedSel ? 'var(--accent-soft)' : 'rgba(15, 23, 42, 0.45)',
                                    marginTop: 2,
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                                    <span
                                      style={{ fontSize: 11, fontWeight: 600, color: strip.color || '#fde047', cursor: 'pointer', flex: 1 }}
                                      onClick={(e) => {
                                        setTool('select');
                                        if (e.ctrlKey || e.metaKey) {
                                          setSelection((prev) =>
                                            prev.some((s) => s.kind === 'led' && s.id === strip.id)
                                              ? prev.filter((s) => !(s.kind === 'led' && s.id === strip.id))
                                              : [...prev, { kind: 'led', id: strip.id }]
                                          );
                                        } else {
                                          setSelection([{ kind: 'led', id: strip.id }]);
                                        }
                                      }}
                                    >
                                      {strip.label} ({segments.length} шт.)
                                    </span>
                                    <button
                                      type="button"
                                      className="btn"
                                      style={{ height: 20, padding: '0 5px', fontSize: 10 }}
                                      onClick={() => setExpandedRoomObjectId(isLedOpen ? null : strip.id)}
                                    >
                                      {isLedOpen ? 'Скрыть' : 'Раскрыть'}
                                    </button>
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 1, paddingLeft: 10, marginTop: 2 }}>
                                    {segments.map((seg) => (
                                      <div key={seg.index} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-secondary)' }}>
                                        <span>↳ {seg.label}</span>
                                        <span className="mono">{seg.lengthM.toFixed(2)} м • {seg.watts} Вт</span>
                                      </div>
                                    ))}
                                  </div>
                                  {isLedOpen && (
                                    <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
                                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4 }}>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Бухта (м)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            step={0.5}
                                            min={0.5}
                                            value={strip.rollLengthM ?? 5}
                                            onChange={(e) => {
                                              const v = Math.max(0.5, Number(e.target.value) || 5);
                                              updatePlan((p) => ({
                                                ...p,
                                                ledStrips: (p.ledStrips || []).map((s) => (s.id === strip.id ? { ...s, rollLengthM: v } : s)),
                                              }));
                                            }}
                                          />
                                        </label>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Яркость %</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            min={10}
                                            max={100}
                                            value={strip.brightnessPercent ?? 100}
                                            onChange={(e) => {
                                              const v = Math.max(10, Math.min(100, Number(e.target.value) || 100));
                                              updatePlan((p) => ({
                                                ...p,
                                                ledStrips: (p.ledStrips || []).map((s) => (s.id === strip.id ? { ...s, brightnessPercent: v } : s)),
                                              }));
                                            }}
                                          />
                                        </label>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Цена (₽)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            min={0}
                                            placeholder="—"
                                            value={strip.price ?? ''}
                                            onChange={(e) => {
                                              const raw = e.target.value;
                                              const v = raw === '' ? undefined : Math.max(0, Number(raw) || 0);
                                              updatePlan((p) => ({
                                                ...p,
                                                ledStrips: (p.ledStrips || []).map((s) => (s.id === strip.id ? { ...s, price: v } : s)),
                                              }));
                                            }}
                                          />
                                        </label>
                                      </div>
                                      <input
                                        className="field-input"
                                        style={{ width: '100%', height: 22, fontSize: 11 }}
                                        placeholder="Комментарий по ленте..."
                                        value={strip.comment ?? ''}
                                        onChange={(e) =>
                                          updatePlan((p) => ({
                                            ...p,
                                            ledStrips: (p.ledStrips || []).map((s) =>
                                              s.id === strip.id ? { ...s, comment: e.target.value } : s
                                            ),
                                          }))
                                        }
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {roomOpenings.map((op) => {
                              const isOpSel = selection.some((s) => s.kind === 'opening' && s.id === op.id);
                              const isOpOpen = expandedRoomObjectId === op.id;
                              return (
                                <div key={op.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                  <div className={`room-item-btn ${isOpSel ? 'active' : ''}`}>
                                    <span
                                      style={{ cursor: 'pointer', flex: 1 }}
                                      onClick={(e) => {
                                        setTool('select');
                                        if (e.ctrlKey || e.metaKey) {
                                          setSelection((prev) =>
                                            prev.some((s) => s.kind === 'opening' && s.id === op.id)
                                              ? prev.filter((s) => !(s.kind === 'opening' && s.id === op.id))
                                              : [...prev, { kind: 'opening', id: op.id }]
                                          );
                                        } else {
                                          setSelection([{ kind: 'opening', id: op.id }]);
                                        }
                                      }}
                                    >
                                      {op.type === 'door' ? '🚪' : '🪟'}{' '}
                                      {op.label || (op.type === 'door' ? 'Дверь' : 'Окно')}
                                    </span>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                      <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 10 }}>
                                        {op.price !== undefined ? formatPrice(op.price, 'RUB') : `${op.width / 10}×${op.height / 10} см`}
                                      </span>
                                      <button
                                        type="button"
                                        className="btn"
                                        style={{ height: 20, padding: '0 5px', fontSize: 10 }}
                                        onClick={() => setExpandedRoomObjectId(isOpOpen ? null : op.id)}
                                      >
                                        {isOpOpen ? 'Скрыть' : 'Раскрыть'}
                                      </button>
                                    </div>
                                  </div>
                                  {isOpOpen && (
                                    <div
                                      style={{
                                        padding: '6px 8px',
                                        background: 'var(--bg-app)',
                                        border: '1px solid var(--border-strong)',
                                        borderRadius: 5,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 4,
                                        fontSize: 11,
                                      }}
                                    >
                                      <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                        <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Название</span>
                                        <input
                                          className="field-input"
                                          style={{ width: '100%', height: 22, fontSize: 11 }}
                                          placeholder={op.type === 'door' ? 'Дверь' : 'Окно'}
                                          value={op.label ?? ''}
                                          onChange={(e) => {
                                            const v = e.target.value;
                                            updatePlan((p) => ({
                                              ...p,
                                              openings: p.openings.map((o) =>
                                                o.id === op.id ? { ...o, label: v } : o
                                              ),
                                            }));
                                          }}
                                        />
                                      </label>
                                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4 }}>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Ширина (мм)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            step={50}
                                            min={400}
                                            value={op.width}
                                            onChange={(e) => {
                                              const v = Math.max(400, Number(e.target.value) || 850);
                                              updatePlan((p) => ({
                                                ...p,
                                                openings: p.openings.map((o) => (o.id === op.id ? { ...o, width: v } : o)),
                                              }));
                                            }}
                                          />
                                        </label>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Высота (мм)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            step={50}
                                            min={400}
                                            value={op.height}
                                            onChange={(e) => {
                                              const v = Math.max(400, Number(e.target.value) || 2100);
                                              updatePlan((p) => ({
                                                ...p,
                                                openings: p.openings.map((o) => (o.id === op.id ? { ...o, height: v } : o)),
                                              }));
                                            }}
                                          />
                                        </label>
                                        <label style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>Цена (₽)</span>
                                          <input
                                            className="field-input"
                                            style={{ width: '100%', height: 22, fontSize: 11 }}
                                            type="number"
                                            min={0}
                                            step={100}
                                            placeholder="—"
                                            value={op.price ?? ''}
                                            onChange={(e) => {
                                              const raw = e.target.value;
                                              const v = raw === '' ? undefined : Math.max(0, Number(raw) || 0);
                                              updatePlan((p) => ({
                                                ...p,
                                                openings: p.openings.map((o) => (o.id === op.id ? { ...o, price: v } : o)),
                                              }));
                                            }}
                                          />
                                        </label>
                                      </div>
                                      <input
                                        className="field-input"
                                        style={{ width: '100%', height: 22, fontSize: 11 }}
                                        placeholder="Комментарий..."
                                        value={op.comment ?? ''}
                                        onChange={(e) =>
                                          updatePlan((p) => ({
                                            ...p,
                                            openings: p.openings.map((o) =>
                                              o.id === op.id ? { ...o, comment: e.target.value } : o
                                            ),
                                          }))
                                        }
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {(() => {
                              const roomTotal =
                                items.reduce((s, i) => s + (i.price ?? 0), 0) +
                                roomOpenings.reduce((s, o) => s + (o.price ?? 0), 0) +
                                roomLeds.reduce((s, l) => s + (l.price ?? 0), 0);
                              if (roomTotal <= 0) return null;
                              return (
                                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 7px 2px', fontSize: 11, borderTop: '1px solid var(--border-subtle)', marginTop: 2 }}>
                                  <span style={{ color: 'var(--text-secondary)' }}>Смета комнаты:</span>
                                  <span className="mono" style={{ color: 'var(--success)', fontWeight: 600 }}>
                                    {formatPrice(roomTotal, items.find((i) => i.currency)?.currency)}
                                  </span>
                                </div>
                              );
                            })()}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* Custom AI Object Modal */}
      {customModalOpen && (
        <div className="modal-backdrop" onClick={() => setCustomModalOpen(false)}>
          <div className="modal-card" style={{ width: 560 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="modal-title">Добавить свой объект через внешний ИИ (JSON)</div>
              <button className="btn btn-icon" onClick={() => setCustomModalOpen(false)}>
                <X size={14} />
              </button>
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              1. Скопируйте промпт на английском и отправьте его во внешний ИИ (ChatGPT / Claude / Gemini) вместе с картинкой или ссылкой на товар:
            </div>
            <textarea
              readOnly
              className="field-input"
              style={{ width: '100%', height: 145, padding: 8, fontFamily: 'monospace', fontSize: 11, resize: 'vertical' }}
              value={EXTERNAL_AI_OBJECT_PROMPT}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                className="btn"
                onClick={() => {
                  navigator.clipboard?.writeText(EXTERNAL_AI_OBJECT_PROMPT);
                  notify('Промпт скопирован в буфер обмена');
                }}
              >
                <Copy size={13} /> Копировать промпт
              </button>
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              2. Вставьте полученный JSON от ИИ и выберите категорию:
            </div>
            <div className="field-row">
              <label>Категория в библиотеке</label>
              <select
                className="select-ctrl"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
              >
                <option value="auto">Авто (из JSON или «Мои объекты»)</option>
                {FURNITURE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              className="field-input"
              style={{ width: '100%', height: 115, padding: 8, fontFamily: 'monospace', fontSize: 11, resize: 'vertical' }}
              placeholder='{"name": "IKEA Billy Bookcase", "widthMm": 800, "depthMm": 280, "heightMm": 2020, "shape": "rect", "color": "#d6d3d1"}'
              value={customJsonInput}
              onChange={(e) => setCustomJsonInput(e.target.value)}
            />
            {customJsonError && (
              <div style={{ color: 'var(--danger)', fontSize: 12 }}>{customJsonError}</div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" onClick={() => setCustomModalOpen(false)}>
                Отмена
              </button>
              <button className="btn btn-accent" onClick={handleAddCustomObjects}>
                <Plus size={14} /> Добавить объект в библиотеку
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Export Options Modal */}
      {exportModalFormat && (
        <div className="modal-backdrop" onClick={() => setExportModalFormat(null)}>
          <div className="modal-card" style={{ width: 460 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="modal-title">Настройка экспорта</div>
              <button className="btn btn-icon" onClick={() => setExportModalFormat(null)}>
                <X size={14} />
              </button>
            </div>

            <div className="field-row">
              <label>Формат</label>
              <select
                className="select-ctrl"
                value={exportModalFormat}
                onChange={(e) => setExportModalFormat(e.target.value as typeof exportModalFormat)}
              >
                <option value="svg">SVG (векторный чертёж)</option>
                <option value="dxf">CAD / DXF (AutoCAD)</option>
                <option value="png_light">PNG (белый фон)</option>
                <option value="png_blueprint">PNG (тёмный чертёж)</option>
                <option value="pdf">PDF (векторный лист A3)</option>
              </select>
            </div>

            <label className="layer-toggle" style={{ padding: '5px 8px', background: 'var(--bg-app)', borderRadius: 6, border: '1px solid var(--border-strong)' }}>
              <span style={{ fontWeight: 600 }}>Оформление по ГОСТ 21.501 (рамка, штамп, засечки)</span>
              <input
                type="checkbox"
                checked={Boolean(exportOptions.gostMode)}
                onChange={(e) => setExportOptions((prev) => ({ ...prev, gostMode: e.target.checked }))}
              />
            </label>

            <label className="layer-toggle" style={{ padding: '5px 8px', background: 'var(--bg-app)', borderRadius: 6, border: '1px solid var(--border-strong)' }}>
              <span style={{ fontWeight: 600 }}>Вынести все размеры за пределы плана (по ГОСТ)</span>
              <input
                type="checkbox"
                checked={exportOptions.dimensionsOutsidePlan ?? true}
                onChange={(e) => setExportOptions((prev) => ({ ...prev, dimensionsOutsidePlan: e.target.checked }))}
              />
            </label>

            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)', marginTop: 4 }}>
              Элементы чертежа (снимите галку, чтобы скрыть)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {(
                [
                  ['showWalls', 'Стены'],
                  ['showOpenings', 'Двери и окна'],
                  ['showFurniture', 'Мебель и техника'],
                  ['showLabels', 'Подписи помещений'],
                  ['showRooms', 'Площади помещений'],
                  ['showGrid', 'Сетка (для PNG)'],
                ] as Array<[keyof ExportOptions, string]>
              ).map(([key, label]) => (
                <label key={key} className="layer-toggle" style={{ padding: '3px 6px', background: 'var(--bg-panel-elevated)', borderRadius: 5 }}>
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={exportOptions[key]}
                    onChange={(e) => setExportOptions((prev) => ({ ...prev, [key]: e.target.checked }))}
                  />
                </label>
              ))}
            </div>

            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)', marginTop: 4 }}>
              Какие размеры показывать
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {(
                [
                  ['showManualDimensions', 'Ручные размерные линии'],
                  ['showWallLengths', 'Длины всех стен'],
                  ['showOpeningDistances', 'Размеры от дверей и окон до соседних стен'],
                  ['showFurnitureClearances', 'Размеры от мебели до ближайших стен'],
                ] as Array<[keyof ExportOptions, string]>
              ).map(([key, label]) => (
                <label key={key} className="layer-toggle" style={{ padding: '4px 8px', background: 'var(--bg-panel-elevated)', borderRadius: 5 }}>
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={exportOptions[key]}
                    onChange={(e) => setExportOptions((prev) => ({ ...prev, [key]: e.target.checked }))}
                  />
                </label>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button className="btn" onClick={() => setExportModalFormat(null)}>
                Отмена
              </button>
              <button className="btn btn-accent" onClick={runConfirmedExport}>
                <Download size={14} /> Экспортировать
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Material & Primer Calculator Modal */}
      {calcOpen && (
        <div className="modal-backdrop" onClick={() => setCalcOpen(false)}>
          <div
            className="modal-card"
            style={{ width: 720, maxHeight: '88vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div className="modal-title">Калькулятор отделки и материалов</div>
                <div className="segmented">
                  <button
                    type="button"
                    className={calcTab === 'estimate' ? 'active' : ''}
                    onClick={() => setCalcTab('estimate')}
                  >
                    Расчёт и смета
                  </button>
                  <button
                    type="button"
                    className={calcTab === 'registry' ? 'active' : ''}
                    onClick={() => setCalcTab('registry')}
                  >
                    Реестр материалов ({allMaterials.length})
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className="btn"
                  onClick={() => {
                    setCalcConfig(DEFAULT_CALCULATOR_CONFIG);
                    setBaseboardConfig(DEFAULT_BASEBOARD_CONFIG);
                    setRoomCalcConfigs({});
                    setRoomBaseboardConfigs({});
                  }}
                  title="Сбросить нормы расхода и цены"
                >
                  Сбросить
                </button>
                <button className="btn btn-icon" onClick={() => setCalcOpen(false)}>
                  <X size={14} />
                </button>
              </div>
            </div>

            {calcTab === 'registry' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Все добавленные краски, грунтовки, обои и плинтусы (редактируются прямо здесь):
                  </span>
                  <button
                    type="button"
                    className="btn btn-accent"
                    onClick={() => {
                      const created: ParsedCustomObject = {
                        kind: 'material',
                        symbol: 'custom_rect',
                        label: `Новый материал ${customMaterials.length + 1}`,
                        category: 'Мои объекты',
                        width: 300,
                        depth: 300,
                        height: 400,
                        materialRole: 'paint',
                        surface: 'walls',
                        consumptionPerSqM: 0.12,
                        recommendedLayers: 2,
                        packVolume: 5,
                        unit: 'л',
                        pricePerUnit: 600,
                        price: 3000,
                      };
                      const next = [created, ...customMaterials];
                      setCustomMaterials(next);
                      localStorage.setItem('plandraft_custom_materials', JSON.stringify(next));
                    }}
                  >
                    <Plus size={13} /> Добавить материал
                  </button>
                </div>

                {allMaterials.length === 0 ? (
                  <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12, background: 'var(--bg-panel-elevated)', borderRadius: 8 }}>
                    Реестр пуст. Добавьте материал вручную кнопкой выше, импортируйте через ИИ-JSON или синхронизируйте общие Git-базы.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {allMaterials.map((m, idx) => {
                      const isExternal = Boolean(m.sourceRepoName);
                      const updateMat = (patch: Partial<ParsedCustomObject>) => {
                        if (isExternal) {
                          const localCopy: ParsedCustomObject = { ...m, ...patch, sourceRepoId: undefined, sourceRepoName: undefined };
                          const next = [localCopy, ...customMaterials.filter((x) => x.label !== localCopy.label)];
                          setCustomMaterials(next);
                          localStorage.setItem('plandraft_custom_materials', JSON.stringify(next));
                        } else {
                          const next = customMaterials.map((item) => (item === m ? { ...item, ...patch } : item));
                          setCustomMaterials(next);
                          localStorage.setItem('plandraft_custom_materials', JSON.stringify(next));
                        }
                      };
                      return (
                        <div
                          key={`${m.label}_${m.sourceRepoId || 'local'}_${idx}`}
                          style={{
                            background: 'var(--bg-panel-elevated)',
                            border: isExternal ? '1px solid rgba(56, 189, 248, 0.5)' : '1px solid var(--border-strong)',
                            borderRadius: 8,
                            padding: 10,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          {isExternal && (
                            <div style={{ fontSize: 10, color: '#38bdf8', fontWeight: 600 }}>
                              Внешний ресурс • Git: {m.sourceRepoName}
                            </div>
                          )}
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <input
                              className="field-input"
                              style={{ flex: 1, height: 26, fontSize: 12, fontWeight: 600 }}
                              value={m.label}
                              onChange={(e) => updateMat({ label: e.target.value })}
                            />
                            <select
                              className="select-ctrl"
                              style={{ height: 26, fontSize: 11 }}
                              value={m.materialRole || 'paint'}
                              onChange={(e) =>
                                updateMat({
                                  materialRole: e.target.value as 'paint' | 'primer' | 'wallpaper' | 'baseboard',
                                })
                              }
                            >
                              <option value="paint">Краска / покрытие</option>
                              <option value="primer">Грунтовка</option>
                              <option value="wallpaper">Обои</option>
                              <option value="baseboard">Плинтус</option>
                            </select>
                            {!offlineMode && sharedRepos.length > 0 && (
                              <button
                                type="button"
                                className="btn"
                                style={{ height: 26, padding: '0 7px', fontSize: 11 }}
                                title="Сохранить в общую Git-базу"
                                onClick={() => handlePublishToSharedGit(m)}
                              >
                                <Upload size={11} /> Git
                              </button>
                            )}
                            {!isExternal && (
                              <button
                                type="button"
                                className="btn btn-danger btn-icon"
                                style={{ height: 26 }}
                                title="Удалить материал из реестра"
                                onClick={() => {
                                  const next = customMaterials.filter((item) => item !== m);
                                  setCustomMaterials(next);
                                  localStorage.setItem('plandraft_custom_materials', JSON.stringify(next));
                                }}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>

                          {m.materialRole === 'wallpaper' ? (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, fontSize: 11 }}>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Ширина (м)</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={0.01} value={m.rollWidthM ?? 1.06} onChange={(e) => updateMat({ rollWidthM: Math.max(0.2, Number(e.target.value) || 1.06) })} />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Длина (м)</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={0.05} value={m.rollLengthM ?? 10.05} onChange={(e) => updateMat({ rollLengthM: Math.max(1, Number(e.target.value) || 10.05) })} />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Раппорт (мм)</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={10} value={m.patternRepeatMm ?? 0} onChange={(e) => updateMat({ patternRepeatMm: Math.max(0, Number(e.target.value) || 0) })} />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Цена рул. (₽)</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={50} value={m.price ?? 0} onChange={(e) => updateMat({ price: Math.max(0, Number(e.target.value) || 0) })} />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Клей (м²/пач.)</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={1} value={m.glueCoverageSqM ?? 25} onChange={(e) => updateMat({ glueCoverageSqM: Math.max(1, Number(e.target.value) || 25) })} />
                              </label>
                            </div>
                          ) : m.materialRole === 'baseboard' ? (
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 11 }}>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Длина планки (м)</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={0.1} value={m.plankLengthM ?? 2.4} onChange={(e) => updateMat({ plankLengthM: Math.max(0.5, Number(e.target.value) || 2.4) })} />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Цена планки (₽)</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={10} value={m.price ?? 0} onChange={(e) => updateMat({ price: Math.max(0, Number(e.target.value) || 0) })} />
                              </label>
                            </div>
                          ) : (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, fontSize: 11 }}>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Расход/м²</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={0.01} value={m.consumptionPerSqM ?? 0.12} onChange={(e) => updateMat({ consumptionPerSqM: Math.max(0, Number(e.target.value) || 0) })} />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Слоёв</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={1} value={m.recommendedLayers ?? 2} onChange={(e) => updateMat({ recommendedLayers: Math.max(1, Number(e.target.value) || 1) })} />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Тара ({m.unit || 'л'})</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={0.5} value={m.packVolume ?? ''} placeholder="—" onChange={(e) => updateMat({ packVolume: e.target.value === '' ? undefined : Math.max(0.1, Number(e.target.value) || 1) })} />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Цена/{m.unit || 'л'} (₽)</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={10} value={m.pricePerUnit ?? 0} onChange={(e) => updateMat({ pricePerUnit: Math.max(0, Number(e.target.value) || 0) })} />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-muted)' }}>Цена тары (₽)</span>
                                <input className="field-input" style={{ width: '100%', height: 24 }} type="number" step={50} value={m.price ?? ''} placeholder="—" onChange={(e) => updateMat({ price: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })} />
                              </label>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <>

            {/* Calculation Scope selector: Whole plan / Room / Single Wall */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', background: 'var(--bg-panel-elevated)', padding: '8px 10px', borderRadius: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>Область расчёта:</span>
              <div className="segmented">
                <button
                  className={calcScope.mode === 'all' ? 'active' : ''}
                  onClick={() => setCalcScope({ mode: 'all' })}
                >
                  Вся квартира
                </button>
                <button
                  className={calcScope.mode === 'room' ? 'active' : ''}
                  disabled={rooms.length === 0}
                  onClick={() => rooms[0] && setCalcScope({ mode: 'room', roomId: rooms[0].id })}
                >
                  Комната
                </button>
                <button
                  className={calcScope.mode === 'rooms' ? 'active' : ''}
                  disabled={rooms.length === 0}
                  onClick={() => setCalcScope({ mode: 'rooms', roomIds: rooms.map((r) => r.id) })}
                >
                  Несколько комнат
                </button>
                <button
                  className={calcScope.mode === 'wall' ? 'active' : ''}
                  disabled={plan.walls.length === 0}
                  onClick={() => plan.walls[0] && setCalcScope({ mode: 'wall', wallId: plan.walls[0].id, bothSides: false })}
                >
                  1 стена
                </button>
              </div>

              {calcScope.mode === 'rooms' && rooms.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {rooms.map((r, idx) => {
                      const { name } = getRoomContents(r, plan.furniture, plan.labels);
                      const checked = calcScope.roomIds.includes(r.id);
                      return (
                        <label
                          key={r.id}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: 11,
                            padding: '3px 8px',
                            borderRadius: 5,
                            background: checked ? 'var(--accent-soft)' : 'var(--bg-app)',
                            border: checked ? '1px solid var(--accent)' : '1px solid var(--border-strong)',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...calcScope.roomIds, r.id]
                                : calcScope.roomIds.filter((id) => id !== r.id);
                              setCalcScope({ mode: 'rooms', roomIds: next });
                            }}
                          />
                          <span>{name || `Помещение ${idx + 1}`} ({r.areaSqM.toFixed(1)} м²)</span>
                        </label>
                      );
                    })}
                  </div>
                  {calcScope.roomIds.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 4, borderTop: '1px solid var(--border-subtle)' }}>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Материалы для комнаты:</span>
                      {rooms
                        .filter((r) => calcScope.roomIds.includes(r.id))
                        .map((r) => {
                          const origIdx = rooms.indexOf(r);
                          const { name } = getRoomContents(r, plan.furniture, plan.labels);
                          const isEditing = editingMultiRoomId === r.id;
                          return (
                            <button
                              key={r.id}
                              type="button"
                              className={`btn ${isEditing ? 'btn-accent' : ''}`}
                              style={{ height: 24, fontSize: 11 }}
                              onClick={() => setActiveMultiRoomId(r.id)}
                            >
                              {name || `Помещение ${origIdx + 1}`}
                            </button>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              {calcScope.mode === 'room' && rooms.length > 0 && (
                <select
                  className="select-ctrl"
                  style={{ height: 28 }}
                  value={calcScope.roomId}
                  onChange={(e) => setCalcScope({ mode: 'room', roomId: e.target.value })}
                >
                  {rooms.map((r, idx) => {
                    const { name } = getRoomContents(r, plan.furniture, plan.labels);
                    return (
                      <option key={r.id} value={r.id}>
                        {name || `Помещение ${idx + 1}`} ({r.areaSqM.toFixed(1)} м²)
                      </option>
                    );
                  })}
                </select>
              )}

              {calcScope.mode === 'wall' && plan.walls.length > 0 && (
                <>
                  <select
                    className="select-ctrl"
                    style={{ height: 28 }}
                    value={calcScope.wallId}
                    onChange={(e) => setCalcScope({ ...calcScope, wallId: e.target.value })}
                  >
                    {plan.walls.map((w, idx) => (
                      <option key={w.id} value={w.id}>
                        Стена {idx + 1} ({(wallLength(w) / 1000).toFixed(2)} м)
                      </option>
                    ))}
                  </select>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={calcScope.bothSides}
                      onChange={(e) => setCalcScope({ ...calcScope, bothSides: e.target.checked })}
                    />
                    <span>С 2-х сторон</span>
                  </label>
                </>
              )}
            </div>

            {/* Auto-detected areas summary */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 8,
                background: 'var(--bg-app)',
                padding: 10,
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Площадь пола / потолка</div>
                <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--accent)' }}>
                  {calcSummary.areas.floorAreaSqM.toFixed(2)} м²
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Стены (чистая, без проёмов)</div>
                <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--accent)' }}>
                  {calcSummary.areas.netWallAreaSqM.toFixed(2)} м²
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Вычет окон и дверей</div>
                <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  −{calcSummary.areas.openingsAreaSqM.toFixed(2)} м²
                </div>
              </div>
            </div>

            {/* Surface cards */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {(['walls', 'ceiling', 'floor'] as SurfaceKind[]).map((kind) => {
                const cfg = activeCalcConfig[kind];
                const res = activeCalcSummary.surfaces.find((s) => s.kind === kind)!;
                const updateSurface = (patch: Partial<typeof cfg>) => {
                  if (editingMultiRoomId) {
                    setRoomCalcConfigs((prev) => {
                      const base = prev[editingMultiRoomId] ?? calcConfig;
                      return {
                        ...prev,
                        [editingMultiRoomId]: {
                          ...base,
                          [kind]: { ...base[kind], ...patch },
                        },
                      };
                    });
                  } else {
                    setCalcConfig((prev) => ({
                      ...prev,
                      [kind]: { ...prev[kind], ...patch },
                    }));
                  }
                };

                return (
                  <div
                    key={kind}
                    style={{
                      background: 'var(--bg-panel-elevated)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 8,
                      padding: 10,
                      opacity: cfg.enabled ? 1 : 0.55,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={cfg.enabled}
                          onChange={(e) => updateSurface({ enabled: e.target.checked })}
                        />
                        <span>{cfg.label}</span>
                        <span className="mono" style={{ fontSize: 12, color: 'var(--accent)' }}>
                          ({res.areaSqM.toFixed(2)} м²)
                        </span>
                      </label>
                      <span className="mono" style={{ fontWeight: 700, color: 'var(--success)' }}>
                        {formatPrice(res.totalCost, 'RUB')}
                      </span>
                    </div>

                    {cfg.enabled && (
                      <>
                      {allMaterials.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                          <span style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                            Из моих материалов:
                          </span>
                          <select
                            className="select-ctrl"
                            style={{ flex: 1, height: 26, fontSize: 11 }}
                            value=""
                            onChange={(e) => {
                              const idx = Number(e.target.value);
                              const m = allMaterials[idx];
                              if (!m) return;
                              if (m.materialRole === 'primer') {
                                updateSurface({
                                  primerLayers: m.recommendedLayers ?? cfg.primerLayers,
                                  primerConsumptionPerSqM: m.consumptionPerSqM ?? cfg.primerConsumptionPerSqM,
                                  primerPricePerUnit: m.pricePerUnit ?? cfg.primerPricePerUnit,
                                  primerPackVolume: m.packVolume ?? cfg.primerPackVolume,
                                  primerPackVariants: m.packVariants,
                                });
                              } else if (m.materialRole === 'wallpaper' && kind === 'walls') {
                                updateSurface({
                                  finishMode: 'wallpaper',
                                  finishName: m.label,
                                  wallpaperRollWidthM: m.rollWidthM ?? 1.06,
                                  wallpaperRollLengthM: m.rollLengthM ?? 10.05,
                                  wallpaperPatternRepeatMm: m.patternRepeatMm ?? 0,
                                  wallpaperRollPrice: m.price ?? 2400,
                                  wallpaperNeedsGlue: m.needsGlue ?? true,
                                  wallpaperGlueCoverageSqM: m.glueCoverageSqM ?? 25,
                                  wallpaperGluePackPrice: m.gluePackPrice ?? 450,
                                });
                              } else {
                                updateSurface({
                                  finishMode: 'standard',
                                  finishName: m.label,
                                  finishUnit: m.unit || cfg.finishUnit,
                                  finishLayers: m.recommendedLayers ?? cfg.finishLayers,
                                  finishConsumptionPerSqM: m.consumptionPerSqM ?? cfg.finishConsumptionPerSqM,
                                  finishPricePerUnit: m.pricePerUnit ?? cfg.finishPricePerUnit,
                                  finishPackVolume: m.packVolume ?? cfg.finishPackVolume,
                                  finishPackVariants: m.packVariants,
                                });
                              }
                            }}
                          >
                            <option value="">— Выбрать добавленную краску / грунтовку / обои —</option>
                            {allMaterials
                              .filter((m) => m.materialRole !== 'baseboard')
                              .map((m, mIdx) => {
                                const origIdx = allMaterials.indexOf(m);
                                const roleLbl =
                                  m.materialRole === 'primer'
                                    ? 'Грунтовка'
                                    : m.materialRole === 'wallpaper'
                                    ? 'Обои'
                                    : 'Краска';
                                return (
                                  <option key={`${m.label}_${mIdx}`} value={origIdx}>
                                    {roleLbl}: {m.label}{m.sourceRepoName ? ` [Git: ${m.sourceRepoName}]` : ''}
                                  </option>
                                );
                              })}
                          </select>
                        </div>
                      )}
                      {kind === 'walls' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Тип отделки стен:</span>
                          <div className="segmented">
                            <button
                              type="button"
                              className={(cfg.finishMode ?? 'standard') === 'standard' ? 'active' : ''}
                              onClick={() => updateSurface({ finishMode: 'standard' })}
                            >
                              Краска / штукатурка
                            </button>
                            <button
                              type="button"
                              className={cfg.finishMode === 'wallpaper' ? 'active' : ''}
                              onClick={() => updateSurface({ finishMode: 'wallpaper' })}
                            >
                              Обои + клей
                            </button>
                          </div>
                        </div>
                      )}
                      <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.7fr 0.9fr 0.9fr 0.8fr 1.1fr', gap: 6, alignItems: 'center', fontSize: 11 }}>
                        <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Грунтовка</span>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Слоёв</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            min={0}
                            step={1}
                            value={cfg.primerLayers}
                            onChange={(e) => updateSurface({ primerLayers: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Расход (л/м²)</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            min={0}
                            step={0.01}
                            value={cfg.primerConsumptionPerSqM}
                            onChange={(e) => updateSurface({ primerConsumptionPerSqM: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Цена / л (₽)</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            min={0}
                            step={10}
                            value={cfg.primerPricePerUnit}
                            onChange={(e) => updateSurface({ primerPricePerUnit: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Тара (л)</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            min={0}
                            step={0.5}
                            placeholder="—"
                            value={cfg.primerPackVolume ?? ''}
                            onChange={(e) => {
                              const v = e.target.value === '' ? undefined : Math.max(0.1, Number(e.target.value) || 1);
                              updateSurface({ primerPackVolume: v });
                            }}
                          />
                        </label>
                        <div style={{ textAlign: 'right' }}>
                          <div className="mono">{res.primerAmount.toFixed(1)} л</div>
                          <div className="mono" style={{ color: 'var(--text-secondary)' }}>{formatPrice(res.primerCost, 'RUB')}</div>
                          {res.primerOptimal ? (
                            <div style={{ fontSize: 10, color: res.primerOptimal.remainder > 0.05 ? '#fbbf24' : 'var(--accent)' }}>
                              {res.primerOptimal.summaryText}
                              {res.primerOptimal.remainder > 0.05 ? ` (ост. ${res.primerOptimal.remainder.toFixed(1)} л)` : ''}
                            </div>
                          ) : res.primerPacks !== undefined && (
                            <div style={{ fontSize: 10, color: res.primerRemainder && res.primerRemainder > 0.05 ? '#fbbf24' : 'var(--accent)' }}>
                              {res.primerPacks} вед. × {cfg.primerPackVolume} л
                              {res.primerRemainder !== undefined && res.primerRemainder > 0.05
                                ? ` (ост. ${res.primerRemainder.toFixed(1)} л)`
                                : ''}
                            </div>
                          )}
                        </div>

                        {kind === 'walls' && cfg.finishMode === 'wallpaper' ? (
                          <>
                            <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Обои ({cfg.finishName})</span>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ color: 'var(--text-muted)' }}>Ширина (м)</span>
                              <input
                                className="field-input"
                                style={{ width: '100%', height: 26 }}
                                type="number"
                                step={0.01}
                                min={0.2}
                                value={cfg.wallpaperRollWidthM ?? 1.06}
                                onChange={(e) => updateSurface({ wallpaperRollWidthM: Math.max(0.2, Number(e.target.value) || 1.06) })}
                              />
                            </label>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ color: 'var(--text-muted)' }}>Длина (м)</span>
                              <input
                                className="field-input"
                                style={{ width: '100%', height: 26 }}
                                type="number"
                                step={0.05}
                                min={1}
                                value={cfg.wallpaperRollLengthM ?? 10.05}
                                onChange={(e) => updateSurface({ wallpaperRollLengthM: Math.max(1, Number(e.target.value) || 10.05) })}
                              />
                            </label>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ color: 'var(--text-muted)' }}>Раппорт (мм)</span>
                              <input
                                className="field-input"
                                style={{ width: '100%', height: 26 }}
                                type="number"
                                step={10}
                                min={0}
                                value={cfg.wallpaperPatternRepeatMm ?? 0}
                                onChange={(e) => updateSurface({ wallpaperPatternRepeatMm: Math.max(0, Number(e.target.value) || 0) })}
                              />
                            </label>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ color: 'var(--text-muted)' }}>Цена рулона</span>
                              <input
                                className="field-input"
                                style={{ width: '100%', height: 26 }}
                                type="number"
                                step={50}
                                min={0}
                                value={cfg.wallpaperRollPrice ?? 2400}
                                onChange={(e) => updateSurface({ wallpaperRollPrice: Math.max(0, Number(e.target.value) || 0) })}
                              />
                            </label>
                            <div style={{ textAlign: 'right' }}>
                              <div className="mono">{res.wallpaperRolls ?? 0} рул.</div>
                              <div className="mono" style={{ color: 'var(--text-secondary)' }}>{formatPrice(res.wallpaperCost ?? 0, 'RUB')}</div>
                            </div>

                            <label style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--text-secondary)', fontWeight: 600, cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={cfg.wallpaperNeedsGlue !== false}
                                onChange={(e) => updateSurface({ wallpaperNeedsGlue: e.target.checked })}
                              />
                              <span>Клей</span>
                            </label>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ color: 'var(--text-muted)' }}>м² / пачка</span>
                              <input
                                className="field-input"
                                style={{ width: '100%', height: 26 }}
                                type="number"
                                step={1}
                                min={1}
                                disabled={cfg.wallpaperNeedsGlue === false}
                                value={cfg.wallpaperGlueCoverageSqM ?? 25}
                                onChange={(e) => updateSurface({ wallpaperGlueCoverageSqM: Math.max(1, Number(e.target.value) || 25) })}
                              />
                            </label>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ color: 'var(--text-muted)' }}>Цена пачки</span>
                              <input
                                className="field-input"
                                style={{ width: '100%', height: 26 }}
                                type="number"
                                step={50}
                                min={0}
                                disabled={cfg.wallpaperNeedsGlue === false}
                                value={cfg.wallpaperGluePackPrice ?? 450}
                                onChange={(e) => updateSurface({ wallpaperGluePackPrice: Math.max(0, Number(e.target.value) || 0) })}
                              />
                            </label>
                            <div />
                            <div />
                            <div style={{ textAlign: 'right' }}>
                              <div className="mono">{res.gluePacks ?? 0} пач.</div>
                              <div className="mono" style={{ color: 'var(--text-secondary)' }}>{formatPrice(res.glueCost ?? 0, 'RUB')}</div>
                            </div>
                          </>
                        ) : (
                          <>
                        <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{cfg.finishName}</span>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Слоёв</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            min={0}
                            step={1}
                            value={cfg.finishLayers}
                            onChange={(e) => updateSurface({ finishLayers: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Расход ({cfg.finishUnit}/м²)</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            min={0}
                            step={0.01}
                            value={cfg.finishConsumptionPerSqM}
                            onChange={(e) => updateSurface({ finishConsumptionPerSqM: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Цена / {cfg.finishUnit} (₽)</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            min={0}
                            step={10}
                            value={cfg.finishPricePerUnit}
                            onChange={(e) => updateSurface({ finishPricePerUnit: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Тара ({cfg.finishUnit})</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            min={0}
                            step={0.5}
                            placeholder="—"
                            value={cfg.finishPackVolume ?? ''}
                            onChange={(e) => {
                              const v = e.target.value === '' ? undefined : Math.max(0.1, Number(e.target.value) || 1);
                              updateSurface({ finishPackVolume: v });
                            }}
                          />
                        </label>
                        <div style={{ textAlign: 'right' }}>
                          <div className="mono">{res.finishAmount.toFixed(1)} {cfg.finishUnit}</div>
                          <div className="mono" style={{ color: 'var(--text-secondary)' }}>{formatPrice(res.finishCost, 'RUB')}</div>
                          {res.finishOptimal ? (
                            <div style={{ fontSize: 10, color: res.finishOptimal.remainder > 0.05 ? '#fbbf24' : 'var(--accent)' }}>
                              {res.finishOptimal.summaryText}
                              {res.finishOptimal.remainder > 0.05 ? ` (ост. ${res.finishOptimal.remainder.toFixed(1)} ${cfg.finishUnit})` : ''}
                            </div>
                          ) : res.finishPacks !== undefined && (
                            <div style={{ fontSize: 10, color: res.finishRemainder && res.finishRemainder > 0.05 ? '#fbbf24' : 'var(--accent)' }}>
                              {res.finishPacks} уп. × {cfg.finishPackVolume} {cfg.finishUnit}
                              {res.finishRemainder !== undefined && res.finishRemainder > 0.05
                                ? ` (ост. ${res.finishRemainder.toFixed(1)} ${cfg.finishUnit})`
                                : ''}
                            </div>
                          )}
                        </div>
                          </>
                        )}
                      </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Baseboard (Плинтус) Calculator Section */}
            <div
              style={{
                background: 'var(--bg-panel-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: 8,
                padding: 10,
                opacity: activeBaseboardConfig.enabled ? 1 : 0.6,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={activeBaseboardConfig.enabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      if (editingMultiRoomId) {
                        setRoomBaseboardConfigs((prev) => ({
                          ...prev,
                          [editingMultiRoomId]: { ...(prev[editingMultiRoomId] ?? baseboardConfig), enabled: checked },
                        }));
                      } else {
                        setBaseboardConfig((prev) => ({ ...prev, enabled: checked }));
                      }
                    }}
                  />
                  <span>Плинтус</span>
                  {activeBaseboardConfig.enabled && (
                    <span className="mono" style={{ fontSize: 12, color: 'var(--accent)' }}>
                      ({activeBaseboardSummary.netPerimeterM.toFixed(2)} м)
                    </span>
                  )}
                </label>
                <span className="mono" style={{ fontWeight: 700, color: 'var(--success)' }}>
                  {formatPrice(activeBaseboardSummary.totalCost, 'RUB')}
                </span>
              </div>

              {activeBaseboardConfig.enabled && (
                <>
                  {allMaterials.some((m) => m.materialRole === 'baseboard') && (
                    <select
                      className="select-ctrl"
                      style={{ height: 26, fontSize: 11 }}
                      value=""
                      onChange={(e) => {
                        const m = allMaterials[Number(e.target.value)];
                        if (!m) return;
                        const patch = {
                          name: m.label,
                          plankLengthM: m.plankLengthM ?? activeBaseboardConfig.plankLengthM,
                          pricePerPlank: m.price ?? activeBaseboardConfig.pricePerPlank,
                        };
                        if (editingMultiRoomId) {
                          setRoomBaseboardConfigs((prev) => ({
                            ...prev,
                            [editingMultiRoomId]: { ...(prev[editingMultiRoomId] ?? baseboardConfig), ...patch },
                          }));
                        } else {
                          setBaseboardConfig((prev) => ({ ...prev, ...patch }));
                        }
                      }}
                    >
                      <option value="">— Выбрать добавленный плинтус —</option>
                      {allMaterials.map((m, idx) =>
                        m.materialRole === 'baseboard' ? (
                          <option key={`${m.label}_${idx}`} value={idx}>
                            {m.label} ({m.plankLengthM ?? 2.4} м, {m.price ?? 0} ₽){m.sourceRepoName ? ` [Git: ${m.sourceRepoName}]` : ''}
                          </option>
                        ) : null
                      )}
                    </select>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1.2fr', gap: 8, alignItems: 'center', fontSize: 11 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ color: 'var(--text-muted)' }}>Длина планки (м)</span>
                      <input
                        className="field-input"
                        style={{ width: '100%', height: 26 }}
                        type="number"
                        step={0.1}
                        min={0.5}
                        value={activeBaseboardConfig.plankLengthM}
                        onChange={(e) => {
                          const v = Math.max(0.5, Number(e.target.value) || 2.4);
                          if (editingMultiRoomId) {
                            setRoomBaseboardConfigs((prev) => ({
                              ...prev,
                              [editingMultiRoomId]: { ...(prev[editingMultiRoomId] ?? baseboardConfig), plankLengthM: v },
                            }));
                          } else {
                            setBaseboardConfig((prev) => ({ ...prev, plankLengthM: v }));
                          }
                        }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ color: 'var(--text-muted)' }}>Цена планки (₽)</span>
                      <input
                        className="field-input"
                        style={{ width: '100%', height: 26 }}
                        type="number"
                        step={10}
                        min={0}
                        value={activeBaseboardConfig.pricePerPlank}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          if (editingMultiRoomId) {
                            setRoomBaseboardConfigs((prev) => ({
                              ...prev,
                              [editingMultiRoomId]: { ...(prev[editingMultiRoomId] ?? baseboardConfig), pricePerPlank: v },
                            }));
                          } else {
                            setBaseboardConfig((prev) => ({ ...prev, pricePerPlank: v }));
                          }
                        }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ color: 'var(--text-muted)' }}>Запас (%)</span>
                      <input
                        className="field-input"
                        style={{ width: '100%', height: 26 }}
                        type="number"
                        step={1}
                        min={0}
                        value={activeBaseboardConfig.reservePercent}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          if (editingMultiRoomId) {
                            setRoomBaseboardConfigs((prev) => ({
                              ...prev,
                              [editingMultiRoomId]: { ...(prev[editingMultiRoomId] ?? baseboardConfig), reservePercent: v },
                            }));
                          } else {
                            setBaseboardConfig((prev) => ({ ...prev, reservePercent: v }));
                          }
                        }}
                      />
                    </label>
                    <div style={{ textAlign: 'right' }}>
                      <div className="mono">{activeBaseboardSummary.planksNeeded} планок</div>
                      <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                        с запасом {activeBaseboardSummary.withReserveM.toFixed(1)} м (ост. {activeBaseboardSummary.remainderM.toFixed(1)} м)
                      </div>
                    </div>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={activeBaseboardConfig.subtractDoors}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        if (editingMultiRoomId) {
                          setRoomBaseboardConfigs((prev) => ({
                            ...prev,
                            [editingMultiRoomId]: { ...(prev[editingMultiRoomId] ?? baseboardConfig), subtractDoors: checked },
                          }));
                        } else {
                          setBaseboardConfig((prev) => ({ ...prev, subtractDoors: checked }));
                        }
                      }}
                    />
                    <span>Вычитать ширину дверных проёмов</span>
                  </label>
                </>
              )}
            </div>

            {/* LED Strip & PSU Calculator Section */}
            <div
              style={{
                background: 'var(--bg-panel-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: 8,
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Lightbulb size={14} color="#fde047" /> Светодиодные ленты и блоки питания
                </span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Запас БП:</span>
                  <select
                    className="select-ctrl"
                    style={{ height: 24, fontSize: 11 }}
                    value={ledReservePercent}
                    onChange={(e) => setLedReservePercent(Number(e.target.value) || 25)}
                  >
                    <option value={20}>+20%</option>
                    <option value={25}>+25% (рек.)</option>
                    <option value={30}>+30%</option>
                  </select>
                </label>
              </div>
              {ledSummary.items.length === 0 ? (
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  На плане нет LED-лент. Выберите инструмент «LED» на левой панели, чтобы нарисовать трассу.
                </div>
              ) : (
                <>
                  {ledSummary.items.map((it) => (
                    <div
                      key={it.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 11,
                        padding: '3px 6px',
                        background: 'var(--bg-app)',
                        borderRadius: 4,
                      }}
                    >
                      <span>
                        {it.label} ({it.lengthM.toFixed(2)} м × {it.wattsPerMeter} Вт/м, {it.voltage}V)
                      </span>
                      <span className="mono" style={{ color: 'var(--accent)' }}>
                        {it.rawWatts.toFixed(1)} Вт → БП <strong>{it.psuNominalWatts} Вт</strong> ({it.amps.toFixed(1)} А)
                      </span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, paddingTop: 4, borderTop: '1px solid var(--border-subtle)' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      Итого LED: {ledSummary.totalLengthM.toFixed(2)} м • {ledSummary.totalRawWatts.toFixed(0)} Вт
                    </span>
                    <span className="mono" style={{ color: '#fde047', fontWeight: 700 }}>
                      {ledSummary.psu12VNominal > 0 ? `12V БП: ${ledSummary.psu12VNominal} Вт ` : ''}
                      {ledSummary.psu24VNominal > 0 ? `24V БП: ${ledSummary.psu24VNominal} Вт` : ''}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Electrical Panel & Cable Calculator Section */}
            <div
              style={{
                background: 'var(--bg-panel-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: 8,
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Zap size={14} color="#ef4444" /> Электрика, кабель и наполнение электрощитка
                </span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>
                  Щиток: {electricalSummary.recommendedEnclosureModules} DIN-модулей
                </span>
              </div>

              {(plan.electricalNodes || []).length === 0 ? (
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Разместите на плане Щиток, Распаечные коробки, Розетки и Слаботочку (или нажмите «Авто-проводка»).
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-secondary)' }}>
                    <span>Установленная: {(electricalSummary.totalConnectedWatts / 1000).toFixed(2)} кВт</span>
                    <span>Расчётная (Кс=0.7): {(electricalSummary.demandWatts / 1000).toFixed(2)} кВт</span>
                  </div>

                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginTop: 2 }}>
                    Наполнение электрощитка ({electricalSummary.totalDinModules} из {electricalSummary.recommendedEnclosureModules} мод.):
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                    {electricalSummary.breakers.map((b, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '3px 6px', background: 'var(--bg-app)', borderRadius: 4 }}>
                        <span>{b.name} ({b.spec})</span>
                        <span className="mono" style={{ color: 'var(--accent)' }}>{b.qty} шт.</span>
                      </div>
                    ))}
                  </div>

                  {electricalSummary.cableTotals.length > 0 && (
                    <>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', marginTop: 2 }}>
                        Минимальный кабель (автоподбор / выбор):
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        {electricalSummary.cableTotals.map((c) => (
                          <div key={c.cableType} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '2px 6px', background: 'var(--bg-app)', borderRadius: 4 }}>
                            <span>{c.cableType}</span>
                            <span className="mono" style={{ color: 'var(--success)' }}>{c.lengthM.toFixed(1)} м</span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>

            {/* Grand totals */}
            <div
              style={{
                background: 'var(--bg-app)',
                border: '1px solid var(--accent)',
                borderRadius: 8,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Всего грунтовки:</span>
                <span className="mono">
                  {calcSummary.totalPrimerLiters.toFixed(1)} л ({formatPrice(calcSummary.totalPrimerCost, 'RUB')})
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Всего финишных покрытий:</span>
                <span className="mono">{formatPrice(calcSummary.totalFinishCost, 'RUB')}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700, marginTop: 2 }}>
                <span>Итого отделка ({multiRoomSummary ? `все ${multiRoomSummary.perRoom.length} комн.` : 'стены + потолок + пол'}):</span>
                <span className="mono" style={{ color: 'var(--success)' }}>
                  {formatPrice(multiRoomSummary ? multiRoomSummary.totalMaterialsCost : calcSummary.totalMaterialsCost, 'RUB')}
                </span>
              </div>
              {calcSummary.totalFurnitureCost > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700 }}>
                  <span>Общая смета (отделка + мебель):</span>
                  <span className="mono" style={{ color: 'var(--accent)' }}>
                    {formatPrice((multiRoomSummary ? multiRoomSummary.totalMaterialsCost : calcSummary.totalMaterialsCost) + calcSummary.totalFurnitureCost, 'RUB')}
                  </span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={() =>
                    exportCalculatorReportToPdf({
                      plan,
                      rooms,
                      scope: calcScope,
                      config: calcConfig,
                      summary: calcSummary,
                      baseboardConfig,
                      baseboardSummary,
                      roomConfigs: roomCalcConfigs,
                      roomBaseboards: roomBaseboardConfigs,
                      ledSummary,
                      electricalSummary,
                    })
                  }
                >
                  <Download size={14} /> Экспорт отчёта в PDF
                </button>
              </div>
            </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Isolated 3D Object / Kitchen Module Editor Studio */}
      {objectEditorOpen && (
        <ObjectEditorModal
          initialObject={editorInitialObj}
          catalogItems={allCatalogItems}
          onClose={() => {
            setObjectEditorOpen(false);
            setEditingPlanFurnitureId(null);
          }}
          onSave={(savedObj) => {
            const oldLabel = editorInitialObj?.label;
            const nextCustom = [
              savedObj,
              ...customObjects.filter((c) => c.label !== savedObj.label && (!oldLabel || c.label !== oldLabel)),
            ];
            setCustomObjects(nextCustom);
            localStorage.setItem('plandraft_custom_objects', JSON.stringify(nextCustom));
            setSelectedFurnitureTemplate(savedObj);

            if (editingPlanFurnitureId) {
              updatePlan((p) => ({
                ...p,
                furniture: p.furniture.map((f) =>
                  f.id === editingPlanFurnitureId
                    ? {
                        ...f,
                        label: savedObj.label,
                        width: savedObj.width,
                        depth: savedObj.depth,
                        height: savedObj.height,
                        color: savedObj.color,
                        parts: savedObj.parts,
                        holes: savedObj.holes,
                        price: savedObj.price,
                        currency: savedObj.currency,
                      }
                    : f
                ),
              }));
              notify(`Модуль «${savedObj.label}» обновлён на плане и в библиотеке`);
            } else {
              setTool('furniture');
              notify(`Модуль «${savedObj.label}» добавлен в категорию «${savedObj.category}»`);
            }

            setObjectEditorOpen(false);
            setEditingPlanFurnitureId(null);
          }}
        />
      )}

      {!offlineMode && projectModalTab !== null && (
        <ProjectManagerModal
          initialTab={projectModalTab}
          canClose={true}
          activeProjectId={activeProjectId}
          activeProjectName={plan.name}
          activeGithubPath={activeGithubPath}
          ghConfig={ghConfig}
          sharedRepos={sharedRepos}
          onChangeSharedRepos={setSharedRepos}
          onSyncSharedLibraries={syncAllSharedLibraries}
          onChangeGhConfig={setGhConfig}
          onSelectLocalProject={(id, loadedPlan) => {
            setActiveProjectId(id);
            setActiveGithubPath(undefined);
            setPlan(loadedPlan);
            setHistory([]);
            setFuture([]);
            setSelection([]);
            lastSyncedHashRef.current = '';
            setProjectModalTab(null);
            notify(`Открыт проект «${loadedPlan.name}»`);
          }}
          onSelectRemoteProject={(id, path, loadedPlan) => {
            setActiveProjectId(id);
            setActiveGithubPath(path);
            setPlan(loadedPlan);
            setHistory([]);
            setFuture([]);
            setSelection([]);
            lastSyncedHashRef.current = hashPlanContent(loadedPlan);
            saveLocalProject(id, loadedPlan, { source: 'github', githubPath: path });
            setSyncStatus('synced');
            setProjectModalTab(null);
            notify(`Загружен из Git: «${loadedPlan.name}»`);
          }}
          onCreateNewProject={(name) => {
            const newId = uid('proj');
            const fresh: FloorPlanState = { ...EMPTY_PLAN, name };
            setActiveProjectId(newId);
            setActiveGithubPath(undefined);
            setPlan(fresh);
            setHistory([]);
            setFuture([]);
            setSelection([]);
            lastSyncedHashRef.current = '';
            saveLocalProject(newId, fresh, { source: 'local' });
            setProjectModalTab(null);
            notify(`Создан проект «${name}»`);
          }}
          onCreateDemoProject={() => {
            const newId = uid('proj');
            setActiveProjectId(newId);
            setActiveGithubPath(undefined);
            setPlan(SAMPLE_APARTMENT);
            setHistory([]);
            setFuture([]);
            setSelection([]);
            lastSyncedHashRef.current = '';
            saveLocalProject(newId, SAMPLE_APARTMENT, { source: 'local' });
            setProjectModalTab(null);
            notify('Открыта демо-квартира');
          }}
          onCommitNow={commitProjectToGitHub}
          onClose={() => setProjectModalTab(null)}
        />
      )}

      {/* Bottom Status Bar */}
      <footer className="statusbar">
        <div className="status-group">
          <span className="mono">
            X: {formatLength(cursorWorld.x, plan.units)} | Y: {formatLength(cursorWorld.y, plan.units)}
          </span>
          <span className="mono">Масштаб: {Math.round(zoom * 1000)}%</span>
          <span>Стен: {plan.walls.length}</span>
        </div>
        <div className="status-group">
          {statusMsg ? (
            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{statusMsg}</span>
          ) : (
            <span>ПКМ / Колесо — панорама и зум • При рисовании стены: введите длину + Enter</span>
          )}
        </div>
      </footer>
    </div>
  );
}

export default App;
