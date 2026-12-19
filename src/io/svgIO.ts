import { DEFAULT_EXPORT_OPTIONS, DetectedRoom, ExportOptions, FloorPlanState, Point, TextLabel, Wall } from '../types/cad';
import { collectAutoDimensionRays, computeExteriorGostDimensions, formatArea, formatLength, getOpeningWorldGeometry, uid, wallLength } from '../utils/geometry';

function computeBounds(plan: FloorPlanState, margin = 800) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const expand = (x: number, y: number, pad = 0) => {
    if (x - pad < minX) minX = x - pad;
    if (y - pad < minY) minY = y - pad;
    if (x + pad > maxX) maxX = x + pad;
    if (y + pad > maxY) maxY = y + pad;
  };

  for (const w of plan.walls) {
    expand(w.x1, w.y1, w.thickness);
    expand(w.x2, w.y2, w.thickness);
  }
  for (const f of plan.furniture) {
    const r = Math.max(f.width, f.depth);
    expand(f.x, f.y, r);
  }
  for (const d of plan.dimensions) {
    expand(d.x1, d.y1, Math.abs(d.offset) + 300);
    expand(d.x2, d.y2, Math.abs(d.offset) + 300);
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, width: 10000, height: 8000 };
  }
  return {
    minX: minX - margin,
    minY: minY - margin,
    width: maxX - minX + margin * 2,
    height: maxY - minY + margin * 2,
  };
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportToSvg(
  plan: FloorPlanState,
  options: ExportOptions = DEFAULT_EXPORT_OPTIONS,
  rooms: DetectedRoom[] = []
): string {
  const outside = options.dimensionsOutsidePlan ?? true;
  const b = computeBounds(plan, outside ? 1600 : 800);
  const lines: string[] = [];
  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.minX.toFixed(1)} ${b.minY.toFixed(1)} ${b.width.toFixed(1)} ${b.height.toFixed(1)}" width="${(b.width / 10).toFixed(1)}mm" height="${(b.height / 10).toFixed(1)}mm">`
  );
  lines.push(`  <rect x="${b.minX}" y="${b.minY}" width="${b.width}" height="${b.height}" fill="#ffffff"/>`);

  // Walls
  if (options.showWalls) {
    lines.push(`  <g id="walls" stroke="#1e293b" stroke-linecap="square">`);
    for (const w of plan.walls) {
      lines.push(
        `    <line x1="${w.x1.toFixed(1)}" y1="${w.y1.toFixed(1)}" x2="${w.x2.toFixed(1)}" y2="${w.y2.toFixed(1)}" stroke-width="${w.thickness.toFixed(1)}"/>`
      );
    }
    lines.push(`  </g>`);
  }

  // Openings (doors & windows)
  if (options.showOpenings) {
    lines.push(`  <g id="openings">`);
    for (const op of plan.openings) {
      const wall = plan.walls.find((w) => w.id === op.wallId);
      if (!wall) continue;
      const g = getOpeningWorldGeometry(op, wall);
      lines.push(
        `    <line x1="${g.p1.x.toFixed(1)}" y1="${g.p1.y.toFixed(1)}" x2="${g.p2.x.toFixed(1)}" y2="${g.p2.y.toFixed(1)}" stroke="#ffffff" stroke-width="${(wall.thickness + 8).toFixed(1)}"/>`
      );
      if (op.type === 'window') {
        lines.push(
          `    <line x1="${g.p1.x.toFixed(1)}" y1="${g.p1.y.toFixed(1)}" x2="${g.p2.x.toFixed(1)}" y2="${g.p2.y.toFixed(1)}" stroke="#0284c7" stroke-width="${Math.max(30, wall.thickness * 0.35).toFixed(1)}"/>`
        );
      } else {
        const hinge = op.flipHinge ? g.p2 : g.p1;
        const tip = op.flipHinge ? g.p1 : g.p2;
        const openEnd: Point = {
          x: hinge.x + g.nx * op.width * op.swingDir,
          y: hinge.y + g.ny * op.width * op.swingDir,
        };
        lines.push(
          `    <line x1="${hinge.x.toFixed(1)}" y1="${hinge.y.toFixed(1)}" x2="${openEnd.x.toFixed(1)}" y2="${openEnd.y.toFixed(1)}" stroke="#0f172a" stroke-width="35"/>`
        );
        const sweep = op.flipHinge
          ? op.swingDir === 1 ? 0 : 1
          : op.swingDir === 1 ? 1 : 0;
        lines.push(
          `    <path d="M ${tip.x.toFixed(1)} ${tip.y.toFixed(1)} A ${op.width.toFixed(1)} ${op.width.toFixed(1)} 0 0 ${sweep} ${openEnd.x.toFixed(1)} ${openEnd.y.toFixed(1)}" fill="none" stroke="#64748b" stroke-width="20" stroke-dasharray="60 40"/>`
        );
      }
    }
    lines.push(`  </g>`);
  }

  // Furniture
  if (options.showFurniture) {
    lines.push(`  <g id="furniture" fill="#f1f5f9" stroke="#475569" stroke-width="25">`);
    for (const f of plan.furniture) {
      lines.push(
        `    <g transform="translate(${f.x.toFixed(1)} ${f.y.toFixed(1)}) rotate(${f.rotation.toFixed(1)})">`
      );
      if (f.symbol === 'table_round' || f.symbol === 'custom_round') {
        lines.push(`      <ellipse cx="0" cy="0" rx="${(f.width / 2).toFixed(1)}" ry="${(f.depth / 2).toFixed(1)}"/>`);
      } else {
        lines.push(
          `      <rect x="${(-f.width / 2).toFixed(1)}" y="${(-f.depth / 2).toFixed(1)}" width="${f.width.toFixed(1)}" height="${f.depth.toFixed(1)}" rx="30"/>`
        );
      }
      lines.push(
        `      <text x="0" y="45" text-anchor="middle" font-family="sans-serif" font-size="130" fill="#334155" stroke="none">${escapeXml(f.label)}</text>`
      );
      lines.push(`    </g>`);
    }
    lines.push(`  </g>`);
  }

  // Dimensions (manual + exterior GOST + auto)
  const extDims = outside
    ? computeExteriorGostDimensions(plan.walls, plan.openings, {
        includeWalls: options.showWallLengths,
        includeOpeningChains: options.showOpeningDistances,
      })
    : [];
  const autoRays = collectAutoDimensionRays(plan.walls, plan.openings, plan.furniture, {
    ...options,
    showWallLengths: outside ? false : options.showWallLengths,
    showOpeningDistances: outside ? false : options.showOpeningDistances,
  });
  if (options.showManualDimensions || autoRays.length > 0 || extDims.length > 0) {
    lines.push(`  <g id="dimensions" stroke="#0f172a" fill="#0f172a" font-family="sans-serif" font-size="160">`);
    for (const d of extDims) {
      lines.push(`    <line x1="${d.ext1Start.x.toFixed(1)}" y1="${d.ext1Start.y.toFixed(1)}" x2="${d.ext1End.x.toFixed(1)}" y2="${d.ext1End.y.toFixed(1)}" stroke="#64748b" stroke-width="10"/>`);
      lines.push(`    <line x1="${d.ext2Start.x.toFixed(1)}" y1="${d.ext2Start.y.toFixed(1)}" x2="${d.ext2End.x.toFixed(1)}" y2="${d.ext2End.y.toFixed(1)}" stroke="#64748b" stroke-width="10"/>`);
      lines.push(`    <line x1="${d.p1.x.toFixed(1)}" y1="${d.p1.y.toFixed(1)}" x2="${d.p2.x.toFixed(1)}" y2="${d.p2.y.toFixed(1)}" stroke="#0f172a" stroke-width="16"/>`);
      const dx = d.p2.x - d.p1.x;
      const dy = d.p2.y - d.p1.y;
      const segLen = Math.hypot(dx, dy);
      if (segLen > 1) {
        const ux = dx / segLen;
        const uy = dy / segLen;
        const txVec = (ux - uy) * 45;
        const tyVec = (ux + uy) * 45;
        lines.push(`    <line x1="${(d.p1.x - txVec).toFixed(1)}" y1="${(d.p1.y - tyVec).toFixed(1)}" x2="${(d.p1.x + txVec).toFixed(1)}" y2="${(d.p1.y + tyVec).toFixed(1)}" stroke="#0f172a" stroke-width="24"/>`);
        lines.push(`    <line x1="${(d.p2.x - txVec).toFixed(1)}" y1="${(d.p2.y - tyVec).toFixed(1)}" x2="${(d.p2.x + txVec).toFixed(1)}" y2="${(d.p2.y + tyVec).toFixed(1)}" stroke="#0f172a" stroke-width="24"/>`);
      }
      let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (angleDeg > 90 || angleDeg <= -90) angleDeg += 180;
      const mx = (d.p1.x + d.p2.x) / 2;
      const my = (d.p1.y + d.p2.y) / 2;
      const label = options.gostMode ? String(d.distanceMm) : formatLength(d.distanceMm, plan.units);
      lines.push(
        `    <text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" transform="rotate(${angleDeg.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}) translate(0 -55)" text-anchor="middle" stroke="none" font-size="${d.kind === 'wall' ? 155 : 135}">${escapeXml(label)}</text>`
      );
    }
    if (options.showManualDimensions) {
      for (const d of plan.dimensions) {
        const len = wallLength(d);
        if (len < 1) continue;
        const ux = (d.x2 - d.x1) / len;
        const uy = (d.y2 - d.y1) / len;
        const nx = -uy;
        const ny = ux;
        const ax = d.x1 + nx * d.offset;
        const ay = d.y1 + ny * d.offset;
        const bx = d.x2 + nx * d.offset;
        const by = d.y2 + ny * d.offset;
        lines.push(`    <line x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke-width="20"/>`);
        lines.push(`    <line x1="${d.x1.toFixed(1)}" y1="${d.y1.toFixed(1)}" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}" stroke-width="12" stroke-dasharray="40 30"/>`);
        lines.push(`    <line x1="${d.x2.toFixed(1)}" y1="${d.y2.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke-width="12" stroke-dasharray="40 30"/>`);
        lines.push(
          `    <text x="${((ax + bx) / 2).toFixed(1)}" y="${((ay + by) / 2 - 60).toFixed(1)}" text-anchor="middle" stroke="none">${escapeXml(formatLength(len, plan.units))}</text>`
        );
      }
    }
    for (const r of autoRays) {
      lines.push(
        `    <line x1="${r.from.x.toFixed(1)}" y1="${r.from.y.toFixed(1)}" x2="${r.to.x.toFixed(1)}" y2="${r.to.y.toFixed(1)}" stroke="#d97706" stroke-width="14" stroke-dasharray="50 35"/>`
      );
      lines.push(
        `    <text x="${((r.from.x + r.to.x) / 2).toFixed(1)}" y="${((r.from.y + r.to.y) / 2 - 45).toFixed(1)}" text-anchor="middle" fill="#d97706" stroke="none" font-size="135">${escapeXml(formatLength(r.distanceMm, plan.units))}</text>`
      );
    }
    lines.push(`  </g>`);
  }

  // Labels & Room Areas
  if (options.showLabels || (options.showRooms && rooms.length > 0)) {
    lines.push(`  <g id="labels" fill="#0f172a" font-family="sans-serif" font-size="220" font-weight="600">`);
    if (options.showLabels) {
      for (const l of plan.labels) {
        lines.push(`    <text x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}" text-anchor="middle">${escapeXml(l.text)}</text>`);
      }
    }
    if (options.showRooms) {
      for (const r of rooms) {
        lines.push(
          `    <text x="${r.centroid.x.toFixed(1)}" y="${(r.centroid.y + 220).toFixed(1)}" text-anchor="middle" fill="#0369a1" font-size="170">${escapeXml(formatArea(r.areaSqM, plan.units))}</text>`
        );
      }
    }
    lines.push(`  </g>`);
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}

