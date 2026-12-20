import { FloorPlanState } from '../types/cad';
import { ParsedCustomObject } from '../utils/customObjectParser';

export interface GitHubSyncConfig {
  owner: string;
  repo: string;
  branch: string;
  folder: string;
  token: string;
  autosaveEnabled: boolean;
  autosaveIntervalSec: number;
}

export interface GitHubCommitEntry {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
  htmlUrl?: string;
}

export interface GitHubRemoteProject {
  name: string;
  path: string;
  sha: string;
}

const GH_CONFIG_KEY = 'plandraft_github_config_v1';

export const DEFAULT_GITHUB_CONFIG: GitHubSyncConfig = {
  owner: '',
  repo: '',
  branch: 'main',
  folder: 'projects',
  token: '',
  autosaveEnabled: true,
  autosaveIntervalSec: 120,
};

export function loadGitHubConfig(): GitHubSyncConfig {
  const env = typeof window !== 'undefined' ? window.__PLANDRAFT_ENV__ : undefined;
  const fromEnv: Partial<GitHubSyncConfig> = {
    ...(env?.GITHUB_OWNER ? { owner: env.GITHUB_OWNER } : {}),
    ...(env?.GITHUB_REPO ? { repo: env.GITHUB_REPO } : {}),
    ...(env?.GITHUB_BRANCH ? { branch: env.GITHUB_BRANCH } : {}),
    ...(env?.GITHUB_FOLDER ? { folder: env.GITHUB_FOLDER } : {}),
    ...(env?.GITHUB_TOKEN ? { token: env.GITHUB_TOKEN } : {}),
    ...(env?.GITHUB_AUTOSAVE !== undefined ? { autosaveEnabled: Boolean(env.GITHUB_AUTOSAVE) } : {}),
    ...(env?.GITHUB_AUTOSAVE_INTERVAL ? { autosaveIntervalSec: Number(env.GITHUB_AUTOSAVE_INTERVAL) } : {}),
  };
  try {
    const raw = localStorage.getItem(GH_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_GITHUB_CONFIG, ...fromEnv };
    const saved = JSON.parse(raw) as Partial<GitHubSyncConfig>;
    return {
      ...DEFAULT_GITHUB_CONFIG,
      ...fromEnv,
      ...Object.fromEntries(Object.entries(saved).filter(([, v]) => v !== '' && v !== undefined)),
    };
  } catch {
    return { ...DEFAULT_GITHUB_CONFIG, ...fromEnv };
  }
}

export function saveGitHubConfig(cfg: GitHubSyncConfig): void {
  localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(cfg));
}

