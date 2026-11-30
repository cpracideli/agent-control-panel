import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ChevronRight,
  Copy,
  FolderGit2,
  GitBranch,
  Lock,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { bridge } from '../api.js';
import { useT } from '../i18n.jsx';
import { Badge, Btn, ErrorBox, IconButton, Modal, Sheet, Skeleton, haptic, useAction, useFmt, useLoad, useToast } from '../ui.jsx';
import { AddButton, HeaderActions, ListGroup, ListRow, openContextMenu, useIsMobile } from '../native.jsx';
import { BotAvatar } from './Bots.jsx';
import { ProvMark } from '../ProvIcon.jsx';
import {
  GitStatusBadges,
  ProjectDeleteModal,
  ProjectFormModal,
  ProjectTile,
} from '../components/ProjectParts.jsx';
import {
  hashProjectId,
  matchesProjectQuery,
  projectBranch,
  projectRepoFullName,
  projectWorkdirDisplay,
} from '../lib/projects.js';

function ProjectDetailBody({ project, chats, botsById, onNewChat, onEdit, onTogglePin, onToggleArchive, onDelete, onSynced, onClose }) {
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

  const linkedChats = useMemo(
    () => (chats || []).filter((c) => c.kind === 'web' && !c.archived && c.projectId === p.id),
    [chats, p.id],
  );

  const doSync = async () => {
    setSyncing(true);
    setSyncErr('');
    try {
      await bridge.syncProject(p.id, { autostash });
      haptic(8);
      toast(t('proj.syncOk'));
      gitL.reload(true);
      fullL.reload(true);
      onSynced?.();
    } catch (e) {
      setSyncErr(e.message);
      if (e.status === 409) setAutostash(true);
    } finally {
      setSyncing(false);
    }
  };

  const openChat = (c) => {
    onClose();
    window.dispatchEvent(new CustomEvent('acp:navigate', { detail: { chatId: c.id, hash: '#/chat/' + encodeURIComponent(c.id.slice(4)) } }));
  };

  const envKeys = envL.data?.items?.map((x) => x.key) || p.envKeys || [];

  return (
    <div className="stack" style={{ gap: 14 }}>
      {/* Identity + primary CTA */}
      <div className="row" style={{ gap: 12, alignItems: 'center' }}>
        <ProjectTile project={p} size={48} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            <b style={{ fontSize: 17 }}>{p.name}</b>
            {p.pinned && <Badge kind="muted">{t('proj.pinned')}</Badge>}
            {p.archived && <Badge kind="warn">{t('proj.archived')}</Badge>}
          </div>
          <div className="muted small">{p.description || t('proj.noDesc')}</div>
        </div>
      </div>

      <Btn icon={Plus} className="primary block" onClick={() => onNewChat(p)}>
        {t('proj.newChatIn')}
      </Btn>

      {/* Linked conversations */}
      <div>
        <div className="group-label">{t('proj.linkedChats', { n: linkedChats.length })}</div>
        <div className="group">
          {!linkedChats.length ? (
            <div className="group-row muted small">{t('proj.noLinkedChats')}</div>
          ) : linkedChats.map((c) => {
            const bot = c.bot && c.bot !== 'default' ? botsById[c.bot] : null;
            return (
              <button key={c.id} type="button" className="group-row press" onClick={() => openChat(c)}>
                {bot ? <BotAvatar bot={bot} size={28} /> : <span className="row-ic ic-chat"><MessageSquare size={15} /></span>}
                <span className="grow">
                  <b className="ellipsis">{c.title}</b>
                  <small className="muted meta-line">
                    {bot && <span>{bot.name}</span>}
                    {c.provider && <ProvMark id={c.provider} size={12} />}
                    <span>{t('chat.msgs', { n: c.totals?.runs || 0 })}</span>
                    <span>{f.ago(c.lastAt || c.created)}</span>
                  </small>
                </span>
                <ChevronRight size={17} className="chev" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Repository & Workspace */}
      <div>
        <div className="group-label">{t('proj.gitSection')}</div>
        <div className="group pad stack" style={{ gap: 10 }}>
          <dl className="kv small">
            {repoName && (
              <>
                <dt>{t('proj.repoLabel')}</dt>
                <dd className="mono">{p.repo?.url ? <a href={p.repo.url} target="_blank" rel="noreferrer">{repoName}</a> : repoName}</dd>
              </>
            )}
            {branch && (
              <>
                <dt>{t('proj.branch')}</dt>
                <dd className="mono">{branch}</dd>
              </>
            )}
            {workdir && (
              <>
                <dt>{t('proj.localPath')}</dt>
                <dd>
                  <div className="row" style={{ gap: 6 }}>
                    <code className="mono ellipsis">{workdir}</code>
                    <IconButton icon={Copy} size={13} className="ghost bare" label={t('common.copy')} onClick={() => { navigator.clipboard.writeText(workdir); toast(t('common.copied')); }} />
                  </div>
                </dd>
              </>
            )}
            {gitL.data?.lastCommit && (
              <>
                <dt>{t('proj.lastCommit')}</dt>
                <dd className="small"><code className="mono">{gitL.data.lastCommit.shortHash}</code> · {gitL.data.lastCommit.message}</dd>
              </>
            )}
          </dl>

          <div className="row wrap between" style={{ gap: 8 }}>
            <div className="row wrap" style={{ gap: 6 }}>
              {syncing && <Badge kind="warn"><span className="spin" /> {t('proj.syncing')}</Badge>}
              <GitStatusBadges status={gitL.data} error={gitL.error || syncErr} t={t} />
              {p.lastSyncedAt && <small className="muted">{t('proj.lastSync', { t: f.ago(p.lastSyncedAt) })}</small>}
            </div>
            {isGit && (
              <Btn icon={RefreshCw} className="small" disabled={syncing} onClick={doSync}>
                {syncing ? t('proj.syncing') : t('proj.sync')}
              </Btn>
            )}
          </div>

          {(gitL.data?.dirty || autostash) && isGit && (
            <label className="check small">
              <input type="checkbox" checked={autostash} onChange={(e) => setAutostash(e.target.checked)} />
              <span>{t('proj.autostash')}</span>
            </label>
          )}
          <ErrorBox error={syncErr || gitL.error} onRetry={isGit ? doSync : () => gitL.reload()} />
        </div>
      </div>

      {/* Instructions */}
      {p.instructions && (
        <div>
          <div className="group-label">{t('proj.instructions')}</div>
          <div className="group pad">
            <pre className="history-preview" style={{ marginTop: 0 }}>{p.instructions}</pre>
          </div>
        </div>
      )}

      {/* Env Vars */}
      <div>
        <div className="group-label">{t('proj.envTitle')}</div>
        <div className="group pad stack" style={{ gap: 8 }}>
          <div className="row between wrap" style={{ gap: 6 }}>
            <div className="row wrap" style={{ gap: 6 }}>
              <Badge kind="ok">AES-256-GCM</Badge>
              <span className="muted small">{t('proj.varsCount', { n: envKeys.length })}</span>
            </div>
            <Btn icon={Lock} className="ghost small" onClick={() => { onClose(); onEdit(p, 'env'); }}>
              {t('proj.envManage')}
            </Btn>
          </div>
          {envKeys.length > 0 ? (
            <div className="row wrap" style={{ gap: 4 }}>
              {envKeys.map((k) => <span key={k} className="chip mono">{k}</span>)}
            </div>
          ) : (
            <div className="muted small">{t('proj.envEmpty')}</div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="row wrap between" style={{ gap: 8, paddingTop: 4 }}>
        <div className="row wrap" style={{ gap: 6 }}>
          <Btn icon={Pencil} className="ghost small" onClick={() => { onClose(); onEdit(p); }}>{t('common.edit')}</Btn>
          <Btn icon={Pin} className="ghost small" onClick={() => onTogglePin(p)}>{p.pinned ? t('proj.unpin') : t('proj.pin')}</Btn>
          <Btn icon={p.archived ? ArchiveRestore : Archive} className="ghost small" onClick={() => onToggleArchive(p)}>
            {p.archived ? t('proj.restore') : t('proj.archive')}
          </Btn>
        </div>
        <Btn icon={Trash2} className="ghost danger-text small" onClick={() => { onClose(); onDelete(p); }}>
          {t('common.delete')}
        </Btn>
      </div>
    </div>
  );
}

export default function Projects() {
  const t = useT();
  const f = useFmt();
  const toast = useToast();
  const mobile = useIsMobile();
  const projectsL = useLoad(() => bridge.projects(), [], { interval: 30000, cacheKey: '/bridge/projects' });
  const chatsL = useLoad(() => bridge.chats(), [], { interval: 30000, cacheKey: '/bridge/chats' });
  const botsL = useLoad(() => bridge.bots(), [], { cacheKey: '/bridge/bots' });
  const providersL = useLoad(() => bridge.providers(), [], { cacheKey: '/bridge/providers' });
  const [busy, run] = useAction();

  const [tab, setTab] = useState('active'); // active | archived
  const [query, setQuery] = useState('');
  const [detailId, setDetailId] = useState(() => hashProjectId());
  const [formState, setFormState] = useState(null); // { initial, section }
  const [deleting, setDeleting] = useState(null);
  const [syncingId, setSyncingId] = useState(null);

  const botsById = useMemo(() => Object.fromEntries((botsL.data || []).map((b) => [b.id, b])), [botsL.data]);
  const allProjects = projectsL.data || [];

  // Deep link #/projects/:id + quick action event acp:new-project + sync on external change
  useEffect(() => {
    const syncHash = () => {
      // Pages stay mounted (keep-alive) and the modal is a portal: leaving #/projects must close it.
      setDetailId(hashProjectId());
    };
    const onNew = () => setFormState({ initial: {} });
    const onChanged = () => projectsL.reload(true);
    const onNav = (e) => {
      const h = e?.detail?.hash;
      if (h) setDetailId(hashProjectId(h));
    };
    window.addEventListener('hashchange', syncHash);
    window.addEventListener('acp:new-project', onNew);
    window.addEventListener('acp:projects-changed', onChanged);
    window.addEventListener('acp:navigate', onNav);
    return () => {
      window.removeEventListener('hashchange', syncHash);
      window.removeEventListener('acp:new-project', onNew);
      window.removeEventListener('acp:projects-changed', onChanged);
      window.removeEventListener('acp:navigate', onNav);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const detailProject = useMemo(
    () => (detailId ? allProjects.find((p) => p.id === detailId) || null : null),
    [detailId, allProjects],
  );

  // If hash pointed to a deleted/unknown project after loading, show a clear toast and clear hash.
  useEffect(() => {
    if (!detailId || projectsL.loading || !projectsL.data) return;
    if (!allProjects.some((p) => p.id === detailId)) {
      toast(t('proj.notFound'), 'err');
      setDetailId('');
      if (hashProjectId()) window.history.replaceState(window.history.state, '', '#/projects');
    }
  }, [detailId, projectsL.loading, projectsL.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const openDetail = (p) => {
    setDetailId(p.id);
    const h = '#/projects/' + encodeURIComponent(p.id);
    if (window.location.hash !== h) window.history.replaceState(window.history.state, '', h);
  };
  const closeDetail = () => {
    setDetailId('');
    if (hashProjectId()) window.history.replaceState(window.history.state, '', '#/projects');
  };

  const activeCount = useMemo(() => allProjects.filter((p) => !p.archived).length, [allProjects]);
  const archivedCount = useMemo(() => allProjects.filter((p) => p.archived).length, [allProjects]);

  const filtered = useMemo(
    () => allProjects
      .filter((p) => (tab === 'archived' ? Boolean(p.archived) : !p.archived))
      .filter((p) => matchesProjectQuery(p, query)),
    [allProjects, tab, query],
  );

  const startChat = async (p) => {
    const c = await run('chat' + p.id, () => bridge.newWeb({ projectId: p.id }));
    if (c?.id) {
      haptic(8);
      window.dispatchEvent(new CustomEvent('acp:navigate', { detail: { chatId: c.id, hash: '#/chat/' + encodeURIComponent(c.id.slice(4)) } }));
    }
  };

  const toggleArchive = async (p) => {
    const next = !p.archived;
    const r = await run('arch' + p.id, () => bridge.patchProject(p.id, { archived: next }), next ? t('proj.archivedOk') : t('proj.restoredOk'));
    if (r) {
      projectsL.reload(true);
      window.dispatchEvent(new Event('acp:projects-changed'));
    }
  };

  const togglePin = async (p) => {
    const r = await run('pin' + p.id, () => bridge.patchProject(p.id, { pinned: !p.pinned }), t('common.saved'));
    if (r) {
      projectsL.reload(true);
      window.dispatchEvent(new Event('acp:projects-changed'));
    }
  };

  const quickSync = async (p) => {
    setSyncingId(p.id);
    try {
      await bridge.syncProject(p.id, {});
      haptic(8);
      toast(t('proj.syncOk'));
      projectsL.reload(true);
    } catch (e) {
      toast(e.message, 'err');
      openDetail(p);
    } finally {
      setSyncingId(null);
    }
  };

  const openCreate = () => setFormState({ initial: {} });
  const openEdit = (p, section) => setFormState({ initial: p, section });

  const modals = (
    <>
      {formState && (
        <ProjectFormModal
          initial={formState.initial}
          initialSection={formState.section}
          bots={botsL.data}
          providers={providersL.data}
          onClose={() => setFormState(null)}
          onSaved={() => projectsL.reload(true)}
        />
      )}
      {deleting && (
        <ProjectDeleteModal
          project={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            if (detailId === deleting.id) closeDetail();
            projectsL.reload(true);
          }}
        />
      )}
      {detailProject && (
        mobile ? (
          <Sheet title={detailProject.name} onClose={closeDetail}>
            <ProjectDetailBody
              project={detailProject}
              chats={chatsL.data}
              botsById={botsById}
              onNewChat={startChat}
              onEdit={openEdit}
              onTogglePin={togglePin}
              onToggleArchive={toggleArchive}
              onDelete={setDeleting}
              onSynced={() => projectsL.reload(true)}
              onClose={closeDetail}
            />
          </Sheet>
        ) : (
          <Modal title={detailProject.name} onClose={closeDetail} wide>
            <ProjectDetailBody
              project={detailProject}
              chats={chatsL.data}
              botsById={botsById}
              onNewChat={startChat}
              onEdit={openEdit}
              onTogglePin={togglePin}
              onToggleArchive={toggleArchive}
              onDelete={setDeleting}
              onSynced={() => projectsL.reload(true)}
              onClose={closeDetail}
            />
          </Modal>
        )
      )}
    </>
  );

  const emptyState = (
    <div className="card chat-empty proj-empty">
      <div className="hero-ic"><FolderGit2 size={28} /></div>
      <h2>{tab === 'archived' ? t('proj.emptyArchived') : t('proj.emptyTitle')}</h2>
      {tab !== 'archived' && (
        <>
          <p className="muted">{t('proj.emptyText')}</p>
          <Btn icon={Plus} className="primary" onClick={openCreate}>{t('proj.createBtn')}</Btn>
        </>
      )}
    </div>
  );

  if (mobile) {
    return (
      <div className="page page-list">
        <HeaderActions>
          <AddButton label={t('proj.new')} items={[{ icon: Plus, label: t('proj.new'), onClick: openCreate }]} />
        </HeaderActions>
        <ErrorBox error={projectsL.error} onRetry={() => projectsL.reload()} />
        <div className="row wrap proj-toolbar-mobile">
          <div className="seg" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'active'} className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>
              {t('proj.active')} ({activeCount})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'archived'} className={tab === 'archived' ? 'on' : ''} onClick={() => setTab('archived')}>
              {t('proj.archived')} ({archivedCount})
            </button>
          </div>
          <label className="search proj-search-full">
            <Search size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('proj.searchPh')} />
            {query && <button type="button" className="ghost bare icon" onClick={() => setQuery('')}><X size={13} /></button>}
          </label>
        </div>

        {projectsL.loading && !projectsL.data && <Skeleton rows={3} lines={2} avatar />}
        {!projectsL.loading && !filtered.length && emptyState}

        {filtered.length > 0 && (
          <ListGroup>
            {filtered.map((p) => {
              const repo = projectRepoFullName(p);
              const branch = projectBranch(p);
              const isSyncing = syncingId === p.id;
              return (
                <ListRow
                  key={p.id}
                  leading={<ProjectTile project={p} size={36} />}
                  title={p.name}
                  badges={
                    <>
                      {isSyncing && <Badge kind="warn"><span className="spin" /> {t('proj.syncing')}</Badge>}
                      {!isSyncing && branch && <Badge kind="muted">{branch}</Badge>}
                      {p.exists === false && <Badge kind="err">{t('proj.gitErr')}</Badge>}
                    </>
                  }
                  subtitle={
                    <span className="meta-line">
                      {repo ? <span className="mono">{repo}</span> : p.workdirRel ? <span className="mono">{p.workdirRel}</span> : null}
                      <span>{t('proj.varsCount', { n: p.envCount || 0 })}</span>
                      <span>{t('proj.chatsCount', { n: p.chatCount || 0 })}</span>
                      {p.updated && <span>{f.ago(p.updated)}</span>}
                    </span>
                  }
                  onOpen={() => openDetail(p)}
                  swipe={[
                    { icon: MessageSquare, label: t('proj.newChatShort'), kind: 'accent', disabled: busy === 'chat' + p.id, onClick: () => startChat(p) },
                    { icon: Pencil, label: t('common.edit'), kind: 'muted', onClick: () => openEdit(p) },
                    { icon: p.archived ? ArchiveRestore : Archive, label: p.archived ? t('proj.restore') : t('proj.archive'), kind: 'danger', onClick: () => toggleArchive(p) },
                  ]}
                  onLongPress={(rect) => openContextMenu({
                    rect,
                    title: p.name,
                    items: [
                      { icon: MessageSquare, label: t('proj.newChatIn'), onClick: () => startChat(p) },
                      repo && { icon: RefreshCw, label: t('proj.sync'), onClick: () => quickSync(p) },
                      { icon: Pencil, label: t('common.edit'), onClick: () => openEdit(p) },
                      { icon: p.archived ? ArchiveRestore : Archive, label: p.archived ? t('proj.restore') : t('proj.archive'), onClick: () => toggleArchive(p) },
                      { icon: Trash2, label: t('common.delete'), danger: true, onClick: () => setDeleting(p) },
                    ].filter(Boolean),
                  })}
                />
              );
            })}
          </ListGroup>
        )}
        {modals}
      </div>
    );
  }

  return (
    <div className="page">
      <ErrorBox error={projectsL.error} onRetry={() => projectsL.reload()} />
      <p className="muted page-intro">{t('proj.intro')}</p>

      <div className="row wrap between proj-toolbar">
        <div className="row wrap" style={{ gap: 10 }}>
          <div className="seg" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'active'} className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>
              {t('proj.active')} ({activeCount})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'archived'} className={tab === 'archived' ? 'on' : ''} onClick={() => setTab('archived')}>
              {t('proj.archived')} ({archivedCount})
            </button>
          </div>
          <label className="search">
            <Search size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('proj.searchPh')} />
            {query && <button type="button" className="ghost bare icon" onClick={() => setQuery('')}><X size={13} /></button>}
          </label>
        </div>
        <Btn icon={Plus} className="primary" onClick={openCreate}>{t('proj.new')}</Btn>
      </div>

      {projectsL.loading && !projectsL.data && <Skeleton rows={3} lines={2} avatar />}
      {!projectsL.loading && !filtered.length && emptyState}

      {filtered.length > 0 && (
        <div className="bot-grid">
          {filtered.map((p) => {
            const repo = projectRepoFullName(p);
            const branch = projectBranch(p);
            const isSyncing = syncingId === p.id;
            return (
              <div
                key={p.id}
                role="button"
                tabIndex={0}
                className="card proj-card press"
                onClick={() => openDetail(p)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(p); } }}
              >
                <div className="row" style={{ gap: 11 }}>
                  <ProjectTile project={p} size={38} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <b className="ellipsis">{p.name}</b>
                      {p.pinned && <Pin size={13} className="muted" aria-label={t('proj.pinned')} />}
                      {isSyncing && <Badge kind="warn"><span className="spin" /> {t('proj.syncing')}</Badge>}
                      {p.exists === false && <Badge kind="err">{t('proj.gitErr')}</Badge>}
                    </div>
                    <div className="muted small ellipsis-2">{p.description || t('proj.noDesc')}</div>
                  </div>
                </div>

                <div className="row wrap proj-card-meta" style={{ gap: 6 }}>
                  {(repo || branch) && (
                    <span className="chip mono proj-chip-ic">
                      <GitBranch size={12} />
                      <span className="ellipsis">{repo ? `${repo}${branch ? ':' + branch : ''}` : branch}</span>
                    </span>
                  )}
                  {!repo && p.workdirRel && (
                    <span className="chip mono ellipsis">{p.workdirRel}</span>
                  )}
                  <span className="chip proj-chip-ic">
                    <Lock size={11} /> {t('proj.varsCount', { n: p.envCount || 0 })}
                  </span>
                  <span className="chip proj-chip-ic">
                    <MessageSquare size={11} /> {p.chatCount || 0}
                  </span>
                  {p.updated && <small className="muted">{f.ago(p.updated)}</small>}
                </div>

                <div className="row bot-actions" onClick={(e) => e.stopPropagation()}>
                  <Btn icon={MessageSquare} className="small primary" disabled={busy === 'chat' + p.id} onClick={() => startChat(p)}>
                    {t('proj.newChat')}
                  </Btn>
                  <span className="grow" />
                  {repo && (
                    <IconButton icon={RefreshCw} label={t('proj.sync')} disabled={isSyncing} onClick={() => quickSync(p)} />
                  )}
                  <IconButton icon={Pencil} label={t('common.edit')} onClick={() => openEdit(p)} />
                  <IconButton
                    icon={p.archived ? ArchiveRestore : Archive}
                    label={p.archived ? t('proj.restore') : t('proj.archive')}
                    disabled={busy === 'arch' + p.id}
                    onClick={() => toggleArchive(p)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modals}
    </div>
  );
}
