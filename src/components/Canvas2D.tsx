import React, { useEffect, useRef, useState } from 'react';
import {
  ElectricalNodeKind,
  FloorPlanState,
  LayerVisibility,
  Point,
  SelectionItem,
  SelectionTarget,
  ToolType,
  DetectedRoom,
} from '../types/cad';
import {
  computeAllObjectClearances,
  computeNearestClearances,
  computeOpeningWallDistances,
  dist,
  getFurnitureAabb,
  getOpeningWorldGeometry,
  projectPointOnSegment,
  recomputeOpeningsForUpdatedWalls,
  snapPoint,
  SnapResult,
  uid,
  wallLength,
} from '../utils/geometry';
import { renderFloorPlan2D } from '../utils/canvasRenderer';
import { autoRouteElectrical } from '../utils/electricalCalculator';
import { FurnitureCatalogEntry } from '../data/furnitureCatalog';

type FurnitureTemplate = FurnitureCatalogEntry & { color?: string };

interface Canvas2DProps {
  plan: FloorPlanState;
  rooms: DetectedRoom[];
  layers: LayerVisibility;
  tool: ToolType;
  selectedFurnitureTemplate: FurnitureTemplate;
  selection: SelectionItem[];
  onSelect: (sel: SelectionItem[]) => void;
  onChangePlan: (updater: (prev: FloorPlanState) => FloorPlanState, recordHistory?: boolean) => void;
  snapGrid: boolean;
  snapEndpoints: boolean;
  orthoEnabled: boolean;
  gostMode?: boolean;
  gridSizeMm: number;
  zoom: number;
  pan: Point;
  onZoomChange: (z: number) => void;
  onPanChange: (p: Point) => void;
  onCursorMove: (worldPt: Point) => void;
  onFinishCalibrate: (measuredMm: number) => void;
}

