import {
  DetectedRoom,
  FloorPlanState,
  FurnitureItem,
  LayerVisibility,
  Point,
  SelectionItem,
  SelectionTarget,
} from '../types/cad';
import {
  ClearanceRay,
  computeRelativeWallAngle,
  formatArea,
  formatLength,
  getOpeningWorldGeometry,
  wallLength,
} from './geometry';

export interface RenderOptions {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  panX: number; // screen px
  panY: number; // screen px
  zoom: number; // px per mm
  plan: FloorPlanState;
  rooms: DetectedRoom[];
  layers: LayerVisibility;
  selection: SelectionItem[];
  hovered?: SelectionTarget;
  marqueeBox?: { start: Point; end: Point } | null;
  clearanceRays?: ClearanceRay[];
  autoClearanceRays?: ClearanceRay[];
  theme: 'blueprint' | 'light';
  underlayImgElement?: HTMLImageElement | null;
  draftWallStart?: Point | null;
  draftCursor?: Point | null;
  rectStart?: Point | null;
  dimStart?: Point | null;
  draftLedPoints?: Point[];
  calibratePts?: Point[];
  snapIndicator?: {
    point: Point;
    kind: 'endpoint' | 'wall' | 'ortho' | 'grid' | 'none';
    guides?: Array<{ from: Point; to: Point }>;
  } | null;
}

