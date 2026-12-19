import { DetectedRoom, Opening, Point, UnitSystem, Wall } from '../types/cad';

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

/** Snap a point to existing wall endpoints, grid, or orthogonal axis from anchor */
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
): { point: Point; snappedTo: 'endpoint' | 'ortho' | 'grid' | 'none' } {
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
      return { point: best, snappedTo: 'endpoint' };
    }
  }

  let candidate = { ...raw };
  let snappedTo: 'endpoint' | 'ortho' | 'grid' | 'none' = 'none';

  // 2. Orthogonal / 45-deg snap relative to anchor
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

  // 3. Grid snap
  if (options.snapGrid) {
    const g = options.gridSizeMm;
    candidate = {
      x: Math.round(candidate.x / g) * g,
      y: Math.round(candidate.y / g) * g,
    };
    if (snappedTo === 'none') snappedTo = 'grid';
  }

  return { point: candidate, snappedTo };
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
