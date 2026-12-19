import { DetectedRoom, FurnitureItem, LedStrip, Opening, Point, TextLabel, UnitSystem, Wall } from '../types/cad';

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
    strictAngleLock?: boolean;
  }
): SnapResult {
  const guides: Array<{ from: Point; to: Point }> = [];

  // 0. Strict 45° / 90° angle lock relative to anchor (e.g. Ctrl held while drawing wall)
  if (options.strictAngleLock && options.orthoAnchor) {
    const dx = raw.x - options.orthoAnchor.x;
    const dy = raw.y - options.orthoAnchor.y;
    let len = Math.hypot(dx, dy);
    if (len < 1) {
      return { point: { ...options.orthoAnchor }, snappedTo: 'ortho', guides };
    }
    if (options.snapGrid && options.gridSizeMm > 0) {
      len = Math.round(len / options.gridSizeMm) * options.gridSizeMm;
    }
    const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const point = {
      x: Math.round(options.orthoAnchor.x + Math.cos(snappedAngle) * len),
      y: Math.round(options.orthoAnchor.y + Math.sin(snappedAngle) * len),
    };
    return { point, snappedTo: 'ortho', guides };
  }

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

function segmentIntersectionT(
  a: Point,
  b: Point,
  c: Point,
  d: Point
): { t: number; u: number } | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-6) return null;
  const qpx = c.x - a.x;
  const qpy = c.y - a.y;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t > 0.005 && t < 0.995 && u > 0.005 && u < 0.995) {
    return { t, u };
  }
  return null;
}

export interface SplitWallSegment {
  wallId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
}

/**
 * Split walls at all T-junctions (endpoints of other walls) and crossings
 * so each sub-segment has its own exact length and room boundary edge.
 */
export function getSplitWallSegments(walls: Wall[], tol = 30): SplitWallSegment[] {
  const segments: SplitWallSegment[] = [];
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const a = { x: w.x1, y: w.y1 };
    const b = { x: w.x2, y: w.y2 };
    const ts: number[] = [0, 1];

    for (let j = 0; j < walls.length; j++) {
      if (i === j) continue;
      const other = walls[j];
      const c = { x: other.x1, y: other.y1 };
      const d = { x: other.x2, y: other.y2 };

      for (const ep of [c, d]) {
        const proj = projectPointOnSegment(ep, a, b);
        if (proj.distance <= tol && proj.t > 0.005 && proj.t < 0.995) {
          ts.push(proj.t);
        }
      }

      const hit = segmentIntersectionT(a, b, c, d);
      if (hit) ts.push(hit.t);
    }

    ts.sort((x, y) => x - y);
    for (let k = 0; k < ts.length - 1; k++) {
      if (ts[k + 1] - ts[k] < 1e-4) continue;
      const p1 = { x: a.x + (b.x - a.x) * ts[k], y: a.y + (b.y - a.y) * ts[k] };
      const p2 = { x: a.x + (b.x - a.x) * ts[k + 1], y: a.y + (b.y - a.y) * ts[k + 1] };
      if (dist(p1, p2) < 50) continue;
      segments.push({
        wallId: w.id,
        x1: Math.round(p1.x),
        y1: Math.round(p1.y),
        x2: Math.round(p2.x),
        y2: Math.round(p2.y),
        thickness: w.thickness,
      });
    }
  }
  return segments;
}

/**
 * Minimal cycle basis / planar face finder for closed rooms formed by walls.
 * Splits walls at T-junctions and intersections so adjacent rooms never merge.
 */
