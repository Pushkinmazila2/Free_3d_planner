import { DetectedRoom, FurnitureItem, Opening, Point, TextLabel, UnitSystem, Wall } from '../types/cad';

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function wallLength(w: Pick<Wall, 'x1' | 'y1' | 'x2' | 'y2'>): number {
  return Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
}

export function wallAngleDeg(w: Pick<Wall, 'x1' | 'y1' | 'x2' | 'y2'>): number {
  return (Math.atan2(w.y2 - w.y1, w.x2 - w.x1) * 180) / Math.PI;
}

export function formatLength(mm: number, units: UnitSystem): string {
  switch (units) {
    case 'mm':
      return `${Math.round(mm)} мм`;
    case 'cm':
      return `${(mm / 10).toFixed(1).replace(/\.0$/, '')} см`;
    case 'm':
      return `${(mm / 1000).toFixed(2)} м`;
    case 'ft': {
      const totalInches = mm / 25.4;
      const feet = Math.floor(totalInches / 12);
      const inches = Math.round(totalInches % 12);
      if (inches === 12) return `${feet + 1}'0"`;
      return `${feet}'${inches}"`;
    }
  }
}

export function formatArea(sqM: number, units: UnitSystem): string {
  if (units === 'ft') {
    return `${(sqM * 10.7639).toFixed(1)} ft²`;
  }
  return `${sqM.toFixed(2)} м²`;
}

/** Project point p onto segment a-b, returning closest point and t in [0,1] */
export function projectPointOnSegment(
  p: Point,
  a: Point,
  b: Point
): { point: Point; t: number; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { point: { ...a }, t: 0, distance: dist(p, a) };
  }
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return { point: proj, t, distance: dist(p, proj) };
}

export interface SnapResult {
  point: Point;
  snappedTo: 'endpoint' | 'wall' | 'ortho' | 'grid' | 'none';
  guides: Array<{ from: Point; to: Point }>;
}

/** Snap a point to existing wall endpoints, wall segments, X/Y alignment, ortho, or grid */
export function snapPoint(
  raw: Point,
  walls: Wall[],
  options: {
    snapGrid: boolean;
    gridSizeMm: number;
    snapEndpoints: boolean;
    endpointRadiusMm: number;
    orthoAnchor?: Point | null;
    orthoEnabled?: boolean;
  }
): SnapResult {
  const guides: Array<{ from: Point; to: Point }> = [];

  // 1. Endpoint snap has highest priority
  if (options.snapEndpoints) {
    let best: Point | null = null;
    let bestD = options.endpointRadiusMm;
    for (const w of walls) {
      for (const ep of [
        { x: w.x1, y: w.y1 },
        { x: w.x2, y: w.y2 },
      ]) {
        const d = dist(raw, ep);
        if (d < bestD) {
          bestD = d;
          best = ep;
        }
      }
    }
    if (best) {
      return { point: best, snappedTo: 'endpoint', guides };
    }

    // 1b. Snap onto existing wall centerline (T-junction / room-to-wall snap)
    let bestWallPt: Point | null = null;
    let bestWallD = options.endpointRadiusMm * 0.75;
    for (const w of walls) {
      const proj = projectPointOnSegment(raw, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
      if (proj.distance < bestWallD) {
        bestWallD = proj.distance;
        bestWallPt = { x: Math.round(proj.point.x), y: Math.round(proj.point.y) };
      }
    }
    if (bestWallPt) {
      return { point: bestWallPt, snappedTo: 'wall', guides };
    }
  }

  let candidate = { ...raw };
  let snappedTo: SnapResult['snappedTo'] = 'none';

  // 2. X / Y alignment guides to existing wall endpoints
  if (options.snapEndpoints) {
    const alignTol = options.endpointRadiusMm * 0.7;
    let alignedX: { val: number; ref: Point } | null = null;
    let alignedY: { val: number; ref: Point } | null = null;
    for (const w of walls) {
      for (const ep of [
        { x: w.x1, y: w.y1 },
        { x: w.x2, y: w.y2 },
      ]) {
        if (!alignedX && Math.abs(candidate.x - ep.x) < alignTol) {
          alignedX = { val: ep.x, ref: ep };
        }
        if (!alignedY && Math.abs(candidate.y - ep.y) < alignTol) {
          alignedY = { val: ep.y, ref: ep };
        }
      }
    }
    if (alignedX) {
      candidate.x = alignedX.val;
      guides.push({ from: alignedX.ref, to: { x: candidate.x, y: candidate.y } });
      snappedTo = 'ortho';
    }
    if (alignedY) {
      candidate.y = alignedY.val;
      guides.push({ from: alignedY.ref, to: { x: candidate.x, y: candidate.y } });
      snappedTo = 'ortho';
    }
  }

  // 3. Orthogonal / 45-deg snap relative to anchor
  if (options.orthoEnabled && options.orthoAnchor) {
    const dx = candidate.x - options.orthoAnchor.x;
    const dy = candidate.y - options.orthoAnchor.y;
    const len = Math.hypot(dx, dy);
    if (len > 10) {
      const angle = Math.atan2(dy, dx);
      const snapAngles = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI, -Math.PI, -(3 * Math.PI) / 4, -Math.PI / 2, -Math.PI / 4];
      for (const sa of snapAngles) {
        if (Math.abs(angle - sa) < (8 * Math.PI) / 180) {
          candidate = {
            x: options.orthoAnchor.x + Math.cos(sa) * len,
            y: options.orthoAnchor.y + Math.sin(sa) * len,
          };
          snappedTo = 'ortho';
          break;
        }
      }
    }
  }

  // 4. Grid snap (only along axes not already alignment-snapped)
  if (options.snapGrid && guides.length === 0) {
    const g = options.gridSizeMm;
    candidate = {
      x: Math.round(candidate.x / g) * g,
      y: Math.round(candidate.y / g) * g,
    };
    if (snappedTo === 'none') snappedTo = 'grid';
  }

  return { point: candidate, snappedTo, guides };
}

