import React, { useEffect, useState } from 'react';
import {
  Clock,
  Cloud,
  FolderOpen,
  GitBranch,
  GitCommit,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { FloorPlanState } from '../types/cad';
import {
  GitHubCommitEntry,
  GitHubRemoteProject,
  GitHubSyncConfig,
  GitSharedLibraryRepo,
  buildGitHubFilePath,
  fetchGitHubCommitHistory,
  isGitHubConfigured,
  listGitHubProjects,
  loadProjectFromGitHub,
  saveGitHubConfig,
  saveSharedLibraryRepos,
} from '../io/githubSync';
import {
  SavedProjectMeta,
  deleteLocalProject,
  listSavedProjects,
  loadProjectData,
  slugifyProjectName,
} from '../io/projectStorage';

interface ProjectManagerModalProps {
  initialTab?: 'projects' | 'github' | 'history' | 'libraries';
  canClose: boolean;
  activeProjectId: string;
  activeProjectName: string;
  activeGithubPath?: string;
  ghConfig: GitHubSyncConfig;
  sharedRepos: GitSharedLibraryRepo[];
  onChangeSharedRepos: (repos: GitSharedLibraryRepo[]) => void;
  onSyncSharedLibraries: () => Promise<{ objectsCount: number; materialsCount: number }>;
  onChangeGhConfig: (cfg: GitHubSyncConfig) => void;
  onSelectLocalProject: (id: string, plan: FloorPlanState) => void;
  onSelectRemoteProject: (id: string, path: string, plan: FloorPlanState) => void;
  onCreateNewProject: (name: string) => void;
  onCreateDemoProject: () => void;
  onCommitNow: (message: string) => Promise<void>;
  onClose: () => void;
}

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({
  initialTab = 'projects',
  canClose,
  activeProjectId,
  activeProjectName,
  activeGithubPath,
  ghConfig,
  sharedRepos,
  onChangeSharedRepos,
  onSyncSharedLibraries,
  onChangeGhConfig,
  onSelectLocalProject,
  onSelectRemoteProject,
  onCreateNewProject,
  onCreateDemoProject,
  onCommitNow,
  onClose,
}) => {
  const [tab, setTab] = useState<'projects' | 'github' | 'history' | 'libraries'>(initialTab);
  const [libName, setLibName] = useState('Общая база объектов');
  const [libOwner, setLibOwner] = useState('');
  const [libRepo, setLibRepo] = useState('');
  const [libBranch, setLibBranch] = useState('main');
  const [libFolder, setLibFolder] = useState('library');
  const [libToken, setLibToken] = useState('');
  const [localList, setLocalList] = useState<SavedProjectMeta[]>(() => listSavedProjects());
  const [remoteList, setRemoteList] = useState<GitHubRemoteProject[]>([]);
  const [commits, setCommits] = useState<GitHubCommitEntry[]>([]);
  const [newName, setNewName] = useState('Новая квартира');
  const [commitMsg, setCommitMsg] = useState(`feat(plan): Обновление «${activeProjectName}»`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const ghReady = isGitHubConfigured(ghConfig);
  const currentFilePath =
    activeGithubPath || buildGitHubFilePath(ghConfig, slugifyProjectName(activeProjectName, activeProjectId));

  const refreshRemote = async () => {
    if (!ghReady) return;
    setBusy(true);
    setError(null);
    try {
      const files = await listGitHubProjects(ghConfig);
      setRemoteList(files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки списка GitHub');
    } finally {
      setBusy(false);
    }
  };

  const refreshHistory = async () => {
    if (!ghReady) return;
    setBusy(true);
    setError(null);
    try {
      const hist = await fetchGitHubCommitHistory(ghConfig, currentFilePath);
      setCommits(hist);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки истории Git');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (tab === 'projects' && ghReady) {
      refreshRemote();
    } else if (tab === 'history' && ghReady) {
      refreshHistory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  return (
    <div className="modal-backdrop" style={{ zIndex: 250 }} onClick={canClose ? onClose : undefined}>
      <div
        className="modal-card"
        style={{ width: 660, maxWidth: '94vw', maxHeight: '86vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FolderOpen size={17} color="#38bdf8" />
            <span>Проекты и GitHub-синхронизация</span>
          </div>
          {canClose && (
            <button type="button" className="btn btn-icon" onClick={onClose}>
              <X size={14} />
            </button>
          )}
        </div>

        <div className="segmented" style={{ alignSelf: 'flex-start' }}>
          <button type="button" className={tab === 'projects' ? 'active' : ''} onClick={() => setTab('projects')}>
            <FolderOpen size={12} /> Выбор проекта
          </button>
          <button type="button" className={tab === 'github' ? 'active' : ''} onClick={() => setTab('github')}>
            <GitBranch size={12} /> GitHub / Автосохранение
          </button>
          <button type="button" className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>
            <History size={12} /> История (Git)
          </button>
          <button type="button" className={tab === 'libraries' ? 'active' : ''} onClick={() => setTab('libraries')}>
            <Cloud size={12} /> Общие базы ({sharedRepos.length})
          </button>
        </div>

        {error && (
          <div style={{ padding: '6px 10px', borderRadius: 6, background: 'rgba(239,68,68,0.12)', color: '#fca5a5', fontSize: 12 }}>
            {error}
          </div>
        )}
        {statusMsg && (
          <div style={{ padding: '6px 10px', borderRadius: 6, background: 'rgba(34,197,94,0.12)', color: '#86efac', fontSize: 12 }}>
            {statusMsg}
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 2 }}>
          {tab === 'projects' && (
            <>
              {/* Create new project bar */}
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', background: 'var(--bg-panel-elevated)', padding: 10, borderRadius: 8, border: '1px solid var(--border-strong)' }}>
                <input
                  className="field-input"
                  style={{ flex: 1 }}
                  placeholder="Название нового проекта..."
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={() => onCreateNewProject(newName.trim() || 'Новая квартира')}
                >
                  <Plus size={13} /> Пустой проект
                </button>
                <button type="button" className="btn" onClick={onCreateDemoProject}>
                  Демо-квартира
                </button>
              </div>

              {/* Local saved projects */}
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
                Локальные проекты в браузере ({localList.length})
              </div>
              {localList.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 0' }}>
                  Пока нет сохранённых проектов — создайте новый или откройте демо-квартиру.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {localList.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 10px',
                        borderRadius: 6,
                        background: p.id === activeProjectId ? 'var(--accent-soft)' : 'var(--bg-panel-elevated)',
                        border: p.id === activeProjectId ? '1px solid var(--accent)' : '1px solid var(--border-strong)',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span style={{ fontWeight: 600, fontSize: 13 }}>
                          {p.name}{' '}
                          {p.source === 'github' && (
                            <span style={{ fontSize: 10, color: '#38bdf8', fontWeight: 500 }}>• GitHub</span>
                          )}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          Стен: {p.wallsCount} • Объектов: {p.furnitureCount} •{' '}
                          {new Date(p.updatedAt).toLocaleString('ru-RU')}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-accent"
                          onClick={() => {
                            const data = loadProjectData(p.id);
                            if (data) onSelectLocalProject(p.id, data);
                            else setError('Не удалось прочитать данные проекта из localStorage');
                          }}
                        >
                          Открыть
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-icon"
                          title="Удалить локальную копию"
                          onClick={() => {
                            deleteLocalProject(p.id);
                            setLocalList(listSavedProjects());
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* GitHub remote projects */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
                  Проекты в GitHub ({ghReady ? `${ghConfig.owner}/${ghConfig.repo}` : 'не подключено'})
                </span>
                {ghReady && (
                  <button type="button" className="btn" onClick={refreshRemote} disabled={busy}>
                    <RefreshCw size={12} /> Обновить
                  </button>
                )}
              </div>
              {!ghReady ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Настройте репозиторий на вкладке «GitHub / Автосохранение», чтобы хранить проекты в Git.
                </div>
              ) : remoteList.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  В папке «{ghConfig.folder || '/'}» пока нет `.json` проектов.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {remoteList.map((rf) => (
                    <div
                      key={rf.path}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 10px',
                        borderRadius: 6,
                        background: 'var(--bg-panel-elevated)',
                        border: '1px solid var(--border-strong)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Cloud size={14} color="#38bdf8" />
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 12 }}>{rf.name}</div>
                          <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>{rf.path}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setError(null);
                          try {
                            const { plan } = await loadProjectFromGitHub(ghConfig, rf.path);
                            onSelectRemoteProject(rf.name, rf.path, plan);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Ошибка загрузки из GitHub');
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Загрузить из Git
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'github' && (
            <>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                Проекты сохраняются в формате JSON прямо в ваш репозиторий GitHub через REST API с историей коммитов.
                Токен хранится только локально в вашем браузере (`localStorage`).
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11 }}>
                  <span style={{ color: 'var(--text-muted)' }}>Владелец (GitHub username / org)</span>
                  <input
                    className="field-input"
                    style={{ width: '100%' }}
                    placeholder="username"
                    value={ghConfig.owner}
                    onChange={(e) => {
                      const next = { ...ghConfig, owner: e.target.value };
                      onChangeGhConfig(next);
                      saveGitHubConfig(next);
                    }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11 }}>
                  <span style={{ color: 'var(--text-muted)' }}>Репозиторий</span>
                  <input
                    className="field-input"
                    style={{ width: '100%' }}
                    placeholder="my-floorplans"
                    value={ghConfig.repo}
                    onChange={(e) => {
                      const next = { ...ghConfig, repo: e.target.value };
                      onChangeGhConfig(next);
                      saveGitHubConfig(next);
                    }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11 }}>
                  <span style={{ color: 'var(--text-muted)' }}>Ветка</span>
                  <input
                    className="field-input"
                    style={{ width: '100%' }}
                    placeholder="main"
                    value={ghConfig.branch}
                    onChange={(e) => {
                      const next = { ...ghConfig, branch: e.target.value };
                      onChangeGhConfig(next);
                      saveGitHubConfig(next);
                    }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11 }}>
                  <span style={{ color: 'var(--text-muted)' }}>Папка в репозитории</span>
                  <input
                    className="field-input"
                    style={{ width: '100%' }}
                    placeholder="projects"
                    value={ghConfig.folder}
                    onChange={(e) => {
                      const next = { ...ghConfig, folder: e.target.value };
                      onChangeGhConfig(next);
                      saveGitHubConfig(next);
                    }}
                  />
                </label>
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11 }}>
                <span style={{ color: 'var(--text-muted)' }}>GitHub Personal Access Token (права Contents: Read & Write)</span>
                <input
                  className="field-input"
                  style={{ width: '100%' }}
                  type="password"
                  placeholder="github_pat_... или ghp_..."
                  value={ghConfig.token}
                  onChange={(e) => {
                    const next = { ...ghConfig, token: e.target.value };
                    onChangeGhConfig(next);
                    saveGitHubConfig(next);
                  }}
                />
              </label>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, background: 'var(--bg-panel-elevated)', borderRadius: 8, border: '1px solid var(--border-strong)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={ghConfig.autosaveEnabled}
                    onChange={(e) => {
                      const next = { ...ghConfig, autosaveEnabled: e.target.checked };
                      onChangeGhConfig(next);
                      saveGitHubConfig(next);
                    }}
                  />
                  <span>Автоматически коммитить изменения в GitHub</span>
                </label>
                <select
                  className="select-ctrl"
                  value={ghConfig.autosaveIntervalSec}
                  onChange={(e) => {
                    const next = { ...ghConfig, autosaveIntervalSec: Number(e.target.value) || 120 };
                    onChangeGhConfig(next);
                    saveGitHubConfig(next);
                  }}
                >
                  <option value={60}>Каждую 1 мин</option>
                  <option value={120}>Каждые 2 мин</option>
                  <option value={300}>Каждые 5 мин</option>
                </select>
              </div>

              {ghReady && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, background: 'var(--bg-app)', borderRadius: 8, border: '1px solid var(--accent)' }}>
                  <div style={{ fontSize: 11, fontWeight: 600 }}>
                    Файл текущего проекта: <span className="mono" style={{ color: 'var(--accent)' }}>{currentFilePath}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="field-input"
                      style={{ flex: 1 }}
                      value={commitMsg}
                      onChange={(e) => setCommitMsg(e.target.value)}
                      placeholder="Сообщение коммита..."
                    />
                    <button
                      type="button"
                      className="btn btn-accent"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError(null);
                        setStatusMsg(null);
                        try {
                          await onCommitNow(commitMsg.trim() || `Update ${activeProjectName}`);
                          setStatusMsg('Изменения успешно сохранены в GitHub (commit создан)');
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Ошибка коммита');
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      <GitCommit size={13} /> Сохранить в Git
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'history' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  История коммитов файла: <span className="mono">{currentFilePath}</span>
                </span>
                {ghReady && (
                  <button type="button" className="btn" onClick={refreshHistory} disabled={busy}>
                    <RefreshCw size={12} /> Обновить
                  </button>
                )}
              </div>

              {!ghReady ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Подключите GitHub на вкладке «GitHub / Автосохранение», чтобы просматривать и восстанавливать версии из Git.
                </div>
              ) : commits.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Коммитов для этого файла пока нет. Сделайте первый коммит на вкладке «GitHub / Автосохранение».
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {commits.map((c) => (
                    <div
                      key={c.sha}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 10px',
                        borderRadius: 6,
                        background: 'var(--bg-panel-elevated)',
                        border: '1px solid var(--border-strong)',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600 }}>{c.message}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="mono" style={{ color: '#38bdf8' }}>{c.shortSha}</span>
                          <span>{c.author}</span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <Clock size={10} /> {c.date ? new Date(c.date).toLocaleString('ru-RU') : ''}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setError(null);
                          try {
                            const { plan } = await loadProjectFromGitHub(ghConfig, currentFilePath, c.sha);
                            onSelectRemoteProject(activeProjectId, currentFilePath, plan);
                            setStatusMsg(`Загружена версия ${c.shortSha}`);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Ошибка отката версии');
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        <RotateCcw size={12} /> Восстановить
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'libraries' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Общие GitHub-репозитории объектов и материалов (можно подключить несколько, в т.ч. через ENV):
                </span>
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={busy || sharedRepos.length === 0}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    setStatusMsg(null);
                    try {
                      const res = await onSyncSharedLibraries();
                      setStatusMsg(`Загружено из общих Git-баз: ${res.objectsCount} объектов, ${res.materialsCount} материалов`);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Ошибка синхронизации общих баз');
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <RefreshCw size={12} /> Синхронизировать все
                </button>
              </div>

              {sharedRepos.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {sharedRepos.map((sr) => (
                    <div
                      key={sr.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 10px',
                        borderRadius: 6,
                        background: 'var(--bg-panel-elevated)',
                        border: '1px solid var(--border-strong)',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span style={{ fontWeight: 600, fontSize: 12 }}>
                          {sr.name}{' '}
                          {sr.fromEnv && (
                            <span style={{ fontSize: 10, color: '#38bdf8', fontWeight: 500 }}>• ENV</span>
                          )}
                        </span>
                        <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                          {sr.owner}/{sr.repo} ({sr.branch}/{sr.folder || 'library'})
                        </span>
                      </div>
                      {!sr.fromEnv && (
                        <button
                          type="button"
                          className="btn btn-danger btn-icon"
                          title="Удалить репозиторий"
                          onClick={() => {
                            const next = sharedRepos.filter((x) => x.id !== sr.id);
                            onChangeSharedRepos(next);
                            saveSharedLibraryRepos(next.filter((x) => !x.fromEnv));
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ padding: 10, background: 'var(--bg-panel-elevated)', borderRadius: 8, border: '1px solid var(--border-strong)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  Добавить общий репозиторий объектов и материалов:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <input className="field-input" style={{ width: '100%' }} placeholder="Название базы (напр. Отделка)" value={libName} onChange={(e) => setLibName(e.target.value)} />
                  <input className="field-input" style={{ width: '100%' }} placeholder="Владелец (owner)" value={libOwner} onChange={(e) => setLibOwner(e.target.value)} />
                  <input className="field-input" style={{ width: '100%' }} placeholder="Репозиторий (repo)" value={libRepo} onChange={(e) => setLibRepo(e.target.value)} />
                  <input className="field-input" style={{ width: '100%' }} placeholder="Ветка (main)" value={libBranch} onChange={(e) => setLibBranch(e.target.value)} />
                  <input className="field-input" style={{ width: '100%' }} placeholder="Папка (library)" value={libFolder} onChange={(e) => setLibFolder(e.target.value)} />
                  <input className="field-input" style={{ width: '100%' }} type="password" placeholder="Token (для записи/приватных)" value={libToken} onChange={(e) => setLibToken(e.target.value)} />
                </div>
                <button
                  type="button"
                  className="btn btn-accent"
                  style={{ alignSelf: 'flex-end' }}
                  onClick={() => {
                    if (!libOwner.trim() || !libRepo.trim()) {
                      setError('Укажите владельца и репозиторий');
                      return;
                    }
                    const nextRepo: GitSharedLibraryRepo = {
                      id: `lib_${Date.now()}`,
                      name: libName.trim() || `${libOwner}/${libRepo}`,
                      owner: libOwner.trim(),
                      repo: libRepo.trim(),
                      branch: libBranch.trim() || 'main',
                      folder: libFolder.trim() || 'library',
                      token: libToken.trim(),
                    };
                    const next = [...sharedRepos, nextRepo];
                    onChangeSharedRepos(next);
                    saveSharedLibraryRepos(next.filter((x) => !x.fromEnv));
                    setLibOwner('');
                    setLibRepo('');
                    setLibToken('');
                    setStatusMsg(`Репозиторий «${nextRepo.name}» добавлен. Нажмите «Синхронизировать все».`);
                  }}
                >
                  <Plus size={12} /> Добавить базу
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
