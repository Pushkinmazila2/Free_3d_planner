import { DEFAULT_EXPORT_OPTIONS, DetectedRoom, ExportOptions, FloorPlanState, UnderlayImage } from '../types/cad';
import { renderFloorPlan2D } from '../utils/canvasRenderer';
import { collectAutoDimensionRays } from '../utils/geometry';

export async function exportToPng(
  plan: FloorPlanState,
  rooms: DetectedRoom[],
  options: ExportOptions = DEFAULT_EXPORT_OPTIONS,
  theme: 'light' | 'blueprint' = 'light'
): Promise<Blob> {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (x: number, y: number, pad = 0) => {
    minX = Math.min(minX, x - pad);
    minY = Math.min(minY, y - pad);
    maxX = Math.max(maxX, x + pad);
    maxY = Math.max(maxY, y + pad);
  };
  for (const w of plan.walls) {
    expand(w.x1, w.y1, w.thickness);
    expand(w.x2, w.y2, w.thickness);
  }
  for (const f of plan.furniture) {
    expand(f.x, f.y, Math.max(f.width, f.depth));
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 10000; maxY = 8000;
  }

  const outside = options.dimensionsOutsidePlan ?? true;
  const margin = outside ? 1500 : 900;
  const worldW = maxX - minX + margin * 2;
  const worldH = maxY - minY + margin * 2;
  const targetWidth = 2400;
  const zoom = targetWidth / worldW;
  const targetHeight = Math.max(1200, Math.round(worldH * zoom));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const filteredPlan: FloorPlanState = {
    ...plan,
    walls: options.showWalls ? plan.walls : [],
    openings: options.showOpenings ? plan.openings : [],
    furniture: options.showFurniture ? plan.furniture : [],
    labels: options.showLabels ? plan.labels : [],
    dimensions: options.showManualDimensions ? plan.dimensions : [],
  };
  const autoRays = collectAutoDimensionRays(plan.walls, plan.openings, plan.furniture, {
    ...options,
    showWallLengths: false,
    showOpeningDistances: outside ? false : options.showOpeningDistances,
  });

  renderFloorPlan2D({
    ctx,
    width: targetWidth,
    height: targetHeight,
    panX: -(minX - margin) * zoom,
    panY: -(minY - margin) * zoom,
    zoom,
    plan: filteredPlan,
    rooms,
    layers: {
      grid: options.showGrid,
      dimensions: options.showManualDimensions,
      autoDimensions: false,
      furniture: options.showFurniture,
      ledStrips: true,
      electrical: true,
      labels: options.showLabels,
      underlay: false,
      rooms: options.showRooms,
    },
    selection: [],
    clearanceRays: autoRays,
    theme: options.gostMode ? 'light' : theme,
    gostMode: options.gostMode,
    showWallLengths: options.showWallLengths,
    dimensionsOutsidePlan: outside,
  });

  // Title stamp at bottom-left
  ctx.save();
  ctx.fillStyle = theme === 'light' ? 'rgba(15,23,42,0.85)' : 'rgba(226,232,240,0.9)';
  ctx.font = 'bold 28px Inter, sans-serif';
  ctx.fillText(plan.name, 40, targetHeight - 36);
  ctx.restore();

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG encoding failed'));
    }, 'image/png');
  });
}

export function importImageAsUnderlay(file: File): Promise<UnderlayImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image'));
      img.onload = () => {
        // Default fit to ~10000mm width preserving aspect ratio
        const widthMm = 10000;
        const heightMm = Math.round((img.height / Math.max(1, img.width)) * widthMm);
        resolve({
          dataUrl,
          name: file.name,
          x: widthMm / 2,
          y: heightMm / 2,
          widthMm,
          heightMm,
          opacity: 0.45,
          visible: true,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