export const Canvas2D: React.FC<Canvas2DProps> = ({
  plan,
  rooms,
  layers,
  tool,
  selectedFurnitureTemplate,
  selection,
  onSelect,
  onChangePlan,
  snapGrid,
  snapEndpoints,
  orthoEnabled,
  gostMode,
  gridSizeMm,
  zoom,
  pan,
  onZoomChange,
  onPanChange,
  onCursorMove,
  onFinishCalibrate,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const underlayImgRef = useRef<HTMLImageElement | null>(null);
  const [underlayReady, setUnderlayReady] = useState(0);

  const [draftWallStart, setDraftWallStart] = useState<Point | null>(null);
  const [rectStart, setRectStart] = useState<Point | null>(null);
  const [dimStart, setDimStart] = useState<Point | null>(null);
  const [draftLedPoints, setDraftLedPoints] = useState<Point[]>([]);
  const [calibratePts, setCalibratePts] = useState<Point[]>([]);
  const [cursorWorld, setCursorWorld] = useState<Point | null>(null);
  const [snapInfo, setSnapInfo] = useState<{
    point: Point;
    kind: SnapResult['snappedTo'];
    guides?: Array<{ from: Point; to: Point }>;
  } | null>(null);
  const [hovered, setHovered] = useState<SelectionTarget>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ start: Point; end: Point } | null>(null);
  const [typedLength, setTypedLength] = useState<string>('');

  // Dragging state
  const dragRef = useRef<{
    mode: 'pan' | 'marquee' | 'move_furniture' | 'move_label' | 'move_wall_ep1' | 'move_wall_ep2' | 'move_wall' | 'move_opening' | 'move_led' | 'move_led_pt' | 'move_electrical' | null;
    startScreen: Point;
    startWorld: Point;
    startPan: Point;
    targetId?: string;
    origWall?: { x1: number; y1: number; x2: number; y2: number };
    origPos?: Point;
    linkedEndpoints?: Array<{ wallId: string; end: '1' | '2' }>;
    ledPointIndex?: number;
    origLedPoints?: Point[];
  }>({ mode: null, startScreen: { x: 0, y: 0 }, startWorld: { x: 0, y: 0 }, startPan: { x: 0, y: 0 } });

  // Load underlay HTMLImageElement when dataUrl changes
  useEffect(() => {
    if (!plan.underlay?.dataUrl) {
      underlayImgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      underlayImgRef.current = img;
      setUnderlayReady((v) => v + 1);
    };
    img.src = plan.underlay.dataUrl;
  }, [plan.underlay?.dataUrl]);

  // Reset tool-specific drafts when switching tools
  useEffect(() => {
    setDraftWallStart(null);
    setRectStart(null);
    setDimStart(null);
    setDraftLedPoints([]);
    setCalibratePts([]);
    setTypedLength('');
  }, [tool]);

  const commitLedStrip = (pts: Point[]) => {
    if (pts.length < 2) {
      setDraftLedPoints([]);
      return;
    }
    const newId = uid('led');
    onChangePlan((prev) => ({
      ...prev,
      ledStrips: [
        ...(prev.ledStrips || []),
        {
          id: newId,
          label: `LED-лента ${(prev.ledStrips?.length || 0) + 1}`,
          points: pts,
          wattsPerMeter: 14.4,
          voltage: 24,
          color: '#fde047',
          elevationMm: 2620,
        },
      ],
    }));
    setDraftLedPoints([]);
    onSelect([{ kind: 'led', id: newId }]);
  };

  // Keyboard handling for Wall length entry & Esc
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        setDraftWallStart(null);
        setRectStart(null);
        setDimStart(null);
        setDraftLedPoints([]);
        setCalibratePts([]);
        setTypedLength('');
        return;
      }
      if (tool === 'led' && e.key === 'Enter' && draftLedPoints.length >= 2) {
        commitLedStrip(draftLedPoints);
        return;
      }
      if (tool === 'wall' && draftWallStart) {
        if (/^[0-9.,]$/.test(e.key)) {
          setTypedLength((prev) => prev + e.key.replace(',', '.'));
        } else if (e.key === 'Backspace') {
          setTypedLength((prev) => prev.slice(0, -1));
        } else if (e.key === 'Enter' && typedLength) {
          const val = parseFloat(typedLength);
          if (Number.isFinite(val) && val > 0 && cursorWorld) {
            const mm = plan.units === 'm' ? val * 1000 : plan.units === 'cm' ? val * 10 : plan.units === 'ft' ? val * 304.8 : val;
            const dx = cursorWorld.x - draftWallStart.x;
            const dy = cursorWorld.y - draftWallStart.y;
            const d = Math.hypot(dx, dy) || 1;
            const endPt = {
              x: Math.round(draftWallStart.x + (dx / d) * mm),
              y: Math.round(draftWallStart.y + (dy / d) * mm),
            };
            onChangePlan((prev) => ({
              ...prev,
              walls: [
                ...prev.walls,
                { id: uid('w'), x1: draftWallStart.x, y1: draftWallStart.y, x2: endPt.x, y2: endPt.y, thickness: 150, height: 2700 },
              ],
            }));
            setDraftWallStart(endPt);
            setTypedLength('');
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tool, draftWallStart, typedLength, cursorWorld, plan.units, onChangePlan]);

  // Render loop on state changes & resize
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const draw = () => {
      const rect = container.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      const selectedFurn =
        selection.length === 1 && selection[0].kind === 'furniture'
          ? plan.furniture.find((f) => f.id === selection[0].id)
          : undefined;
      const selectedOp =
        selection.length === 1 && selection[0].kind === 'opening'
          ? plan.openings.find((o) => o.id === selection[0].id)
          : undefined;
      const selectedOpWall = selectedOp
        ? plan.walls.find((w) => w.id === selectedOp.wallId)
        : undefined;
      const clearanceRays = selectedFurn
        ? computeNearestClearances(getFurnitureAabb(selectedFurn), plan.walls, plan.furniture, selectedFurn.id)
        : selectedOp && selectedOpWall
        ? computeOpeningWallDistances(selectedOp, selectedOpWall)
        : undefined;

      const autoClearanceRays = layers.autoDimensions
        ? computeAllObjectClearances(plan.walls, plan.furniture)
        : undefined;

      renderFloorPlan2D({
        ctx,
        width: w,
        height: h,
        panX: pan.x,
        panY: pan.y,
        zoom,
        plan,
        rooms,
        layers,
        selection,
        hovered: tool === 'select' ? hovered : null,
        marqueeBox,
        clearanceRays,
        autoClearanceRays,
        theme: 'blueprint',
        gostMode,
        underlayImgElement: underlayImgRef.current,
        draftWallStart,
        draftCursor: cursorWorld,
        rectStart,
        dimStart,
        draftLedPoints,
        calibratePts,
        snapIndicator: snapInfo,
      });
      ctx.restore();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(container);
    return () => ro.disconnect();
  }, [
    plan,
    rooms,
    layers,
    selection,
    hovered,
    marqueeBox,
    tool,
    zoom,
    pan,
    draftWallStart,
    rectStart,
    dimStart,
    draftLedPoints,
    calibratePts,
    cursorWorld,
    snapInfo,
    underlayReady,
    gostMode,
  ]);

  const screenToWorld = (clientX: number, clientY: number): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const hitTest = (world: Point): SelectionTarget => {
    const tol = Math.max(150, 12 / zoom);

    // 1. Labels
    for (const l of plan.labels) {
      if (dist(world, { x: l.x, y: l.y }) < tol * 2) {
        return { kind: 'label', id: l.id };
      }
    }

    // 2. Openings
    for (const op of plan.openings) {
      const w = plan.walls.find((x) => x.id === op.wallId);
      if (!w) continue;
      const g = getOpeningWorldGeometry(op, w);
      if (dist(world, { x: g.cx, y: g.cy }) < Math.max(op.width / 2, tol)) {
        return { kind: 'opening', id: op.id };
      }
    }

    // 3. Furniture
    for (let i = plan.furniture.length - 1; i >= 0; i--) {
      const f = plan.furniture[i];
      const rad = (-f.rotation * Math.PI) / 180;
      const dx = world.x - f.x;
      const dy = world.y - f.y;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (Math.abs(lx) <= f.width / 2 + 40 && Math.abs(ly) <= f.depth / 2 + 40) {
        return { kind: 'furniture', id: f.id };
      }
    }

    // 4. Walls
    for (const w of plan.walls) {
      const proj = projectPointOnSegment(world, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
      if (proj.distance <= Math.max(w.thickness / 2 + 60, tol)) {
        return { kind: 'wall', id: w.id };
      }
    }

    // 5. Dimensions
    for (const d of plan.dimensions) {
      const len = wallLength(d);
      if (len < 1) continue;
      const nx = -(d.y2 - d.y1) / len;
      const ny = (d.x2 - d.x1) / len;
      const a = { x: d.x1 + nx * d.offset, y: d.y1 + ny * d.offset };
      const b = { x: d.x2 + nx * d.offset, y: d.y2 + ny * d.offset };
      if (projectPointOnSegment(world, a, b).distance <= tol) {
        return { kind: 'dimension', id: d.id };
      }
    }

    // 6. LED strips
    for (const strip of plan.ledStrips || []) {
      for (let i = 0; i < strip.points.length - 1; i++) {
        if (projectPointOnSegment(world, strip.points[i], strip.points[i + 1]).distance <= tol) {
          return { kind: 'led', id: strip.id };
        }
      }
    }

    // 7. Electrical nodes
    for (const node of plan.electricalNodes || []) {
      if (dist(world, { x: node.x, y: node.y }) <= tol * 1.4) {
        return { kind: 'electrical', id: node.id };
      }
    }

    return null;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    // Pan with middle mouse, right mouse, or Alt+left
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      dragRef.current = {
        mode: 'pan',
        startScreen: { x: e.clientX, y: e.clientY },
        startWorld: { x: 0, y: 0 },
        startPan: { ...pan },
      };
      return;
    }

    if (e.button !== 0) return;

    const rawWorld = screenToWorld(e.clientX, e.clientY);
    const snapped = snapPoint(rawWorld, plan.walls, {
      snapGrid,
      gridSizeMm,
      snapEndpoints,
      endpointRadiusMm: Math.max(180, 14 / zoom),
      orthoAnchor: draftWallStart || rectStart || dimStart || (draftLedPoints.length > 0 ? draftLedPoints[draftLedPoints.length - 1] : null),
      orthoEnabled,
      strictAngleLock: e.ctrlKey && tool === 'wall' && Boolean(draftWallStart),
    });
    const pt = snapped.point;

    if (tool === 'select') {
      const hit = hitTest(rawWorld);
      const isCtrl = e.ctrlKey || e.metaKey;
      if (!hit) {
        if (!isCtrl) onSelect([]);
        dragRef.current = {
          mode: 'marquee',
          startScreen: { x: e.clientX, y: e.clientY },
          startWorld: rawWorld,
          startPan: pan,
        };
        setMarqueeBox({ start: rawWorld, end: rawWorld });
        return;
      }

      if (isCtrl) {
        const exists = selection.some((s) => s.kind === hit.kind && s.id === hit.id);
        onSelect(
          exists
            ? selection.filter((s) => !(s.kind === hit.kind && s.id === hit.id))
            : [...selection, hit]
        );
        return;
      }

      if (!selection.some((s) => s.kind === hit.kind && s.id === hit.id)) {
        onSelect([hit]);
      }

      if (hit.kind === 'wall') {
        const w = plan.walls.find((x) => x.id === hit.id);
        if (!w) return;
        const epTol = Math.max(220, 16 / zoom);
        const collectLinked = (corner: Point) => {
          const linked: Array<{ wallId: string; end: '1' | '2' }> = [];
          for (const ow of plan.walls) {
            if (dist(corner, { x: ow.x1, y: ow.y1 }) <= 60) linked.push({ wallId: ow.id, end: '1' });
            if (dist(corner, { x: ow.x2, y: ow.y2 }) <= 60) linked.push({ wallId: ow.id, end: '2' });
          }
          return linked;
        };
        if (dist(rawWorld, { x: w.x1, y: w.y1 }) <= epTol) {
          dragRef.current = {
            mode: 'move_wall_ep1',
            startScreen: { x: e.clientX, y: e.clientY },
            startWorld: rawWorld,
            startPan: pan,
            targetId: w.id,
            origWall: { ...w },
            linkedEndpoints: collectLinked({ x: w.x1, y: w.y1 }),
          };
        } else if (dist(rawWorld, { x: w.x2, y: w.y2 }) <= epTol) {
          dragRef.current = {
            mode: 'move_wall_ep2',
            startScreen: { x: e.clientX, y: e.clientY },
            startWorld: rawWorld,
            startPan: pan,
            targetId: w.id,
            origWall: { ...w },
            linkedEndpoints: collectLinked({ x: w.x2, y: w.y2 }),
          };
        } else {
          dragRef.current = { mode: 'move_wall', startScreen: { x: e.clientX, y: e.clientY }, startWorld: rawWorld, startPan: pan, targetId: w.id, origWall: { ...w } };
        }
      } else if (hit.kind === 'furniture') {
        const f = plan.furniture.find((x) => x.id === hit.id);
        if (f) {
          dragRef.current = { mode: 'move_furniture', startScreen: { x: e.clientX, y: e.clientY }, startWorld: rawWorld, startPan: pan, targetId: f.id, origPos: { x: f.x, y: f.y } };
        }
      } else if (hit.kind === 'label') {
        const l = plan.labels.find((x) => x.id === hit.id);
        if (l) {
          dragRef.current = { mode: 'move_label', startScreen: { x: e.clientX, y: e.clientY }, startWorld: rawWorld, startPan: pan, targetId: l.id, origPos: { x: l.x, y: l.y } };
        }
      } else if (hit.kind === 'opening') {
        dragRef.current = { mode: 'move_opening', startScreen: { x: e.clientX, y: e.clientY }, startWorld: rawWorld, startPan: pan, targetId: hit.id };
      } else if (hit.kind === 'led') {
        const strip = (plan.ledStrips || []).find((s) => s.id === hit.id);
        if (!strip) return;
        const ptTol = Math.max(200, 15 / zoom);
        // 1. Check existing vertex
        const vIdx = strip.points.findIndex((p) => dist(rawWorld, p) <= ptTol);
        if (vIdx !== -1) {
          dragRef.current = {
            mode: 'move_led_pt',
            startScreen: { x: e.clientX, y: e.clientY },
            startWorld: rawWorld,
            startPan: pan,
            targetId: strip.id,
            ledPointIndex: vIdx,
          };
          return;
        }
        // 2. Check segment midpoint -> insert new bend vertex
        let midInsertIdx = -1;
        for (let i = 0; i < strip.points.length - 1; i++) {
          const mid = {
            x: (strip.points[i].x + strip.points[i + 1].x) / 2,
            y: (strip.points[i].y + strip.points[i + 1].y) / 2,
          };
          if (dist(rawWorld, mid) <= ptTol) {
            midInsertIdx = i + 1;
            break;
          }
        }
        if (midInsertIdx !== -1) {
          onChangePlan((prev) => ({
            ...prev,
            ledStrips: (prev.ledStrips || []).map((s) => {
              if (s.id !== strip.id) return s;
              const nextPts = [...s.points];
              nextPts.splice(midInsertIdx, 0, pt);
              let nextElevs = s.pointElevationsMm ? [...s.pointElevationsMm] : undefined;
              if (nextElevs) {
                const zA = nextElevs[midInsertIdx - 1] ?? s.elevationMm ?? 2620;
                const zB = nextElevs[midInsertIdx] ?? s.elevationMm ?? 2620;
                nextElevs.splice(midInsertIdx, 0, Math.round((zA + zB) / 2));
              }
              return { ...s, points: nextPts, pointElevationsMm: nextElevs };
            }),
          }));
          dragRef.current = {
            mode: 'move_led_pt',
            startScreen: { x: e.clientX, y: e.clientY },
            startWorld: rawWorld,
            startPan: pan,
            targetId: strip.id,
            ledPointIndex: midInsertIdx,
          };
          return;
        }
        // 3. Otherwise drag entire LED strip
        dragRef.current = {
          mode: 'move_led',
          startScreen: { x: e.clientX, y: e.clientY },
          startWorld: rawWorld,
          startPan: pan,
          targetId: strip.id,
          origLedPoints: strip.points.map((p) => ({ ...p })),
        };
      } else if (hit.kind === 'electrical') {
        const node = (plan.electricalNodes || []).find((n) => n.id === hit.id);
        if (node) {
          dragRef.current = {
            mode: 'move_electrical',
            startScreen: { x: e.clientX, y: e.clientY },
            startWorld: rawWorld,
            startPan: pan,
            targetId: node.id,
            origPos: { x: node.x, y: node.y },
          };
        }
      }
      return;
    }

    if (tool === 'wall') {
      if (!draftWallStart) {
        setDraftWallStart(pt);
        setTypedLength('');
      } else {
        if (dist(draftWallStart, pt) >= 50) {
          onChangePlan((prev) => ({
            ...prev,
            walls: [
              ...prev.walls,
              { id: uid('w'), x1: draftWallStart.x, y1: draftWallStart.y, x2: pt.x, y2: pt.y, thickness: 150, height: 2700 },
            ],
          }));
          setDraftWallStart(pt);
          setTypedLength('');
        }
      }
      return;
    }

    if (tool === 'rect') {
      if (!rectStart) {
        setRectStart(pt);
      } else {
        const x1 = Math.min(rectStart.x, pt.x);
        const y1 = Math.min(rectStart.y, pt.y);
        const x2 = Math.max(rectStart.x, pt.x);
        const y2 = Math.max(rectStart.y, pt.y);
        if (x2 - x1 >= 200 && y2 - y1 >= 200) {
          onChangePlan((prev) => ({
            ...prev,
            walls: [
              ...prev.walls,
              { id: uid('w'), x1, y1, x2, y2: y1, thickness: 150, height: 2700 },
              { id: uid('w'), x1: x2, y1, x2, y2, thickness: 150, height: 2700 },
              { id: uid('w'), x1: x2, y1: y2, x2: x1, y2, thickness: 150, height: 2700 },
              { id: uid('w'), x1, y1: y2, x2: x1, y2: y1, thickness: 150, height: 2700 },
            ],
          }));
        }
        setRectStart(null);
      }
      return;
    }

    if (tool === 'door' || tool === 'window') {
      let bestWallId: string | null = null;
      let bestT = 0.5;
      let bestDist = Math.max(300, 20 / zoom);
      for (const w of plan.walls) {
        const proj = projectPointOnSegment(rawWorld, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
        if (proj.distance < bestDist) {
          bestDist = proj.distance;
          bestWallId = w.id;
          bestT = Math.max(0.1, Math.min(0.9, proj.t));
        }
      }
      if (bestWallId) {
        const newId = uid('op');
        onChangePlan((prev) => ({
          ...prev,
          openings: [
            ...prev.openings,
            {
              id: newId,
              wallId: bestWallId!,
              type: tool,
              offset: bestT,
              width: tool === 'door' ? 850 : 1400,
              height: tool === 'door' ? 2100 : 1400,
              sillHeight: tool === 'door' ? 0 : 850,
              swingDir: 1,
            },
          ],
        }));
        onSelect([{ kind: 'opening', id: newId }]);
      }
      return;
    }

    if (tool === 'dimension') {
      if (!dimStart) {
        setDimStart(pt);
      } else {
        if (dist(dimStart, pt) >= 50) {
          const newId = uid('dim');
          onChangePlan((prev) => ({
            ...prev,
            dimensions: [...prev.dimensions, { id: newId, x1: dimStart.x, y1: dimStart.y, x2: pt.x, y2: pt.y, offset: -450 }],
          }));
          onSelect([{ kind: 'dimension', id: newId }]);
        }
        setDimStart(null);
      }
      return;
    }

    if (tool === 'text') {
      const txt = window.prompt('Название помещения / подпись:', 'Комната');
      if (txt && txt.trim()) {
        const newId = uid('lbl');
        onChangePlan((prev) => ({
          ...prev,
          labels: [...prev.labels, { id: newId, x: pt.x, y: pt.y, text: txt.trim() }],
        }));
        onSelect([{ kind: 'label', id: newId }]);
      }
      return;
    }

    if (tool === 'furniture') {
      const newId = uid('furn');
      onChangePlan((prev) => ({
        ...prev,
        furniture: [
          ...prev.furniture,
          {
            id: newId,
            symbol: selectedFurnitureTemplate.symbol,
            label: selectedFurnitureTemplate.label,
            x: pt.x,
            y: pt.y,
            width: selectedFurnitureTemplate.width,
            depth: selectedFurnitureTemplate.depth,
            height: selectedFurnitureTemplate.height,
            elevationMm: selectedFurnitureTemplate.elevationMm,
            rotation: 0,
            color: selectedFurnitureTemplate.color,
            parts: selectedFurnitureTemplate.parts,
            holes: selectedFurnitureTemplate.holes,
            price: selectedFurnitureTemplate.price,
            currency: selectedFurnitureTemplate.currency,
          },
        ],
      }));
      onSelect([{ kind: 'furniture', id: newId }]);
      return;
    }

    if (tool === 'led') {
      setDraftLedPoints((prev) => [...prev, pt]);
      return;
    }

    if (
      tool === 'panel' ||
      tool === 'junction' ||
      tool === 'outlet' ||
      tool === 'switch' ||
      tool === 'low_voltage'
    ) {
      const kind: ElectricalNodeKind = tool;
      const labelMap: Record<ElectricalNodeKind, string> = {
        panel: 'ЩР',
        junction: 'РК',
        outlet: 'Розетка',
        switch: 'Выкл.',
        low_voltage: 'RJ-45',
      };
      const elevMap: Record<ElectricalNodeKind, number> = {
        panel: 1500,
        junction: 2500,
        outlet: 300,
        switch: 900,
        low_voltage: 300,
      };
      const newId = uid('el');
      onChangePlan((prev) => {
        const count = (prev.electricalNodes || []).filter((n) => n.kind === kind).length + 1;
        const nextNodes = [
          ...(prev.electricalNodes || []),
          {
            id: newId,
            kind,
            label: `${labelMap[kind]} ${count}`,
            x: pt.x,
            y: pt.y,
            elevationMm: elevMap[kind],
            cableType: 'auto',
          },
        ];
        return {
          ...prev,
          electricalNodes: nextNodes,
          electricalRoutes: autoRouteElectrical(nextNodes, prev.furniture),
        };
      });
      onSelect([{ kind: 'electrical', id: newId }]);
      return;
    }

    if (tool === 'calibrate') {
      const next = [...calibratePts, rawWorld];
      if (next.length >= 2) {
        const d = dist(next[0], next[1]);
        setCalibratePts([]);
        if (d > 10) onFinishCalibrate(d);
      } else {
        setCalibratePts(next);
      }
      return;
    }

    if (tool === 'eraser') {
      const hit = hitTest(rawWorld);
      if (!hit) return;
      onChangePlan((prev) => {
        if (hit.kind === 'wall') {
          return {
            ...prev,
            walls: prev.walls.filter((w) => w.id !== hit.id),
            openings: prev.openings.filter((o) => o.wallId !== hit.id),
          };
        }
        if (hit.kind === 'opening') return { ...prev, openings: prev.openings.filter((o) => o.id !== hit.id) };
        if (hit.kind === 'furniture') return { ...prev, furniture: prev.furniture.filter((f) => f.id !== hit.id) };
        if (hit.kind === 'dimension') return { ...prev, dimensions: prev.dimensions.filter((d) => d.id !== hit.id) };
        if (hit.kind === 'label') return { ...prev, labels: prev.labels.filter((l) => l.id !== hit.id) };
        if (hit.kind === 'led') return { ...prev, ledStrips: (prev.ledStrips || []).filter((s) => s.id !== hit.id) };
        if (hit.kind === 'electrical') {
          const nextNodes = (prev.electricalNodes || []).filter((n) => n.id !== hit.id);
          return {
            ...prev,
            electricalNodes: nextNodes,
            electricalRoutes: autoRouteElectrical(nextNodes, prev.furniture),
          };
        }
        return prev;
      });
      onSelect([]);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const rawWorld = screenToWorld(e.clientX, e.clientY);
    onCursorMove(rawWorld);

    const drag = dragRef.current;
    if (drag.mode === 'pan') {
      onPanChange({
        x: drag.startPan.x + (e.clientX - drag.startScreen.x),
        y: drag.startPan.y + (e.clientY - drag.startScreen.y),
      });
      return;
    }

    const snapped = snapPoint(rawWorld, plan.walls, {
      snapGrid,
      gridSizeMm,
      snapEndpoints,
      endpointRadiusMm: Math.max(180, 14 / zoom),
      orthoAnchor: draftWallStart || rectStart || dimStart || (draftLedPoints.length > 0 ? draftLedPoints[draftLedPoints.length - 1] : null),
      orthoEnabled,
      strictAngleLock: e.ctrlKey && tool === 'wall' && Boolean(draftWallStart),
    });
    setCursorWorld(snapped.point);
    setSnapInfo({ point: snapped.point, kind: snapped.snappedTo, guides: snapped.guides });

    if (drag.mode === 'marquee') {
      setMarqueeBox({ start: drag.startWorld, end: rawWorld });
      return;
    }

    if (!drag.mode) {
      if (tool === 'select') {
        setHovered(hitTest(rawWorld));
      } else if (hovered) {
        setHovered(null);
      }
      return;
    }

    if (!drag.targetId) return;

    if (drag.mode === 'move_furniture' && drag.origPos) {
      const dx = snapped.point.x - drag.startWorld.x;
      const dy = snapped.point.y - drag.startWorld.y;
      onChangePlan(
        (prev) => ({
          ...prev,
          furniture: prev.furniture.map((f) =>
            f.id === drag.targetId ? { ...f, x: Math.round(drag.origPos!.x + dx), y: Math.round(drag.origPos!.y + dy) } : f
          ),
        }),
        false
      );
    } else if (drag.mode === 'move_label' && drag.origPos) {
      const dx = rawWorld.x - drag.startWorld.x;
      const dy = rawWorld.y - drag.startWorld.y;
      onChangePlan(
        (prev) => ({
          ...prev,
          labels: prev.labels.map((l) =>
            l.id === drag.targetId ? { ...l, x: Math.round(drag.origPos!.x + dx), y: Math.round(drag.origPos!.y + dy) } : l
          ),
        }),
        false
      );
    } else if (drag.mode === 'move_wall_ep1' || drag.mode === 'move_wall_ep2') {
      const linked = drag.linkedEndpoints && drag.linkedEndpoints.length > 0
        ? drag.linkedEndpoints
        : [{ wallId: drag.targetId, end: drag.mode === 'move_wall_ep1' ? ('1' as const) : ('2' as const) }];
      const linkedWallIds = new Set(linked.map((l) => l.wallId));
      const nonLinkedWalls = plan.walls.filter((w) => !linkedWallIds.has(w.id));
      const cornerSnap = snapPoint(rawWorld, nonLinkedWalls, {
        snapGrid,
        gridSizeMm,
        snapEndpoints,
        endpointRadiusMm: Math.max(180, 14 / zoom),
      });
      const pt = cornerSnap.point;
      setCursorWorld(pt);
      setSnapInfo({ point: pt, kind: cornerSnap.snappedTo, guides: cornerSnap.guides });

      onChangePlan(
        (prev) => {
          const nextWalls = prev.walls.map((w) => {
            const match1 = linked.some((l) => l.wallId === w.id && l.end === '1');
            const match2 = linked.some((l) => l.wallId === w.id && l.end === '2');
            if (!match1 && !match2) return w;
            return {
              ...w,
              x1: match1 ? pt.x : w.x1,
              y1: match1 ? pt.y : w.y1,
              x2: match2 ? pt.x : w.x2,
              y2: match2 ? pt.y : w.y2,
            };
          });
          return {
            ...prev,
            walls: nextWalls,
            openings: recomputeOpeningsForUpdatedWalls(prev.walls, nextWalls, prev.openings),
          };
        },
        false
      );
    } else if (drag.mode === 'move_led_pt' && drag.ledPointIndex !== undefined) {
      const idx = drag.ledPointIndex;
      onChangePlan(
        (prev) => ({
          ...prev,
          ledStrips: (prev.ledStrips || []).map((s) => {
            if (s.id !== drag.targetId) return s;
            const nextPts = s.points.map((p, i) => (i === idx ? snapped.point : p));
            return { ...s, points: nextPts };
          }),
        }),
        false
      );
    } else if (drag.mode === 'move_led' && drag.origLedPoints) {
      const dx = Math.round((snapped.point.x - drag.startWorld.x) / 10) * 10;
      const dy = Math.round((snapped.point.y - drag.startWorld.y) / 10) * 10;
      onChangePlan(
        (prev) => ({
          ...prev,
          ledStrips: (prev.ledStrips || []).map((s) =>
            s.id === drag.targetId
              ? {
                  ...s,
                  points: drag.origLedPoints!.map((p) => ({
                    x: Math.round(p.x + dx),
                    y: Math.round(p.y + dy),
                  })),
                }
              : s
          ),
        }),
        false
      );
    } else if (drag.mode === 'move_wall' && drag.origWall) {
      const rawDx = rawWorld.x - drag.startWorld.x;
      const rawDy = rawWorld.y - drag.startWorld.y;
      const otherWalls = plan.walls.filter((w) => w.id !== drag.targetId);
      const ep1Candidate = { x: drag.origWall.x1 + rawDx, y: drag.origWall.y1 + rawDy };
      const ep2Candidate = { x: drag.origWall.x2 + rawDx, y: drag.origWall.y2 + rawDy };
      const snap1 = snapPoint(ep1Candidate, otherWalls, {
        snapGrid,
        gridSizeMm,
        snapEndpoints,
        endpointRadiusMm: Math.max(180, 14 / zoom),
      });
      const snap2 = snapPoint(ep2Candidate, otherWalls, {
        snapGrid,
        gridSizeMm,
        snapEndpoints,
        endpointRadiusMm: Math.max(180, 14 / zoom),
      });
      let dx = rawDx;
      let dy = rawDy;
      if (snap1.snappedTo === 'endpoint' || snap1.snappedTo === 'wall') {
        dx = snap1.point.x - drag.origWall.x1;
        dy = snap1.point.y - drag.origWall.y1;
      } else if (snap2.snappedTo === 'endpoint' || snap2.snappedTo === 'wall') {
        dx = snap2.point.x - drag.origWall.x2;
        dy = snap2.point.y - drag.origWall.y2;
      } else if (snapGrid) {
        dx = Math.round(rawDx / gridSizeMm) * gridSizeMm;
        dy = Math.round(rawDy / gridSizeMm) * gridSizeMm;
      }
      onChangePlan(
        (prev) => ({
          ...prev,
          walls: prev.walls.map((w) =>
            w.id === drag.targetId
              ? { ...w, x1: drag.origWall!.x1 + dx, y1: drag.origWall!.y1 + dy, x2: drag.origWall!.x2 + dx, y2: drag.origWall!.y2 + dy }
              : w
          ),
        }),
        false
      );
    } else if (drag.mode === 'move_opening') {
      onChangePlan(
        (prev) => {
          let bestWallId: string | null = null;
          let bestT = 0.5;
          let bestDist = Math.max(550, 35 / zoom);
          for (const w of prev.walls) {
            const proj = projectPointOnSegment(rawWorld, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
            if (proj.distance < bestDist) {
              bestDist = proj.distance;
              bestWallId = w.id;
              bestT = Math.max(0.08, Math.min(0.92, proj.t));
            }
          }
          if (!bestWallId) return prev;
          return {
            ...prev,
            openings: prev.openings.map((o) =>
              o.id === drag.targetId ? { ...o, wallId: bestWallId!, offset: bestT } : o
            ),
          };
        },
        false
      );
    } else if (drag.mode === 'move_electrical' && drag.origPos) {
      const dx = snapped.point.x - drag.startWorld.x;
      const dy = snapped.point.y - drag.startWorld.y;
      onChangePlan(
        (prev) => {
          const nextNodes = (prev.electricalNodes || []).map((n) =>
            n.id === drag.targetId
              ? { ...n, x: Math.round(drag.origPos!.x + dx), y: Math.round(drag.origPos!.y + dy) }
              : n
          );
          return {
            ...prev,
            electricalNodes: nextNodes,
            electricalRoutes: autoRouteElectrical(nextNodes, prev.furniture),
          };
        },
        false
      );
    }
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (dragRef.current.mode === 'marquee' && marqueeBox) {
      const minX = Math.min(marqueeBox.start.x, marqueeBox.end.x);
      const maxX = Math.max(marqueeBox.start.x, marqueeBox.end.x);
      const minY = Math.min(marqueeBox.start.y, marqueeBox.end.y);
      const maxY = Math.max(marqueeBox.start.y, marqueeBox.end.y);
      if (maxX - minX > 50 || maxY - minY > 50) {
        const inside = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;
        const collected: SelectionItem[] = [];
        for (const f of plan.furniture) {
          if (inside(f.x, f.y)) collected.push({ kind: 'furniture', id: f.id });
        }
        for (const w of plan.walls) {
          if (inside(w.x1, w.y1) || inside(w.x2, w.y2) || inside((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2)) {
            collected.push({ kind: 'wall', id: w.id });
          }
        }
        for (const op of plan.openings) {
          const w = plan.walls.find((x) => x.id === op.wallId);
          if (!w) continue;
          const g = getOpeningWorldGeometry(op, w);
          if (inside(g.cx, g.cy)) collected.push({ kind: 'opening', id: op.id });
        }
        for (const l of plan.labels) {
          if (inside(l.x, l.y)) collected.push({ kind: 'label', id: l.id });
        }
        for (const d of plan.dimensions) {
          if (inside((d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2)) {
            collected.push({ kind: 'dimension', id: d.id });
          }
        }
        for (const strip of plan.ledStrips || []) {
          if (strip.points.some((p) => inside(p.x, p.y))) {
            collected.push({ kind: 'led', id: strip.id });
          }
        }
        for (const node of plan.electricalNodes || []) {
          if (inside(node.x, node.y)) {
            collected.push({ kind: 'electrical', id: node.id });
          }
        }
        if (e.ctrlKey || e.metaKey) {
          const merged = [...selection];
          for (const item of collected) {
            if (!merged.some((s) => s.kind === item.kind && s.id === item.id)) {
              merged.push(item);
            }
          }
          onSelect(merged);
        } else {
          onSelect(collected);
        }
      }
      setMarqueeBox(null);
    }
    dragRef.current.mode = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.max(0.015, Math.min(0.45, zoom * factor));
    const ratio = nextZoom / zoom;
    onPanChange({
      x: mx - (mx - pan.x) * ratio,
      y: my - (my - pan.y) * ratio,
    });
    onZoomChange(nextZoom);
  };

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: '100%', position: 'relative', cursor: tool === 'select' ? 'default' : 'crosshair' }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (tool === 'led' && draftLedPoints.length >= 2) {
          commitLedStrip(draftLedPoints);
          return;
        }
        setDraftWallStart(null);
        setRectStart(null);
        setDimStart(null);
        setDraftLedPoints([]);
      }}
      onDoubleClick={() => {
        if (tool === 'led' && draftLedPoints.length >= 2) {
          commitLedStrip(draftLedPoints);
        }
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '100%', display: 'block' }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onWheel={handleWheel}
      />

      {tool === 'wall' && draftWallStart && (
        <div className="hud-overlay">
          <span>Длина стены:</span>
          <span className="hud-kbd">{typedLength || 'введите число + Enter'}</span>
          <span className="hud-kbd">Ctrl — 45° / 90°</span>
          <span style={{ color: 'var(--text-secondary)' }}>Esc — завершить цепочку</span>
        </div>
      )}

      {tool === 'led' && draftLedPoints.length > 0 && (
        <div className="hud-overlay">
          <span>LED-лента ({draftLedPoints.length} т.):</span>
          <span className="hud-kbd">Enter / ПКМ / Двойной клик — завершить</span>
          <span style={{ color: 'var(--text-secondary)' }}>Esc — отмена</span>
        </div>
      )}

      {tool === 'calibrate' && (
        <div className="hud-overlay">
          <span>Калибровка подложки:</span>
          <span className="hud-kbd">
            {calibratePts.length === 0 ? 'Кликните 1-ю точку известного отрезка' : 'Кликните 2-ю точку'}
          </span>
        </div>
      )}
    </div>
  );
};
