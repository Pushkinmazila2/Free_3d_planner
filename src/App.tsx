import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Armchair,
  Box,
  ChevronDown,
  ChevronRight,
  Compass,
  DoorOpen,
  Download,
  Eraser,
  FilePlus,
  Grid3x3,
  Layers,
  Magnet,
  Maximize2,
  MousePointer,
  PenTool,
  Redo2,
  Ruler,
  Square,
  Trash2,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  FloorPlanState,
  LayerVisibility,
  Point,
  SelectionTarget,
  ToolType,
  UnitSystem,
  ViewMode,
} from './types/cad';
import { SAMPLE_APARTMENT } from './data/sampleApartment';
import { FURNITURE_CATALOG, FurnitureCatalogEntry } from './data/furnitureCatalog';
import {
  detectRooms,
  formatArea,
  formatLength,
  getRoomContents,
  wallAngleDeg,
  wallLength,
} from './utils/geometry';
import { Canvas2D } from './components/Canvas2D';
import { Preview3D } from './components/Preview3D';
import { exportToSvg, importFromSvg } from './io/svgIO';
import { exportToDxf, importFromDxf } from './io/dxfIO';
import { exportToPng, importImageAsUnderlay } from './io/pngIO';
import { exportToPdf, importPdfAsUnderlay } from './io/pdfIO';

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
  const [plan, setPlan] = useState<FloorPlanState>(SAMPLE_APARTMENT);
  const [history, setHistory] = useState<FloorPlanState[]>([]);
  const [future, setFuture] = useState<FloorPlanState[]>([]);

  const [tool, setTool] = useState<ToolType>('select');
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [selectedFurnitureTemplate, setSelectedFurnitureTemplate] =
    useState<FurnitureCatalogEntry>(FURNITURE_CATALOG[0]);

  const [snapGrid, setSnapGrid] = useState(true);
  const [snapEndpoints, setSnapEndpoints] = useState(true);
  const [orthoEnabled, setOrthoEnabled] = useState(true);
  const [gridSizeMm] = useState(100);

  const [zoom, setZoom] = useState(0.065);
  const [pan, setPan] = useState<Point>({ x: 110, y: 110 });
  const [cursorWorld, setCursorWorld] = useState<Point>({ x: 0, y: 0 });

  const [layers, setLayers] = useState<LayerVisibility>({
    grid: true,
    dimensions: true,
    furniture: true,
    labels: true,
    underlay: true,
    rooms: true,
  });

  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [expandedRoomIdx, setExpandedRoomIdx] = useState<number | null>(0);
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

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection && tool === 'select') {
          updatePlan((prev) => {
            if (selection.kind === 'wall') {
              return {
                ...prev,
                walls: prev.walls.filter((w) => w.id !== selection.id),
                openings: prev.openings.filter((o) => o.wallId !== selection.id),
              };
            }
            if (selection.kind === 'opening')
              return { ...prev, openings: prev.openings.filter((o) => o.id !== selection.id) };
            if (selection.kind === 'furniture')
              return { ...prev, furniture: prev.furniture.filter((f) => f.id !== selection.id) };
            if (selection.kind === 'dimension')
              return { ...prev, dimensions: prev.dimensions.filter((d) => d.id !== selection.id) };
            if (selection.kind === 'label')
              return { ...prev, labels: prev.labels.filter((l) => l.id !== selection.id) };
            return prev;
          });
          setSelection(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, selection, tool, updatePlan]);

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

  const handleExportSvg = () => {
    setExportOpen(false);
    const svg = exportToSvg(plan);
    downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${safeBaseName}.svg`);
    notify('Экспортировано в SVG');
  };

  const handleExportDxf = () => {
    setExportOpen(false);
    const dxf = exportToDxf(plan);
    downloadBlob(new Blob([dxf], { type: 'application/dxf;charset=utf-8' }), `${safeBaseName}.dxf`);
    notify('Экспортировано в AutoCAD DXF');
  };

  const handleExportPng = async (theme: 'light' | 'blueprint') => {
    setExportOpen(false);
    const blob = await exportToPng(plan, rooms, layers, theme);
    downloadBlob(blob, `${safeBaseName}.png`);
    notify('Экспортировано в PNG');
  };

  const handleExportPdf = () => {
    setExportOpen(false);
    exportToPdf(plan, rooms);
    notify('Экспортировано в векторный PDF (A3)');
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

  // Selected entity references for inspector
  const selectedWall =
    selection?.kind === 'wall' ? plan.walls.find((w) => w.id === selection.id) : undefined;
  const selectedOpening =
    selection?.kind === 'opening' ? plan.openings.find((o) => o.id === selection.id) : undefined;
  const selectedFurniture =
    selection?.kind === 'furniture' ? plan.furniture.find((f) => f.id === selection.id) : undefined;
  const selectedLabel =
    selection?.kind === 'label' ? plan.labels.find((l) => l.id === selection.id) : undefined;

  const furnitureCategories = useMemo(() => {
    const map = new Map<string, FurnitureCatalogEntry[]>();
    for (const item of FURNITURE_CATALOG) {
      if (!map.has(item.category)) map.set(item.category, []);
      map.get(item.category)!.push(item);
    }
    return Array.from(map.entries());
  }, []);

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
        </div>

        <div className="topbar-group">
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
          <button className="btn btn-icon" onClick={fitToView} title="Показать весь план">
            <Maximize2 size={14} />
          </button>
        </div>

        <div className="topbar-group">
          <button
            className="btn"
            onClick={() => {
              updatePlan(() => SAMPLE_APARTMENT);
              setSelection(null);
              notify('Загружен образец Евро-2к');
            }}
          >
            Образец
          </button>
          <button
            className="btn"
            onClick={() => {
              updatePlan(() => EMPTY_PLAN);
              setSelection(null);
              notify('Холст очищен');
            }}
            title="Новый пустой план"
          >
            <FilePlus size={14} /> Новый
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
                <button className="dropdown-item" onClick={handleExportSvg}>
                  <span>Векторная графика</span>
                  <span className="ext">SVG</span>
                </button>
                <button className="dropdown-item" onClick={handleExportDxf}>
                  <span>AutoCAD чертёж</span>
                  <span className="ext">CAD / DXF</span>
                </button>
                <button className="dropdown-item" onClick={() => handleExportPng('light')}>
                  <span>Изображение (белый фон)</span>
                  <span className="ext">PNG</span>
                </button>
                <button className="dropdown-item" onClick={() => handleExportPng('blueprint')}>
                  <span>Чертёж (тёмный фон)</span>
                  <span className="ext">PNG</span>
                </button>
                <button className="dropdown-item" onClick={handleExportPdf}>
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
            { id: 'eraser' as ToolType, label: 'Удалить', icon: <Eraser size={18} /> },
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
        </aside>

        {/* Furniture Catalog Drawer */}
        {tool === 'furniture' && (
          <aside className="furniture-drawer">
            <div className="drawer-header">
              <span>Библиотека объектов</span>
              <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{FURNITURE_CATALOG.length}</span>
            </div>
            <div className="drawer-scroll">
              {furnitureCategories.map(([cat, items]) => (
                <div key={cat}>
                  <div className="cat-title">{cat}</div>
                  <div className="furn-grid">
                    {items.map((item) => (
                      <button
                        key={item.symbol}
                        className={`furn-card ${
                          selectedFurnitureTemplate.symbol === item.symbol ? 'active' : ''
                        }`}
                        onClick={() => setSelectedFurnitureTemplate(item)}
                      >
                        <span className="furn-card-name">{item.label}</span>
                        <span className="furn-card-size">
                          {item.width / 10}×{item.depth / 10} см
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        )}

        {/* Center Viewport */}
        <main className="viewport-area">
          {(viewMode === '2d' || viewMode === 'split') && (
            <div className="viewport-pane">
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

          {(viewMode === '3d' || viewMode === 'split') && (
            <div className="viewport-pane">
              <div className="pane-badge">3D Модель (Three.js)</div>
              <Preview3D plan={plan} rooms={rooms} />
            </div>
          )}
        </main>

        {/* Right Inspector */}
        <aside className="inspector">
          {/* Selected Element */}
          <div className="inspector-section">
            <div className="inspector-title">
              <span>Свойства</span>
              {selection && (
                <button
                  className="btn btn-danger btn-icon"
                  onClick={() => {
                    updatePlan((prev) => {
                      if (selection.kind === 'wall')
                        return {
                          ...prev,
                          walls: prev.walls.filter((w) => w.id !== selection.id),
                          openings: prev.openings.filter((o) => o.wallId !== selection.id),
                        };
                      if (selection.kind === 'opening')
                        return { ...prev, openings: prev.openings.filter((o) => o.id !== selection.id) };
                      if (selection.kind === 'furniture')
                        return { ...prev, furniture: prev.furniture.filter((f) => f.id !== selection.id) };
                      if (selection.kind === 'dimension')
                        return { ...prev, dimensions: prev.dimensions.filter((d) => d.id !== selection.id) };
                      if (selection.kind === 'label')
                        return { ...prev, labels: prev.labels.filter((l) => l.id !== selection.id) };
                      return prev;
                    });
                    setSelection(null);
                  }}
                  title="Удалить элемент"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>

            {!selection && (
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                Выберите стену, дверь, окно или мебель на плане для редактирования параметров.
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
                      updatePlan((p) => ({
                        ...p,
                        walls: p.walls.map((w) =>
                          w.id === selectedWall.id
                            ? {
                                ...w,
                                x2: Math.round(w.x1 + Math.cos(rad) * newLen),
                                y2: Math.round(w.y1 + Math.sin(rad) * newLen),
                              }
                            : w
                        ),
                      }));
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
                      updatePlan((p) => ({
                        ...p,
                        walls: p.walls.map((w) =>
                          w.id === selectedWall.id
                            ? {
                                ...w,
                                x2: Math.round(w.x1 + Math.cos(rad) * len),
                                y2: Math.round(w.y1 + Math.sin(rad) * len),
                              }
                            : w
                        ),
                      }));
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
              </>
            )}

            {selectedOpening && (
              <>
                <div className="field-row">
                  <label>Тип</label>
                  <span>{selectedOpening.type === 'door' ? 'Дверь' : 'Окно'}</span>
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
                    step={50}
                    min={200}
                    value={selectedFurniture.width}
                    onChange={(e) => {
                      const val = Math.max(200, Number(e.target.value) || 600);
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
                    step={50}
                    min={200}
                    value={selectedFurniture.depth}
                    onChange={(e) => {
                      const val = Math.max(200, Number(e.target.value) || 600);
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
              </>
            )}

            {selectedLabel && (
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
                ['furniture', 'Мебель и сантехника'],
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
                const { name, items } = getRoomContents(r, plan.furniture, plan.labels);
                const isOpen = expandedRoomIdx === idx;
                return (
                  <div key={r.id} className="room-card">
                    <button
                      type="button"
                      className="room-row room-row-btn"
                      onClick={() => setExpandedRoomIdx(isOpen ? null : idx)}
                    >
                      <span className="room-title-wrap">
                        {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        <span>{name || `Помещение ${idx + 1}`}</span>
                        <span className="room-count">({items.length})</span>
                      </span>
                      <span className="room-area">{formatArea(r.areaSqM, plan.units)}</span>
                    </button>
                    {isOpen && (
                      <div className="room-items">
                        {items.length === 0 ? (
                          <div className="room-empty">Нет объектов внутри</div>
                        ) : (
                          items.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className={`room-item-btn ${
                                selection?.kind === 'furniture' && selection.id === item.id ? 'active' : ''
                              }`}
                              onClick={() => {
                                setTool('select');
                                setSelection({ kind: 'furniture', id: item.id });
                              }}
                            >
                              <span>{item.label}</span>
                              <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                                {item.width / 10}×{item.depth / 10} см
                              </span>
                            </button>
                          ))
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