function drawFurnitureSymbol(
  ctx: CanvasRenderingContext2D,
  f: FurnitureItem,
  isSelected: boolean,
  theme: 'blueprint' | 'light'
) {
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate((f.rotation * Math.PI) / 180);

  const hw = f.width / 2;
  const hd = f.depth / 2;
  const fill = isSelected
    ? 'rgba(56, 189, 248, 0.25)'
    : f.color
    ? `${f.color}cc`
    : theme === 'blueprint'
    ? 'rgba(30, 41, 59, 0.78)'
    : '#f8fafc';
  const stroke = isSelected
    ? '#38bdf8'
    : theme === 'blueprint'
    ? '#94a3b8'
    : '#334155';

  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = isSelected ? 32 : 20;

  if (f.parts && f.parts.length > 0) {
    const sorted = [...f.parts].sort((a, b) => a.offsetZ - b.offsetZ);
    for (const part of sorted) {
      ctx.save();
      ctx.translate(part.offsetX, part.offsetY);
      if (part.rotation) ctx.rotate((part.rotation * Math.PI) / 180);
      ctx.fillStyle = isSelected
        ? 'rgba(56, 189, 248, 0.25)'
        : part.color
        ? `${part.color}cc`
        : fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = isSelected ? 28 : 16;
      if (part.shape === 'round') {
        ctx.beginPath();
        ctx.ellipse(0, 0, part.width / 2, part.depth / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.roundRect(-part.width / 2, -part.depth / 2, part.width, part.depth, 24);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  } else if (f.symbol === 'table_round' || f.symbol === 'custom_round' || f.symbol === 'stairs_spiral') {
    ctx.beginPath();
    ctx.ellipse(0, 0, hw, hd, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.roundRect(-hw, -hd, f.width, f.depth, 35);
    ctx.fill();
    ctx.stroke();
  }

  // Detail lines for architectural realism
  ctx.lineWidth = 14;
  if (f.symbol === 'bed_double' || f.symbol === 'bed_single') {
    // Pillows at top (-hd)
    const pillowW = f.symbol === 'bed_double' ? f.width * 0.38 : f.width * 0.7;
    const pillowH = Math.min(350, f.depth * 0.22);
    if (f.symbol === 'bed_double') {
      ctx.strokeRect(-hw + 80, -hd + 80, pillowW, pillowH);
      ctx.strokeRect(hw - 80 - pillowW, -hd + 80, pillowW, pillowH);
    } else {
      ctx.strokeRect(-pillowW / 2, -hd + 80, pillowW, pillowH);
    }
    ctx.beginPath();
    ctx.moveTo(-hw, -hd + pillowH + 180);
    ctx.lineTo(hw, -hd + pillowH + 180);
    ctx.stroke();
  } else if (f.symbol === 'sofa') {
    // Backrest, armrests, and 3 seat cushions
    const armW = Math.min(160, f.width * 0.12);
    const backD = Math.min(180, f.depth * 0.24);
    ctx.strokeRect(-hw + armW, -hd + backD, f.width - armW * 2, f.depth - backD);
    const seatW = (f.width - armW * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(-hw + armW + seatW, -hd + backD);
    ctx.lineTo(-hw + armW + seatW, hd);
    ctx.moveTo(-hw + armW + seatW * 2, -hd + backD);
    ctx.lineTo(-hw + armW + seatW * 2, hd);
    ctx.stroke();
  } else if (f.symbol === 'armchair') {
    const armW = Math.min(140, f.width * 0.18);
    const backD = Math.min(160, f.depth * 0.24);
    ctx.strokeRect(-hw + armW, -hd + backD, f.width - armW * 2, f.depth - backD);
  } else if (f.symbol === 'chair') {
    ctx.strokeRect(-hw + 40, -hd + 30, f.width - 80, Math.min(90, f.depth * 0.22));
  } else if (f.symbol === 'desk') {
    // Monitor & keyboard outline
    ctx.strokeRect(-hw * 0.35, -hd + 70, f.width * 0.35, 50);
    ctx.strokeRect(-hw * 0.28, -hd + 180, f.width * 0.28, 120);
  } else if (f.symbol === 'table_rect') {
    ctx.strokeRect(-hw + 50, -hd + 50, f.width - 100, f.depth - 100);
  } else if (f.symbol === 'table_round') {
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(40, hw - 50), Math.max(40, hd - 50), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (f.symbol === 'wardrobe') {
    ctx.beginPath();
    ctx.moveTo(0, -hd);
    ctx.lineTo(0, hd);
    ctx.moveTo(-hw, 0);
    ctx.lineTo(hw, 0);
    ctx.stroke();
  } else if (f.symbol === 'fridge') {
    ctx.beginPath();
    ctx.moveTo(-hw, hd - 50);
    ctx.lineTo(hw, hd - 50);
    ctx.moveTo(hw - 120, hd - 90);
    ctx.lineTo(hw - 40, hd - 90);
    ctx.stroke();
  } else if (f.symbol === 'washer') {
    ctx.strokeRect(-hw + 40, -hd + 40, f.width - 80, 90);
    ctx.beginPath();
    ctx.arc(0, 40, Math.min(hw, hd) * 0.45, 0, Math.PI * 2);
    ctx.stroke();
  } else if (f.symbol === 'stove') {
    const r = Math.min(f.width, f.depth) * 0.16;
    for (const sx of [-hw * 0.45, hw * 0.45]) {
      for (const sy of [-hd * 0.45, hd * 0.45]) {
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  } else if (f.symbol === 'kitchen_sink' || f.symbol === 'bath_sink') {
    ctx.beginPath();
    ctx.roundRect(-hw * 0.65, -hd * 0.6, f.width * 0.65, f.depth * 0.6, 40);
    ctx.stroke();
  } else if (f.symbol === 'bathtub') {
    ctx.beginPath();
    ctx.roundRect(-hw + 90, -hd + 90, f.width - 180, f.depth - 180, 120);
    ctx.stroke();
  } else if (f.symbol === 'toilet') {
    ctx.strokeRect(-hw * 0.8, -hd, f.width * 0.8, f.depth * 0.28);
    ctx.beginPath();
    ctx.ellipse(0, hd * 0.22, hw * 0.65, hd * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (f.symbol === 'shower') {
    ctx.beginPath();
    ctx.moveTo(-hw, -hd);
    ctx.lineTo(hw, hd);
    ctx.moveTo(hw, -hd);
    ctx.lineTo(-hw, hd);
    ctx.stroke();
  } else if (f.symbol === 'stairs_straight') {
    const steps = 10;
    const stepH = f.depth / steps;
    ctx.beginPath();
    for (let i = 1; i < steps; i++) {
      const y = -hd + i * stepH;
      ctx.moveTo(-hw, y);
      ctx.lineTo(hw, y);
    }
    // Up arrow
    ctx.moveTo(0, hd - 140);
    ctx.lineTo(0, -hd + 140);
    ctx.moveTo(-120, -hd + 280);
    ctx.lineTo(0, -hd + 140);
    ctx.lineTo(120, -hd + 280);
    ctx.stroke();
  } else if (f.symbol === 'stairs_spiral') {
    const r = Math.min(hw, hd);
    const poleR = Math.max(80, r * 0.16);
    ctx.beginPath();
    ctx.arc(0, 0, poleR, 0, Math.PI * 2);
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI * 2) / 12;
      ctx.moveTo(Math.cos(ang) * poleR, Math.sin(ang) * poleR);
      ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
    }
    ctx.stroke();
  } else if (f.symbol === 'elevator') {
    ctx.strokeRect(-hw + 80, -hd + 80, f.width - 160, f.depth - 160);
    ctx.beginPath();
    ctx.moveTo(-hw + 80, -hd + 80);
    ctx.lineTo(hw - 80, hd - 80);
    ctx.moveTo(hw - 80, -hd + 80);
    ctx.lineTo(-hw + 80, hd - 80);
    ctx.stroke();
  }

  // Label inside furniture
  ctx.fillStyle = theme === 'blueprint' ? '#cbd5e1' : '#334155';
  ctx.font = '600 120px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(f.label, 0, 0, f.width * 0.9);

  ctx.restore();
}

export function renderFloorPlan2D(opts: RenderOptions) {
  const {
    ctx,
    width,
    height,
    panX,
    panY,
    zoom,
    plan,
    rooms,
    layers,
    selection,
    hovered,
    marqueeBox,
    clearanceRays,
    autoClearanceRays,
    theme,
    underlayImgElement,
    draftWallStart,
    draftCursor,
    rectStart,
    dimStart,
    draftLedPoints,
    calibratePts,
    snapIndicator,
  } = opts;

  const isDark = theme === 'blueprint';
  ctx.save();
  ctx.fillStyle = isDark ? '#070b14' : '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Transform into world coordinates (mm)
  ctx.translate(panX, panY);
  ctx.scale(zoom, zoom);

  const worldLeft = -panX / zoom;
  const worldTop = -panY / zoom;
  const worldRight = (width - panX) / zoom;
  const worldBottom = (height - panY) / zoom;

  // 1. Grid
  if (layers.grid) {
    const minorStep = 500; // 0.5m
    const majorStep = 1000; // 1m
    const startX = Math.floor(worldLeft / minorStep) * minorStep;
    const startY = Math.floor(worldTop / minorStep) * minorStep;

    if (zoom * minorStep >= 8) {
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)';
      ctx.lineWidth = 1 / zoom;
      ctx.beginPath();
      for (let x = startX; x <= worldRight; x += minorStep) {
        ctx.moveTo(x, worldTop);
        ctx.lineTo(x, worldBottom);
      }
      for (let y = startY; y <= worldBottom; y += minorStep) {
        ctx.moveTo(worldLeft, y);
        ctx.lineTo(worldRight, y);
      }
      ctx.stroke();
    }

    const majorStartX = Math.floor(worldLeft / majorStep) * majorStep;
    const majorStartY = Math.floor(worldTop / majorStep) * majorStep;
    ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(15, 23, 42, 0.13)';
    ctx.lineWidth = 1 / zoom;
    ctx.beginPath();
    for (let x = majorStartX; x <= worldRight; x += majorStep) {
      ctx.moveTo(x, worldTop);
      ctx.lineTo(x, worldBottom);
    }
    for (let y = majorStartY; y <= worldBottom; y += majorStep) {
      ctx.moveTo(worldLeft, y);
      ctx.lineTo(worldRight, y);
    }
    ctx.stroke();
  }

  // 2. Underlay trace image
  if (layers.underlay && plan.underlay && plan.underlay.visible && underlayImgElement) {
    ctx.save();
    ctx.globalAlpha = plan.underlay.opacity;
    const u = plan.underlay;
    ctx.drawImage(
      underlayImgElement,
      u.x - u.widthMm / 2,
      u.y - u.heightMm / 2,
      u.widthMm,
      u.heightMm
    );
    ctx.restore();
  }

  // 3. Detected Room Fills & Auto Area Labels
  if (layers.rooms) {
    for (const room of rooms) {
      if (room.points.length < 3) continue;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(room.points[0].x, room.points[0].y);
      for (let i = 1; i < room.points.length; i++) {
        ctx.lineTo(room.points[i].x, room.points[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = isDark ? 'rgba(56, 189, 248, 0.05)' : 'rgba(14, 165, 233, 0.05)';
      ctx.fill();

      ctx.fillStyle = isDark ? 'rgba(56, 189, 248, 0.78)' : '#0369a1';
      ctx.font = '600 180px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatArea(room.areaSqM, plan.units), room.centroid.x, room.centroid.y + 180);
      ctx.restore();
    }
  }

  const hasSel = (kind: SelectionItem['kind'], id: string) =>
    selection.some((s) => s.kind === kind && s.id === id);

  // 4. Furniture
  if (layers.furniture) {
    for (const f of plan.furniture) {
      drawFurnitureSymbol(ctx, f, hasSel('furniture', f.id), theme);
    }
  }

  // 5. Walls
  ctx.lineCap = 'square';
  for (const w of plan.walls) {
    const isSelected = hasSel('wall', w.id);
    ctx.strokeStyle = isSelected
      ? '#38bdf8'
      : isDark
      ? '#e2e8f0'
      : '#1e293b';
    ctx.lineWidth = w.thickness;
    ctx.beginPath();
    ctx.moveTo(w.x1, w.y1);
    ctx.lineTo(w.x2, w.y2);
    ctx.stroke();

    // Inner core line for CAD look
    ctx.strokeStyle = isSelected
      ? '#0284c7'
      : isDark
      ? '#64748b'
      : '#475569';
    ctx.lineWidth = Math.max(12, w.thickness * 0.14);
    ctx.beginPath();
    ctx.moveTo(w.x1, w.y1);
    ctx.lineTo(w.x2, w.y2);
    ctx.stroke();
  }

  // 6. Openings (Doors & Windows)
  for (const op of plan.openings) {
    const wall = plan.walls.find((w) => w.id === op.wallId);
    if (!wall) continue;
    const g = getOpeningWorldGeometry(op, wall);
    const isSelected = hasSel('opening', op.id);

    // Clear wall
    ctx.strokeStyle = isDark ? '#070b14' : '#ffffff';
    ctx.lineWidth = wall.thickness + 16;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(g.p1.x, g.p1.y);
    ctx.lineTo(g.p2.x, g.p2.y);
    ctx.stroke();

    if (op.type === 'window') {
      ctx.strokeStyle = isSelected ? '#38bdf8' : '#0ea5e9';
      ctx.lineWidth = Math.max(40, wall.thickness * 0.4);
      ctx.beginPath();
      ctx.moveTo(g.p1.x, g.p1.y);
      ctx.lineTo(g.p2.x, g.p2.y);
      ctx.stroke();

      // Glazing centerline
      ctx.strokeStyle = isDark ? '#e0f2fe' : '#ffffff';
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.moveTo(g.p1.x, g.p1.y);
      ctx.lineTo(g.p2.x, g.p2.y);
      ctx.stroke();
    } else {
      const hinge = op.flipHinge ? g.p2 : g.p1;
      const tip = op.flipHinge ? g.p1 : g.p2;
      const openEnd: Point = {
        x: hinge.x + g.nx * op.width * op.swingDir,
        y: hinge.y + g.ny * op.width * op.swingDir,
      };

      // Door leaf
      ctx.strokeStyle = isSelected ? '#38bdf8' : isDark ? '#f8fafc' : '#0f172a';
      ctx.lineWidth = 40;
      ctx.beginPath();
      ctx.moveTo(hinge.x, hinge.y);
      ctx.lineTo(openEnd.x, openEnd.y);
      ctx.stroke();

      // Swing arc
      const a1 = Math.atan2(tip.y - hinge.y, tip.x - hinge.x);
      const a2 = Math.atan2(openEnd.y - hinge.y, openEnd.x - hinge.x);
      let anticlockwise = false;
      let diff = a2 - a1;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (diff < 0) anticlockwise = true;

      ctx.strokeStyle = isSelected ? '#38bdf8' : isDark ? '#64748b' : '#94a3b8';
      ctx.lineWidth = 18;
      ctx.setLineDash([70, 50]);
      ctx.beginPath();
      ctx.arc(hinge.x, hinge.y, op.width, a1, a2, anticlockwise);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // 7. Dimensions
  if (layers.dimensions) {
    for (const d of plan.dimensions) {
      const len = wallLength(d);
      if (len < 1) continue;
      const isSelected = hasSel('dimension', d.id);
      const ux = (d.x2 - d.x1) / len;
      const uy = (d.y2 - d.y1) / len;
      const nx = -uy;
      const ny = ux;
      const ax = d.x1 + nx * d.offset;
      const ay = d.y1 + ny * d.offset;
      const bx = d.x2 + nx * d.offset;
      const by = d.y2 + ny * d.offset;

      ctx.strokeStyle = isSelected ? '#f59e0b' : '#38bdf8';
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Extension lines
      ctx.lineWidth = 12;
      ctx.setLineDash([40, 40]);
      ctx.beginPath();
      ctx.moveTo(d.x1, d.y1);
      ctx.lineTo(ax, ay);
      ctx.moveTo(d.x2, d.y2);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ticks
      ctx.lineWidth = 24;
      ctx.beginPath();
      ctx.moveTo(ax - nx * 70, ay - ny * 70);
      ctx.lineTo(ax + nx * 70, ay + ny * 70);
      ctx.moveTo(bx - nx * 70, by - ny * 70);
      ctx.lineTo(bx + nx * 70, by + ny * 70);
      ctx.stroke();

      // Text
      ctx.fillStyle = isSelected ? '#f59e0b' : isDark ? '#7dd3fc' : '#0284c7';
      ctx.font = '600 170px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(formatLength(len, plan.units), (ax + bx) / 2, (ay + by) / 2 - 45);
    }
  }

  // 8. Labels
  if (layers.labels) {
    for (const l of plan.labels) {
      const isSelected = hasSel('label', l.id);
      ctx.fillStyle = isSelected ? '#38bdf8' : isDark ? '#f1f5f9' : '#0f172a';
      ctx.font = '700 220px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(l.text, l.x, l.y);
    }
  }

  // 8b. LED Strips
  if (layers.ledStrips && plan.ledStrips && plan.ledStrips.length > 0) {
    for (const strip of plan.ledStrips) {
      if (strip.points.length < 2) continue;
      const isSelected = hasSel('led', strip.id);
      ctx.save();
      const bFactor = Math.max(0.1, Math.min(1, (strip.brightnessPercent ?? 100) / 100));
      // Glow halo
      ctx.strokeStyle = strip.color || '#fde047';
      ctx.globalAlpha = (isSelected ? 0.6 : 0.35) * bFactor;
      ctx.lineWidth = (6 + 8 * bFactor) / zoom;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(strip.points[0].x, strip.points[0].y);
      for (let i = 1; i < strip.points.length; i++) {
        ctx.lineTo(strip.points[i].x, strip.points[i].y);
      }
      ctx.stroke();

      // Core dashed LED line
      ctx.globalAlpha = 0.35 + 0.65 * bFactor;
      ctx.strokeStyle = isSelected ? '#38bdf8' : strip.color || '#fde047';
      ctx.lineWidth = 3 / zoom;
      ctx.setLineDash([8 / zoom, 4 / zoom]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Length, Brightness & Wattage badge at midpoint
      let lenMm = 0;
      for (let i = 0; i < strip.points.length - 1; i++) {
        lenMm += Math.hypot(strip.points[i + 1].x - strip.points[i].x, strip.points[i + 1].y - strip.points[i].y);
      }
      const lenM = lenMm / 1000;
      const watts = lenM * strip.wattsPerMeter;
      const midPt = strip.points[Math.floor(strip.points.length / 2)];
      ctx.globalAlpha = 1;
      ctx.fillStyle = strip.color || '#fde047';
      ctx.font = `700 ${Math.round(11 / zoom)}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      const brTxt = strip.brightnessPercent !== undefined ? ` • ${strip.brightnessPercent}%` : '';
      ctx.fillText(`LED ${lenM.toFixed(1)}м • ${Math.round(watts)}Вт${brTxt}`, midPt.x, midPt.y - 12 / zoom);
      ctx.restore();
    }
  }

  // 9. Draft Wall / Rect / Dim / LED / Calibrate previews
  if (draftWallStart && draftCursor) {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 150;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.moveTo(draftWallStart.x, draftWallStart.y);
    ctx.lineTo(draftCursor.x, draftCursor.y);
    ctx.stroke();
    ctx.globalAlpha = 1;

    const len = Math.hypot(draftCursor.x - draftWallStart.x, draftCursor.y - draftWallStart.y);
    if (len > 20) {
      const angInfo = computeRelativeWallAngle(draftWallStart, draftCursor, plan.walls);

      // Angle arc at start vertex
      const arcR = Math.min(550, Math.max(220, len * 0.3));
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2 / zoom;
      ctx.beginPath();
      let aStart = angInfo.refAngleRad;
      let aEnd = angInfo.newAngleRad;
      let diff = aEnd - aStart;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      ctx.arc(draftWallStart.x, draftWallStart.y, arcR, aStart, aStart + diff, diff < 0);
      ctx.stroke();

      // Reference ray if relative to horizontal
      if (!angInfo.isRelative) {
        ctx.setLineDash([4 / zoom, 4 / zoom]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
        ctx.beginPath();
        ctx.moveTo(draftWallStart.x, draftWallStart.y);
        ctx.lineTo(draftWallStart.x + arcR * 1.25, draftWallStart.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Dimension + Angle badge
      const midX = (draftWallStart.x + draftCursor.x) / 2;
      const midY = (draftWallStart.y + draftCursor.y) / 2 - 170;
      const badgeText = `${formatLength(len, plan.units)}  •  ∠ ${angInfo.angleDeg.toFixed(1)}°${angInfo.isRelative ? ' (отн.)' : ''}`;
      ctx.font = `700 ${Math.round(13 / zoom)}px Inter, sans-serif`;
      const tw = ctx.measureText(badgeText).width;
      const padX = 8 / zoom;
      const boxH = 22 / zoom;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5 / zoom;
      ctx.beginPath();
      ctx.roundRect(midX - tw / 2 - padX, midY - boxH / 2, tw + padX * 2, boxH, 5 / zoom);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, midX, midY);
      ctx.restore();
    }
  }

  if (rectStart && draftCursor) {
    const rx = Math.min(rectStart.x, draftCursor.x);
    const ry = Math.min(rectStart.y, draftCursor.y);
    const rw = Math.abs(draftCursor.x - rectStart.x);
    const rh = Math.abs(draftCursor.y - rectStart.y);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 150;
    ctx.globalAlpha = 0.6;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 180px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${formatLength(rw, plan.units)} × ${formatLength(rh, plan.units)}`,
      rx + rw / 2,
      ry - 140
    );
  }

  if (dimStart && draftCursor) {
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 22;
    ctx.setLineDash([80, 60]);
    ctx.beginPath();
    ctx.moveTo(dimStart.x, dimStart.y);
    ctx.lineTo(draftCursor.x, draftCursor.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (draftLedPoints && draftLedPoints.length > 0) {
    ctx.save();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3 / zoom;
    ctx.setLineDash([7 / zoom, 4 / zoom]);
    ctx.beginPath();
    ctx.moveTo(draftLedPoints[0].x, draftLedPoints[0].y);
    for (let i = 1; i < draftLedPoints.length; i++) {
      ctx.lineTo(draftLedPoints[i].x, draftLedPoints[i].y);
    }
    if (draftCursor) {
      ctx.lineTo(draftCursor.x, draftCursor.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if (calibratePts && calibratePts.length > 0) {
    ctx.strokeStyle = '#10b981';
    ctx.fillStyle = '#10b981';
    ctx.lineWidth = 28;
    for (const p of calibratePts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 90, 0, Math.PI * 2);
      ctx.fill();
    }
    if (calibratePts.length === 1 && draftCursor) {
      ctx.beginPath();
      ctx.moveTo(calibratePts[0].x, calibratePts[0].y);
      ctx.lineTo(draftCursor.x, draftCursor.y);
      ctx.stroke();
    }
  }

  // 10. Alignment guides & Snap indicator
  if (snapIndicator?.guides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.65)';
    ctx.lineWidth = 1.5 / zoom;
    ctx.setLineDash([6 / zoom, 5 / zoom]);
    for (const g of snapIndicator.guides) {
      ctx.beginPath();
      ctx.moveTo(g.from.x, g.from.y);
      ctx.lineTo(g.to.x, g.to.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (snapIndicator && snapIndicator.kind !== 'none') {
    const p = snapIndicator.point;
    ctx.strokeStyle =
      snapIndicator.kind === 'endpoint'
        ? '#10b981'
        : snapIndicator.kind === 'wall'
        ? '#f59e0b'
        : '#38bdf8';
    ctx.lineWidth = 2 / zoom;
    const r = 7 / zoom;
    ctx.strokeRect(p.x - r, p.y - r, r * 2, r * 2);
  }

  // 11. Automatic & Active clearance rays (straight-line distance between objects and walls)
  const drawRayList = (
    rays: ClearanceRay[] | undefined,
    lineColor: string,
    textColor: string,
    alpha: number
  ) => {
    if (!rays || rays.length === 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const ray of rays) {
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1.3 / zoom;
      ctx.setLineDash([5 / zoom, 4 / zoom]);
      ctx.beginPath();
      ctx.moveTo(ray.from.x, ray.from.y);
      ctx.lineTo(ray.to.x, ray.to.y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(ray.to.x, ray.to.y, 3 / zoom, 0, Math.PI * 2);
      ctx.fill();

      const mx = (ray.from.x + ray.to.x) / 2;
      const my = (ray.from.y + ray.to.y) / 2;
      const txt = formatLength(ray.distanceMm, plan.units);
      ctx.font = `600 ${Math.round(10.5 / zoom)}px Inter, sans-serif`;
      const tw = ctx.measureText(txt).width;
      const pad = 4 / zoom;
      const bh = 15 / zoom;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fillRect(mx - tw / 2 - pad, my - bh / 2, tw + pad * 2, bh);
      ctx.fillStyle = textColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, mx, my);
    }
    ctx.restore();
  };

  drawRayList(autoClearanceRays, '#38bdf8', '#7dd3fc', 0.72);
  drawRayList(clearanceRays, '#f59e0b', '#fbbf24', 1);

  // 12. Selection & Hover highlights + interactive handles
  const drawSelectionHandles = (target: SelectionTarget, isHover: boolean) => {
    if (!target) return;
    ctx.save();
    const color = isHover ? 'rgba(56, 189, 248, 0.55)' : '#38bdf8';
    ctx.strokeStyle = color;
    ctx.lineWidth = (isHover ? 1.5 : 2.5) / zoom;

    if (target.kind === 'wall') {
      const w = plan.walls.find((x) => x.id === target.id);
      if (w) {
        if (!isHover) {
          const r = 6 / zoom;
          for (const ep of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) {
            ctx.fillStyle = '#0f172a';
            ctx.strokeStyle = '#38bdf8';
            ctx.beginPath();
            ctx.arc(ep.x, ep.y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }
      }
    } else if (target.kind === 'furniture') {
      const f = plan.furniture.find((x) => x.id === target.id);
      if (f) {
        ctx.translate(f.x, f.y);
        ctx.rotate((f.rotation * Math.PI) / 180);
        const pad = 40;
        ctx.setLineDash(isHover ? [4 / zoom, 4 / zoom] : []);
        ctx.strokeRect(-f.width / 2 - pad, -f.depth / 2 - pad, f.width + pad * 2, f.depth + pad * 2);
        ctx.setLineDash([]);
        if (!isHover) {
          const hs = 5 / zoom;
          ctx.fillStyle = '#38bdf8';
          for (const [cx, cy] of [
            [-f.width / 2 - pad, -f.depth / 2 - pad],
            [f.width / 2 + pad, -f.depth / 2 - pad],
            [f.width / 2 + pad, f.depth / 2 + pad],
            [-f.width / 2 - pad, f.depth / 2 + pad],
          ]) {
            ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
          }
        }
      }
    } else if (target.kind === 'opening') {
      const op = plan.openings.find((x) => x.id === target.id);
      const w = op ? plan.walls.find((x) => x.id === op.wallId) : undefined;
      if (op && w) {
        const g = getOpeningWorldGeometry(op, w);
        ctx.translate(g.cx, g.cy);
        ctx.rotate(g.angleRad);
        ctx.strokeRect(-op.width / 2 - 40, -w.thickness / 2 - 40, op.width + 80, w.thickness + 80);
      }
    } else if (target.kind === 'label') {
      const l = plan.labels.find((x) => x.id === target.id);
      if (l) {
        ctx.strokeRect(l.x - 450, l.y - 160, 900, 320);
      }
    } else if (target.kind === 'led') {
      const strip = plan.ledStrips?.find((x) => x.id === target.id);
      if (strip) {
        for (const pt of strip.points) {
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 5 / zoom, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  };

  if (hovered && !hasSel(hovered.kind, hovered.id)) {
    drawSelectionHandles(hovered, true);
  }
  for (const item of selection) {
    drawSelectionHandles(item, false);
  }

  // 13. Marquee selection box
  if (marqueeBox) {
    const mx = Math.min(marqueeBox.start.x, marqueeBox.end.x);
    const my = Math.min(marqueeBox.start.y, marqueeBox.end.y);
    const mw = Math.abs(marqueeBox.end.x - marqueeBox.start.x);
    const mh = Math.abs(marqueeBox.end.y - marqueeBox.start.y);
    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5 / zoom;
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeRect(mx, my, mw, mh);
    ctx.restore();
  }

  ctx.restore();
}
