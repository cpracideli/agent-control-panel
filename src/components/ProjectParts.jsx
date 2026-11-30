import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderGit2,
  GitBranch,
  Link2Off,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { bridge } from '../api.js';
import { useT } from '../i18n.jsx';
import { Badge, Btn, ErrorBox, Field, IconButton, Modal, Sheet, haptic, useAction, useFmt, useLoad, useToast } from '../ui.jsx';
import { Disclosure } from '../native.jsx';
import { BotSelect } from '../pages/Bots.jsx';
import {
  PROJECT_COLORS,
  PROJECT_EMOJIS,
  parseDotEnvText,
  projectBranch,
  projectRepoFullName,
  projectWorkdirDisplay,
  slugifyProject,
} from '../lib/projects.js';

export function ProjectTile({ project, size = 38, className = '' }) {
  const color = project?.color || '#5856d6';
  const radius = size <= 22 ? 6 : size <= 36 ? 10 : size >= 56 ? 18 : 12;
  return (
    <span
      className={'proj-tile' + (className ? ' ' + className : '')}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        fontSize: Math.round(size * 0.5),
        background: color + '26',
        borderColor: color + '55',
        color,
      }}
      aria-hidden
    >
      {project?.emoji ? project.emoji : <FolderGit2 size={Math.round(size * 0.5)} />}
    </span>
  );
}

export function GitStatusBadges({ status, error, t }) {
  if (error) return <Badge kind="err">{t('proj.gitErr')}</Badge>;
  if (!status) return null;
  if (!status.isGit) return <Badge kind="muted">{t('proj.gitNotRepo')}</Badge>;
  const dirtyCount = (status.staged || 0) + (status.changed || 0) + (status.untracked || 0);
  return (
    <>
      {status.dirty
        ? <Badge kind="warn">{t('proj.gitDirty', { n: Math.max(1, dirtyCount) })}</Badge>
        : <Badge kind="ok">{t('proj.gitClean')}</Badge>}
      {status.behind > 0 && <Badge kind="warn">{t('proj.gitBehind', { n: status.behind })}</Badge>}
      {status.ahead > 0 && <Badge kind="muted">{t('proj.gitAhead', { n: status.ahead })}</Badge>}
    </>
  );
}