export function detectRooms(walls: Wall[]): DetectedRoom[] {
  if (walls.length < 3) return [];

  const TOL = 30; // mm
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

  for (const seg of getSplitWallSegments(walls, TOL)) {
    const u = findOrAddNode({ x: seg.x1, y: seg.y1 });
    const v = findOrAddNode({ x: seg.x2, y: seg.y2 });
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

        // Pick next edge making the tightest clockwise turn in Y-down screen coords
        // (largest delta in (0, 2π), falling back to U-turn 2π only for dead-ends)
        let chosen = nextList[0];
        let bestDelta = -1;
        for (const candidate of nextList) {
          let delta = candidate.angle - incomingAngle;
          while (delta <= 1e-6) delta += Math.PI * 2;
          const score = delta >= Math.PI * 2 - 1e-5 ? 0 : delta;
          if (score > bestDelta) {
            bestDelta = score;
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
  _furniture: FurnitureItem[] = [],
  _ignoreFurnitureId?: string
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

  // Also check shortest perpendicular distance to any angled wall face
  let closestDist = Infinity;
  let closestRay: ClearanceRay | null = null;
  for (const [a, b] of segments) {
    const proj = projectPointOnSegment({ x: cx, y: cy }, a, b);
    if (proj.distance > 1 && proj.distance < closestDist) {
      // Measure from box edge along direction to wall point
      const dx = proj.point.x - cx;
      const dy = proj.point.y - cy;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len;
      const uy = dy / len;
      const hw = (box.maxX - box.minX) / 2;
      const hh = (box.maxY - box.minY) / 2;
      const edgeT = Math.min(
        Math.abs(ux) > 1e-4 ? hw / Math.abs(ux) : Infinity,
        Math.abs(uy) > 1e-4 ? hh / Math.abs(uy) : Infinity
      );
      const clearDist = Math.max(0, len - edgeT);
      if (clearDist > 1 && clearDist < 15000 && clearDist < closestDist) {
        closestDist = clearDist;
        closestRay = {
          from: { x: cx + ux * edgeT, y: cy + uy * edgeT },
          to: proj.point,
          distanceMm: Math.round(clearDist),
        };
      }
    }
  }
  if (
    closestRay &&
    !rays.some((r) => Math.abs(r.distanceMm - closestRay!.distanceMm) < 25)
  ) {
    rays.push(closestRay);
  }

  return rays;
}

export function getRoomContents(
  room: DetectedRoom,
  furniture: FurnitureItem[],
  labels: TextLabel[],
  ledStrips: LedStrip[] = [],
  walls: Wall[] = [],
  openings: Opening[] = []
): { name?: string; items: FurnitureItem[]; ledStrips: LedStrip[]; openings: Opening[] } {
  const lbl = labels.find((l) => pointInPolygon({ x: l.x, y: l.y }, room.points));
  const items = furniture.filter((f) => pointInPolygon({ x: f.x, y: f.y }, room.points));
  const leds = ledStrips.filter((s) => s.points.some((pt) => pointInPolygon(pt, room.points)));
  const roomOpenings = openings.filter((op) => {
    const w = walls.find((x) => x.id === op.wallId);
    if (!w) return false;
    const g = getOpeningWorldGeometry(op, w);
    const probeA = { x: g.cx + g.nx * 250, y: g.cy + g.ny * 250 };
    const probeB = { x: g.cx - g.nx * 250, y: g.cy - g.ny * 250 };
    return pointInPolygon(probeA, room.points) || pointInPolygon(probeB, room.points);
  });
  return { name: lbl?.text, items, ledStrips: leds, openings: roomOpenings };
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
    for (const seg of getSplitWallSegments(walls)) {
      const len = wallLength(seg);
      if (len < 50) continue;
      const nx = (-(seg.y2 - seg.y1) / len) * (seg.thickness / 2 + 240);
      const ny = ((seg.x2 - seg.x1) / len) * (seg.thickness / 2 + 240);
      rays.push({
        from: { x: seg.x1 + nx, y: seg.y1 + ny },
        to: { x: seg.x2 + nx, y: seg.y2 + ny },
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

export interface ExteriorGostDimension {
  p1: Point;
  p2: Point;
  ext1Start: Point;
  ext1End: Point;
  ext2Start: Point;
  ext2End: Point;
  distanceMm: number;
  angleRad: number;
  isOrtho: boolean;
  kind: 'wall' | 'opening_chain';
}

/**
 * Compute GOST 21.501 exterior dimension lines placed completely outside the floor plan bounds.
 * Staggers parallel walls into clean tiers with extension lines.
 */
export function computeExteriorGostDimensions(
  walls: Wall[],
  openings: Opening[] = [],
  opts: { includeWalls?: boolean; includeOpeningChains?: boolean } = {}
): ExteriorGostDimension[] {
  const includeWalls = opts.includeWalls ?? true;
  const includeOpeningChains = opts.includeOpeningChains ?? false;
  if ((!includeWalls && !includeOpeningChains) || walls.length === 0) return [];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of walls) {
    const pad = w.thickness / 2;
    minX = Math.min(minX, w.x1 - pad, w.x2 - pad);
    minY = Math.min(minY, w.y1 - pad, w.y2 - pad);
    maxX = Math.max(maxX, w.x1 + pad, w.x2 + pad);
    maxY = Math.max(maxY, w.y1 + pad, w.y2 + pad);
  }
  if (!Number.isFinite(minX)) return [];
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const segments = getSplitWallSegments(walls).filter((w) => wallLength(w) >= 100);
  const result: ExteriorGostDimension[] = [];
  const overhang = 110;
  const baseGap = 460;
  const tierStep = 360;

  // Group horizontal & vertical walls by side (top, bottom, left, right)
  type SideKey = 'top' | 'bottom' | 'left' | 'right';
  const buckets: Record<SideKey, Array<{ w: SplitWallSegment; pos: number }>> = {
    top: [],
    bottom: [],
    left: [],
    right: [],
  };
  const angledWalls: SplitWallSegment[] = [];

  for (const w of segments) {
    const dx = w.x2 - w.x1;
    const dy = w.y2 - w.y1;
    const len = Math.hypot(dx, dy);
    const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const mod90 = deg % 90;
    const isOrtho = mod90 < 1.5 || Math.abs(mod90 - 90) < 1.5;
    if (!isOrtho) {
      angledWalls.push(w);
      continue;
    }
    const mx = (w.x1 + w.x2) / 2;
    const my = (w.y1 + w.y2) / 2;
    if (Math.abs(dx) >= Math.abs(dy)) {
      if (my <= centerY) buckets.top.push({ w, pos: my });
      else buckets.bottom.push({ w, pos: my });
    } else {
      if (mx <= centerX) buckets.left.push({ w, pos: mx });
      else buckets.right.push({ w, pos: mx });
    }
    void len;
  }

  // Sort outermost first so outer perimeter walls sit closest to the plan, inner walls further out
  buckets.top.sort((a, b) => a.pos - b.pos);
  buckets.bottom.sort((a, b) => b.pos - a.pos);
  buckets.left.sort((a, b) => a.pos - b.pos);
  buckets.right.sort((a, b) => b.pos - a.pos);

  const emitSpan = (
    a: Point,
    b: Point,
    dimCoord: number,
    axis: 'h' | 'v',
    dirSign: -1 | 1,
    kind: 'wall' | 'opening_chain'
  ) => {
    const d = axis === 'h' ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y);
    if (d < 40) return;
    if (axis === 'h') {
      const x1 = Math.min(a.x, b.x);
      const x2 = Math.max(a.x, b.x);
      const p1 = { x: x1, y: dimCoord };
      const p2 = { x: x2, y: dimCoord };
      const aPt = a.x <= b.x ? a : b;
      const bPt = a.x <= b.x ? b : a;
      result.push({
        p1,
        p2,
        ext1Start: aPt,
        ext1End: { x: x1, y: dimCoord + dirSign * overhang },
        ext2Start: bPt,
        ext2End: { x: x2, y: dimCoord + dirSign * overhang },
        distanceMm: Math.round(d),
        angleRad: 0,
        isOrtho: true,
        kind,
      });
    } else {
      const y1 = Math.min(a.y, b.y);
      const y2 = Math.max(a.y, b.y);
      const p1 = { x: dimCoord, y: y1 };
      const p2 = { x: dimCoord, y: y2 };
      const aPt = a.y <= b.y ? a : b;
      const bPt = a.y <= b.y ? b : a;
      result.push({
        p1,
        p2,
        ext1Start: aPt,
        ext1End: { x: dimCoord + dirSign * overhang, y: y1 },
        ext2Start: bPt,
        ext2End: { x: dimCoord + dirSign * overhang, y: y2 },
        distanceMm: Math.round(d),
        angleRad: -Math.PI / 2,
        isOrtho: true,
        kind,
      });
    }
  };

  const processBucket = (side: SideKey) => {
    const list = buckets[side];
    if (list.length === 0) return;
    const axis: 'h' | 'v' = side === 'top' || side === 'bottom' ? 'h' : 'v';
    const dirSign: -1 | 1 = side === 'top' || side === 'left' ? -1 : 1;
    const baseEdge =
      side === 'top' ? minY : side === 'bottom' ? maxY : side === 'left' ? minX : maxX;

    // Assign tiers by distinct wall coordinate (collinear walls share the same tier!)
    const coordTiers: number[] = [];
    for (const item of list) {
      let tierIdx = coordTiers.findIndex((c) => Math.abs(c - item.pos) < 80);
      if (tierIdx === -1) {
        tierIdx = coordTiers.length;
        coordTiers.push(item.pos);
      }
      const w = item.w;
      const tierOffset = baseGap + tierIdx * tierStep;
      const dimCoord = baseEdge + dirSign * tierOffset;

      if (includeWalls) {
        emitSpan({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }, dimCoord, axis, dirSign, 'wall');
      }

      if (includeOpeningChains) {
        // Find openings on the parent wall that fall within this segment
        const segLen = wallLength(w);
        const ux = (w.x2 - w.x1) / segLen;
        const uy = (w.y2 - w.y1) / segLen;
        const wallOps = openings.filter((o) => {
          const pw = walls.find((x) => x.id === o.wallId);
          if (!pw) return false;
          const g = getOpeningWorldGeometry(o, pw);
          const proj = projectPointOnSegment({ x: g.cx, y: g.cy }, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
          return proj.distance < 30 && proj.t > 0.01 && proj.t < 0.99;
        });
        if (wallOps.length > 0) {
          const cuts: number[] = [0];
          for (const o of wallOps) {
            const pw = walls.find((x) => x.id === o.wallId)!;
            const g = getOpeningWorldGeometry(o, pw);
            const t1 = ((g.p1.x - w.x1) * ux + (g.p1.y - w.y1) * uy);
            const t2 = ((g.p2.x - w.x1) * ux + (g.p2.y - w.y1) * uy);
            cuts.push(Math.max(0, Math.min(segLen, Math.min(t1, t2))));
            cuts.push(Math.max(0, Math.min(segLen, Math.max(t1, t2))));
          }
          cuts.push(segLen);
          cuts.sort((a, b) => a - b);
          const chainCoord = baseEdge + dirSign * (tierOffset - 230);
          for (let k = 0; k < cuts.length - 1; k++) {
            const aPt = { x: w.x1 + ux * cuts[k], y: w.y1 + uy * cuts[k] };
            const bPt = { x: w.x1 + ux * cuts[k + 1], y: w.y1 + uy * cuts[k + 1] };
            emitSpan(aPt, bPt, chainCoord, axis, dirSign, 'opening_chain');
          }
        }
      }
    }
  };

  processBucket('top');
  processBucket('bottom');
  processBucket('left');
  processBucket('right');

  // Non-orthogonal (angled) walls: project outward normal beyond bounding box
  if (includeWalls) {
    for (const w of angledWalls) {
      const len = wallLength(w);
      const angleRad = Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
      let nx = -(w.y2 - w.y1) / len;
      let ny = (w.x2 - w.x1) / len;
      const mx = (w.x1 + w.x2) / 2;
      const my = (w.y1 + w.y2) / 2;
      if (nx * (mx - centerX) + ny * (my - centerY) < 0) {
        nx = -nx;
        ny = -ny;
      }
      // Compute distance along (nx, ny) to clear the plan bounding box + baseGap
      const txBox = nx > 1e-4 ? (maxX - mx) / nx : nx < -1e-4 ? (minX - mx) / nx : 0;
      const tyBox = ny > 1e-4 ? (maxY - my) / ny : ny < -1e-4 ? (minY - my) / ny : 0;
      const outDist = Math.max(w.thickness / 2 + baseGap, Math.min(Math.max(txBox, 0), Math.max(tyBox, 0)) + baseGap);
      const p1 = { x: w.x1 + nx * outDist, y: w.y1 + ny * outDist };
      const p2 = { x: w.x2 + nx * outDist, y: w.y2 + ny * outDist };
      result.push({
        p1,
        p2,
        ext1Start: { x: w.x1, y: w.y1 },
        ext1End: { x: p1.x + nx * overhang, y: p1.y + ny * overhang },
        ext2Start: { x: w.x2, y: w.y2 },
        ext2End: { x: p2.x + nx * overhang, y: p2.y + ny * overhang },
        distanceMm: Math.round(len),
        angleRad,
        isOrtho: false,
        kind: 'wall',
      });
    }
  }

  return result;
}
