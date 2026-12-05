import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, BarChart3, Bot, Brain, CalendarClock, Check, CheckSquare, Clock, FileCode2, FolderArchive, FolderGit2, Gauge, GitBranch, GitFork, Inbox, KeyRound, LayoutDashboard, Mail, MessageSquare, Monitor, Pencil, PhoneCall, Plug, Plus, ScrollText, Search, Send, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { bridge } from './api.js';
import { useI18n } from './i18n.jsx';
import { Badge, Btn, ErrorBox, Field, IconButton, Modal, useAction, useFmt, useLoad, useToast } from './ui.jsx';
import { itemHash } from './lib/deepLink.js';
import { matchesProjectQuery, projectBranch, projectRepoFullName } from './lib/projects.js';

const PALETTE_PAGES = [
  { id: 'command', icon: LayoutDashboard, kw: 'inicio home centro bots resumo dashboard fluxo ao vivo traces grafo waterfall spans' },
  { id: 'chat', icon: MessageSquare, kw: 'chat conversa mensagem whatsapp' },
  { id: 'projects', icon: FolderGit2, kw: 'projetos projects repo github codigo workspace env variaveis git branch' },
  { id: 'calls', icon: PhoneCall, kw: 'ligacoes chamadas telefone whatsapp voz discador wacalls' },
  { id: 'board', icon: CheckSquare, kw: 'board tarefas kanban tickets pendencias' },
  { id: 'inbox', icon: Inbox, kw: 'aguardando inbox aprovacoes rascunhos decisoes pendentes' },
  { id: 'schedules', icon: CalendarClock, kw: 'agendamentos rotinas cron webhook watch horario' },
  { id: 'workflows', icon: GitBranch, kw: 'fluxos workflows automacao pipeline' },
  { id: 'dashboards', icon: FileCode2, kw: 'mini-apps paginas html dashboards' },
  { id: 'artifacts', icon: FolderArchive, kw: 'arquivos artefatos imagens audios pdf' },
  { id: 'bots', icon: Bot, kw: 'bots agentes personas instrucoes' },
  { id: 'computer', icon: Monitor, kw: 'computador navegador chromium login 2fa' },
  { id: 'skills', icon: Wand2, kw: 'skills habilidades comandos' },
  { id: 'memory', icon: Brain, kw: 'memoria fatos sessoes grafo obsidian ai-memory' },
  { id: 'status', icon: Activity, kw: 'saude estado status servicos semaforo' },
  { id: 'usage', icon: BarChart3, kw: 'consumo uso tokens custo gasto' },
  { id: 'providers', icon: Sparkles, kw: 'providers modelos canais claude antigravity deepseek' },
  { id: 'mcp', icon: Plug, kw: 'mcp integracoes servidores ferramentas' },
  { id: 'envs', icon: KeyRound, kw: 'cofre variaveis segredos senhas env' },
  { id: 'logs', icon: ScrollText, kw: 'logs servidor erros debug' },
  { id: 'overview', icon: Gauge, kw: 'painel tecnico container rede deploy' },
];

const QUICK_ACTIONS = [
  { id: 'new-chat', label: 'Nova conversa', sub: 'Abrir o chat e iniciar uma sessão', icon: MessageSquare, page: 'chat', event: 'acp:new-chat' },
  { id: 'new-project', label: 'Novo projeto', sub: 'Criar workspace com repo GitHub ou pasta local', icon: FolderGit2, page: 'projects', event: 'acp:new-project' },
  { id: 'live-flow', label: 'Fluxo ao Vivo (Traces)', sub: 'Grafo de execução, delegações, tools e waterfall', icon: GitFork, page: 'command', hash: '#/command/flow' },
  { id: 'new-ticket', label: 'Nova tarefa', sub: 'Criar card no Board de tarefas', icon: CheckSquare, page: 'board', event: 'acp:new-ticket' },
  { id: 'new-schedule', label: 'Nova rotina', sub: 'Agendar tarefa automática ou webhook', icon: CalendarClock, page: 'schedules', event: 'acp:new-schedule' },
];

const DEFAULT_PALETTE_IDS = ['command', 'chat', 'board', 'inbox', 'dashboards', 'bots', 'projects', 'status'];