export function ProjectFormModal({ initial, initialSection, bots, providers, onClose, onSaved }) {
  const t = useT();
  const toast = useToast();
  const editing = Boolean(initial?.id);
  const envSectionRef = useRef(null);

  const [f, setF] = useState(() => ({
    name: initial?.name || '',
    slug: initial?.id || '',
    description: initial?.description || '',
    emoji: initial?.emoji || '📁',
    color: initial?.color || PROJECT_COLORS[0],
    instructions: initial?.instructions || '',
    defaultBot: initial?.defaultBot || '',
    defaultProvider: initial?.defaultProvider || '',
    defaultModel: initial?.defaultModel || '',
    mode: initial?.mode || 'github',
    repo: initial?.repo?.fullName || '',
    repoUrl: '',
    branch: initial?.repo?.branch || 'main',
    workdir: initial?.workdirRel || '',
    initGit: true,
  }));
  const [slugTouched, setSlugTouched] = useState(Boolean(initial?.id));
  const [manualRepo, setManualRepo] = useState(false);
  const [repoQuery, setRepoQuery] = useState('');
  const [dirQuery, setDirQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  // GitHub repos & workspace dirs (loaded on demand during creation)
  const [ghState, setGhState] = useState({ loading: false, loaded: false, data: null, error: '' });
  const [dirsState, setDirsState] = useState({ loading: false, loaded: false, data: null, error: '' });

  const loadGhRepos = async (refresh = false) => {
    setGhState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = await bridge.githubRepos(refresh);
      setGhState({ loading: false, loaded: true, data, error: '' });
      if (data && data.authenticated === false && !f.repo) setManualRepo(true);
    } catch (e) {
      setGhState((s) => ({ ...s, loading: false, loaded: true, error: e.message }));
    }
  };

  const loadWorkspaceDirs = async () => {
    setDirsState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = await bridge.workspaceDirs();
      setDirsState({ loading: false, loaded: true, data, error: '' });
    } catch (e) {
      setDirsState((s) => ({ ...s, loading: false, loaded: true, error: e.message }));
    }
  };

  useEffect(() => {
    if (editing) return;
    if (f.mode === 'github' && !ghState.loaded && !ghState.loading) loadGhRepos(false);
    if (f.mode === 'existing' && !dirsState.loaded && !dirsState.loading) loadWorkspaceDirs();
  }, [editing, f.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Env vars state
  // savedEnvs: [{ key, hint, updated, replacing: bool, newValue: '', show: bool, deleted: bool }]
  const [savedEnvs, setSavedEnvs] = useState([]);
  const [envLoading, setEnvLoading] = useState(editing);
  const [envLoadErr, setEnvLoadErr] = useState('');
  // newEnvs: [{ id, key, value, show }]
  const [newEnvs, setNewEnvs] = useState([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const envSeq = useRef(0);

  useEffect(() => {
    if (!editing) return;
    let cancel = false;
    setEnvLoading(true);
    bridge.projectEnvs(initial.id)
      .then((res) => {
        if (cancel) return;
        setSavedEnvs((res?.items || []).map((it) => ({
          ...it,
          replacing: false,
          newValue: '',
          show: false,
          deleted: false,
        })));
        setEnvLoadErr('');
      })
      .catch((e) => { if (!cancel) setEnvLoadErr(e.message); })
      .finally(() => { if (!cancel) setEnvLoading(false); });
    return () => { cancel = true; };
  }, [editing, initial?.id]);

  useEffect(() => {
    if (initialSection === 'env' && envSectionRef.current) {
      setTimeout(() => envSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    }
  }, [initialSection]);

  const effectiveSlug = slugTouched ? slugifyProject(f.slug) : slugifyProject(f.name);
  const set = (k) => (e) => setF((cur) => ({ ...cur, [k]: e.target.value }));

  const ghRepos = useMemo(() => {
    const items = ghState.data?.repos || [];
    const q = repoQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((r) =>
      String(r.fullName || '').toLowerCase().includes(q)
      || String(r.description || '').toLowerCase().includes(q)
      || String(r.language || '').toLowerCase().includes(q),
    );
  }, [ghState.data, repoQuery]);

  const wsDirs = useMemo(() => {
    const items = dirsState.data?.dirs || [];
    const q = dirQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((d) =>
      String(d.name || '').toLowerCase().includes(q)
      || String(d.rel || '').toLowerCase().includes(q),
    );
  }, [dirsState.data, dirQuery]);

  const provs = providers?.providers || [];
  const selProv = provs.find((p) => p.id === f.defaultProvider) || null;

  const pickRepo = (r) => {
    setF((cur) => ({
      ...cur,
      repo: r.fullName,
      repoUrl: '',
      branch: r.defaultBranch || cur.branch || 'main',
      name: cur.name.trim() ? cur.name : r.name,
      slug: slugTouched ? cur.slug : slugifyProject(r.name),
    }));
  };

  const pickDir = (d) => {
    if (d.linkedProjectId) return;
    setF((cur) => ({
      ...cur,
      workdir: d.rel || d.name,
      name: cur.name.trim() ? cur.name : d.name,
      slug: slugTouched ? cur.slug : slugifyProject(d.name),
    }));
  };

  const addEnvRow = () => {
    setNewEnvs((cur) => [...cur, { id: ++envSeq.current, key: '', value: '', show: false }]);
  };

  const applyImportEnv = () => {
    const { entries, invalid } = parseDotEnvText(importText);
    if (!entries.length) {
      toast(t('proj.envImportNone'), 'err');
      return;
    }
    const savedKeys = new Set(savedEnvs.map((x) => x.key));
    const updatesForSaved = new Map();
    const toAdd = [];
    for (const ent of entries) {
      if (savedKeys.has(ent.key)) updatesForSaved.set(ent.key, ent.value);
      else toAdd.push(ent);
    }
    if (updatesForSaved.size > 0) {
      setSavedEnvs((cur) => cur.map((item) => (
        updatesForSaved.has(item.key)
          ? { ...item, replacing: true, deleted: false, newValue: updatesForSaved.get(item.key) }
          : item
      )));
    }
    if (toAdd.length > 0) {
      setNewEnvs((cur) => {
        const next = cur.filter((x) => x.key.trim() || x.value);
        for (const ent of toAdd) {
          const existingIdx = next.findIndex((x) => x.key.trim().toUpperCase() === ent.key);
          if (existingIdx >= 0) next[existingIdx] = { ...next[existingIdx], key: ent.key, value: ent.value };
          else next.push({ id: ++envSeq.current, key: ent.key, value: ent.value, show: false });
        }
        return next;
      });
    }
    setImportText('');
    setImportOpen(false);
    toast(t('proj.envImportAdded', { n: entries.length }) + (invalid.length ? ' · ' + t('proj.envImportInvalid', { n: invalid.length }) : ''));
  };

  const onEnvFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImportText(String(reader.result || ''));
    reader.readAsText(file);
    e.target.value = '';
  };

  const canSubmit = useMemo(() => {
    if (saving) return false;
    if (!f.name.trim()) return false;
    if (!editing) {
      if (f.mode === 'github') {
        const chosen = manualRepo ? f.repoUrl.trim() : f.repo.trim();
        if (!chosen) return false;
      } else if (f.mode === 'existing') {
        if (!f.workdir.trim()) return false;
      }
    }
    return true;
  }, [saving, f, editing, manualRepo]);

  const submit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setFormErr('');
    try {
      const varsToSave = {};
      for (const item of savedEnvs) {
        if (!item.deleted && item.replacing && item.newValue !== '') {
          varsToSave[item.key] = item.newValue;
        }
      }
      for (const row of newEnvs) {
        const k = row.key.trim().toUpperCase();
        if (k) varsToSave[k] = row.value;
      }
      const keysToDelete = savedEnvs.filter((item) => item.deleted).map((item) => item.key);

      let result;
      if (editing) {
        const patchBody = {
          name: f.name.trim(),
          description: f.description.trim(),
          emoji: f.emoji.trim() || '📁',
          color: f.color,
          instructions: f.instructions,
          defaultBot: f.defaultBot,
          defaultProvider: f.defaultProvider,
          defaultModel: f.defaultProvider ? f.defaultModel : '',
        };
        result = await bridge.patchProject(initial.id, patchBody);
      } else {
        const body = {
          name: f.name.trim(),
          slug: effectiveSlug || undefined,
          description: f.description.trim(),
          emoji: f.emoji.trim() || '📁',
          color: f.color,
          mode: f.mode,
          instructions: f.instructions,
          defaultBot: f.defaultBot,
          defaultProvider: f.defaultProvider,
          defaultModel: f.defaultProvider ? f.defaultModel : '',
        };
        if (f.mode === 'github') {
          const repoVal = manualRepo ? f.repoUrl.trim() : f.repo.trim();
          body.repo = repoVal;
          if (/^https?:\/\//i.test(repoVal)) body.repoUrl = repoVal;
          if (f.branch.trim()) body.branch = f.branch.trim();
        } else if (f.mode === 'existing') {
          body.workdir = f.workdir.trim();
        } else {
          body.initGit = Boolean(f.initGit);
        }
        result = await bridge.addProject(body);
      }

      const projectId = result?.id || initial?.id;
      const envErrors = [];
      if (projectId && keysToDelete.length) {
        for (const key of keysToDelete) {
          try { await bridge.deleteProjectEnv(projectId, key); }
          catch (err) { envErrors.push(`${key}: ${err.message}`); }
        }
      }
      if (projectId && Object.keys(varsToSave).length) {
        try { await bridge.setProjectEnv(projectId, { vars: varsToSave }); }
        catch (err) { envErrors.push(err.message); }
      }

      haptic(8);
      if (envErrors.length) {
        toast(t('proj.envPartialErr', { e: envErrors.join('; ') }), 'err');
      } else {
        toast(editing ? t('proj.saved') : t('proj.created'));
      }
      window.dispatchEvent(new Event('acp:projects-changed'));
      onSaved?.(result);
      onClose();
    } catch (err) {
      setFormErr(err.message || 'Erro ao salvar projeto');
      toast(err.message || 'Erro ao salvar projeto', 'err');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={editing ? t('proj.editTitle', { n: initial.name }) : t('proj.newTitle')} onClose={onClose} wide>
      <form className="stack" onSubmit={submit}>
        <ErrorBox error={formErr} />

        {/* Block 1: Identity & Instructions */}
        <div className="form-grid">
          <Field label={t('proj.name')}>
            <input required autoFocus={!editing} value={f.name} onChange={set('name')} placeholder={t('proj.namePh')} maxLength={60} />
          </Field>
          <Field label={t('proj.desc')}>
            <input value={f.description} onChange={set('description')} placeholder={t('proj.descPh')} maxLength={200} />
          </Field>
        </div>

        <div className="form-grid">
          <Field label={t('proj.emoji')}>
            <div className="row wrap emoji-pick">
              <ProjectTile project={{ emoji: f.emoji, color: f.color }} size={34} />
              <input className="emoji-input" value={f.emoji} onChange={set('emoji')} maxLength={8} aria-label={t('proj.emoji')} />
              {PROJECT_EMOJIS.map((x) => (
                <button type="button" key={x} className={'ghost small' + (f.emoji === x ? ' on' : '')} onClick={() => setF((cur) => ({ ...cur, emoji: x }))}>{x}</button>
              ))}
            </div>
          </Field>
          <Field label={t('proj.color')}>
            <div className="row wrap">
              {PROJECT_COLORS.map((c) => (
                <button type="button" key={c} className={'color-dot' + (f.color === c ? ' on' : '')} style={{ background: c }} aria-label={c} onClick={() => setF((cur) => ({ ...cur, color: c }))} />
              ))}
            </div>
          </Field>
        </div>

        <Field label={t('proj.instructions')} hint={t('proj.instructionsHint')}>
          <textarea rows={4} value={f.instructions} onChange={set('instructions')} placeholder={t('proj.instructionsPh')} />
        </Field>

        {/* Block 2: GitHub Repo & Workspace */}
        <div className="trigger-box stack">
          <b className="with-ic small"><FolderGit2 size={15} /> {t('proj.workspaceSection')}</b>
          {editing ? (
            <div className="stack" style={{ gap: 6 }}>
              <dl className="kv small">
                <dt>{t('proj.localPath')}</dt>
                <dd><code className="mono">{projectWorkdirDisplay(initial)}</code></dd>
                {projectRepoFullName(initial) && (
                  <>
                    <dt>{t('proj.repoLabel')}</dt>
                    <dd className="mono">{projectRepoFullName(initial)}{projectBranch(initial) ? ` (${projectBranch(initial)})` : ''}</dd>
                  </>
                )}
              </dl>
              <small className="muted">{t('proj.workdirImmutable')}</small>
            </div>
          ) : (
            <>
              <div className="seg" role="tablist" aria-label={t('proj.workspaceSection')}>
                {['github', 'existing', 'local'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={f.mode === m}
                    className={f.mode === m ? 'on' : ''}
                    onClick={() => setF((cur) => ({ ...cur, mode: m }))}
                  >
                    {t('proj.mode.' + m)}
                  </button>
                ))}
              </div>

              {f.mode === 'github' && (
                <div className="stack" style={{ gap: 10 }}>
                  {ghState.data?.authenticated === false && (
                    <div className="banner warn" style={{ borderRadius: 10 }}>
                      <AlertTriangle size={14} />
                      <span>{ghState.data.error || t('proj.ghUnauth')}</span>
                    </div>
                  )}
                  <ErrorBox error={ghState.error} onRetry={() => loadGhRepos(true)} />
                  {!manualRepo ? (
                    <>
                      <div className="row" style={{ gap: 6 }}>
                        <label className="search grow">
                          <Search size={14} />
                          <input value={repoQuery} onChange={(e) => setRepoQuery(e.target.value)} placeholder={t('proj.repoSearchPh')} />
                          {repoQuery && <button type="button" className="ghost bare icon" onClick={() => setRepoQuery('')}><X size={13} /></button>}
                        </label>
                        <IconButton icon={RefreshCw} className="ghost small" label={t('limit.refreshStatus')} disabled={ghState.loading} onClick={() => loadGhRepos(true)} />
                      </div>
                      <div className="proj-repo-list" role="listbox" aria-label={t('proj.mode.github')}>
                        {ghState.loading && !ghState.data && (
                          <div className="row" style={{ padding: 14, justifyContent: 'center' }}><span className="spin" /><span className="muted small">{t('common.loading')}</span></div>
                        )}
                        {!ghState.loading && !ghRepos.length && (
                          <div className="muted small" style={{ padding: 14, textAlign: 'center' }}>{t('proj.repoEmpty')}</div>
                        )}
                        {ghRepos.map((r) => {
                          const selected = f.repo === r.fullName;
                          return (
                            <button
                              key={r.fullName}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={'proj-repo-item' + (selected ? ' on' : '')}
                              onClick={() => pickRepo(r)}
                            >
                              <div className="grow" style={{ minWidth: 0 }}>
                                <div className="row wrap" style={{ gap: 6 }}>
                                  <b className="mono small ellipsis">{r.fullName}</b>
                                  {r.private && <Badge kind="muted">{t('proj.repoPrivate')}</Badge>}
                                  {r.language && <span className="muted small">{r.language}</span>}
                                  {r.linkedProjectId && <Badge kind="ok">{t('proj.repoLinked')}</Badge>}
                                </div>
                                {r.description && <div className="muted small ellipsis">{r.description}</div>}
                              </div>
                              {selected && <Check size={16} className="proj-repo-chk" />}
                            </button>
                          );
                        })}
                      </div>
                      <div>
                        <button type="button" className="ghost bare small" style={{ color: 'var(--accent)', padding: '2px 0' }} onClick={() => setManualRepo(true)}>
                          {t('proj.repoManualToggle')}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="stack" style={{ gap: 6 }}>
                      <Field label={t('proj.repoUrl')}>
                        <input className="mono" value={f.repoUrl} onChange={set('repoUrl')} placeholder={t('proj.repoUrlPh')} />
                      </Field>
                      {ghState.data?.authenticated !== false && (
                        <div>
                          <button type="button" className="ghost bare small" style={{ color: 'var(--accent)', padding: '2px 0' }} onClick={() => setManualRepo(false)}>
                            {t('proj.repoPickerToggle')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="form-grid">
                    <Field label={t('proj.branch')}>
                      <input className="mono" value={f.branch} onChange={set('branch')} placeholder={t('proj.branchPh')} />
                    </Field>
                    <Field label={t('proj.slug')} hint={t('proj.slugHint', { s: effectiveSlug || 'meu-projeto' })}>
                      <input className="mono" value={slugTouched ? f.slug : effectiveSlug} onChange={(e) => { setSlugTouched(true); setF((cur) => ({ ...cur, slug: e.target.value })); }} placeholder="meu-projeto" />
                    </Field>
                  </div>
                </div>
              )}

              {f.mode === 'existing' && (
                <div className="stack" style={{ gap: 10 }}>
                  <ErrorBox error={dirsState.error} onRetry={loadWorkspaceDirs} />
                  <div className="row" style={{ gap: 6 }}>
                    <label className="search grow">
                      <Search size={14} />
                      <input value={dirQuery} onChange={(e) => setDirQuery(e.target.value)} placeholder={t('common.filter')} />
                    </label>
                    <IconButton icon={RefreshCw} className="ghost small" label={t('limit.refreshStatus')} disabled={dirsState.loading} onClick={loadWorkspaceDirs} />
                  </div>
                  <div className="proj-repo-list" role="listbox" aria-label={t('proj.existingDir')}>
                    {dirsState.loading && !dirsState.data && (
                      <div className="row" style={{ padding: 14, justifyContent: 'center' }}><span className="spin" /><span className="muted small">{t('common.loading')}</span></div>
                    )}
                    {!dirsState.loading && !wsDirs.length && (
                      <div className="muted small" style={{ padding: 14, textAlign: 'center' }}>{t('proj.existingEmpty')}</div>
                    )}
                    {wsDirs.map((d) => {
                      const rel = d.rel || d.name;
                      const selected = f.workdir === rel;
                      const linked = Boolean(d.linkedProjectId);
                      return (
                        <button
                          key={rel}
                          type="button"
                          role="option"
                          disabled={linked}
                          aria-selected={selected}
                          className={'proj-repo-item' + (selected ? ' on' : '')}
                          onClick={() => pickDir(d)}
                        >
                          <Folder size={15} className="muted" />
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div className="row wrap" style={{ gap: 6 }}>
                              <b className="mono small ellipsis">{rel}</b>
                              {d.isGit && <Badge kind="muted">{t('proj.existingGit')}</Badge>}
                              {linked && <Badge kind="ok">{t('proj.repoLinked')}</Badge>}
                            </div>
                          </div>
                          {selected && <Check size={16} className="proj-repo-chk" />}
                        </button>
                      );
                    })}
                  </div>
                  <Field label={t('proj.existingDir')} hint={t('proj.existingDirHint')}>
                    <input className="mono" value={f.workdir} onChange={set('workdir')} placeholder={t('proj.existingDirPh')} />
                  </Field>
                </div>
              )}

              {f.mode === 'local' && (
                <div className="stack" style={{ gap: 10 }}>
                  <Field label={t('proj.slug')} hint={t('proj.slugHint', { s: effectiveSlug || 'meu-projeto' })}>
                    <input className="mono" value={slugTouched ? f.slug : effectiveSlug} onChange={(e) => { setSlugTouched(true); setF((cur) => ({ ...cur, slug: e.target.value })); }} placeholder="meu-projeto" />
                  </Field>
                  <label className="check">
                    <input type="checkbox" checked={Boolean(f.initGit)} onChange={(e) => setF((cur) => ({ ...cur, initGit: e.target.checked }))} />
                    <span>{t('proj.initGit')}</span>
                  </label>
                </div>
              )}
            </>
          )}
        </div>

        {/* Optional execution defaults */}
        <Disclosure
          className="trigger-box"
          open={Boolean(f.defaultBot || f.defaultProvider || f.defaultModel)}
          summary={<b className="with-ic small"><Settings2 size={14} /> {t('proj.defaults')}</b>}
        >
          <div className="form-grid" style={{ marginTop: 10 }}>
            <Field label={t('proj.defaultBot')}>
              <BotSelect bots={bots || []} value={f.defaultBot} onChange={(defaultBot) => setF((cur) => ({ ...cur, defaultBot }))} label={t('proj.defaultBot')} emptyLabel={t('bots.inherit')} emptyValue="" />
            </Field>
            <Field label={t('proj.defaultProvider')}>
              <select value={f.defaultProvider} onChange={(e) => setF((cur) => ({ ...cur, defaultProvider: e.target.value, defaultModel: '' }))}>
                <option value="">{t('bots.inherit')}</option>
                {provs.map((p) => <option key={p.id} value={p.id} disabled={!p.installed}>{p.name}</option>)}
              </select>
            </Field>
            {selProv && (
              <Field label={t('proj.defaultModel')}>
                <select value={f.defaultModel} onChange={set('defaultModel')}>
                  <option value="">{t('bots.inherit')}</option>
                  {(selProv.models || []).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </Field>
            )}
          </div>
        </Disclosure>

        {/* Block 3: Environment Variables */}
        <div ref={envSectionRef} className="trigger-box stack">
          <div className="row between wrap" style={{ gap: 8 }}>
            <div className="row wrap" style={{ gap: 6 }}>
              <b className="with-ic small"><Lock size={14} /> {t('proj.envTitle')}</b>
              <Badge kind="ok">AES-256-GCM</Badge>
            </div>
            <Btn icon={Upload} type="button" className="ghost small" onClick={() => setImportOpen((o) => !o)}>
              {t('proj.envImport')}
            </Btn>
          </div>

          {importOpen && (
            <div className="stack proj-import-box">
              <div className="row wrap between" style={{ gap: 6 }}>
                <label className="btn ghost small" style={{ cursor: 'pointer' }}>
                  <Upload size={14} /> {t('proj.envImportFile')}
                  <input type="file" accept=".env,.txt,text/plain" hidden onChange={onEnvFile} />
                </label>
                <div className="row" style={{ gap: 6 }}>
                  <button type="button" className="ghost small" onClick={() => { setImportOpen(false); setImportText(''); }}>{t('common.cancel')}</button>
                  <button type="button" className="small" disabled={!importText.trim()} onClick={applyImportEnv}>{t('proj.envImportApply')}</button>
                </div>
              </div>
              <textarea rows={4} className="mono" value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={t('proj.envImportPh')} />
            </div>
          )}

          <ErrorBox error={envLoadErr} />
          {envLoading && <div className="row small muted"><span className="spin" /> {t('common.loading')}</div>}

          {!envLoading && !savedEnvs.length && !newEnvs.length && (
            <div className="muted small">{t('proj.envEmpty')}</div>
          )}

          {savedEnvs.map((item) => (
            <div key={item.key} className={'env-row proj-env-row' + (item.deleted ? ' proj-env-deleted' : '')}>
              <code className="mono env-key" title={item.key}>{item.key}</code>
              {item.deleted ? (
                <span className="muted small">{t('proj.envMarkedDelete')}</span>
              ) : item.replacing ? (
                <input
                  className="mono"
                  type={item.show ? 'text' : 'password'}
                  value={item.newValue}
                  placeholder={t('proj.envValPh')}
                  aria-label={item.key}
                  onChange={(e) => setSavedEnvs((cur) => cur.map((x) => (x.key === item.key ? { ...x, newValue: e.target.value } : x)))}
                />
              ) : (
                <input
                  className="mono proj-env-saved"
                  type="text"
                  readOnly
                  disabled
                  value={item.hint || t('proj.envSavedMask')}
                  aria-label={item.key}
                />
              )}
              <div className="row proj-env-acts">
                {item.deleted ? (
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => setSavedEnvs((cur) => cur.map((x) => (x.key === item.key ? { ...x, deleted: false } : x)))}
                  >
                    <RotateCcw size={13} /> {t('proj.envUndoDelete')}
                  </button>
                ) : (
                  <>
                    {item.replacing ? (
                      <>
                        <IconButton
                          icon={item.show ? EyeOff : Eye}
                          label={item.show ? t('common.hide') : t('common.view')}
                          onClick={() => setSavedEnvs((cur) => cur.map((x) => (x.key === item.key ? { ...x, show: !x.show } : x)))}
                        />
                        <IconButton
                          icon={X}
                          label={t('common.cancel')}
                          onClick={() => setSavedEnvs((cur) => cur.map((x) => (x.key === item.key ? { ...x, replacing: false, newValue: '', show: false } : x)))}
                        />
                      </>
                    ) : (
                      <IconButton
                        icon={Pencil}
                        label={t('proj.envReplace')}
                        onClick={() => setSavedEnvs((cur) => cur.map((x) => (x.key === item.key ? { ...x, replacing: true } : x)))}
                      />
                    )}
                    <IconButton
                      icon={Trash2}
                      className="ghost danger-text"
                      label={t('common.remove')}
                      onClick={() => setSavedEnvs((cur) => cur.map((x) => (x.key === item.key ? { ...x, deleted: true, replacing: false, newValue: '' } : x)))}
                    />
                  </>
                )}
              </div>
            </div>
          ))}

          {newEnvs.map((row) => (
            <div key={row.id} className="env-row proj-env-row">
              <input
                className="mono"
                value={row.key}
                placeholder={t('proj.envKeyPh')}
                aria-label={t('env.name')}
                onChange={(e) => setNewEnvs((cur) => cur.map((x) => (x.id === row.id ? { ...x, key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') } : x)))}
              />
              <input
                className="mono"
                type={row.show ? 'text' : 'password'}
                value={row.value}
                placeholder={t('proj.envValPh')}
                aria-label={t('env.value')}
                onChange={(e) => setNewEnvs((cur) => cur.map((x) => (x.id === row.id ? { ...x, value: e.target.value } : x)))}
              />
              <div className="row proj-env-acts">
                <IconButton
                  icon={row.show ? EyeOff : Eye}
                  label={row.show ? t('common.hide') : t('common.view')}
                  onClick={() => setNewEnvs((cur) => cur.map((x) => (x.id === row.id ? { ...x, show: !x.show } : x)))}
                />
                <IconButton
                  icon={Trash2}
                  className="ghost danger-text"
                  label={t('common.remove')}
                  onClick={() => setNewEnvs((cur) => cur.filter((x) => x.id !== row.id))}
                />
              </div>
            </div>
          ))}

          <div>
            <Btn icon={Plus} type="button" className="ghost small" onClick={addEnvRow}>
              {t('proj.envAdd')}
            </Btn>
          </div>
        </div>

        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="primary" disabled={!canSubmit}>
            {saving ? (f.mode === 'github' && !editing ? t('proj.cloning') : t('common.loading')) : t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ProjectDeleteModal({ project, onClose, onDeleted }) {
  const t = useT();
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [busy, run] = useAction();

  if (!project) return null;
  const workdir = projectWorkdirDisplay(project);

  const confirmDelete = async () => {
    haptic([10, 30, 10]);
    const r = await run('del', () => bridge.deleteProject(project.id, project.canDeleteFiles === true && deleteFiles), t('proj.deleted'));
    if (r !== undefined) {
      window.dispatchEvent(new Event('acp:projects-changed'));
      onDeleted?.(r);
      onClose();
    }
  };

  return (
    <Modal title={t('proj.deleteTitle')} onClose={onClose}>
      <div className="stack">
        <p style={{ margin: 0 }}>
          {t('proj.deleteDesc', { n: project.name, c: project.chatCount || 0 })}
        </p>
        {project.canDeleteFiles === true && (
          <div className="proj-danger-box stack">
            <label className="check">
              <input type="checkbox" checked={deleteFiles} onChange={(e) => setDeleteFiles(e.target.checked)} />
              <span>{t('proj.deleteFilesLabel', { p: workdir })}</span>
            </label>
            {deleteFiles && (
              <div className="row small danger-text" style={{ alignItems: 'flex-start' }}>
                <AlertTriangle size={15} style={{ flex: 'none', marginTop: 2 }} />
                <span>{t('proj.deleteFilesWarn')}</span>
              </div>
            )}
          </div>
        )}
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose} disabled={busy === 'del'}>{t('common.cancel')}</button>
          <button type="button" className="danger" disabled={busy === 'del'} onClick={confirmDelete}>
            {t('proj.deleteBtn')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function MoveToProjectSheet({ chat, projects = [], currentProjectId = '', onSelect, onClose }) {
  const t = useT();
  const active = useMemo(() => (projects || []).filter((p) => !p.archived), [projects]);

  return (
    <Sheet title={t('proj.moveToProject')} onClose={onClose}>
      <p className="muted small" style={{ margin: '0 4px 12px' }}>{t('proj.moveHint')}</p>
      <div className="group">
        {active.map((p) => {
          const isCur = p.id === currentProjectId;
          const repo = projectRepoFullName(p);
          const branch = projectBranch(p);
          return (
            <button
              key={p.id}
              type="button"
              className={'group-row press' + (isCur ? ' on' : '')}
              onClick={() => {
                haptic(6);
                onClose();
                if (!isCur) onSelect(p.id, p);
              }}
            >
              <ProjectTile project={p} size={28} />
              <span className="grow">
                <b className="ellipsis">{p.name}</b>
                <small className="muted ellipsis mono">{repo ? `${repo}${branch ? ' · ' + branch : ''}` : (p.workdirRel || p.id)}</small>
              </span>
              {isCur && <Check size={17} />}
            </button>
          );
        })}
        <button
          type="button"
          className={'group-row press' + (!currentProjectId ? ' on' : '')}
          onClick={() => {
            haptic(6);
            onClose();
            if (currentProjectId) onSelect('', null);
          }}
        >
          <span className="row-ic ic-plain"><MessageCircle size={16} /></span>
          <span className="grow"><b>{t('proj.generalNoProject')}</b></span>
          {!currentProjectId && <Check size={17} />}
        </button>
      </div>
    </Sheet>
  );
}

export function ProjectContextSheet({ project, chat, onClose, onSwitchProject, onUnlink, onOpenEdit, onProjectUpdated }) {
  const t = useT();
  const f = useFmt();
  const toast = useToast();
  const fullL = useLoad(() => bridge.project(project.id), [project.id]);
  const gitL = useLoad(() => bridge.projectGitStatus(project.id), [project.id]);
  const envL = useLoad(() => bridge.projectEnvs(project.id), [project.id]);
  const [syncing, setSyncing] = useState(false);
  const [syncErr, setSyncErr] = useState('');
  const [autostash, setAutostash] = useState(false);

  const p = fullL.data || project;
  const workdir = projectWorkdirDisplay(p);
  const repoName = projectRepoFullName(p);
  const branch = gitL.data?.branch || projectBranch(p);
  const isGit = gitL.data?.isGit || Boolean(repoName);

  const doSync = async () => {
    setSyncing(true);
    setSyncErr('');
    try {
      const res = await bridge.syncProject(p.id, { autostash });
      haptic(8);
      toast(t('proj.syncOk'));
      gitL.reload(true);
      fullL.reload(true);
      onProjectUpdated?.(res);
    } catch (e) {
      setSyncErr(e.message);
      if (e.status === 409) setAutostash(true);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Sheet title={p.name} onClose={onClose}>
      {/* Section 1: Identity */}
      <div className="group pad stack" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
          <ProjectTile project={p} size={42} />
          <div className="grow" style={{ minWidth: 0 }}>
            <b style={{ display: 'block', fontSize: 16 }}>{p.name}</b>
            <div className="muted small">{p.description || t('proj.noDesc')}</div>
          </div>
        </div>
        {workdir && (
          <div className="row between" style={{ gap: 6, background: 'var(--sunken)', padding: '6px 10px', borderRadius: 10 }}>
            <code className="mono small muted ellipsis">{workdir}</code>
            <IconButton icon={Copy} size={13} className="ghost bare" label={t('common.copy')} onClick={() => { navigator.clipboard.writeText(workdir); toast(t('common.copied')); }} />
          </div>
        )}
      </div>

      {/* Section 2: Git & Workspace */}
      {isGit && (
        <>
          <div className="group-label">{t('proj.gitSection')}</div>
          <div className="group pad stack" style={{ gap: 10 }}>
            <div className="row wrap between" style={{ gap: 6 }}>
              <div className="row wrap" style={{ gap: 6 }}>
                {repoName && <span className="mono small"><b>{repoName}</b></span>}
                {branch && <span className="chip mono"><GitBranch size={11} style={{ verticalAlign: -1, marginRight: 4 }} />{branch}</span>}
              </div>
              <div className="row wrap" style={{ gap: 4 }}>
                {syncing && <Badge kind="warn"><span className="spin" /> {t('proj.syncing')}</Badge>}
                <GitStatusBadges status={gitL.data} error={gitL.error || syncErr} t={t} />
              </div>
            </div>
            {gitL.data?.lastCommit && (
              <div className="muted small ellipsis" title={gitL.data.lastCommit.message}>
                <code className="mono">{gitL.data.lastCommit.shortHash}</code> · {gitL.data.lastCommit.message}
              </div>
            )}
            <ErrorBox error={syncErr || gitL.error} onRetry={doSync} />
            {(gitL.data?.dirty || autostash) && (
              <label className="check small">
                <input type="checkbox" checked={autostash} onChange={(e) => setAutostash(e.target.checked)} />
                <span>{t('proj.autostash')}</span>
              </label>
            )}
            <div className="row between wrap" style={{ gap: 8 }}>
              <small className="muted">{p.lastSyncedAt ? t('proj.lastSync', { t: f.ago(p.lastSyncedAt) }) : ''}</small>
              <Btn icon={RefreshCw} className="small" disabled={syncing} onClick={doSync}>
                {syncing ? t('proj.syncing') : t('proj.sync')}
              </Btn>
            </div>
          </div>
        </>
      )}

      {/* Section 3: Instructions */}
      <div className="group-label">{t('proj.instructions')}</div>
      <div className="group pad stack" style={{ gap: 8 }}>
        <Disclosure
          open={Boolean(p.instructions)}
          summary={<span className="small">{p.instructions ? t('proj.instructions') : t('proj.noInstructions')}</span>}
        >
          {p.instructions
            ? <pre className="history-preview">{p.instructions}</pre>
            : <p className="muted small" style={{ margin: '6px 0 0' }}>{t('proj.noInstructions')}</p>}
        </Disclosure>
        <div className="row end">
          <button type="button" className="ghost small" onClick={() => { onClose(); onOpenEdit?.(p, 'instructions'); }}>
            <Pencil size={13} /> {t('common.edit')}
          </button>
        </div>
      </div>

      {/* Section 4: Environment Variables */}
      <div className="group-label">{t('proj.envTitle')}</div>
      <div className="group pad stack" style={{ gap: 8 }}>
        <div className="row between wrap" style={{ gap: 6 }}>
          <Badge kind="ok">AES-256-GCM</Badge>
          <Btn icon={Lock} className="ghost small" onClick={() => { onClose(); onOpenEdit?.(p, 'env'); }}>
            {t('proj.envManage')}
          </Btn>
        </div>
        <ErrorBox error={envL.error} onRetry={() => envL.reload()} />
        {envL.data?.items?.length ? (
          <div className="stack" style={{ gap: 4 }}>
            {envL.data.items.map((it) => (
              <div key={it.key} className="row between" style={{ gap: 8, padding: '3px 0' }}>
                <code className="mono small ellipsis">{it.key}</code>
                <span className="mono small muted">{it.hint || '••••••••'}</span>
              </div>
            ))}
          </div>
        ) : (
          !envL.loading && <div className="muted small">{t('proj.envEmpty')}</div>
        )}
      </div>

      {/* Section 5: Actions */}
      <div className="group-label">{t('chat.options')}</div>
      <div className="group">
        <button type="button" className="group-row press" onClick={() => { onClose(); onSwitchProject?.(); }}>
          <span className="row-ic ic-projects"><ArrowLeftRight size={16} /></span>
          <span className="grow"><b>{t('proj.switchProject')}</b></span>
          <ChevronRight size={17} className="chev" />
        </button>
        {chat?.projectId && (
          <button type="button" className="group-row press" onClick={() => { onClose(); onUnlink?.(); }}>
            <span className="row-ic ic-plain"><Link2Off size={16} /></span>
            <span className="grow"><b>{t('proj.unlinkChat')}</b></span>
            <ChevronRight size={17} className="chev" />
          </button>
        )}
        <button
          type="button"
          className="group-row press"
          onClick={() => {
            onClose();
            window.dispatchEvent(new CustomEvent('acp:navigate', { detail: { hash: '#/projects/' + encodeURIComponent(p.id) } }));
          }}
        >
          <span className="row-ic ic-overview"><ExternalLink size={16} /></span>
          <span className="grow"><b>{t('proj.openDetails')}</b></span>
          <ChevronRight size={17} className="chev" />
        </button>
      </div>
    </Sheet>
  );
}
