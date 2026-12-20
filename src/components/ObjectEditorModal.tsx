import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { Copy, Download, Eye, Layers, Maximize2, Minimize2, Plus, RotateCcw, Save, Sparkles, Trash2, Upload, Wrench, X } from 'lucide-react';
import {
  exportObjectToBazisScript,
  exportObjectToCutlistCsv,
  exportObjectToDxf,
  exportObjectToPdf,
} from '../io/objectCadExport';
import { DrillHole, ObjectPart } from '../types/cad';
import { FURNITURE_CATALOG, FURNITURE_CATEGORIES, FurnitureCatalogEntry } from '../data/furnitureCatalog';
import {
  CABINET_AI_PROMPT,
  parseCustomObjectJson,
  ParsedCustomObject,
} from '../utils/customObjectParser';
import { uid } from '../utils/geometry';

interface AssemblyModule {
  id: string;
  label: string;
  width: number;
  depth: number;
  height: number;
  x: number;
  y: number;
  z: number;
  rotation: number;
  parts: ObjectPart[];
  holes: DrillHole[];
  price?: number;
  powerWatts?: number;
}

interface ObjectEditorModalProps {
  initialObject?: ParsedCustomObject | null;
  catalogItems?: FurnitureCatalogEntry[];
  onClose: () => void;
  onSave: (obj: ParsedCustomObject) => void;
}

function createKitchenBasePreset(): { parts: ObjectPart[]; holes: DrillHole[] } {
  // 600 x 560 x 850mm base kitchen cabinet (16mm chipboard + 100mm legs + 18mm facade)
  const parts: ObjectPart[] = [
    // Bottom panel (600 x 560 x 16 at Z=100)
    { shape: 'rect', offsetX: 0, offsetY: 0, offsetZ: 100, width: 600, depth: 560, height: 16, color: '#e2e8f0' },
    // Left side (16 x 560 x 720 at X=-292, Z=116)
    { shape: 'rect', offsetX: -292, offsetY: 0, offsetZ: 116, width: 16, depth: 560, height: 720, color: '#e2e8f0' },
    // Right side (16 x 560 x 720 at X=292, Z=116)
    { shape: 'rect', offsetX: 292, offsetY: 0, offsetZ: 116, width: 16, depth: 560, height: 720, color: '#e2e8f0' },
    // Top stretcher front & back
    { shape: 'rect', offsetX: 0, offsetY: 220, offsetZ: 820, width: 568, depth: 100, height: 16, color: '#cbd5e1' },
    { shape: 'rect', offsetX: 0, offsetY: -220, offsetZ: 820, width: 568, depth: 100, height: 16, color: '#cbd5e1' },
    // Middle shelf
    { shape: 'rect', offsetX: 0, offsetY: -10, offsetZ: 460, width: 568, depth: 500, height: 16, color: '#cbd5e1' },
    // Back HDF panel
    { shape: 'rect', offsetX: 0, offsetY: -276, offsetZ: 116, width: 590, depth: 4, height: 720, color: '#94a3b8' },
    // Front door facade
    { shape: 'rect', offsetX: 0, offsetY: 290, offsetZ: 104, width: 596, depth: 18, height: 730, color: '#38bdf8' },
    // 4 legs
    { shape: 'round', offsetX: -250, offsetY: -230, offsetZ: 0, width: 45, depth: 45, height: 100, color: '#334155' },
    { shape: 'round', offsetX: 250, offsetY: -230, offsetZ: 0, width: 45, depth: 45, height: 100, color: '#334155' },
    { shape: 'round', offsetX: -250, offsetY: 230, offsetZ: 0, width: 45, depth: 45, height: 100, color: '#334155' },
    { shape: 'round', offsetX: 250, offsetY: 230, offsetZ: 0, width: 45, depth: 45, height: 100, color: '#334155' },
  ];

  const holes: DrillHole[] = [
    // Confirmat screws into bottom panel
    { id: uid('h'), x: -292, y: -180, z: 108, diameterMm: 7, depthMm: 50, axis: 'x', label: 'Конфирмат 7×50' },
    { id: uid('h'), x: -292, y: 180, z: 108, diameterMm: 7, depthMm: 50, axis: 'x', label: 'Конфирмат 7×50' },
    { id: uid('h'), x: 292, y: -180, z: 108, diameterMm: 7, depthMm: 50, axis: 'x', label: 'Конфирмат 7×50' },
    { id: uid('h'), x: 292, y: 180, z: 108, diameterMm: 7, depthMm: 50, axis: 'x', label: 'Конфирмат 7×50' },
    // Hinge cups on facade
    { id: uid('h'), x: -275, y: 290, z: 210, diameterMm: 35, depthMm: 12, axis: 'y', label: 'Петля Ø35' },
    { id: uid('h'), x: -275, y: 290, z: 720, diameterMm: 35, depthMm: 12, axis: 'y', label: 'Петля Ø35' },
  ];

  return { parts, holes };
}

const DRAFT_STORAGE_KEY = 'plandraft_object_editor_draft_v1';

interface ObjectEditorDraft {
  editorMode: 'single' | 'assembly';
  name: string;
  category: string;
  price: string;
  parts: ObjectPart[];
  holes: DrillHole[];
  assemblyModules: AssemblyModule[];
}

function loadEditorDraft(): ObjectEditorDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ObjectEditorDraft;
  } catch {
    return null;
  }
}