function parseSvgPathToSegments(d: string): Array<[Point, Point]> {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];
  const segs: Array<[Point, Point]> = [];
  let i = 0;
  let cmd = 'M';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const nextNum = () => parseFloat(tokens[i++] ?? '0');

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        if (Math.hypot(sx - cx, sy - cy) > 1e-3) {
          segs.push([{ x: cx, y: cy }, { x: sx, y: sy }]);
        }
        cx = sx;
        cy = sy;
      }
      continue;
    }
    switch (cmd) {
      case 'M': {
        cx = nextNum();
        cy = nextNum();
        sx = cx;
        sy = cy;
        cmd = 'L';
        break;
      }
      case 'm': {
        cx += nextNum();
        cy += nextNum();
        sx = cx;
        sy = cy;
        cmd = 'l';
        break;
      }
      case 'L': {
        const nx = nextNum();
        const ny = nextNum();
        segs.push([{ x: cx, y: cy }, { x: nx, y: ny }]);
        cx = nx;
        cy = ny;
        break;
      }
      case 'l': {
        const nx = cx + nextNum();
        const ny = cy + nextNum();
        segs.push([{ x: cx, y: cy }, { x: nx, y: ny }]);
        cx = nx;
        cy = ny;
        break;
      }
      case 'H': {
        const nx = nextNum();
        segs.push([{ x: cx, y: cy }, { x: nx, y: cy }]);
        cx = nx;
        break;
      }
      case 'h': {
        const nx = cx + nextNum();
        segs.push([{ x: cx, y: cy }, { x: nx, y: cy }]);
        cx = nx;
        break;
      }
      case 'V': {
        const ny = nextNum();
        segs.push([{ x: cx, y: cy }, { x: cx, y: ny }]);
        cy = ny;
        break;
      }
      case 'v': {
        const ny = cy + nextNum();
        segs.push([{ x: cx, y: cy }, { x: cx, y: ny }]);
        cy = ny;
        break;
      }
      default: {
        // Skip unsupported curve args safely
        i++;
        break;
      }
    }
  }
  return segs;
}

