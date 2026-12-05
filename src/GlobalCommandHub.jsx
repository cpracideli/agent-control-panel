import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, AlertTriangle, BarChart3, Bell, Bot, Brain, CalendarClock, Check, CheckCircle2, CheckSquare, ChevronDown, ChevronRight, Clock, FileCode2, FolderArchive, FolderGit2, Gauge, GitBranch, GitFork, History, Inbox, Info, KeyRound, LayoutDashboard, Loader2, Mail, MessageSquare, Monitor, Pencil, PhoneCall, Plug, Plus, ScrollText, Search, Send, Sparkles, Trash2, Wand2, X, Zap } from 'lucide-react';
import { ApiError, bridge } from './api.js';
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

const DRAFT_STATUS_META = {
  draft: { label: 'Rascunho', kind: 'muted' },
  scheduled: { label: 'Agendado', kind: 'warn' },
  sending: { label: 'Enviando…', kind: 'warn' },
  sent: { label: 'Enviado', kind: 'ok' },
  error: { label: 'Falhou', kind: 'err' },
  cancelled: { label: 'Cancelado', kind: 'muted' },
};

const DRAFT_LOG_LABELS = {
  created: 'Criado',
  edited: 'Editado',
  approved: 'Aprovado',
  sending: 'Enviando',
  sent: 'Enviado',
  error: 'Falha no envio',
  'duplicate-blocked': 'Duplicado bloqueado',
  cancelled: 'Cancelado',
  reopened: 'Reaberto',
  interrupted: 'Interrompido',
};

function draftStatusBadge(d, f, isSending) {
  if (isSending || d.status === 'sending') return { label: 'Enviando…', kind: 'warn' };
  if (d.status === 'scheduled' && d.scheduledAt) return { label: 'Agendado · ' + f.date(d.scheduledAt), kind: 'warn' };
  return DRAFT_STATUS_META[d.status] || { label: d.status || 'Rascunho', kind: 'muted' };
}

function draftChannelLabel(channel) {
  return channel === 'email' ? 'E-mail' : 'WhatsApp';
}