export function isGitHubConfigured(cfg: GitHubSyncConfig): boolean {
  return Boolean(cfg.owner.trim() && cfg.repo.trim() && cfg.token.trim());
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function decodeUtf8Base64(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function ghHeaders(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
  };
}

function cleanFolder(folder: string): string {
  return folder.trim().replace(/^\/+|\/+$/g, '');
}

export function buildGitHubFilePath(cfg: GitHubSyncConfig, slug: string): string {
  const dir = cleanFolder(cfg.folder);
  const safeSlug = slug.replace(/\.json$/i, '');
  return dir ? `${dir}/${safeSlug}.json` : `${safeSlug}.json`;
}

export async function listGitHubProjects(cfg: GitHubSyncConfig): Promise<GitHubRemoteProject[]> {
  const dir = cleanFolder(cfg.folder);
  const url = `https://api.github.com/repos/${cfg.owner.trim()}/${cfg.repo.trim()}/contents/${dir}?ref=${encodeURIComponent(cfg.branch.trim() || 'main')}`;
  const res = await fetch(url, { headers: ghHeaders(cfg.token) });
  if (res.status === 404) return [];
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as Array<{ name: string; path: string; sha: string; type: string }>;
  if (!Array.isArray(data)) return [];
  return data
    .filter((f) => f.type === 'file' && f.name.toLowerCase().endsWith('.json'))
    .map((f) => ({ name: f.name.replace(/\.json$/i, ''), path: f.path, sha: f.sha }));
}

export async function loadProjectFromGitHub(
  cfg: GitHubSyncConfig,
  filePath: string,
  ref?: string
): Promise<{ plan: FloorPlanState; sha: string }> {
  const branchRef = ref || cfg.branch.trim() || 'main';
  const url = `https://api.github.com/repos/${cfg.owner.trim()}/${cfg.repo.trim()}/contents/${filePath}?ref=${encodeURIComponent(branchRef)}`;
  const res = await fetch(url, { headers: ghHeaders(cfg.token) });
  if (!res.ok) {
    throw new Error(`Ошибка загрузки из GitHub (${res.status})`);
  }
  const data = (await res.json()) as { content?: string; sha: string };
  if (!data.content) throw new Error('Файл пуст или слишком велик');
  const json = decodeUtf8Base64(data.content);
  const plan = JSON.parse(json) as FloorPlanState;
  return { plan, sha: data.sha };
}

export async function saveProjectToGitHub(
  cfg: GitHubSyncConfig,
  filePath: string,
  plan: FloorPlanState,
  commitMessage: string
): Promise<{ fileSha: string; commitSha: string }> {
  const branch = cfg.branch.trim() || 'main';
  const baseUrl = `https://api.github.com/repos/${cfg.owner.trim()}/${cfg.repo.trim()}/contents/${filePath}`;

  // Fetch existing file SHA if it exists
  let existingSha: string | undefined;
  const checkRes = await fetch(`${baseUrl}?ref=${encodeURIComponent(branch)}`, {
    headers: ghHeaders(cfg.token),
  });
  if (checkRes.ok) {
    const existing = (await checkRes.json()) as { sha?: string };
    existingSha = existing.sha;
  }

  const content = encodeUtf8Base64(JSON.stringify(plan, null, 2));
  const putRes = await fetch(baseUrl, {
    method: 'PUT',
    headers: ghHeaders(cfg.token),
    body: JSON.stringify({
      message: commitMessage,
      content,
      branch,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });

  if (!putRes.ok) {
    throw new Error(`Ошибка коммита в GitHub (${putRes.status}): ${await putRes.text()}`);
  }

  const result = (await putRes.json()) as { content: { sha: string }; commit: { sha: string } };
  return {
    fileSha: result.content?.sha || '',
    commitSha: result.commit?.sha || '',
  };
}

export async function fetchGitHubCommitHistory(
  cfg: GitHubSyncConfig,
  filePath: string
): Promise<GitHubCommitEntry[]> {
  const branch = cfg.branch.trim() || 'main';
  const url = `https://api.github.com/repos/${cfg.owner.trim()}/${cfg.repo.trim()}/commits?path=${encodeURIComponent(filePath)}&sha=${encodeURIComponent(branch)}&per_page=25`;
  const res = await fetch(url, { headers: ghHeaders(cfg.token) });
  if (!res.ok) {
    throw new Error(`Не удалось получить историю Git (${res.status})`);
  }
  const list = (await res.json()) as Array<{
    sha: string;
    html_url?: string;
    commit: { message: string; author?: { name?: string; date?: string } };
  }>;
  return list.map((c) => ({
    sha: c.sha,
    shortSha: c.sha.slice(0, 7),
    message: c.commit.message,
    author: c.commit.author?.name || 'User',
    date: c.commit.author?.date || '',
    htmlUrl: c.html_url,
  }));
}

export interface GitSharedLibraryRepo {
  id: string;
  name: string;
  owner: string;
  repo: string;
  branch: string;
  folder: string;
  token: string;
  fromEnv?: boolean;
}

export interface SharedCatalogPayload {
  updatedAt: string;
  objects: ParsedCustomObject[];
  materials: ParsedCustomObject[];
}

const GH_SHARED_REPOS_KEY = 'plandraft_github_shared_repos_v1';

export function loadSharedLibraryRepos(): GitSharedLibraryRepo[] {
  const envRaw = typeof window !== 'undefined' ? window.__PLANDRAFT_ENV__?.GITHUB_SHARED_REPOS : undefined;
  const fromEnvList: GitSharedLibraryRepo[] = Array.isArray(envRaw)
    ? envRaw
        .filter((r) => r && r.owner && r.repo)
        .map((r, idx) => ({
          id: r.id || `env_lib_${idx}`,
          name: r.name || `${r.owner}/${r.repo}`,
          owner: r.owner,
          repo: r.repo,
          branch: r.branch || 'main',
          folder: r.folder || 'library',
          token: r.token || '',
          fromEnv: true,
        }))
    : [];

  try {
    const raw = localStorage.getItem(GH_SHARED_REPOS_KEY);
    const localList: GitSharedLibraryRepo[] = raw ? JSON.parse(raw) : [];
    const byId = new Map<string, GitSharedLibraryRepo>();
    for (const r of fromEnvList) byId.set(r.id, r);
    for (const r of localList) {
      if (r && r.owner && r.repo) byId.set(r.id, r);
    }
    return Array.from(byId.values());
  } catch {
    return fromEnvList;
  }
}

export function saveSharedLibraryRepos(repos: GitSharedLibraryRepo[]): void {
  localStorage.setItem(GH_SHARED_REPOS_KEY, JSON.stringify(repos));
}

function buildCatalogPath(folder: string): string {
  const dir = cleanFolder(folder);
  return dir ? `${dir}/catalog.json` : 'catalog.json';
}

export async function fetchSharedLibraryCatalog(
  repoCfg: GitSharedLibraryRepo
): Promise<{ objects: ParsedCustomObject[]; materials: ParsedCustomObject[] }> {
  const path = buildCatalogPath(repoCfg.folder);
  const branch = repoCfg.branch.trim() || 'main';
  const url = `https://api.github.com/repos/${repoCfg.owner.trim()}/${repoCfg.repo.trim()}/contents/${path}?ref=${encodeURIComponent(branch)}`;
  const headers: HeadersInit = { Accept: 'application/vnd.github+json' };
  if (repoCfg.token.trim()) {
    headers.Authorization = `Bearer ${repoCfg.token.trim()}`;
  }
  const res = await fetch(url, { headers });
  if (res.status === 404) {
    return { objects: [], materials: [] };
  }
  if (!res.ok) {
    throw new Error(`Ошибка чтения «${repoCfg.name}» (${res.status})`);
  }
  const data = (await res.json()) as { content?: string };
  if (!data.content) return { objects: [], materials: [] };
  const parsed = JSON.parse(decodeUtf8Base64(data.content)) as Partial<SharedCatalogPayload>;
  const tagItem = (item: ParsedCustomObject): ParsedCustomObject => ({
    ...item,
    sourceRepoId: repoCfg.id,
    sourceRepoName: repoCfg.name,
  });
  return {
    objects: Array.isArray(parsed.objects) ? parsed.objects.map(tagItem) : [],
    materials: Array.isArray(parsed.materials) ? parsed.materials.map(tagItem) : [],
  };
}

export async function publishItemToSharedLibrary(
  repoCfg: GitSharedLibraryRepo,
  item: ParsedCustomObject,
  commitMessage?: string
): Promise<{ objects: ParsedCustomObject[]; materials: ParsedCustomObject[] }> {
  if (!repoCfg.token.trim()) {
    throw new Error(`Для записи в «${repoCfg.name}» требуется GitHub Token`);
  }
  const path = buildCatalogPath(repoCfg.folder);
  const branch = repoCfg.branch.trim() || 'main';
  const baseUrl = `https://api.github.com/repos/${repoCfg.owner.trim()}/${repoCfg.repo.trim()}/contents/${path}`;

  let existingSha: string | undefined;
  let current: SharedCatalogPayload = { updatedAt: new Date().toISOString(), objects: [], materials: [] };
  const checkRes = await fetch(`${baseUrl}?ref=${encodeURIComponent(branch)}`, {
    headers: ghHeaders(repoCfg.token),
  });
  if (checkRes.ok) {
    const existing = (await checkRes.json()) as { sha?: string; content?: string };
    existingSha = existing.sha;
    if (existing.content) {
      const parsed = JSON.parse(decodeUtf8Base64(existing.content)) as Partial<SharedCatalogPayload>;
      current = {
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        objects: Array.isArray(parsed.objects) ? parsed.objects : [],
        materials: Array.isArray(parsed.materials) ? parsed.materials : [],
      };
    }
  }

  const cleanItem: ParsedCustomObject = { ...item };
  delete cleanItem.sourceRepoId;
  delete cleanItem.sourceRepoName;

  if (cleanItem.kind === 'material') {
    current.materials = [cleanItem, ...current.materials.filter((m) => m.label !== cleanItem.label)];
  } else {
    current.objects = [cleanItem, ...current.objects.filter((o) => o.label !== cleanItem.label)];
  }
  current.updatedAt = new Date().toISOString();

  const putRes = await fetch(baseUrl, {
    method: 'PUT',
    headers: ghHeaders(repoCfg.token),
    body: JSON.stringify({
      message: commitMessage || `feat(library): Обновление «${cleanItem.label}»`,
      content: encodeUtf8Base64(JSON.stringify(current, null, 2)),
      branch,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });
  if (!putRes.ok) {
    throw new Error(`Ошибка записи в «${repoCfg.name}» (${putRes.status})`);
  }

  const tagItem = (x: ParsedCustomObject): ParsedCustomObject => ({
    ...x,
    sourceRepoId: repoCfg.id,
    sourceRepoName: repoCfg.name,
  });
  return {
    objects: current.objects.map(tagItem),
    materials: current.materials.map(tagItem),
  };
}