const GROUP_META = [
  ['projects', 'Projetos', FolderGit2, 'projects'],
  ['chats', 'Conversas', MessageSquare, 'chat'],
  ['tickets', 'Tarefas (Board)', CheckSquare, 'board'],
  ['pages', 'Páginas / Mini-Apps', FileCode2, 'dashboards'],
  ['bots', 'Bots', Bot, 'bots'],
  ['skills', 'Skills', Wand2, 'skills'],
  ['memory', 'Memórias', Brain, 'memory'],
  ['obsidian', 'Obsidian Vault', FileCode2, 'memory'],
  ['semantic', 'Busca Semântica (ai-memory)', Sparkles, 'memory'],
  ['artifacts', 'Artefatos', FolderArchive, 'artifacts'],
];

export function GlobalSearchModal({ onClose, go }) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const projectsL = useLoad(() => bridge.projects(), [], { cacheKey: '/bridge/projects' });
  const bgRef = useRef(null);
  const inputRef = useRef(null);
  const bodyRef = useRef(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const clean = q.trim();
    if (!clean) { setRes(null); setErr(''); return undefined; }
    let cancel = false;
    const timer = setTimeout(() => {
      setLoading(true);
      setErr('');
      bridge.search(clean, 30)
        .then((d) => { if (!cancel) setRes(d); })
        .catch((e) => { if (!cancel) setErr(e.message || 'Erro na busca'); })
        .finally(() => { if (!cancel) setLoading(false); });
    }, 220);
    return () => { cancel = true; clearTimeout(timer); };
  }, [q]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Volta o destaque para o primeiro item quando a busca muda.
  useEffect(() => { setActive(0); }, [q, res]);
  useEffect(() => {
    bodyRef.current?.querySelector('[data-kidx="' + active + '"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, res]);

  useEffect(() => {
    const el = bgRef.current;
    if (!el) return undefined;
    const vv = window.visualViewport;
    const sync = () => {
      const h = vv ? Math.round(vv.height) : window.innerHeight;
      const top = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
      el.style.setProperty('--gsearch-vv-h', `${h}px`);
      el.style.setProperty('--gsearch-vv-top', `${top}px`);
    };
    const blockBgScroll = (e) => { if (e.target === el && e.cancelable) e.preventDefault(); };
    sync();
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    el.addEventListener('touchmove', blockBgScroll, { passive: false });
    return () => {
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      el.removeEventListener('touchmove', blockBgScroll);
    };
  }, []);

  // Hash do item específico (deep link real) por grupo de resultado; null = só abre a aba.
  const itemHashOf = (groupKey, item) => {
    if (!item) return null;
    switch (groupKey) {
      case 'projects': return item.id ? itemHash('projects', item.id) : null;
      case 'pages': return item.id ? itemHash('dashboards', item.id) : null;
      case 'tickets': return item.id ? itemHash('board', item.id) : null;
      case 'bots': return item.id ? itemHash('bots', item.id) : null;
      case 'skills': return item.slug ? itemHash('skills', item.slug) : null;
      case 'memory': return item.file ? itemHash('memory', 'local', item.file) : null;
      case 'semantic': return item.path ? itemHash('memory', 'ai', 'workspace', item.path) : null;
      default: return null;
    }
  };

  const jump = (pageId, item, groupKey) => {
    if (pageId === 'inbox') {
      window.dispatchEvent(new CustomEvent('acp:navigate', { detail: { hash: '#/inbox' } }));
      onClose();
      return;
    }
    if (pageId === 'chat' && item?.id?.startsWith('web:')) {
      const hash = '#/chat/' + encodeURIComponent(item.id.slice(4));
      window.dispatchEvent(new CustomEvent('acp:navigate', { detail: { chatId: item.id, hash } }));
      onClose();
      return;
    }
    const hash = itemHashOf(groupKey, item);
    if (hash) {
      // acp:navigate: o App troca de aba e a página alvo abre o item (useHashItem escuta o mesmo evento).
      window.dispatchEvent(new CustomEvent('acp:navigate', { detail: { hash } }));
      onClose();
      return;
    }
    go(pageId);
    onClose();
  };

  const runQuickAction = (act) => {
    if (act.hash) {
      window.location.hash = act.hash;
      onClose();
      return;
    }
    go(act.page);
    if (act.event) setTimeout(() => window.dispatchEvent(new CustomEvent(act.event)), 80);
    onClose();
  };

  const norm = q.trim().toLowerCase();
  const matchedPages = norm
    ? PALETTE_PAGES.filter((p) => {
        const label = t('nav.' + p.id).toLowerCase();
        const sub = t('nav.sub.' + p.id).toLowerCase();
        return label.includes(norm) || sub.includes(norm) || p.id.includes(norm) || p.kw.includes(norm);
      })
    : PALETTE_PAGES.filter((p) => DEFAULT_PALETTE_IDS.includes(p.id));
  const matchedActions = norm
    ? QUICK_ACTIONS.filter((a) => a.label.toLowerCase().includes(norm) || a.sub.toLowerCase().includes(norm))
    : QUICK_ACTIONS;
  const matchedProjects = norm
    ? (projectsL.data || []).filter((p) => matchesProjectQuery(p, norm)).slice(0, 8)
    : [];
  const mergedGroups = res?.groups ? { ...res.groups } : {};
  if (matchedProjects.length) {
    const existing = mergedGroups.projects || [];
    const seenIds = new Set(existing.map((x) => x.id));
    mergedGroups.projects = [
      ...existing,
      ...matchedProjects
        .filter((p) => !seenIds.has(p.id))
        .map((p) => ({
          id: p.id,
          name: p.name,
          description: [projectRepoFullName(p), projectBranch(p), p.description || p.workdirRel].filter(Boolean).join(' · '),
          status: p.archived ? t('proj.archived') : '',
        })),
    ];
  }
  const hasGroupResults = GROUP_META.some(([key]) => (mergedGroups[key] || []).length > 0);

  // Navegação por teclado: todos os itens visíveis numa lista plana, na ordem da tela.
  const flat = [];
  const reg = (fn) => { flat.push(fn); return flat.length - 1; };
  const actionIdx = matchedActions.map((act) => reg(() => runQuickAction(act)));
  const pageIdx = matchedPages.map((p) => reg(() => jump(p.id)));
  const groupIdx = {};
  if (hasGroupResults) {
    for (const [key, , , pageId] of GROUP_META) {
      groupIdx[key] = (mergedGroups[key] || []).map((it) => reg(() => jump(pageId, it, key)));
    }
  }
  const sel = flat.length ? Math.min(active, flat.length - 1) : -1;
  const itemProps = (idx) => ({
    id: 'gsearch-opt-' + idx,
    'data-kidx': idx,
    role: 'option',
    'aria-selected': idx === sel,
    tabIndex: -1,
    className: 'list-row gsearch-item press' + (idx === sel ? ' kbd-on' : ''),
    onMouseMove: () => { if (idx !== sel) setActive(idx); },
  });
  const onInputKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    const n = flat.length;
    if (!n) return;
    const down = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey);
    const up = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey);
    if (down || up) {
      e.preventDefault();
      setActive((sel + (down ? 1 : -1) + n) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      flat[sel]?.();
    }
  };

  return createPortal(
    <div
      ref={bgRef}
      className="gsearch-bg"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="gsearch-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t('dock.sub.search')}
      >
        <form className="gsearch-head" onSubmit={(e) => e.preventDefault()}>
          <div className="gsearch-bar glass-btn">
            <Search size={17} className="gsearch-ic" aria-hidden />
            <div className="glass-input-wrapper">
              <input
                ref={inputRef}
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                className="glass-input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onInputKeyDown}
                role="combobox"
                aria-expanded={flat.length > 0}
                aria-controls="gsearch-listbox"
                aria-activedescendant={sel >= 0 ? 'gsearch-opt-' + sel : undefined}
                placeholder="Buscar telas, conversas, tarefas…"
                aria-label={t('nav.search')}
              />
            </div>
            {q && (
              <button
                type="button"
                className="gsearch-clear glass-btn"
                aria-label="Limpar"
                onClick={() => { setQ(''); inputRef.current?.focus(); }}
              >
                <X size={13} strokeWidth={2.5} />
              </button>
            )}
          </div>
          <button type="button" className="gsearch-cancel" onClick={onClose}>
            {t('common.cancel')}
          </button>
        </form>

        <div className="gsearch-body" ref={bodyRef} id="gsearch-listbox" role="listbox" aria-label={t('nav.search')}>
          {err && <ErrorBox error={err} />}
          {!norm && <p className="muted small gsearch-hint">{t('nav.paletteHint')}</p>}
          {matchedActions.length > 0 && (
            <div className="gsearch-group" style={{ marginBottom: 12 }}>
              <div className="gsearch-group-h">
                <Plus size={14} className="muted" />
                <b className="small">Ações rápidas</b>
              </div>
              <div className="gsearch-list">
                {matchedActions.map((act, i) => {
                  const Icon = act.icon;
                  return (
                    <button key={act.id} type="button" {...itemProps(actionIdx[i])} onClick={() => runQuickAction(act)}>
                      <span className={'row-ic ic-' + act.page}><Icon size={15} /></span>
                      <div className="grow">
                        <b>{act.label}</b>
                        <div className="muted small ellipsis">{act.sub}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {matchedPages.length > 0 && (
            <div className="gsearch-group" style={{ marginBottom: 12 }}>
              <div className="gsearch-group-h">
                <LayoutDashboard size={14} className="muted" />
                <b className="small">{t('nav.palette')}</b>
              </div>
              <div className="gsearch-list">
                {matchedPages.map((p, i) => {
                  const Icon = p.icon;
                  return (
                    <button key={p.id} type="button" {...itemProps(pageIdx[i])} onClick={() => jump(p.id)}>
                      <span className={'row-ic ic-' + p.id}><Icon size={15} /></span>
                      <div className="grow">
                        <b>{t('nav.' + p.id)}</b>
                        <div className="muted small ellipsis">{t('nav.sub.' + p.id)}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {loading && <p className="muted small gsearch-status">Buscando em todas as fontes…</p>}
          {res && !loading && !hasGroupResults && !matchedPages.length && !matchedActions.length && (
            <p className="muted gsearch-empty">Nenhum resultado para "{res.query}".</p>
          )}
          {hasGroupResults && (
            <div className="gsearch-results">
              {GROUP_META.map(([key, label, Icon, pageId]) => {
                const items = mergedGroups[key] || [];
                if (!items.length) return null;
                return (
                  <div key={key} className="gsearch-group">
                    <div className="gsearch-group-h">
                      <Icon size={14} className="muted" />
                      <b className="small">{label}</b>
                      <Badge kind="muted">{items.length}</Badge>
                    </div>
                    <div className="gsearch-list">
                      {items.map((it, idx) => (
                        <button
                          key={it.id || it.slug || it.file || it.path || it.name || idx}
                          type="button"
                          {...itemProps(groupIdx[key][idx])}
                          onClick={() => jump(pageId, it, key)}
                        >
                          <div className="grow">
                            <div className="row wrap" style={{ gap: 6 }}>
                              <b>{it.title || it.name || it.slug || it.file || it.path}</b>
                              {it.status && <Badge kind="muted">{it.status}</Badge>}
                              {it.hasData && <Badge kind="ok">Mini-App</Badge>}
                            </div>
                            {(it.snippet || it.description) && (
                              <div className="muted small ellipsis-2">{it.snippet || it.description}</div>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function NewDraftForm({ onClose, onSaved }) {
  const [f, setF] = useState({ channel: 'whatsapp', to: '', subject: '', body: '', scheduledAt: '' });
  const [busy, run] = useAction();
  const submit = async (e) => {
    e.preventDefault();
    const r = await run('save', () => bridge.addDraft({
      channel: f.channel,
      to: f.to.trim(),
      subject: f.subject.trim(),
      body: f.body.trim(),
      scheduledAt: f.scheduledAt ? new Date(f.scheduledAt).toISOString() : '',
    }), 'Rascunho criado');
    if (r) { onSaved(); onClose(); }
  };
  return (
    <form className="stack" onSubmit={submit} style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 12 }}>
      <div className="form-grid">
        <Field label="Canal">
          <select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>
            <option value="whatsapp">WhatsApp</option>
            <option value="email">E-mail (AgentMail)</option>
          </select>
        </Field>
        <Field label={f.channel === 'whatsapp' ? 'Número / Destinatário' : 'E-mail destinatário'}>
          <input required value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder={f.channel === 'whatsapp' ? '5511999998888' : 'alguem@empresa.com'} />
        </Field>
      </div>
      {f.channel === 'email' && (
        <Field label="Assunto"><input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Assunto do e-mail" /></Field>
      )}
      <Field label="Mensagem"><textarea required rows={3} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Texto do rascunho…" /></Field>
      <Field label="Agendar envio (opcional)"><input type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} /></Field>
      <div className="row end">
        <button type="button" className="ghost small" onClick={onClose}>Cancelar</button>
        <button className="small" disabled={busy === 'save'}>Salvar rascunho</button>
      </div>
    </form>
  );
}

export function ActionInboxModal({ onClose, go }) {
  const f = useFmt();
  const toast = useToast();
  const inbox = useLoad(() => bridge.inbox(), [], { interval: 10000 });
  const [busy, run] = useAction();
  const [newDraft, setNewDraft] = useState(false);
  const [editingDraft, setEditingDraft] = useState(null);
  const [draftBody, setDraftBody] = useState('');
  const [draftSched, setDraftSched] = useState('');

  const data = inbox.data || { total: 0, prompts: [], nudges: [], drafts: [], reviewTickets: [], waitingWorkflows: [] };
  const refresh = () => { inbox.reload(true); window.dispatchEvent(new Event('acp:nav-refresh')); };

  return (
    <Modal title={'Central de Decisões (' + data.total + ')'} onClose={onClose} wide>
      <div className="stack" style={{ maxHeight: '72vh', overflowY: 'auto' }}>
        <ErrorBox error={inbox.error} onRetry={() => inbox.reload()} />
        <div className="row wrap">
          <span className="muted small grow">Tudo que aguarda sua aprovação, revisão ou envio em um só lugar.</span>
          <Btn icon={Plus} className="ghost small" onClick={() => setNewDraft((v) => !v)}>Novo rascunho</Btn>
        </div>
        {newDraft && <NewDraftForm onClose={() => setNewDraft(false)} onSaved={refresh} />}

        {data.total === 0 && !inbox.loading && (
          <p className="muted" style={{ textAlign: 'center', padding: '18px 0' }}>✨ Tudo limpo! Nenhuma pendência aguardando sua decisão agora.</p>
        )}

        {/* Prompts & Nudges */}
        {[...(data.prompts || []), ...(data.nudges || [])].length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <b className="small">🔔 Aprovações & Nudges</b>
            {[...(data.prompts || []), ...(data.nudges || [])].map((p) => (
              <div key={p.id} className="list-row wrap" style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
                <div className="grow">
                  <div className="row wrap" style={{ gap: 6 }}>
                    <b>{p.title}</b>
                    <Badge kind={p.kind === 'nudge' ? 'warn' : 'ok'}>{p.kind === 'nudge' ? 'Nudge' : 'Aprovação'}</Badge>
                  </div>
                  <p className="muted small" style={{ margin: '4px 0 8px', whiteSpace: 'pre-wrap' }}>{p.question}</p>
                  <div className="row wrap" style={{ gap: 6 }}>
                    {(p.options || ['Aprovar', 'Cancelar']).map((opt) => {
                      const label = typeof opt === 'string' ? opt : opt.label;
                      return (
                        <Btn key={label} className="small" disabled={busy === p.id + label}
                          onClick={() => run(p.id + label, () => bridge.answerPrompt(p.id, label), 'Resposta enviada').then(refresh)}>
                          {label}
                        </Btn>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Assisted Drafts */}
        {(data.drafts || []).length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <b className="small">✉️ Rascunhos Assistidos ({data.drafts.length})</b>
            {data.drafts.map((d) => (
              <div key={d.id} className="stack" style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12, gap: 8 }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  {d.channel === 'email' ? <Mail size={14} /> : <MessageSquare size={14} />}
                  <b>{d.to}</b>
                  <Badge kind={d.status === 'scheduled' ? 'warn' : d.status === 'error' ? 'err' : 'muted'}>
                    {d.status === 'scheduled' ? 'Agendado ' + f.date(d.scheduledAt) : d.status}
                  </Badge>
                  {d.subject && <span className="muted small">· {d.subject}</span>}
                  <span className="grow" />
                  <IconButton icon={Pencil} label="Editar" onClick={() => { setEditingDraft(editingDraft === d.id ? null : d.id); setDraftBody(d.body); setDraftSched(d.scheduledAt ? d.scheduledAt.slice(0, 16) : ''); }} />
                  <IconButton icon={Trash2} className="ghost danger-text" label="Descartar" onClick={() => run('dd' + d.id, () => bridge.deleteDraft(d.id), 'Rascunho descartado').then(refresh)} />
                </div>
                {editingDraft === d.id ? (
                  <div className="stack" style={{ gap: 6 }}>
                    <textarea rows={3} value={draftBody} onChange={(e) => setDraftBody(e.target.value)} />
                    <div className="row wrap">
                      <input type="datetime-local" value={draftSched} onChange={(e) => setDraftSched(e.target.value)} />
                      <span className="grow" />
                      <Btn icon={Check} className="small" disabled={busy === 'sv' + d.id}
                        onClick={() => run('sv' + d.id, () => bridge.patchDraft(d.id, { body: draftBody, scheduledAt: draftSched ? new Date(draftSched).toISOString() : '' }), 'Rascunho salvo').then(() => { setEditingDraft(null); refresh(); })}>
                        Salvar
                      </Btn>
                    </div>
                  </div>
                ) : (
                  <p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{d.body}</p>
                )}
                {d.error && <p className="err small" style={{ margin: 0 }}>{d.error}</p>}
                <div className="row end">
                  <Btn icon={Send} className="small" disabled={busy === 'sd' + d.id}
                    onClick={() => run('sd' + d.id, () => bridge.sendDraft(d.id), 'Enviado com sucesso!').then(refresh)}>
                    Enviar agora
                  </Btn>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tickets in Review / Blocked / Interrupted */}
        {(data.reviewTickets || []).length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <b className="small">📋 Tarefas aguardando revisão ({data.reviewTickets.length})</b>
            {data.reviewTickets.map((tk) => (
              <div key={tk.id} className="list-row wrap" style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 10 }}>
                <div className="grow">
                  <div className="row wrap" style={{ gap: 6 }}>
                    <b>{tk.title}</b>
                    <Badge kind={tk.interrupted || tk.status === 'blocked' ? 'err' : 'warn'}>{tk.interrupted ? 'Interrompida' : tk.status}</Badge>
                  </div>
                  <div className="muted small ellipsis-2">{tk.description}</div>
                </div>
                <div className="row">
                  {tk.interrupted && (
                    <Btn className="small" disabled={busy === 'rt' + tk.id} onClick={() => run('rt' + tk.id, () => bridge.resumeTicket(tk.id), 'Retomando tarefa').then(refresh)}>Retomar</Btn>
                  )}
                  <Btn className="ghost small" onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('acp:navigate', { detail: { hash: itemHash('board', tk.id) } })); }}>Abrir Board</Btn>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Waiting Workflows */}
        {(data.waitingWorkflows || []).length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <b className="small">⚡ Workflows aguardando aprovação</b>
            {data.waitingWorkflows.map((w) => (
              <div key={w.id} className="list-row wrap" style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 10 }}>
                <div className="grow">
                  <b>{w.workflowName}</b>
                  <div className="muted small">Etapa {(w.currentStep || 0) + 1} · iniciado {f.ago(w.started)}</div>
                </div>
                <Btn icon={GitBranch} className="ghost small" onClick={() => { go('schedules'); onClose(); }}>Ver Workflow</Btn>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="row end" style={{ marginTop: 12 }}>
        <button type="button" className="ghost small" onClick={onClose}>Fechar</button>
      </div>
    </Modal>
  );
}