function DraftLogToggle({ log, f, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!Array.isArray(log) || !log.length) return null;
  return (
    <div className="inbox-log-wrap">
      <button
        type="button"
        className="ghost small inbox-log-btn"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <History size={13} />
        <span>Histórico ({log.length})</span>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && (
        <ul className="inbox-log-list">
          {log.map((entry, idx) => {
            const label = DRAFT_LOG_LABELS[entry.event] || entry.event || 'Evento';
            const detail = [
              entry.via ? 'via ' + entry.via : '',
              entry.attempt ? 'tentativa ' + entry.attempt : '',
              entry.chatId ? entry.chatId : '',
              entry.error ? entry.error : '',
            ].filter(Boolean).join(' · ');
            return (
              <li key={(entry.at || '') + '-' + idx} className="inbox-log-item">
                <span className="inbox-log-ev">{label}</span>
                {detail && <span className="muted">{detail}</span>}
                {entry.at && <span className="muted inbox-log-at">{f.date(entry.at)}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DraftReceiptCard({ draft, loading, error, f, onDismiss }) {
  if (!loading && !error && !draft) return null;
  if (loading) {
    return (
      <div className="inbox-receipt" data-draft-receipt="loading">
        <div className="row" style={{ gap: 8 }}>
          <Loader2 size={15} className="spin-ic" />
          <span className="small muted">Carregando detalhes do rascunho…</span>
        </div>
      </div>
    );
  }
  if (error) {
    return (
      <div className="inbox-receipt err" data-draft-receipt="error">
        <div className="row between" style={{ gap: 8 }}>
          <span className="row small" style={{ gap: 6 }}><AlertTriangle size={14} />{error}</span>
          {onDismiss && <IconButton icon={X} size={14} className="ghost bare" label="Fechar aviso" onClick={onDismiss} />}
        </div>
      </div>
    );
  }
  const st = draftStatusBadge(draft, f, false);
  const deliveryInfo = draft.delivery?.chatId || draft.delivery?.messageId || draft.delivery?.via || '';
  return (
    <div className={'inbox-receipt st-' + (draft.status || 'muted')} data-draft-receipt={draft.id}>
      <div className="row wrap" style={{ gap: 6 }}>
        {draft.status === 'sent' ? <CheckCircle2 size={15} className="ok-ic" /> : draft.channel === 'email' ? <Mail size={15} /> : <MessageSquare size={15} />}
        <b>Recibo do rascunho #{draft.id}</b>
        <Badge kind={st.kind}>{st.label}</Badge>
        <Badge kind="muted">{draftChannelLabel(draft.channel)}</Badge>
        <span className="grow" />
        {onDismiss && <IconButton icon={X} size={14} className="ghost bare" label="Fechar recibo" onClick={onDismiss} />}
      </div>
      <div className="meta-line muted small">
        <span>Para: {draft.to || '—'}</span>
        {draft.subject && <span>Assunto: {draft.subject}</span>}
        {draft.sentAt && <span>Enviado em {f.date(draft.sentAt)}</span>}
        {draft.cancelledAt && <span>Cancelado em {f.date(draft.cancelledAt)}</span>}
        {deliveryInfo && <span>Entrega: {deliveryInfo}</span>}
      </div>
      {draft.note && (
        <div className="inbox-note small">
          <Info size={13} />
          <span>{draft.note}</span>
        </div>
      )}
      {draft.body && <p className="small inbox-draft-body">{draft.body}</p>}
      {draft.error && <p className="err small" style={{ margin: 0 }}>{draft.error}</p>}
      <DraftLogToggle log={draft.log} f={f} defaultOpen />
    </div>
  );
}

export function ActionInboxModal({ onClose, go, focusDraftId = '' }) {
  const f = useFmt();
  const toast = useToast();
  const inbox = useLoad(() => bridge.inbox(), [], { interval: 10000 });
  const [busy, run] = useAction();
  const [newDraft, setNewDraft] = useState(false);
  const [editingDraft, setEditingDraft] = useState(null);
  const [draftTo, setDraftTo] = useState('');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftSched, setDraftSched] = useState('');
  const [sendingMap, setSendingMap] = useState({});
  const [uncertainMap, setUncertainMap] = useState({});
  const [cardErrors, setCardErrors] = useState({});
  const [highlightedId, setHighlightedId] = useState('');
  const [focusedReceipt, setFocusedReceipt] = useState(null);
  const [focusedLoading, setFocusedLoading] = useState(false);
  const [focusedError, setFocusedError] = useState('');
  const draftCardRefs = useRef({});
  const autoFocusedRef = useRef('');
  const fetchedReceiptRef = useRef('');

  const data = inbox.data || { total: 0, prompts: [], nudges: [], drafts: [], reviewTickets: [], waitingWorkflows: [] };
  const drafts = data.drafts || [];
  const refresh = () => { inbox.reload(true); window.dispatchEvent(new Event('acp:nav-refresh')); };

  const startEdit = (d) => {
    setEditingDraft(d.id);
    setDraftTo(d.to || '');
    setDraftSubject(d.subject || '');
    setDraftBody(d.body || '');
    setDraftSched(d.scheduledAt ? String(d.scheduledAt).slice(0, 16) : '');
  };

  // Foco automático ao abrir via deep-link #/inbox?draft=<id>
  useEffect(() => {
    if (!focusDraftId) {
      autoFocusedRef.current = '';
      fetchedReceiptRef.current = '';
      setHighlightedId('');
      setFocusedReceipt(null);
      setFocusedLoading(false);
      setFocusedError('');
      return;
    }
    const match = drafts.find((d) => d.id === focusDraftId);
    if (match) {
      setHighlightedId(focusDraftId);
      setFocusedReceipt(null);
      setFocusedError('');
      setFocusedLoading(false);
      if (autoFocusedRef.current !== focusDraftId) {
        autoFocusedRef.current = focusDraftId;
        startEdit(match);
        requestAnimationFrame(() => {
          draftCardRefs.current[focusDraftId]?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        });
      }
      return;
    }
    if (inbox.loading && !inbox.data) return;
    if (fetchedReceiptRef.current === focusDraftId) return;
    fetchedReceiptRef.current = focusDraftId;
    let cancelled = false;
    setFocusedLoading(true);
    setFocusedError('');
    bridge.draft(focusDraftId)
      .then((d) => {
        if (!cancelled) {
          setFocusedReceipt(d);
          setFocusedError('');
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setFocusedReceipt(null);
          setFocusedError(e?.status === 404 ? `Rascunho #${focusDraftId} não encontrado.` : (e?.message || 'Erro ao carregar rascunho.'));
        }
      })
      .finally(() => {
        if (!cancelled) setFocusedLoading(false);
      });
    return () => { cancelled = true; };
  }, [focusDraftId, drafts, inbox.loading, inbox.data]);

  // Atualização em tempo real via SSE global (acp:draft-event)
  useEffect(() => {
    const onDraftEvent = (e) => {
      const ev = e?.detail || {};
      const id = ev.id;
      if (id) {
        if (ev.status === 'sending') {
          setSendingMap((m) => ({ ...m, [id]: true }));
        } else if (ev.status) {
          setSendingMap((m) => { if (!m[id]) return m; const n = { ...m }; delete n[id]; return n; });
        }
        if (ev.status === 'sent' || ev.status === 'cancelled') {
          setUncertainMap((m) => { if (!m[id]) return m; const n = { ...m }; delete n[id]; return n; });
          setCardErrors((m) => { if (!m[id]) return m; const n = { ...m }; delete n[id]; return n; });
          setEditingDraft((cur) => (cur === id ? null : cur));
          if (focusDraftId && id === focusDraftId) {
            bridge.draft(id).then((d) => setFocusedReceipt(d)).catch(() => {});
          }
        }
      }
      inbox.reload(true);
    };
    window.addEventListener('acp:draft-event', onDraftEvent);
    return () => window.removeEventListener('acp:draft-event', onDraftEvent);
  }, [focusDraftId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleApprove = async (d, { confirmResend = false } = {}) => {
    if ((sendingMap[d.id] || d.status === 'sending') && !confirmResend) return;
    const isEd = editingDraft === d.id;
    const payload = {
      ...(isEd ? {
        body: draftBody,
        to: draftTo.trim(),
        ...(d.channel === 'email' ? { subject: draftSubject.trim() } : {}),
      } : {}),
      ...(confirmResend ? { confirmResend: true } : {}),
    };
    setSendingMap((m) => ({ ...m, [d.id]: true }));
    setCardErrors((m) => { if (!m[d.id]) return m; const n = { ...m }; delete n[d.id]; return n; });
    if (confirmResend) {
      setUncertainMap((m) => { if (!m[d.id]) return m; const n = { ...m }; delete n[d.id]; return n; });
    }
    try {
      const r = await bridge.approveDraft(d.id, payload);
      setSendingMap((m) => { const n = { ...m }; delete n[d.id]; return n; });
      setUncertainMap((m) => { const n = { ...m }; delete n[d.id]; return n; });
      if (editingDraft === d.id) setEditingDraft(null);
      toast(r?.alreadySent ? 'Já tinha sido enviado (sem duplicar)' : 'Enviado para ' + (r?.to || d.to || 'destino'));
      if (r && (focusDraftId === d.id || r.alreadySent || r.status === 'sent')) {
        setFocusedReceipt(r);
      }
      refresh();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : e?.code;
      const errDraft = e instanceof ApiError ? e.data?.draft : null;
      if (e?.status === 409 && (code === 'in_progress' || /andamento/i.test(e?.message || ''))) {
        setSendingMap((m) => ({ ...m, [d.id]: true }));
        toast('Enviando… aguardando confirmação');
        refresh();
        return;
      }
      setSendingMap((m) => { const n = { ...m }; delete n[d.id]; return n; });
      if (e?.status === 409 && (code === 'cancelled' || /cancelad/i.test(e?.message || ''))) {
        setUncertainMap((m) => { const n = { ...m }; delete n[d.id]; return n; });
        if (editingDraft === d.id) setEditingDraft(null);
        toast('Rascunho já foi cancelado', 'err');
        if (errDraft) setFocusedReceipt(errDraft);
        refresh();
        return;
      }
      if (e?.status === 409 && (code === 'uncertain' || /interrompido|confirmResend|pode ter chegado/i.test(e?.message || ''))) {
        setUncertainMap((m) => ({
          ...m,
          [d.id]: {
            message: 'Talvez já tenha sido enviado. Reenviar mesmo assim?',
            draft: errDraft,
          },
        }));
        refresh();
        return;
      }
      const msg = e?.message || 'Erro ao enviar rascunho';
      setCardErrors((m) => ({ ...m, [d.id]: msg }));
      toast(msg, 'err');
      refresh();
    }
  };

  const handleCancelDraft = async (d) => {
    const r = await run('cd' + d.id, () => bridge.cancelDraft(d.id, {}), 'Rascunho cancelado');
    if (r !== undefined) {
      if (editingDraft === d.id) setEditingDraft(null);
      setUncertainMap((m) => { const n = { ...m }; delete n[d.id]; return n; });
      setCardErrors((m) => { const n = { ...m }; delete n[d.id]; return n; });
      if (focusDraftId === d.id && r && typeof r === 'object' && r.id) setFocusedReceipt(r);
      refresh();
    }
  };

  return (
    <Modal title={'Central de Decisões (' + data.total + ')'} onClose={onClose} wide>
      <div className="stack" style={{ maxHeight: '72vh', overflowY: 'auto' }}>
        <ErrorBox error={inbox.error} onRetry={() => inbox.reload()} />
        <div className="row wrap">
          <span className="muted small grow">Tudo que aguarda sua aprovação, revisão ou envio em um só lugar.</span>
          <Btn icon={Plus} className="ghost small" onClick={() => setNewDraft((v) => !v)}>Novo rascunho</Btn>
        </div>
        {newDraft && <NewDraftForm onClose={() => setNewDraft(false)} onSaved={refresh} />}

        <DraftReceiptCard
          draft={focusedReceipt}
          loading={focusedLoading}
          error={focusedError}
          f={f}
          onDismiss={() => { setFocusedReceipt(null); setFocusedError(''); }}
        />

        {data.total === 0 && !inbox.loading && !focusedReceipt && !focusedLoading && (
          <p className="muted row center" style={{ gap: 6, padding: '18px 0' }}>
            <CheckCircle2 size={16} />
            <span>Tudo limpo! Nenhuma pendência aguardando sua decisão agora.</span>
          </p>
        )}

        {/* Prompts & Nudges */}
        {[...(data.prompts || []), ...(data.nudges || [])].length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <b className="small row" style={{ gap: 6 }}><Bell size={14} />Aprovações &amp; Nudges</b>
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
        {drafts.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <b className="small row" style={{ gap: 6 }}><Mail size={14} />Rascunhos Assistidos ({drafts.length})</b>
            {drafts.map((d) => {
              const isSending = Boolean(sendingMap[d.id] || d.status === 'sending');
              const isEditing = editingDraft === d.id;
              const isFocused = highlightedId === d.id;
              const st = draftStatusBadge(d, f, isSending);
              const uncertain = uncertainMap[d.id] || (d.uncertain ? { message: 'Talvez já tenha sido enviado. Reenviar mesmo assim?', draft: d } : null);
              const errMsg = cardErrors[d.id] || d.error || '';
              return (
                <div
                  key={d.id}
                  ref={(el) => { if (el) draftCardRefs.current[d.id] = el; else delete draftCardRefs.current[d.id]; }}
                  data-draft-id={d.id}
                  className={'stack inbox-draft-card' + (isFocused ? ' inbox-draft-focus' : '')}
                >
                  <div className="row wrap" style={{ gap: 6 }}>
                    {d.channel === 'email' ? <Mail size={14} /> : <MessageSquare size={14} />}
                    <Badge kind="muted">{draftChannelLabel(d.channel)}</Badge>
                    <b>{d.to || 'Sem destinatário'}</b>
                    <Badge kind={st.kind}>{st.label}</Badge>
                    {d.subject && !isEditing && <span className="muted small">· {d.subject}</span>}
                    <span className="grow" />
                    <IconButton
                      icon={Pencil}
                      label={isEditing ? 'Fechar edição' : 'Editar'}
                      disabled={isSending}
                      onClick={() => (isEditing ? setEditingDraft(null) : startEdit(d))}
                    />
                    <IconButton
                      icon={Trash2}
                      className="ghost danger-text"
                      label="Cancelar rascunho"
                      disabled={isSending || busy === 'cd' + d.id}
                      onClick={() => handleCancelDraft(d)}
                    />
                  </div>
                  {d.note && (
                    <div className="inbox-note small">
                      <Info size={13} />
                      <span>{d.note}</span>
                    </div>
                  )}
                  {isEditing ? (
                    <div className="stack" style={{ gap: 8 }}>
                      <div className="form-grid">
                        <Field label={d.channel === 'email' ? 'E-mail destinatário' : 'Destinatário'}>
                          <input value={draftTo} onChange={(e) => setDraftTo(e.target.value)} disabled={isSending} />
                        </Field>
                        {d.channel === 'email' && (
                          <Field label="Assunto">
                            <input value={draftSubject} onChange={(e) => setDraftSubject(e.target.value)} disabled={isSending} />
                          </Field>
                        )}
                      </div>
                      <Field label="Mensagem">
                        <textarea rows={3} value={draftBody} onChange={(e) => setDraftBody(e.target.value)} disabled={isSending} />
                      </Field>
                      <div className="row wrap" style={{ gap: 8 }}>
                        <input type="datetime-local" aria-label="Agendar envio" value={draftSched} onChange={(e) => setDraftSched(e.target.value)} disabled={isSending} />
                        <span className="grow" />
                        <button type="button" className="ghost small" onClick={() => setEditingDraft(null)} disabled={isSending}>Fechar edição</button>
                        <Btn
                          icon={Check}
                          className="ghost small"
                          disabled={isSending || busy === 'sv' + d.id}
                          onClick={() => run(
                            'sv' + d.id,
                            () => bridge.patchDraft(d.id, {
                              to: draftTo.trim(),
                              ...(d.channel === 'email' ? { subject: draftSubject.trim() } : {}),
                              body: draftBody,
                              scheduledAt: draftSched ? new Date(draftSched).toISOString() : '',
                            }),
                            'Rascunho salvo',
                          ).then((r) => { if (r) { setEditingDraft(null); refresh(); } })}
                        >
                          Salvar
                        </Btn>
                      </div>
                    </div>
                  ) : (
                    <p className="small inbox-draft-body">{d.body}</p>
                  )}

                  {errMsg && <p className="err small" role="alert" style={{ margin: 0 }}>{errMsg}</p>}

                  {uncertain && (
                    <div className="inbox-uncertain" role="alert">
                      <div className="row" style={{ gap: 6 }}>
                        <AlertTriangle size={15} />
                        <span className="small">{uncertain.message}</span>
                      </div>
                      <div className="row wrap" style={{ gap: 6 }}>
                        <Btn
                          icon={Send}
                          className="small warn"
                          disabled={isSending}
                          onClick={() => handleApprove(d, { confirmResend: true })}
                        >
                          Reenviar mesmo assim
                        </Btn>
                        <button
                          type="button"
                          className="ghost small"
                          onClick={() => setUncertainMap((m) => { const n = { ...m }; delete n[d.id]; return n; })}
                        >
                          Agora não
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="row wrap between" style={{ gap: 8 }}>
                    <DraftLogToggle log={d.log} f={f} />
                    <span className="grow" />
                    <Btn
                      icon={isSending ? Loader2 : Send}
                      className="small"
                      disabled={isSending}
                      onClick={() => handleApprove(d)}
                    >
                      {isSending ? 'Enviando…' : 'Aprovar & Disparar'}
                    </Btn>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Tickets in Review / Blocked / Interrupted */}
        {(data.reviewTickets || []).length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <b className="small row" style={{ gap: 6 }}><CheckSquare size={14} />Tarefas aguardando revisão ({data.reviewTickets.length})</b>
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
            <b className="small row" style={{ gap: 6 }}><Zap size={14} />Workflows aguardando aprovação</b>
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