/** Compute world center and endpoints of an opening on its host wall */
export function getOpeningWorldGeometry(opening: Opening, wall: Wall) {
  const len = wallLength(wall);
  const ux = len > 0 ? (wall.x2 - wall.x1) / len : 1;
  const uy = len > 0 ? (wall.y2 - wall.y1) / len : 0;
  const nx = -uy;
  const ny = ux;
  const cx = wall.x1 + ux * len * opening.offset;
  const cy = wall.y1 + uy * len * opening.offset;
  const halfW = opening.width / 2;
  return {
    cx,
    cy,
    ux,
    uy,
    nx,
    ny,
    p1: { x: cx - ux * halfW, y: cy - uy * halfW },
    p2: { x: cx + ux * halfW, y: cy + uy * halfW },
    angleRad: Math.atan2(uy, ux),
  };
}

/** Polygon signed area (shoelace) */
export function polygonArea(pts: Point[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function polygonCentroid(pts: Point[]): Point {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  const n = pts.length || 1;
  return { x: cx / n, y: cy / n };
}

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Minimal cycle basis / planar face finder for closed rooms formed by walls.
 * Merges nearby endpoints (within 50mm) and finds minimal counterclockwise faces.
 */
export function detectRooms(walls: Wall[]): DetectedRoom[] {
  if (walls.length < 3) return [];

  const TOL = 50; // mm
  const nodes: Point[] = [];
  const findOrAddNode = (p: Point): number => {
    for (let i = 0; i < nodes.length; i++) {
      if (dist(nodes[i], p) <= TOL) return i;
    }
    nodes.push({ x: Math.round(p.x), y: Math.round(p.y) });
    return nodes.length - 1;
  };

  interface HalfEdge {
    u: number;
    v: number;
    angle: number;
    used: boolean;
  }

  const adj: Map<number, HalfEdge[]> = new Map();
  const addEdge = (u: number, v: number) => {
    if (u === v) return;
    if (!adj.has(u)) adj.set(u, []);
    const list = adj.get(u)!;
    if (list.some((e) => e.v === v)) return;
    const angle = Math.atan2(nodes[v].y - nodes[u].y, nodes[v].x - nodes[u].x);
    list.push({ u, v, angle, used: false });
  };

  for (const w of walls) {
    const u = findOrAddNode({ x: w.x1, y: w.y1 });
    const v = findOrAddNode({ x: w.x2, y: w.y2 });
    addEdge(u, v);
    addEdge(v, u);
  }

  // Sort outgoing half-edges by angle
  for (const list of adj.values()) {
    list.sort((a, b) => a.angle - b.angle);
  }

  const rooms: DetectedRoom[] = [];
  const seenKeys = new Set<string>();

  for (const [, list] of adj.entries()) {
    for (const startEdge of list) {
      if (startEdge.used) continue;

      const cycle: number[] = [];
      let curr: HalfEdge | undefined = startEdge;
      let steps = 0;

      while (curr && !curr.used && steps < 64) {
        curr.used = true;
        cycle.push(curr.u);
        const nextNode = curr.v;
        const incomingAngle = Math.atan2(
          nodes[curr.u].y - nodes[nextNode].y,
          nodes[curr.u].x - nodes[nextNode].x
        );
        const nextList = adj.get(nextNode);
        if (!nextList || nextList.length === 0) break;

        // Pick next edge clockwise-next from incomingAngle (minimum positive turn)
        let chosen = nextList[0];
        let bestDelta = Infinity;
        for (const candidate of nextList) {
          let delta = candidate.angle - incomingAngle;
          while (delta <= 1e-6) delta += Math.PI * 2;
          if (delta < bestDelta) {
            bestDelta = delta;
            chosen = candidate;
          }
        }
        curr = chosen;
        steps++;
        if (curr === startEdge) break;
      }

      if (curr === startEdge && cycle.length >= 3) {
        const pts = cycle.map((idx) => nodes[idx]);
        const signedArea = polygonArea(pts);
        // Positive signed area in screen coords (Y down) means clockwise = interior face,
        // negative means outer boundary. Keep interior faces with > 0.25 m²
        const areaSqMm = signedArea;
        if (areaSqMm > 250_000) {
          const sortedKey = [...cycle].sort((a, b) => a - b).join('-');
          if (!seenKeys.has(sortedKey)) {
            seenKeys.add(sortedKey);
            let perim = 0;
            for (let i = 0; i < pts.length; i++) {
              perim += dist(pts[i], pts[(i + 1) % pts.length]);
            }
            rooms.push({
              id: uid('room'),
              points: pts,
              areaSqM: areaSqMm / 1_000_000,
              perimeterM: perim / 1000,
              centroid: polygonCentroid(pts),
            });
          }
        }
      }
    }
  }

  return rooms;
}

/**
 * Compute angle of a draft wall [start -> end] relative to an adjacent existing wall
 * (if start touches a wall), or relative to the horizontal axis.
 */
export function computeRelativeWallAngle(
  start: Point,
  end: Point,
  walls: Wall[]
): { angleDeg: number; newAngleRad: number; refAngleRad: number; isRelative: boolean } {
  const newAngleRad = Math.atan2(end.y - start.y, end.x - start.x);
  const TOL = 80; // mm
  for (const w of walls) {
    const d1 = dist(start, { x: w.x1, y: w.y1 });
    const d2 = dist(start, { x: w.x2, y: w.y2 });
    let refAngleRad: number | null = null;
    if (d1 <= TOL) {
      refAngleRad = Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
    } else if (d2 <= TOL) {
      refAngleRad = Math.atan2(w.y1 - w.y2, w.x1 - w.x2);
    } else {
      const proj = projectPointOnSegment(start, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
      if (proj.distance <= TOL) {
        refAngleRad = Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
      }
    }
    if (refAngleRad !== null) {
      let diff = ((newAngleRad - refAngleRad) * 180) / Math.PI;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      return {
        angleDeg: Math.abs(diff),
        newAngleRad,
        refAngleRad,
        isRelative: true,
      };
    }
  }
  let deg = (newAngleRad * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return { angleDeg: deg, newAngleRad, refAngleRad: 0, isRelative: false };
}

export interface ClearanceRay {
  from: Point;
  to: Point;
  distanceMm: number;
}

export function getFurnitureAabb(f: FurnitureItem): { minX: number; minY: number; maxX: number; maxY: number } {
  const rad = (f.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const hw = (f.width * cos + f.depth * sin) / 2;
  const hh = (f.width * sin + f.depth * cos) / 2;
  return { minX: f.x - hw, minY: f.y - hh, maxX: f.x + hw, maxY: f.y + hh };
}

/** Ray-segment intersection: ray starts at origin in unit direction (dx, dy) */
function raySegmentHit(
  origin: Point,
  dx: number,
  dy: number,
  a: Point,
  b: Point
): number | null {
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-6) return null;
  const qpx = a.x - origin.x;
  const qpy = a.y - origin.y;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;
  if (t >= 0 && u >= -1e-4 && u <= 1 + 1e-4) {
    return t;
  }
  return null;
}

/**
 * Compute straight-line distances from an object's bounding box in 4 orthogonal directions
 * (-X, +X, -Y, +Y) to the nearest wall face or other furniture item.
 */
export function computeNearestClearances(
  box: { minX: number; minY: number; maxX: number; maxY: number },
  walls: Wall[],
  furniture: FurnitureItem[],
  ignoreFurnitureId?: string
): ClearanceRay[] {
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;

  const segments: Array<[Point, Point]> = [];
  for (const w of walls) {
    const len = wallLength(w);
    if (len < 1) continue;
    const nx = (-(w.y2 - w.y1) / len) * (w.thickness / 2);
    const ny = ((w.x2 - w.x1) / len) * (w.thickness / 2);
    segments.push([{ x: w.x1 + nx, y: w.y1 + ny }, { x: w.x2 + nx, y: w.y2 + ny }]);
    segments.push([{ x: w.x1 - nx, y: w.y1 - ny }, { x: w.x2 - nx, y: w.y2 - ny }]);
    segments.push([{ x: w.x1 + nx, y: w.y1 + ny }, { x: w.x1 - nx, y: w.y1 - ny }]);
    segments.push([{ x: w.x2 + nx, y: w.y2 + ny }, { x: w.x2 - nx, y: w.y2 - ny }]);
  }
  for (const f of furniture) {
    if (f.id === ignoreFurnitureId) continue;
    const b = getFurnitureAabb(f);
    segments.push([{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }]);
    segments.push([{ x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }]);
    segments.push([{ x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }]);
    segments.push([{ x: b.minX, y: b.maxY }, { x: b.minX, y: b.minY }]);
  }

  const dirs: Array<{ origin: Point; dx: number; dy: number }> = [
    { origin: { x: box.minX, y: cy }, dx: -1, dy: 0 },
    { origin: { x: box.maxX, y: cy }, dx: 1, dy: 0 },
    { origin: { x: cx, y: box.minY }, dx: 0, dy: -1 },
    { origin: { x: cx, y: box.maxY }, dx: 0, dy: 1 },
  ];

  const rays: ClearanceRay[] = [];
  for (const d of dirs) {
    let bestT = Infinity;
    for (const [a, b] of segments) {
      const t = raySegmentHit(d.origin, d.dx, d.dy, a, b);
      if (t !== null && t < bestT) {
        bestT = t;
      }
    }
    if (Number.isFinite(bestT) && bestT > 1 && bestT < 15000) {
      rays.push({
        from: d.origin,
        to: { x: d.origin.x + d.dx * bestT, y: d.origin.y + d.dy * bestT },
        distanceMm: Math.round(bestT),
      });
    }
  }
  return rays;
}

/**
 * Keep doors and windows at their exact physical world position and width
 * when one or more walls are resized or reshaped.
 */
export function recomputeOpeningsForUpdatedWalls(
  prevWalls: Wall[],
  nextWalls: Wall[],
  openings: Opening[]
): Opening[] {
  const prevMap = new Map(prevWalls.map((w) => [w.id, w]));
  const nextMap = new Map(nextWalls.map((w) => [w.id, w]));

  return openings.map((op) => {
    const oldW = prevMap.get(op.wallId);
    const newW = nextMap.get(op.wallId);
    if (!oldW || !newW) return op;
    if (
      oldW.x1 === newW.x1 &&
      oldW.y1 === newW.y1 &&
      oldW.x2 === newW.x2 &&
      oldW.y2 === newW.y2
    ) {
      return op;
    }

    const oldCenter: Point = {
      x: oldW.x1 + (oldW.x2 - oldW.x1) * op.offset,
      y: oldW.y1 + (oldW.y2 - oldW.y1) * op.offset,
    };
    const newLen = wallLength(newW);
    if (newLen < 10) return op;

    const proj = projectPointOnSegment(
      oldCenter,
      { x: newW.x1, y: newW.y1 },
      { x: newW.x2, y: newW.y2 }
    );
    const marginT = Math.min(0.45, (op.width / 2 + 20) / newLen);
    const clampedT = Math.max(marginT, Math.min(1 - marginT, proj.t));
    return { ...op, offset: clampedT };
  });
}

export function getRoomContents(
  room: DetectedRoom,
  furniture: FurnitureItem[],
  labels: TextLabel[]
): { name?: string; items: FurnitureItem[] } {
  const lbl = labels.find((l) => pointInPolygon({ x: l.x, y: l.y }, room.points));
  const items = furniture.filter((f) => pointInPolygon({ x: f.x, y: f.y }, room.points));
  return { name: lbl?.text, items };
}

/**
 * Compute straight-line distances from an opening's edges to the start and end
 * of its host wall (i.e. adjacent corner walls), offset slightly outward for readability.
 */
export function computeOpeningWallDistances(opening: Opening, wall: Wall): ClearanceRay[] {
  const len = wallLength(wall);
  if (len < 10) return [];
  const g = getOpeningWorldGeometry(opening, wall);
  const centerDist = opening.offset * len;
  const halfW = opening.width / 2;
  const leftDist = Math.max(0, Math.round(centerDist - halfW));
  const rightDist = Math.max(0, Math.round(len - (centerDist + halfW)));

  const offsetMag = wall.thickness / 2 + 190;
  const ox = g.nx * offsetMag;
  const oy = g.ny * offsetMag;

  const rays: ClearanceRay[] = [];
  if (leftDist > 10) {
    rays.push({
      from: { x: wall.x1 + ox, y: wall.y1 + oy },
      to: { x: g.p1.x + ox, y: g.p1.y + oy },
      distanceMm: leftDist,
    });
  }
  if (rightDist > 10) {
    rays.push({
      from: { x: g.p2.x + ox, y: g.p2.y + oy },
      to: { x: wall.x2 + ox, y: wall.y2 + oy },
      distanceMm: rightDist,
    });
  }
  return rays;
}

/**
 * Keep doors and windows at their exact physical world position and width
 * when one or more walls are resized or reshaped.
 */
export function recomputeOpeningsForUpdatedWalls(
  prevWalls: Wall[],
  nextWalls: Wall[],
  openings: Opening[]
): Opening[] {
  const prevMap = new Map(prevWalls.map((w) => [w.id, w]));
  const nextMap = new Map(nextWalls.map((w) => [w.id, w]));

  return openings.map((op) => {
    const oldW = prevMap.get(op.wallId);
    const newW = nextMap.get(op.wallId);
    if (!oldW || !newW) return op;
    if (
      oldW.x1 === newW.x1 &&
      oldW.y1 === newW.y1 &&
      oldW.x2 === newW.x2 &&
      oldW.y2 === newW.y2
    ) {
      return op;
    }

    const oldCenter: Point = {
      x: oldW.x1 + (oldW.x2 - oldW.x1) * op.offset,
      y: oldW.y1 + (oldW.y2 - oldW.y1) * op.offset,
    };
    const newLen = wallLength(newW);
    if (newLen < 10) return op;

    const proj = projectPointOnSegment(
      oldCenter,
      { x: newW.x1, y: newW.y1 },
      { x: newW.x2, y: newW.y2 }
    );
    const marginT = Math.min(0.45, (op.width / 2 + 20) / newLen);
    const clampedT = Math.max(marginT, Math.min(1 - marginT, proj.t));
    return { ...op, offset: clampedT };
  });
}

/**
 * Collect automatic clearance/wall-length rays for export based on ExportOptions.
 */
export function collectAutoDimensionRays(
  walls: Wall[],
  openings: Opening[],
  furniture: FurnitureItem[],
  opts: {
    showWallLengths: boolean;
    showFurnitureClearances: boolean;
    showOpeningDistances: boolean;
  }
): ClearanceRay[] {
  const rays: ClearanceRay[] = [];

  if (opts.showWallLengths) {
    for (const w of walls) {
      const len = wallLength(w);
      if (len < 50) continue;
      const nx = (-(w.y2 - w.y1) / len) * (w.thickness / 2 + 240);
      const ny = ((w.x2 - w.x1) / len) * (w.thickness / 2 + 240);
      rays.push({
        from: { x: w.x1 + nx, y: w.y1 + ny },
        to: { x: w.x2 + nx, y: w.y2 + ny },
        distanceMm: Math.round(len),
      });
    }
  }

  if (opts.showOpeningDistances) {
    for (const op of openings) {
      const w = walls.find((x) => x.id === op.wallId);
      if (w) {
        rays.push(...computeOpeningWallDistances(op, w));
      }
    }
  }

  if (opts.showFurnitureClearances) {
    for (const f of furniture) {
      rays.push(...computeNearestClearances(getFurnitureAabb(f), walls, furniture, f.id));
    }
  }

  return rays;
}

/**
 * Keep doors and windows at their exact physical world position and width
 * when one or more walls are resized or reshaped.
 */
export function recomputeOpeningsForUpdatedWalls(
  prevWalls: Wall[],
  nextWalls: Wall[],
  openings: Opening[]
): Opening[] {
  const prevMap = new Map(prevWalls.map((w) => [w.id, w]));
  const nextMap = new Map(nextWalls.map((w) => [w.id, w]));

  return openings.map((op) => {
    const oldW = prevMap.get(op.wallId);
    const newW = nextMap.get(op.wallId);
    if (!oldW || !newW) return op;
    if (
      oldW.x1 === newW.x1 &&
      oldW.y1 === newW.y1 &&
      oldW.x2 === newW.x2 &&
      oldW.y2 === newW.y2
    ) {
      return op;
    }

    const oldCenter: Point = {
      x: oldW.x1 + (oldW.x2 - oldW.x1) * op.offset,
      y: oldW.y1 + (oldW.y2 - oldW.y1) * op.offset,
    };
    const newLen = wallLength(newW);
    if (newLen < 10) return op;

    const proj = projectPointOnSegment(
      oldCenter,
      { x: newW.x1, y: newW.y1 },
      { x: newW.x2, y: newW.y2 }
    );
    const marginT = Math.min(0.45, (op.width / 2 + 20) / newLen);
    const clampedT = Math.max(marginT, Math.min(1 - marginT, proj.t));
    return { ...op, offset: clampedT };
  });
}

/**
 * Compute automatic straight-line dimension rays between all furniture objects
 * and nearest walls, deduplicating overlapping opposing rays.
 */
export function computeAllObjectClearances(
  walls: Wall[],
  furniture: FurnitureItem[]
): ClearanceRay[] {
  const rays: ClearanceRay[] = [];
  const seen = new Set<string>();

  for (const f of furniture) {
    const fRays = computeNearestClearances(getFurnitureAabb(f), walls, furniture, f.id);
    for (const r of fRays) {
      // Only show practical clearances up to 3.5m so canvas stays clean
      if (r.distanceMm > 3500) continue;
      const ax = Math.round(r.from.x / 20);
      const ay = Math.round(r.from.y / 20);
      const bx = Math.round(r.to.x / 20);
      const by = Math.round(r.to.y / 20);
      const k1 = `${ax},${ay}-${bx},${by}`;
      const k2 = `${bx},${by}-${ax},${ay}`;
      if (seen.has(k1) || seen.has(k2)) continue;
      seen.add(k1);
      rays.push(r);
    }
  }

  return rays;
}

/**
 * Keep doors and windows at their exact physical world position and width
 * when one or more walls are resized or reshaped.
 */
export function recomputeOpeningsForUpdatedWalls(
  prevWalls: Wall[],
  nextWalls: Wall[],
  openings: Opening[]
): Opening[] {
  const prevMap = new Map(prevWalls.map((w) => [w.id, w]));
  const nextMap = new Map(nextWalls.map((w) => [w.id, w]));

  return openings.map((op) => {
    const oldW = prevMap.get(op.wallId);
    const newW = nextMap.get(op.wallId);
    if (!oldW || !newW) return op;
    if (
      oldW.x1 === newW.x1 &&
      oldW.y1 === newW.y1 &&
      oldW.x2 === newW.x2 &&
      oldW.y2 === newW.y2
    ) {
      return op;
    }

    const oldCenter: Point = {
      x: oldW.x1 + (oldW.x2 - oldW.x1) * op.offset,
      y: oldW.y1 + (oldW.y2 - oldW.y1) * op.offset,
    };
    const newLen = wallLength(newW);
    if (newLen < 10) return op;

    const proj = projectPointOnSegment(
      oldCenter,
      { x: newW.x1, y: newW.y1 },
      { x: newW.x2, y: newW.y2 }
    );
    const marginT = Math.min(0.45, (op.width / 2 + 20) / newLen);
    const clampedT = Math.max(marginT, Math.min(1 - marginT, proj.t));
    return { ...op, offset: clampedT };
  });
}