export const ObjectEditorModal: React.FC<ObjectEditorModalProps> = ({
  initialObject,
  catalogItems = FURNITURE_CATALOG,
  onClose,
  onSave,
}) => {
  const defaultPreset = useMemo(() => createKitchenBasePreset(), []);
  const savedDraft = useMemo(() => (initialObject ? null : loadEditorDraft()), [initialObject]);

  const [editorMode, setEditorMode] = useState<'single' | 'assembly'>(savedDraft?.editorMode ?? 'single');
  const [name, setName] = useState(initialObject?.label || savedDraft?.name || 'Кухонный модуль 600');
  const [category, setCategory] = useState(initialObject?.category || savedDraft?.category || 'Кухня');
  const [price, setPrice] = useState<string>(
    initialObject?.price !== undefined ? String(initialObject.price) : savedDraft?.price ?? ''
  );
  const [parts, setParts] = useState<ObjectPart[]>(
    initialObject?.parts && initialObject.parts.length > 0
      ? initialObject.parts
      : initialObject
      ? [
          {
            shape: initialObject.symbol === 'custom_round' ? 'round' : 'rect',
            offsetX: 0,
            offsetY: 0,
            offsetZ: 0,
            width: initialObject.width,
            depth: initialObject.depth,
            height: initialObject.height,
            color: initialObject.color || '#cbd5e1',
          },
        ]
      : savedDraft?.parts && savedDraft.parts.length > 0
      ? savedDraft.parts
      : defaultPreset.parts
  );
  const [holes, setHoles] = useState<DrillHole[]>(
    initialObject?.holes && initialObject.holes.length > 0
      ? initialObject.holes
      : initialObject
      ? []
      : savedDraft?.holes ?? defaultPreset.holes
  );

  const [tab, setTab] = useState<'parts' | 'holes' | 'ai'>('parts');
  const [selectedPartIdx, setSelectedPartIdx] = useState<number>(0);
  const [selectedHoleIdx, setSelectedHoleIdx] = useState<number>(0);
  const [xray, setXray] = useState<boolean>(true);
  const [showCeiling, setShowCeiling] = useState<boolean>(true);
  const [ceilingHeightMm, setCeilingHeightMm] = useState<number>(2700);
  const [aiJson, setAiJson] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [modalSize, setModalSize] = useState<{ w: number; h: number }>(() => ({
    w: Math.min(1280, Math.round(window.innerWidth * 0.92)),
    h: Math.round(window.innerHeight * 0.88),
  }));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [panelWidth, setPanelWidth] = useState(380);
  const importInputRef = useRef<HTMLInputElement>(null);

  // Assembly mode state
  const [assemblyModules, setAssemblyModules] = useState<AssemblyModule[]>(() =>
    savedDraft?.assemblyModules && savedDraft.assemblyModules.length > 0
      ? savedDraft.assemblyModules
      : [
          {
            id: uid('asm'),
            label: initialObject?.label || 'Шкаф 600',
            width: initialObject?.width || 600,
            depth: initialObject?.depth || 560,
            height: initialObject?.height || 850,
            x: 0,
            y: 0,
            z: 0,
            rotation: 0,
            parts:
              initialObject?.parts && initialObject.parts.length > 0
                ? initialObject.parts
                : defaultPreset.parts,
            holes: initialObject?.holes || defaultPreset.holes,
            price: initialObject?.price,
            powerWatts: initialObject?.powerWatts,
          },
        ]
  );

  // Persist work-in-progress draft so closing/minimizing never loses unsaved edits
  useEffect(() => {
    try {
      const draft: ObjectEditorDraft = {
        editorMode,
        name,
        category,
        price,
        parts,
        holes,
        assemblyModules,
      };
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage quota errors
    }
  }, [editorMode, name, category, price, parts, holes, assemblyModules]);
  const [selectedAsmIdx, setSelectedAsmIdx] = useState<number>(0);
  const [snapTargetIdx, setSnapTargetIdx] = useState<number>(0);
  const [catalogPickIdx, setCatalogPickIdx] = useState<number>(0);

  const viewportRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const ceilingGroupRef = useRef<THREE.Group | null>(null);
  const transformRef = useRef<TransformControls | null>(null);
  const isGizmoDraggingRef = useRef(false);
  const selectedEdgeRef = useRef<THREE.LineSegments | null>(null);
  const dragCommitRef = useRef<((obj: THREE.Object3D) => void) | null>(null);
  const pickTargetsRef = useRef<Array<{ obj: THREE.Object3D; kind: 'part' | 'hole' | 'asm'; index: number }>>([]);
  const onPickRef = useRef<(kind: 'part' | 'hole' | 'asm', index: number) => void>(() => {});

  onPickRef.current = (kind, index) => {
    if (kind === 'asm') {
      setSelectedAsmIdx(index);
    } else if (kind === 'part') {
      setTab('parts');
      setSelectedPartIdx(index);
    } else if (kind === 'hole') {
      setTab('holes');
      setSelectedHoleIdx(index);
    }
  };

  // Initialize isolated 3D Three.js studio
  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090d16);

    const rect = container.getBoundingClientRect();
    const camera = new THREE.PerspectiveCamera(45, Math.max(1, rect.width) / Math.max(1, rect.height), 0.05, 50);
    camera.position.set(1.25, 1.15, 1.45);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(Math.max(1, rect.width), Math.max(1, rect.height));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0.45, 0);

    const tc = new TransformControls(camera, renderer.domElement);
    tc.setMode('translate');
    tc.setSize(0.85);
    const tcHelper = (tc as unknown as { getHelper?: () => THREE.Object3D }).getHelper
      ? (tc as unknown as { getHelper: () => THREE.Object3D }).getHelper()
      : (tc as unknown as THREE.Object3D);
    scene.add(tcHelper);
    transformRef.current = tc;

    const onTcDragging = (event: { value?: unknown }) => {
      const dragging = Boolean(event.value);
      controls.enabled = !dragging;
      isGizmoDraggingRef.current = dragging;
      if (!dragging && tc.object && dragCommitRef.current) {
        dragCommitRef.current(tc.object);
      }
    };
    const onTcChange = () => {
      if (tc.object && selectedEdgeRef.current) {
        selectedEdgeRef.current.position.copy(tc.object.position);
      }
    };
    (tc as unknown as { addEventListener: (ev: string, cb: (e: { value?: unknown }) => void) => void }).addEventListener(
      'dragging-changed',
      onTcDragging
    );
    (tc as unknown as { addEventListener: (ev: string, cb: () => void) => void }).addEventListener(
      'objectChange',
      onTcChange
    );

    scene.add(new THREE.HemisphereLight(0xf1f5f9, 0x1e293b, 1.0));
    const dir = new THREE.DirectionalLight(0xffffff, 1.0);
    dir.position.set(3, 5, 4);
    scene.add(dir);

    const grid = new THREE.GridHelper(3, 30, 0x38bdf8, 0x1e293b);
    scene.add(grid);

    const ceilGrp = new THREE.Group();
    scene.add(ceilGrp);
    ceilingGroupRef.current = ceilGrp;

    const grp = new THREE.Group();
    scene.add(grp);
    groupRef.current = grp;

    // Click in 3D viewport to select part / module / hole
    const raycaster = new THREE.Raycaster();
    let downPos: { x: number; y: number } | null = null;
    const onPointerDown = (ev: PointerEvent) => {
      downPos = { x: ev.clientX, y: ev.clientY };
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (!downPos || isGizmoDraggingRef.current) return;
      if (Math.hypot(ev.clientX - downPos.x, ev.clientY - downPos.y) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1,
        -((ev.clientY - r.top) / Math.max(1, r.height)) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const objs = pickTargetsRef.current.map((t) => t.obj);
      const hits = raycaster.intersectObjects(objs, true);
      if (hits.length > 0) {
        let hitObj: THREE.Object3D | null = hits[0].object;
        while (hitObj) {
          const match = pickTargetsRef.current.find((t) => t.obj === hitObj);
          if (match) {
            onPickRef.current(match.kind, match.index);
            break;
          }
          hitObj = hitObj.parent;
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      const r = container.getBoundingClientRect();
      camera.aspect = Math.max(1, r.width) / Math.max(1, r.height);
      camera.updateProjectionMatrix();
      renderer.setSize(Math.max(1, r.width), Math.max(1, r.height));
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      tc.detach();
      tc.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Update ceiling plane & grid
  useEffect(() => {
    const ceilGrp = ceilingGroupRef.current;
    if (!ceilGrp) return;
    while (ceilGrp.children.length > 0) {
      ceilGrp.remove(ceilGrp.children[0]);
    }
    if (!showCeiling) return;
    const yM = Math.max(0.5, ceilingHeightMm / 1000);
    const ceilGrid = new THREE.GridHelper(3, 15, 0x64748b, 0x1e293b);
    ceilGrid.position.y = yM;
    ceilGrp.add(ceilGrid);

    const planeGeo = new THREE.PlaneGeometry(3, 3);
    const planeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const plane = new THREE.Mesh(planeGeo, planeMat);
    plane.rotation.x = Math.PI / 2;
    plane.position.y = yM;
    ceilGrp.add(plane);
  }, [showCeiling, ceilingHeightMm]);

  // Rebuild 3D parts & drill holes and attach XYZ TransformControls
  useEffect(() => {
    if (isGizmoDraggingRef.current) return;
    const grp = groupRef.current;
    const tc = transformRef.current;
    if (!grp) return;
    if (tc) tc.detach();
    selectedEdgeRef.current = null;
    dragCommitRef.current = null;
    pickTargetsRef.current = [];

    while (grp.children.length > 0) {
      grp.remove(grp.children[0]);
    }

    const renderPartMesh = (p: ObjectPart, isSel: boolean, parent: THREE.Group) => {
      const w = p.width / 1000;
      const d = p.depth / 1000;
      const h = p.height / 1000;
      const geo =
        p.shape === 'round'
          ? new THREE.CylinderGeometry(w / 2, w / 2, h, 24)
          : new THREE.BoxGeometry(w, h, d);
      const mat = new THREE.MeshStandardMaterial({
        color: isSel ? '#38bdf8' : p.color || '#cbd5e1',
        transparent: xray,
        opacity: xray ? (isSel ? 0.82 : 0.55) : 1,
        roughness: 0.7,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.offsetX / 1000, (p.offsetZ + p.height / 2) / 1000, p.offsetY / 1000);
      if (p.rotation) mesh.rotation.y = -(p.rotation * Math.PI) / 180;
      parent.add(mesh);

      const edges = new THREE.EdgesGeometry(geo);
      const line = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: isSel ? 0x7dd3fc : 0x475569 })
      );
      line.position.copy(mesh.position);
      line.rotation.copy(mesh.rotation);
      parent.add(line);
      return { mesh, line };
    };

    const renderHoleMesh = (h: DrillHole, isSel: boolean, parent: THREE.Group) => {
      const r = Math.max(0.003, h.diameterMm / 2000);
      const depth = Math.max(0.005, h.depthMm / 1000);
      const geo = new THREE.CylinderGeometry(r, r, depth, 16);
      const mat = new THREE.MeshBasicMaterial({ color: isSel ? 0xfacc15 : 0xf43f5e });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(h.x / 1000, h.z / 1000, h.y / 1000);
      if (h.axis === 'x') mesh.rotation.z = Math.PI / 2;
      else if (h.axis === 'y') mesh.rotation.x = Math.PI / 2;
      parent.add(mesh);
      return mesh;
    };

    if (editorMode === 'assembly') {
      assemblyModules.forEach((mod, mIdx) => {
        const mg = new THREE.Group();
        mg.position.set(mod.x / 1000, mod.z / 1000, mod.y / 1000);
        mg.rotation.y = -(mod.rotation * Math.PI) / 180;
        const isModSel = mIdx === selectedAsmIdx;
        mod.parts.forEach((p) => renderPartMesh(p, isModSel, mg));
        mod.holes.forEach((h) => renderHoleMesh(h, isModSel, mg));
        grp.add(mg);
        pickTargetsRef.current.push({ obj: mg, kind: 'asm', index: mIdx });
        if (isModSel && tc) {
          tc.attach(mg);
          dragCommitRef.current = (obj) => {
            const nx = Math.round(obj.position.x * 1000);
            const ny = Math.round(obj.position.z * 1000);
            const nz = Math.max(0, Math.round(obj.position.y * 1000));
            setAssemblyModules((prev) =>
              prev.map((m, i) => (i === mIdx ? { ...m, x: nx, y: ny, z: nz } : m))
            );
          };
        }
      });
    } else {
      parts.forEach((p, idx) => {
        const isSel = tab === 'parts' && idx === selectedPartIdx;
        const { mesh, line } = renderPartMesh(p, isSel, grp);
        pickTargetsRef.current.push({ obj: mesh, kind: 'part', index: idx });
        if (isSel && tc) {
          selectedEdgeRef.current = line;
          tc.attach(mesh);
          dragCommitRef.current = (obj) => {
            const nx = Math.round(obj.position.x * 1000);
            const ny = Math.round(obj.position.z * 1000);
            const nz = Math.max(0, Math.round(obj.position.y * 1000 - p.height / 2));
            setParts((prev) =>
              prev.map((pt, i) => (i === idx ? { ...pt, offsetX: nx, offsetY: ny, offsetZ: nz } : pt))
            );
          };
        }
      });
      holes.forEach((h, idx) => {
        const isSel = tab === 'holes' && idx === selectedHoleIdx;
        const mesh = renderHoleMesh(h, isSel, grp);
        pickTargetsRef.current.push({ obj: mesh, kind: 'hole', index: idx });
        if (isSel && tc) {
          tc.attach(mesh);
          dragCommitRef.current = (obj) => {
            const nx = Math.round(obj.position.x * 1000);
            const ny = Math.round(obj.position.z * 1000);
            const nz = Math.max(0, Math.round(obj.position.y * 1000));
            setHoles((prev) =>
              prev.map((hl, i) => (i === idx ? { ...hl, x: nx, y: ny, z: nz } : hl))
            );
          };
        }
      });
    }
  }, [editorMode, assemblyModules, selectedAsmIdx, parts, holes, selectedPartIdx, selectedHoleIdx, tab, xray]);

  const activePart = parts[selectedPartIdx];
  const activeHole = holes[selectedHoleIdx];

  const handleLoadFromAi = () => {
    try {
      setAiError(null);
      const parsed = parseCustomObjectJson(aiJson);
      const first = parsed[0];
      setName(first.label);
      setCategory(first.category);
      if (first.price !== undefined) setPrice(String(first.price));
      if (first.parts && first.parts.length > 0) {
        setParts(first.parts);
      } else {
        setParts([
          {
            shape: first.symbol === 'custom_round' ? 'round' : 'rect',
            offsetX: 0,
            offsetY: 0,
            offsetZ: 0,
            width: first.width,
            depth: first.depth,
            height: first.height,
            color: first.color || '#cbd5e1',
          },
        ]);
      }
      setHoles(first.holes || []);
      setSelectedPartIdx(0);
      setSelectedHoleIdx(0);
      setTab('parts');
      setAiJson('');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Ошибка парсинга JSON');
    }
  };

  const snapAssemblyModule = (dir: 'right' | 'left' | 'top' | 'bottom' | 'front' | 'back') => {
    const cur = assemblyModules[selectedAsmIdx];
    const tgt = assemblyModules[snapTargetIdx];
    if (!cur || !tgt || selectedAsmIdx === snapTargetIdx) return;

    let nx = cur.x;
    let ny = cur.y;
    let nz = cur.z;
    if (dir === 'right') {
      nx = tgt.x + tgt.width / 2 + cur.width / 2;
      ny = tgt.y;
      nz = tgt.z;
    } else if (dir === 'left') {
      nx = tgt.x - tgt.width / 2 - cur.width / 2;
      ny = tgt.y;
      nz = tgt.z;
    } else if (dir === 'top') {
      nx = tgt.x;
      ny = tgt.y;
      nz = tgt.z + tgt.height;
    } else if (dir === 'bottom') {
      nx = tgt.x;
      ny = tgt.y;
      nz = Math.max(0, tgt.z - cur.height);
    } else if (dir === 'front') {
      nx = tgt.x;
      ny = tgt.y + tgt.depth / 2 + cur.depth / 2;
      nz = tgt.z;
    } else if (dir === 'back') {
      nx = tgt.x;
      ny = tgt.y - tgt.depth / 2 - cur.depth / 2;
      nz = tgt.z;
    }
    setAssemblyModules((prev) =>
      prev.map((m, i) => (i === selectedAsmIdx ? { ...m, x: Math.round(nx), y: Math.round(ny), z: Math.round(nz) } : m))
    );
  };

  const buildCurrentObject = (): ParsedCustomObject | null => {
    if (editorMode === 'assembly') {
      if (assemblyModules.length === 0) return null;
      const mergedParts: ObjectPart[] = [];
      const mergedHoles: DrillHole[] = [];
      let sumPrice = 0;
      let hasPrice = false;
      let sumWatts = 0;

      for (const mod of assemblyModules) {
        const rad = (mod.rotation * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        for (const p of mod.parts) {
          const rx = p.offsetX * cos - p.offsetY * sin;
          const ry = p.offsetX * sin + p.offsetY * cos;
          mergedParts.push({
            ...p,
            offsetX: Math.round(mod.x + rx),
            offsetY: Math.round(mod.y + ry),
            offsetZ: Math.round(mod.z + p.offsetZ),
            rotation: (p.rotation ?? 0) + mod.rotation,
          });
        }
        for (const h of mod.holes) {
          const rx = h.x * cos - h.y * sin;
          const ry = h.x * sin + h.y * cos;
          mergedHoles.push({
            ...h,
            id: uid('h'),
            x: Math.round(mod.x + rx),
            y: Math.round(mod.y + ry),
            z: Math.round(mod.z + h.z),
          });
        }
        if (mod.price !== undefined) {
          sumPrice += mod.price;
          hasPrice = true;
        }
        if (mod.powerWatts) sumWatts += mod.powerWatts;
      }

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, maxZ = 0;
      for (const pt of mergedParts) {
        minX = Math.min(minX, pt.offsetX - pt.width / 2);
        maxX = Math.max(maxX, pt.offsetX + pt.width / 2);
        minY = Math.min(minY, pt.offsetY - pt.depth / 2);
        maxY = Math.max(maxY, pt.offsetY + pt.depth / 2);
        maxZ = Math.max(maxZ, pt.offsetZ + pt.height);
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const centeredParts = mergedParts.map((pt) => ({
        ...pt,
        offsetX: Math.round(pt.offsetX - cx),
        offsetY: Math.round(pt.offsetY - cy),
      }));
      const centeredHoles = mergedHoles.map((h) => ({
        ...h,
        x: Math.round(h.x - cx),
        y: Math.round(h.y - cy),
      }));

      const manualPrice = price.trim() === '' ? (hasPrice ? sumPrice : undefined) : Math.max(0, Number(price) || 0);
      return {
        kind: 'object',
        symbol: 'custom_rect',
        label: name.trim() || 'Комплект модулей',
        category,
        width: Math.max(50, Math.round(maxX - minX)),
        depth: Math.max(50, Math.round(maxY - minY)),
        height: Math.max(50, Math.round(maxZ)),
        color: centeredParts[0]?.color || '#cbd5e1',
        parts: centeredParts,
        holes: centeredHoles,
        powerWatts: sumWatts > 0 ? sumWatts : undefined,
        price: manualPrice,
        currency: manualPrice !== undefined ? 'RUB' : undefined,
      };
    }

    if (parts.length === 0) return null;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, maxZ = 0;
    for (const pt of parts) {
      minX = Math.min(minX, pt.offsetX - pt.width / 2);
      maxX = Math.max(maxX, pt.offsetX + pt.width / 2);
      minY = Math.min(minY, pt.offsetY - pt.depth / 2);
      maxY = Math.max(maxY, pt.offsetY + pt.depth / 2);
      maxZ = Math.max(maxZ, pt.offsetZ + pt.height);
    }
    const numericPrice = price.trim() === '' ? undefined : Math.max(0, Number(price) || 0);
    return {
      kind: 'object',
      symbol: 'custom_rect',
      label: name.trim() || 'Свой модуль',
      category,
      width: Math.max(50, Math.round(maxX - minX)),
      depth: Math.max(50, Math.round(maxY - minY)),
      height: Math.max(50, Math.round(maxZ)),
      color: parts[0]?.color || '#cbd5e1',
      parts,
      holes,
      price: numericPrice,
      currency: numericPrice !== undefined ? 'RUB' : undefined,
    };
  };

  const handleSave = () => {
    const obj = buildCurrentObject();
    if (obj) onSave(obj);
  };

  const handleExportPdf = () => {
    const obj = buildCurrentObject();
    if (!obj) return;
    const modules =
      editorMode === 'assembly' && assemblyModules.length > 0
        ? assemblyModules.map((m) => ({
            name: m.label,
            category,
            width: m.width,
            depth: m.depth,
            height: m.height,
            parts: m.parts,
            holes: m.holes,
            price: m.price,
          }))
        : undefined;
    exportObjectToPdf({
      name: obj.label,
      category: obj.category,
      width: obj.width,
      depth: obj.depth,
      height: obj.height,
      parts: obj.parts || [],
      holes: obj.holes || [],
      price: obj.price,
      modules,
    });
  };

  const handleExportDxf = () => {
    const obj = buildCurrentObject();
    if (!obj) return;
    const dxf = exportObjectToDxf({
      name: obj.label,
      category: obj.category,
      width: obj.width,
      depth: obj.depth,
      height: obj.height,
      parts: obj.parts || [],
      holes: obj.holes || [],
      price: obj.price,
    });
    const blob = new Blob([dxf], { type: 'application/dxf;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(obj.label || 'object').replace(/[^\wа-яА-ЯёЁ-]+/g, '_')}.dxf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleExportBazis = () => {
    const obj = buildCurrentObject();
    if (!obj) return;
    const script = exportObjectToBazisScript({
      name: obj.label,
      category: obj.category,
      width: obj.width,
      depth: obj.depth,
      height: obj.height,
      parts: obj.parts || [],
      holes: obj.holes || [],
      price: obj.price,
    });
    const blob = new Blob([script], { type: 'application/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(obj.label || 'object').replace(/[^\wа-яА-ЯёЁ-]+/g, '_')}_bazis.js`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleExportCutlistCsv = () => {
    const obj = buildCurrentObject();
    if (!obj) return;
    const csv = exportObjectToCutlistCsv({
      name: obj.label,
      category: obj.category,
      width: obj.width,
      depth: obj.depth,
      height: obj.height,
      parts: obj.parts || [],
      holes: obj.holes || [],
      price: obj.price,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(obj.label || 'object').replace(/[^\wа-яА-ЯёЁ-]+/g, '_')}_raskroy.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleExportJson = () => {
    const obj = buildCurrentObject();
    if (!obj) return;
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(obj.label || 'object').replace(/[^\wа-яА-ЯёЁ-]+/g, '_')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as Partial<ParsedCustomObject>;
      if (raw && Array.isArray(raw.parts) && raw.parts.length > 0) {
        setEditorMode('single');
        setName(raw.label || file.name.replace(/\.json$/i, ''));
        if (raw.category) setCategory(raw.category);
        setPrice(raw.price !== undefined ? String(raw.price) : '');
        setParts(raw.parts);
        setHoles(Array.isArray(raw.holes) ? raw.holes : []);
        setSelectedPartIdx(0);
        setSelectedHoleIdx(0);
        return;
      }
      const parsed = parseCustomObjectJson(text);
      if (parsed[0]) {
        const first = parsed[0];
        setEditorMode('single');
        setName(first.label);
        setCategory(first.category);
        setPrice(first.price !== undefined ? String(first.price) : '');
        setParts(
          first.parts && first.parts.length > 0
            ? first.parts
            : [
                {
                  shape: first.symbol === 'custom_round' ? 'round' : 'rect',
                  offsetX: 0,
                  offsetY: 0,
                  offsetZ: 0,
                  width: first.width,
                  depth: first.depth,
                  height: first.height,
                  color: first.color || '#cbd5e1',
                },
              ]
        );
        setHoles(first.holes || []);
        setSelectedPartIdx(0);
        setSelectedHoleIdx(0);
      }
    } catch {
      setAiError('Не удалось прочитать JSON-файл объекта');
    }
  };

  const handleResetEditor = () => {
    const preset = createKitchenBasePreset();
    setEditorMode('single');
    setName('Кухонный модуль 600');
    setCategory('Кухня');
    setPrice('');
    setParts(preset.parts);
    setHoles(preset.holes);
    setSelectedPartIdx(0);
    setSelectedHoleIdx(0);
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  };

  const startModalResize = (
    e: React.MouseEvent,
    axes: { horizontal?: boolean; vertical?: boolean }
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = modalSize.w;
    const startH = modalSize.h;
    const onMove = (ev: MouseEvent) => {
      setModalSize({
        w: axes.horizontal
          ? Math.max(720, Math.min(window.innerWidth - 20, startW + (ev.clientX - startX) * 2))
          : startW,
        h: axes.vertical
          ? Math.max(480, Math.min(window.innerHeight - 20, startH + (ev.clientY - startY) * 2))
          : startH,
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startPanelResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = panelWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(280, Math.min(Math.min(720, modalSize.w - 260), startW - (ev.clientX - startX)));
      setPanelWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 300 }}>
      <div
        className="modal-card"
        style={{
          width: isFullscreen ? '98vw' : modalSize.w,
          height: isFullscreen ? '96vh' : modalSize.h,
          maxWidth: '98vw',
          maxHeight: '96vh',
          padding: 0,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
        }}
      >
        {/* Studio Header */}
        <div
          style={{
            height: 46,
            padding: '0 14px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-panel-elevated)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Wrench size={16} color="#38bdf8" />
            <span style={{ fontWeight: 700, fontSize: 14 }}>
              Конструктор объектов
            </span>
            <div className="segmented">
              <button
                type="button"
                className={editorMode === 'single' ? 'active' : ''}
                onClick={() => setEditorMode('single')}
              >
                Одиночный модуль
              </button>
              <button
                type="button"
                className={editorMode === 'assembly' ? 'active' : ''}
                onClick={() => setEditorMode('assembly')}
              >
                Комплект (сборка)
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className={`btn ${xray ? 'btn-active' : ''}`}
              onClick={() => setXray((v) => !v)}
              title="Прозрачность деталей (чтобы видеть отверстия под шурупы)"
            >
              <Eye size={14} /> Рентген
            </button>
            <button
              type="button"
              className={`btn ${showCeiling ? 'btn-active' : ''}`}
              onClick={() => setShowCeiling((v) => !v)}
              title="Показать/скрыть уровень потолка"
            >
              Потолок
            </button>
            {showCeiling && (
              <input
                type="number"
                className="field-input"
                style={{ width: 62, height: 26, fontSize: 11 }}
                step={50}
                min={1500}
                max={5000}
                value={ceilingHeightMm}
                onChange={(e) => setCeilingHeightMm(Math.max(1500, Number(e.target.value) || 2700))}
                title="Высота потолка в студии (мм)"
              />
            )}
            <button
              type="button"
              className="btn"
              onClick={() => {
                const p = createKitchenBasePreset();
                setParts(p.parts);
                setHoles(p.holes);
                setSelectedPartIdx(0);
              }}
            >
              Шаблон: Шкаф 600
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={handleImportJsonFile}
            />
            <button
              type="button"
              className="btn"
              onClick={handleResetEditor}
              title="Очистить конструктор и начать новый объект"
            >
              <RotateCcw size={13} /> Сбросить
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => importInputRef.current?.click()}
              title="Импортировать объект из JSON-файла"
            >
              <Upload size={13} /> Импорт
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleExportJson}
              title="Экспортировать объект в JSON-файл"
            >
              <Download size={13} /> JSON
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleExportPdf}
              title="Экспорт подробного чертежа (3 проекции, спецификация деталей, карта присадки) в PDF A3"
            >
              <Download size={13} /> PDF
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleExportDxf}
              title="Экспорт 3 проекций и отверстий в AutoCAD DXF"
            >
              <Download size={13} /> CAD (DXF)
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleExportBazis}
              title="Экспорт скрипта построения панелей для БАЗИС-Мебельщик (.js)"
            >
              <Download size={13} /> БАЗИС (.js)
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleExportCutlistCsv}
              title="Экспорт таблицы раскроя и присадки для БАЗИС-Раскрой / Excel (.csv)"
            >
              <Download size={13} /> Раскрой (.csv)
            </button>
            <button type="button" className="btn btn-accent" onClick={handleSave}>
              <Save size={14} /> Сохранить в библиотеку
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? 'Восстановить размер окна' : 'Развернуть окно конструктора'}
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
            <button type="button" className="btn btn-icon" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Studio Body */}
        <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
          {/* Isolated 3D Viewport */}
          <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
            <div ref={viewportRef} style={{ width: '100%', height: '100%' }} />
            <div className="pane-badge">
              3D Студия объекта • Деталей: {parts.length} • Отверстий: {holes.length}
            </div>
          </div>

          <div
            className="resize-splitter"
            onMouseDown={startPanelResize}
            title="Потяните, чтобы расширить или сузить панель параметров"
          />

          {/* Right Constructor Panel */}
          <div
            style={{
              width: panelWidth,
              borderLeft: '1px solid var(--border-subtle)',
              background: 'var(--bg-panel)',
              display: 'flex',
              flexDirection: 'column',
              overflowY: 'auto',
              padding: 12,
              gap: 10,
              flexShrink: 0,
            }}
          >
            {/* General Module Meta */}
            <div className="field-row">
              <label>Название</label>
              <input
                className="field-input"
                style={{ width: 200 }}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field-row">
              <label>Категория</label>
              <select
                className="select-ctrl"
                style={{ width: 200 }}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {FURNITURE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-row">
              <label>Цена (₽)</label>
              <input
                className="field-input"
                style={{ width: 200 }}
                type="number"
                min={0}
                placeholder="—"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>

            {/* Assembly Mode Panel */}
            {editorMode === 'assembly' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <select
                    className="select-ctrl"
                    style={{ width: '100%' }}
                    value={catalogPickIdx}
                    onChange={(e) => setCatalogPickIdx(Number(e.target.value) || 0)}
                  >
                    {catalogItems.map((c, idx) => (
                      <option key={`${c.label}_${idx}`} value={idx}>
                        {c.label} ({c.width / 10}×{c.depth / 10} см)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-accent"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={() => {
                      const tpl = catalogItems[catalogPickIdx];
                      if (!tpl) return;
                      const last = assemblyModules[assemblyModules.length - 1];
                      const nextX = last ? Math.round(last.x + last.width / 2 + tpl.width / 2) : 0;
                      const nextMod: AssemblyModule = {
                        id: uid('asm'),
                        label: tpl.label,
                        width: tpl.width,
                        depth: tpl.depth,
                        height: tpl.height,
                        x: nextX,
                        y: last ? last.y : 0,
                        z: tpl.elevationMm ?? 0,
                        rotation: 0,
                        parts:
                          tpl.parts && tpl.parts.length > 0
                            ? tpl.parts
                            : [
                                {
                                  shape: tpl.symbol === 'custom_round' ? 'round' : 'rect',
                                  offsetX: 0,
                                  offsetY: 0,
                                  offsetZ: 0,
                                  width: tpl.width,
                                  depth: tpl.depth,
                                  height: tpl.height,
                                  color: tpl.color || '#cbd5e1',
                                },
                              ],
                        holes: tpl.holes || [],
                        price: tpl.price,
                        powerWatts: tpl.powerWatts,
                      };
                      setAssemblyModules((prev) => [...prev, nextMod]);
                      setSelectedAsmIdx(assemblyModules.length);
                    }}
                  >
                    <Plus size={13} /> Добавить
                  </button>
                </div>

                <div style={{ maxHeight: 140, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {assemblyModules.map((m, idx) => (
                    <div
                      key={m.id}
                      className={`room-item-btn ${idx === selectedAsmIdx ? 'active' : ''}`}
                      onClick={() => setSelectedAsmIdx(idx)}
                      style={{ cursor: 'pointer' }}
                    >
                      <span>{idx + 1}. {m.label}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                          {m.width}×{m.depth}×{m.height}
                        </span>
                        {assemblyModules.length > 1 && (
                          <button
                            type="button"
                            className="btn btn-danger btn-icon"
                            style={{ height: 18, width: 18, padding: 0 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setAssemblyModules((prev) => prev.filter((_, i) => i !== idx));
                              setSelectedAsmIdx(Math.max(0, idx - 1));
                            }}
                          >
                            <X size={10} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {assemblyModules[selectedAsmIdx] && (
                  <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {assemblyModules.length > 1 && (
                      <>
                        <div className="field-row">
                          <label>Привязать к модулю</label>
                          <select
                            className="select-ctrl"
                            value={snapTargetIdx}
                            onChange={(e) => setSnapTargetIdx(Number(e.target.value) || 0)}
                          >
                            {assemblyModules.map((m, i) => (
                              <option key={m.id} value={i} disabled={i === selectedAsmIdx}>
                                {i + 1}. {m.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                          <button type="button" className="btn" style={{ height: 24, fontSize: 11 }} onClick={() => snapAssemblyModule('left')}>← Слева</button>
                          <button type="button" className="btn" style={{ height: 24, fontSize: 11 }} onClick={() => snapAssemblyModule('right')}>→ Справа</button>
                          <button type="button" className="btn" style={{ height: 24, fontSize: 11 }} onClick={() => snapAssemblyModule('top')}>↑ Над</button>
                          <button type="button" className="btn" style={{ height: 24, fontSize: 11 }} onClick={() => snapAssemblyModule('bottom')}>↓ Под</button>
                          <button type="button" className="btn" style={{ height: 24, fontSize: 11 }} onClick={() => snapAssemblyModule('front')}>Спереди</button>
                          <button type="button" className="btn" style={{ height: 24, fontSize: 11 }} onClick={() => snapAssemblyModule('back')}>Сзади</button>
                        </div>
                      </>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11, gridColumn: '1 / -1' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Название модуля</span>
                        <input
                          className="field-input"
                          style={{ width: '100%', height: 24 }}
                          value={assemblyModules[selectedAsmIdx].label}
                          onChange={(e) => {
                            const v = e.target.value;
                            setAssemblyModules((prev) =>
                              prev.map((m, i) => (i === selectedAsmIdx ? { ...m, label: v } : m))
                            );
                          }}
                        />
                      </label>
                      {([
                        ['x', 'X (мм)'],
                        ['y', 'Y (мм)'],
                        ['z', 'Высота Z (мм)'],
                        ['rotation', 'Поворот (°)'],
                      ] as Array<['x' | 'y' | 'z' | 'rotation', string]>).map(([key, lbl]) => (
                        <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11 }}>
                          <span style={{ color: 'var(--text-muted)' }}>{lbl}</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 24 }}
                            type="number"
                            step={key === 'rotation' ? 15 : 10}
                            value={assemblyModules[selectedAsmIdx][key]}
                            onChange={(e) => {
                              const v = Number(e.target.value) || 0;
                              setAssemblyModules((prev) =>
                                prev.map((m, i) => (i === selectedAsmIdx ? { ...m, [key]: v } : m))
                              );
                            }}
                          />
                        </label>
                      ))}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                        <span style={{ color: 'var(--text-muted)' }}>Цвет модуля:</span>
                        <input
                          type="color"
                          value={assemblyModules[selectedAsmIdx].parts[0]?.color || '#cbd5e1'}
                          onChange={(e) => {
                            const hex = e.target.value;
                            setAssemblyModules((prev) =>
                              prev.map((m, i) =>
                                i === selectedAsmIdx
                                  ? { ...m, parts: m.parts.map((p) => ({ ...p, color: hex })) }
                                  : m
                              )
                            );
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn"
                        style={{ height: 24, fontSize: 11 }}
                        title="Открыть детали и отверстия этого модуля для детального редактирования"
                        onClick={() => {
                          const mod = assemblyModules[selectedAsmIdx];
                          if (!mod) return;
                          setEditorMode('single');
                          setName(mod.label);
                          setPrice(mod.price !== undefined ? String(mod.price) : '');
                          setParts(mod.parts);
                          setHoles(mod.holes);
                          setSelectedPartIdx(0);
                          setSelectedHoleIdx(0);
                          setTab('parts');
                        }}
                      >
                        <Wrench size={11} /> Детали и отверстия ({assemblyModules[selectedAsmIdx].parts.length})
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Single Mode Tabs */}
            {editorMode === 'single' && (
              <>
            <div className="segmented" style={{ width: '100%', justifyContent: 'space-between' }}>
              <button
                style={{ flex: 1 }}
                className={tab === 'parts' ? 'active' : ''}
                onClick={() => setTab('parts')}
              >
                <Layers size={12} /> Детали ({parts.length})
              </button>
              <button
                style={{ flex: 1 }}
                className={tab === 'holes' ? 'active' : ''}
                onClick={() => setTab('holes')}
              >
                Отверстия ({holes.length})
              </button>
              <button
                style={{ flex: 1 }}
                className={tab === 'ai' ? 'active' : ''}
                onClick={() => setTab('ai')}
              >
                <Sparkles size={12} /> ИИ JSON
              </button>
            </div>

            {/* Parts Tab */}
            {tab === 'parts' && (
              <>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ flex: 1 }}
                    onClick={() => {
                      const next: ObjectPart = {
                        shape: 'rect',
                        offsetX: 0,
                        offsetY: 0,
                        offsetZ: 400,
                        width: 568,
                        depth: 500,
                        height: 16,
                        color: '#cbd5e1',
                      };
                      setParts((prev) => [...prev, next]);
                      setSelectedPartIdx(parts.length);
                    }}
                  >
                    <Plus size={13} /> Деталь
                  </button>
                  {activePart && parts.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => {
                        setParts((prev) => prev.filter((_, i) => i !== selectedPartIdx));
                        setSelectedPartIdx(Math.max(0, selectedPartIdx - 1));
                      }}
                    >
                      <Trash2 size={13} /> Удалить
                    </button>
                  )}
                </div>

                <div style={{ maxHeight: 130, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {parts.map((pt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`room-item-btn ${idx === selectedPartIdx ? 'active' : ''}`}
                      onClick={() => setSelectedPartIdx(idx)}
                    >
                      <span>{pt.label || `Деталь ${idx + 1}`} ({pt.shape === 'round' ? 'Цилиндр' : 'Плита'})</span>
                      <span className="mono" style={{ color: 'var(--text-muted)' }}>
                        {pt.width}×{pt.depth}×{pt.height}
                      </span>
                    </button>
                  ))}
                </div>

                {activePart && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
                    <div className="field-row">
                      <label>Название детали</label>
                      <input
                        className="field-input"
                        placeholder={activePart.shape === 'round' ? 'Цилиндр' : 'Плита'}
                        value={activePart.label ?? ''}
                        onChange={(e) => {
                          const v = e.target.value;
                          setParts((prev) => prev.map((p, i) => (i === selectedPartIdx ? { ...p, label: v } : p)));
                        }}
                      />
                    </div>
                    <div className="field-row">
                      <label>Форма</label>
                      <select
                        className="select-ctrl"
                        value={activePart.shape}
                        onChange={(e) => {
                          const shape = e.target.value === 'round' ? 'round' : 'rect';
                          setParts((prev) => prev.map((p, i) => (i === selectedPartIdx ? { ...p, shape } : p)));
                        }}
                      >
                        <option value="rect">Плита / Брус (rect)</option>
                        <option value="round">Ножка / Цилиндр (round)</option>
                      </select>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                      {([
                        ['width', 'Ш (мм)'],
                        ['depth', 'Г (мм)'],
                        ['height', 'В (мм)'],
                        ['offsetX', 'Смещ. X'],
                        ['offsetY', 'Смещ. Y'],
                        ['offsetZ', 'От пола Z'],
                      ] as Array<[keyof ObjectPart, string]>).map(([key, lbl]) => (
                        <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11 }}>
                          <span style={{ color: 'var(--text-muted)' }}>{lbl}</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            step={4}
                            value={Number(activePart[key] ?? 0)}
                            onChange={(e) => {
                              const v = Number(e.target.value) || 0;
                              setParts((prev) =>
                                prev.map((p, i) => (i === selectedPartIdx ? { ...p, [key]: v } : p))
                              );
                            }}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="field-row">
                      <label>Цвет детали</label>
                      <input
                        type="color"
                        value={activePart.color || '#cbd5e1'}
                        onChange={(e) => {
                          const hex = e.target.value;
                          setParts((prev) => prev.map((p, i) => (i === selectedPartIdx ? { ...p, color: hex } : p)));
                        }}
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Holes / Screws Tab */}
            {tab === 'holes' && (
              <>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 26, fontSize: 11 }}
                    onClick={() => {
                      const h: DrillHole = {
                        id: uid('h'),
                        x: 0,
                        y: 0,
                        z: 108,
                        diameterMm: 7,
                        depthMm: 50,
                        axis: 'x',
                        label: 'Конфирмат 7×50',
                      };
                      setHoles((prev) => [...prev, h]);
                      setSelectedHoleIdx(holes.length);
                    }}
                  >
                    + Шуруп Ø7
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ height: 26, fontSize: 11 }}
                    onClick={() => {
                      const h: DrillHole = {
                        id: uid('h'),
                        x: -275,
                        y: 280,
                        z: 220,
                        diameterMm: 35,
                        depthMm: 12,
                        axis: 'y',
                        label: 'Петля Ø35',
                      };
                      setHoles((prev) => [...prev, h]);
                      setSelectedHoleIdx(holes.length);
                    }}
                  >
                    + Петля Ø35
                  </button>
                  {activeHole && (
                    <button
                      type="button"
                      className="btn btn-danger btn-icon"
                      style={{ height: 26 }}
                      onClick={() => {
                        setHoles((prev) => prev.filter((_, i) => i !== selectedHoleIdx));
                        setSelectedHoleIdx(Math.max(0, selectedHoleIdx - 1));
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>

                <div style={{ maxHeight: 130, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {holes.length === 0 ? (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Отверстий нет</div>
                  ) : (
                    holes.map((h, idx) => (
                      <button
                        key={h.id}
                        type="button"
                        className={`room-item-btn ${idx === selectedHoleIdx ? 'active' : ''}`}
                        onClick={() => setSelectedHoleIdx(idx)}
                      >
                        <span>{h.label || `Отверстие ${idx + 1}`}</span>
                        <span className="mono" style={{ color: 'var(--text-muted)' }}>
                          Ø{h.diameterMm}×{h.depthMm} ({h.axis.toUpperCase()})
                        </span>
                      </button>
                    ))
                  )}
                </div>

                {activeHole && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
                    <div className="field-row">
                      <label>Подпись</label>
                      <input
                        className="field-input"
                        value={activeHole.label ?? ''}
                        onChange={(e) => {
                          const v = e.target.value;
                          setHoles((prev) => prev.map((h, i) => (i === selectedHoleIdx ? { ...h, label: v } : h)));
                        }}
                      />
                    </div>
                    <div className="field-row">
                      <label>Ось сверления</label>
                      <select
                        className="select-ctrl"
                        value={activeHole.axis}
                        onChange={(e) => {
                          const axis = e.target.value as 'x' | 'y' | 'z';
                          setHoles((prev) => prev.map((h, i) => (i === selectedHoleIdx ? { ...h, axis } : h)));
                        }}
                      >
                        <option value="x">Ось X (сбоку)</option>
                        <option value="y">Ось Y (спереди/сзади)</option>
                        <option value="z">Ось Z (сверху/снизу)</option>
                      </select>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                      {([
                        ['x', 'X (мм)'],
                        ['y', 'Y (мм)'],
                        ['z', 'Z (мм)'],
                        ['diameterMm', 'Ø (мм)'],
                        ['depthMm', 'Глубина'],
                      ] as Array<[keyof DrillHole, string]>).map(([key, lbl]) => (
                        <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11 }}>
                          <span style={{ color: 'var(--text-muted)' }}>{lbl}</span>
                          <input
                            className="field-input"
                            style={{ width: '100%', height: 26 }}
                            type="number"
                            value={Number(activeHole[key] ?? 0)}
                            onChange={(e) => {
                              const v = Number(e.target.value) || 0;
                              setHoles((prev) =>
                                prev.map((h, i) => (i === selectedHoleIdx ? { ...h, [key]: v } : h))
                              );
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* AI Prompt & JSON Tab */}
            {tab === 'ai' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  Скопируйте промпт на английском во внешний ИИ (ChatGPT / Claude / Gemini) вместе с фото/описанием модуля, затем вставьте полученный JSON:
                </div>
                <textarea
                  readOnly
                  className="field-input"
                  style={{ width: '100%', height: 115, padding: 6, fontFamily: 'monospace', fontSize: 10, resize: 'vertical' }}
                  value={CABINET_AI_PROMPT}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    navigator.clipboard?.writeText(CABINET_AI_PROMPT);
                    setCopiedMsg(true);
                    setTimeout(() => setCopiedMsg(false), 2000);
                  }}
                >
                  <Copy size={13} /> {copiedMsg ? 'Скопировано!' : 'Копировать промпт'}
                </button>
                <textarea
                  className="field-input"
                  style={{ width: '100%', height: 110, padding: 6, fontFamily: 'monospace', fontSize: 10, resize: 'vertical' }}
                  placeholder='Вставьте JSON от ИИ с "parts" и "holes"...'
                  value={aiJson}
                  onChange={(e) => setAiJson(e.target.value)}
                />
                {aiError && <div style={{ color: 'var(--danger)', fontSize: 11 }}>{aiError}</div>}
                <button type="button" className="btn btn-accent" onClick={handleLoadFromAi}>
                  <Sparkles size={13} /> Загрузить в конструктор
                </button>
              </div>
            )}
              </>
            )}
          </div>
        </div>
        {!isFullscreen && (
          <>
            <div
              onMouseDown={(e) => startModalResize(e, { horizontal: true })}
              title="Растянуть/сузить окно по ширине"
              style={{
                position: 'absolute',
                top: 46,
                right: 0,
                bottom: 14,
                width: 6,
                cursor: 'ew-resize',
              }}
            />
            <div
              onMouseDown={(e) => startModalResize(e, { vertical: true })}
              title="Растянуть/сузить окно по высоте"
              style={{
                position: 'absolute',
                left: 0,
                right: 14,
                bottom: 0,
                height: 6,
                cursor: 'ns-resize',
              }}
            />
            <div
              onMouseDown={(e) => startModalResize(e, { horizontal: true, vertical: true })}
              title="Изменить размер окна конструктора"
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: 14,
                height: 14,
                cursor: 'nwse-resize',
                background: 'linear-gradient(135deg, transparent 50%, rgba(56,189,248,0.65) 50%)',
              }}
            />
          </>
        )}
      </div>
    </div>
  );
};