export function importFromSvg(svgText: string): { walls: Wall[]; labels: TextLabel[] } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const rawSegs: Array<{ a: Point; b: Point; thickness: number }> = [];
  const rawLabels: TextLabel[] = [];

  const numAttr = (el: Element, name: string, fallback = 0) => {
    const v = el.getAttribute(name);
    if (!v) return fallback;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  };

  doc.querySelectorAll('line').forEach((el) => {
    const x1 = numAttr(el, 'x1');
    const y1 = numAttr(el, 'y1');
    const x2 = numAttr(el, 'x2');
    const y2 = numAttr(el, 'y2');
    const stroke = el.getAttribute('stroke') || '';
    if (stroke.toLowerCase() === '#ffffff' || stroke.toLowerCase() === 'white') return;
    const sw = numAttr(el, 'stroke-width', 150);
    if (Math.hypot(x2 - x1, y2 - y1) > 1e-2) {
      rawSegs.push({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, thickness: sw });
    }
  });

  doc.querySelectorAll('rect').forEach((el) => {
    const fill = (el.getAttribute('fill') || '').toLowerCase();
    const x = numAttr(el, 'x');
    const y = numAttr(el, 'y');
    const w = numAttr(el, 'width');
    const h = numAttr(el, 'height');
    if (w <= 0 || h <= 0) return;
    // Skip full-canvas white background rect
    if (fill === '#ffffff' || fill === 'white') return;
    const pts: Point[] = [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ];
    for (let i = 0; i < 4; i++) {
      rawSegs.push({ a: pts[i], b: pts[(i + 1) % 4], thickness: 150 });
    }
  });

  doc.querySelectorAll('polyline, polygon').forEach((el) => {
    const ptsAttr = el.getAttribute('points') || '';
    const nums = ptsAttr.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
    const pts: Point[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      pts.push({ x: nums[i], y: nums[i + 1] });
    }
    const closed = el.tagName.toLowerCase() === 'polygon';
    for (let i = 0; i < pts.length - 1; i++) {
      rawSegs.push({ a: pts[i], b: pts[i + 1], thickness: 150 });
    }
    if (closed && pts.length > 2) {
      rawSegs.push({ a: pts[pts.length - 1], b: pts[0], thickness: 150 });
    }
  });

  doc.querySelectorAll('path').forEach((el) => {
    const d = el.getAttribute('d') || '';
    const segs = parseSvgPathToSegments(d);
    for (const [a, b] of segs) {
      rawSegs.push({ a, b, thickness: 150 });
    }
  });

  doc.querySelectorAll('text').forEach((el) => {
    const txt = (el.textContent || '').trim();
    if (!txt) return;
    rawLabels.push({
      id: uid('lbl'),
      x: numAttr(el, 'x'),
      y: numAttr(el, 'y'),
      text: txt,
    });
  });

  // Auto-scale if SVG coordinates are in px/small units (< 1200 max span)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of rawSegs) {
    minX = Math.min(minX, s.a.x, s.b.x);
    minY = Math.min(minY, s.a.y, s.b.y);
    maxX = Math.max(maxX, s.a.x, s.b.x);
    maxY = Math.max(maxY, s.a.y, s.b.y);
  }
  const span = Math.max(maxX - minX, maxY - minY);
  const scale = Number.isFinite(span) && span > 0 && span < 1200 ? 9000 / span : 1;
  const offX = Number.isFinite(minX) && scale !== 1 ? -minX : 0;
  const offY = Number.isFinite(minY) && scale !== 1 ? -minY : 0;

  const walls: Wall[] = rawSegs
    .map((s) => ({
      id: uid('w'),
      x1: Math.round((s.a.x + offX) * scale),
      y1: Math.round((s.a.y + offY) * scale),
      x2: Math.round((s.b.x + offX) * scale),
      y2: Math.round((s.b.y + offY) * scale),
      thickness: Math.min(400, Math.max(100, scale === 1 ? s.thickness : 150)),
      height: 2700,
    }))
    .filter((w) => wallLength(w) >= 50);

  const labels: TextLabel[] = rawLabels.map((l) => ({
    ...l,
    x: Math.round((l.x + offX) * scale),
    y: Math.round((l.y + offY) * scale),
  }));

  return { walls, labels };
}
