import { FloorPlanState } from '../types/cad';

export interface SavedProjectMeta {
  id: string;
  name: string;
  updatedAt: string;
  wallsCount: number;
  furnitureCount: number;
  source: 'local' | 'github';
  githubPath?: string;
  lastSyncedHash?: string;
}

const INDEX_KEY = 'plandraft_projects_index_v1';
const DATA_PREFIX = 'plandraft_project_data_v1_';
const ACTIVE_ID_KEY = 'plandraft_active_project_id';

export function isOfflineStandalone(): boolean {
  const buildFlag = typeof __IS_OFFLINE_STANDALONE__ !== 'undefined' && __IS_OFFLINE_STANDALONE__;
  const fileProto = typeof window !== 'undefined' && window.location.protocol === 'file:';
  return buildFlag || fileProto;
}

export function hashPlanContent(plan: FloorPlanState): string {
  const str = JSON.stringify(plan);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function slugifyProjectName(name: string, fallbackId: string): string {
  const translitMap: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };
  const slug = name
    .toLowerCase()
    .split('')
    .map((ch) => translitMap[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || fallbackId;
}

export function listSavedProjects(): SavedProjectMeta[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    const parsed = raw ? (JSON.parse(raw) as SavedProjectMeta[]) : [];
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      : [];
  } catch {
    return [];
  }
}

export function loadProjectData(id: string): FloorPlanState | null {
  try {
    const raw = localStorage.getItem(`${DATA_PREFIX}${id}`);
    if (!raw) return null;
    return JSON.parse(raw) as FloorPlanState;
  } catch {
    return null;
  }
}

export function saveLocalProject(
  id: string,
  plan: FloorPlanState,
  extra?: Partial<SavedProjectMeta>
): SavedProjectMeta {
  const existing = listSavedProjects();
  const prev = existing.find((p) => p.id === id);
  const meta: SavedProjectMeta = {
    id,
    name: plan.name || 'Без названия',
    updatedAt: new Date().toISOString(),
    wallsCount: plan.walls.length,
    furnitureCount: plan.furniture.length,
    source: prev?.source ?? 'local',
    githubPath: prev?.githubPath,
    lastSyncedHash: prev?.lastSyncedHash,
    ...extra,
  };
  const nextIndex = [meta, ...existing.filter((p) => p.id !== id)];
  localStorage.setItem(INDEX_KEY, JSON.stringify(nextIndex));
  localStorage.setItem(`${DATA_PREFIX}${id}`, JSON.stringify(plan));
  localStorage.setItem(ACTIVE_ID_KEY, id);
  return meta;
}

export function deleteLocalProject(id: string): void {
  const nextIndex = listSavedProjects().filter((p) => p.id !== id);
  localStorage.setItem(INDEX_KEY, JSON.stringify(nextIndex));
  localStorage.removeItem(`${DATA_PREFIX}${id}`);
  if (localStorage.getItem(ACTIVE_ID_KEY) === id) {
    localStorage.removeItem(ACTIVE_ID_KEY);
  }
}

export function getLastActiveProjectId(): string | null {
  return localStorage.getItem(ACTIVE_ID_KEY);
}
