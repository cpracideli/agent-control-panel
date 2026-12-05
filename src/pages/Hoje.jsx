// Central 'Hoje' (ticket 7147cb): Briefing Diário, Aguardando sua decisão (Action Inbox), Execuções ativas e Tickets prioritários.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, AlertTriangle, Bell, Bot, CalendarClock, CheckCircle2, ChevronRight, Clock, ExternalLink, Eye, GitFork, Inbox, Info, Loader2, Mail, MessageSquare,
  Newspaper, Pause, Pencil, Play, Plus, Send, ShieldCheck, SquareCheckBig, Star, Sun, Trash2, Zap,
} from 'lucide-react';
import { api, ApiError, bridge } from '../api.js';
import { useAction, useConfirm, useFmt, useToast } from '../ui.jsx';
import { BotAvatar } from './Bots.jsx';
import { itemHash } from '../lib/deepLink.js';

export const BRIEFING_PAGE_ID = 'briefing-diario';
const go = (hash) => { window.location.hash = hash; };
const navRefresh = () => window.dispatchEvent(new Event('acp:nav-refresh'));
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const sameDay = (iso) => iso && new Date(iso).toDateString() === new Date().toDateString();
const hhmm = (iso) => { try { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const mmss = (s) => { const v = Math.max(0, Math.floor(s || 0)); return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0'); };
const chatHash = (chatId) => (typeof chatId === 'string' && chatId.startsWith('web:') ? '#/chat/' + chatId.slice(4) : '');

// Briefing (Página Viva "briefing-diario"): os dados vêm do PageData; o áudio é um data URL grande, então sem cache local.
export const loadBriefing = () => api('GET', '/bridge/pages/' + BRIEFING_PAGE_ID + '/data', undefined, {}).catch((e) => {
  if (e instanceof ApiError && e.status === 404) return null;
  throw e;
});

function SkelCard({ hero, rows = 2 }) {
  return (
    <section className={hero ? 'hj-brief hj-skel' : 'card hj-card hj-skel'} aria-busy="true" aria-label="Carregando">
      <div className="hj-skel-head"><span className="skel-box" style={{ width: 30, height: 30, borderRadius: 9 }} /><span className="skel-box" style={{ width: 170, height: 16 }} /></div>
      {hero && <div className="hj-bullets">{[0, 1, 2].map((i) => <span key={i} className="skel-box" style={{ height: 58, borderRadius: 12 }} />)}</div>}
      {Array.from({ length: rows }, (_, i) => <span key={i} className="skel-box" style={{ height: hero ? 46 : 58, borderRadius: 14, marginTop: i ? 8 : 0 }} />)}
    </section>
  );
}

function Empty({ icon: Icon, tone = 'ok', title, text, children }) {
  return (
    <div className="hj-empty">
      <span className={'hj-empty-ic ' + tone}><Icon size={18} /></span>
      <b>{title}</b>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

function BlockHead({ icon: Icon, title, count, countKind, live, children }) {
  return (
    <header className="hj-head">
      <h3><Icon size={17} className="h-ic" />{title}</h3>
      {live ? <span className="hj-live"><i aria-hidden />{live}</span> : count !== undefined && <span className={'hj-pill ' + (countKind || '')}>{count}</span>}
      <span className="grow" />
      {children}
    </header>
  );
}

// ---------- 1) Briefing Diário ----------
function AudioBar({ podcast }) {
  const ref = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(podcast?.durationSec || 0);
  const [speed, setSpeed] = useState(1);
  const src = podcast?.audioDataUrl || podcast?.audioUrl || '';
  useEffect(() => () => ref.current?.pause(), []);
  if (!src) return null;
  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => setPlaying(false)); else a.pause();
  };
  const seek = (e) => {
    const a = ref.current;
    const r = e.currentTarget.getBoundingClientRect();
    const total = a?.duration && Number.isFinite(a.duration) ? a.duration : dur;
    if (!a || !total) return;
    a.currentTime = Math.min(total, Math.max(0, ((e.clientX - r.left) / r.width) * total));
    setPos(a.currentTime);
  };
  const cycle = () => {
    const next = { 1: 1.25, 1.25: 1.5, 1.5: 2, 2: 1 }[speed] || 1;
    setSpeed(next);
    if (ref.current) ref.current.playbackRate = next;
  };
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  return (
    <div className="hj-audio">
      <audio ref={ref} src={src} preload="none"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setPos(0); }}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setDur(e.currentTarget.duration); }} />
      <button type="button" className="hj-play press" onClick={toggle} aria-label={playing ? 'Pausar áudio do briefing' : 'Ouvir briefing em áudio'}>
        {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
      </button>
      <div className="hj-scrub" role="slider" tabIndex={0} aria-label="Posição do áudio" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(pos)}
        onClick={seek}
        onKeyDown={(e) => {
          const a = ref.current; if (!a) return;
          if (e.key === 'ArrowRight') a.currentTime = Math.min(dur, a.currentTime + 10);
          if (e.key === 'ArrowLeft') a.currentTime = Math.max(0, a.currentTime - 10);
        }}>
        <div className="hj-scrub-track"><div className="hj-scrub-fill" style={{ width: pct + '%' }} /></div>
      </div>
      <span className="hj-atime">{mmss(pos)} / {mmss(dur)}</span>
      <button type="button" className="hj-spd press" onClick={cycle} title="Velocidade">{speed}x</button>
    </div>
  );
}

function BriefingBlock({ ld, schedules }) {
  const [busy, run] = useAction();
  const d = ld.data;
  if (ld.loading && !d) return <SkelCard hero rows={1} />;
  const today = d?.date === localDay();
  const sched = (Array.isArray(schedules) ? schedules : []).find((s) => /briefing/i.test(String(s.description || '') + ' ' + String(s.prompt || '').slice(0, 300)));
  if (!today) {
    return (
      <section className="card hj-card" aria-label="Briefing Diário">
        <BlockHead icon={Sun} title="Briefing Diário">{sched?.cron && <span className="hj-pill">{sched.cron.split(' ').slice(0, 2).reverse().map((x) => x.padStart(2, '0')).join(':')}</span>}</BlockHead>
        <Empty icon={Sun} tone="accent" title="Briefing de hoje ainda não gerado"
          text={sched ? 'Gere agora o resumo com e-mails, WhatsApp, notícias e repositórios em alta, em texto e áudio.' : 'Ative o Briefing Diário para receber um resumo do dia em texto e áudio.'}>
          <div className="hj-acts center">
            {sched
              ? <button type="button" className="small press" disabled={busy === 'gen'} onClick={() => run('gen', () => bridge.runSchedule(sched.id), 'Gerando o briefing…')}><Zap size={14} /> Gerar briefing agora</button>
              : <button type="button" className="small press" onClick={() => go('#/schedules')}><Plus size={14} /> Ativar briefing</button>}
            {d?.date && <button type="button" className="ghost small press" onClick={() => go('#/dashboards/' + BRIEFING_PAGE_ID)}><Eye size={14} /> Ver o último</button>}
          </div>
        </Empty>
      </section>
    );
  }
  const crit = Array.isArray(d.critical) ? d.critical : [];
  const news = Array.isArray(d.news) ? d.news : [];
  const repos = Array.isArray(d.repos) ? d.repos : [];
  const more = (n) => (n > 1 ? ` (+${n - 1})` : '');
  const dateLabel = new Date(d.date + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'short' });
  return (
    <section className="hj-brief" aria-label="Briefing Diário">
      <div className="hj-brief-top">
        <span className="hj-brief-ic"><Sun size={18} /></span>
        <div className="grow hj-brief-title">
          <div className="hj-brief-name"><b>Briefing Diário</b><span className="hj-pill ok">Pronto{d.generatedAt ? ' · ' + hhmm(d.generatedAt) : ''}</span></div>
          <div className="hj-sub">{dateLabel}{d.summary ? ' · ' + d.summary : ''}</div>
        </div>
        <button type="button" className="ghost small press" onClick={() => go('#/dashboards/' + BRIEFING_PAGE_ID)}><Eye size={14} /> Ler completo</button>
      </div>
      <div className="hj-bullets">
        <div className="hj-bb"><b><AlertTriangle size={13} />Crítico</b>{crit.length ? crit.slice(0, 2).map((c) => c.title).join(' · ') + more(crit.length - 1) : 'Nada crítico hoje.'}</div>
        <div className="hj-bb"><b><Newspaper size={13} />Tech &amp; IA</b>{news.length ? news[0].title + more(news.length) : 'Sem novidades relevantes.'}</div>
        <div className="hj-bb"><b><Star size={13} />Repos em alta</b>{repos.length ? repos[0].repo + (repos[0].desc ? ' — ' + repos[0].desc : '') + more(repos.length) : 'Sem repositórios novos.'}</div>
      </div>
      <AudioBar podcast={d.podcast} />
    </section>
  );
}

// ---------- 2) Aguardando sua decisão ----------
const FILTERS = [['all', 'Todos'], ['draft', 'Rascunhos'], ['prompt', 'Aprovações'], ['nudge', 'Nudges'], ['review', 'Revisão']];

function DraftCard({ d, busy, run, refresh }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [mode, setMode] = useState(null); // null | 'edit' | 'sched'
  const [body, setBody] = useState(d.body || '');
  const [when, setWhen] = useState('');
  const [sending, setSending] = useState(false);
  const [uncertain, setUncertain] = useState(Boolean(d.uncertain));
  const [errMsg, setErrMsg] = useState('');
  const email = d.channel === 'email';
  const isSending = sending || d.status === 'sending';

  useEffect(() => {
    if (d.status !== 'sending') setSending(false);
    if (d.uncertain) setUncertain(true);
  }, [d.status, d.uncertain]);

  const send = async (extra = {}) => {
    if (isSending && !extra.confirmResend) return;
    setSending(true);
    setErrMsg('');
    if (extra.confirmResend) setUncertain(false);
    try {
      const payload = mode === 'edit' ? { body, ...extra } : extra;
      const r = await bridge.approveDraft(d.id, payload);
      setSending(false);
      setUncertain(false);
      if (mode === 'edit') setMode(null);
      toast(r?.alreadySent ? 'Já tinha sido enviado (sem duplicar)' : 'Enviado para ' + (r?.to || d.to || 'destino'));
      refresh();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : e?.code;
      if (e?.status === 409 && (code === 'in_progress' || /andamento/i.test(e?.message || ''))) {
        setSending(true);
        toast('Enviando… aguardando confirmação');
        refresh();
        return;
      }
      setSending(false);
      if (e?.status === 409 && (code === 'cancelled' || /cancelad/i.test(e?.message || ''))) {
        toast('Rascunho já foi cancelado', 'err');
        refresh();
        return;
      }
      if (e?.status === 409 && (code === 'uncertain' || /interrompido|confirmResend|pode ter chegado/i.test(e?.message || ''))) {
        setUncertain(true);
        refresh();
        return;
      }
      setErrMsg(e?.message || 'Erro ao enviar rascunho');
      toast(e?.message || 'Erro ao enviar rascunho', 'err');
      refresh();
    }
  };

  const draftHref = '#/inbox?draft=' + encodeURIComponent(d.id);
  const pillKind = isSending ? 'warn' : d.status === 'error' ? 'err' : d.status === 'scheduled' ? 'warn' : 'accent';
  const pillLabel = isSending ? 'Enviando…' : d.status === 'error' ? 'Falhou' : d.status === 'scheduled' ? 'Agendado' : 'Rascunho';

  return (
    <article className="hj-icard draft" data-kind="draft" data-draft-id={d.id}>
      <div className="hj-icard-h">
        <span className="hj-icard-ic" style={{ background: 'var(--ok)' }}>{email ? <Mail size={15} /> : <MessageSquare size={15} />}</span>
        <div className="grow hj-min">
          <b className="ellipsis">Rascunho · {d.to || 'sem destino'}</b>
          <div className="hj-xs">{email ? 'E-mail' : 'WhatsApp'}{d.bot ? ' · ' + d.bot : ''}{d.created ? ' · ' + hhmm(d.created) : ''}{d.status === 'scheduled' && d.scheduledAt ? ' · agendado ' + new Date(d.scheduledAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''}</div>
        </div>
        <span className={'hj-pill ' + pillKind}>{pillLabel}</span>
        <a
          href={draftHref}
          className="ghost small icon press"
          aria-label="Abrir rascunho na Inbox"
          title="Abrir na Inbox"
          onClick={(e) => { e.preventDefault(); go(draftHref); }}
        >
          <ExternalLink size={14} />
        </a>
      </div>
      {d.subject && <div className="hj-xs"><b>Assunto:</b> {d.subject}</div>}
      {d.note && <div className="inbox-note small"><Info size={12} /><span>{d.note}</span></div>}
      <div className="hj-draft-box">
        {mode === 'edit'
          ? <textarea aria-label="Texto do rascunho" value={body} rows={4} onChange={(e) => setBody(e.target.value)} autoFocus disabled={isSending} />
          : <div className="hj-draft-text">{d.body}</div>}
      </div>
      {(errMsg || d.error) && <div className="hj-xs err-text" role="alert">{errMsg || d.error}</div>}
      {uncertain && (
        <div className="inbox-uncertain" role="alert">
          <div className="row" style={{ gap: 6 }}>
            <AlertTriangle size={14} />
            <span className="small">Talvez já tenha sido enviado. Reenviar mesmo assim?</span>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <button type="button" className="small warn press" disabled={isSending} onClick={() => send({ confirmResend: true })}>
              <Send size={13} /> Reenviar mesmo assim
            </button>
            <button type="button" className="ghost small press" onClick={() => setUncertain(false)}>Agora não</button>
          </div>
        </div>
      )}
      {mode === 'sched' && (
        <div className="hj-acts">
          <input type="datetime-local" aria-label="Data e hora do envio" value={when} onChange={(e) => setWhen(e.target.value)} disabled={isSending} />
          <button type="button" className="small press" disabled={isSending || !when || busy === 'sc' + d.id}
            onClick={() => run('sc' + d.id, () => bridge.patchDraft(d.id, { scheduledAt: new Date(when).toISOString() }), 'Envio agendado').then((r) => { if (r) { setMode(null); refresh(); } })}>
            <CalendarClock size={14} /> Agendar
          </button>
          <button type="button" className="ghost small press" onClick={() => setMode(null)}>Cancelar</button>
        </div>
      )}
      <div className="hj-acts">
        {mode === 'edit' ? (
          <>
            <button type="button" className="small press" disabled={isSending || !body.trim()} onClick={() => send()}>
              {isSending ? <Loader2 size={14} className="spin-ic" /> : <Send size={14} />} {isSending ? 'Enviando…' : 'Aprovar & Disparar'}
            </button>
            <button type="button" className="ghost small press" disabled={isSending || busy === 'sv' + d.id || !body.trim()}
              onClick={() => run('sv' + d.id, () => bridge.patchDraft(d.id, { body }), 'Texto salvo').then((r) => { if (r) { setMode(null); refresh(); } })}>Salvar texto</button>
            <button type="button" className="ghost small press" disabled={isSending} onClick={() => { setBody(d.body || ''); setMode(null); }}>Cancelar</button>
          </>
        ) : (
          <>
            <button type="button" className="small press" disabled={isSending} onClick={() => send()}>
              {isSending ? <Loader2 size={14} className="spin-ic" /> : <Send size={14} />} {isSending ? 'Enviando…' : 'Aprovar & Disparar'}
            </button>
            <button type="button" className="ghost small press" disabled={isSending} onClick={() => { setBody(d.body || ''); setMode('edit'); }}><Pencil size={14} /> Editar</button>
            {mode !== 'sched' && <button type="button" className="ghost small press" disabled={isSending} onClick={() => setMode('sched')}><Clock size={14} /> Agendar</button>}
            <span className="grow" />
            <button type="button" className="ghost small icon danger-text press" aria-label="Cancelar rascunho" title="Cancelar rascunho" disabled={isSending}
              onClick={async () => { if (await confirm('Cancelar o rascunho para ' + (d.to || 'este destino') + '?')) run('dd' + d.id, () => bridge.cancelDraft(d.id, {}), 'Rascunho cancelado').then(refresh); }}>
              <Trash2 size={15} />
            </button>
          </>
        )}
      </div>
    </article>
  );
}

function PromptCard({ p, busy, run, refresh }) {
  const nudge = p.kind === 'nudge';
  const opts = (p.options || ['Aprovar', 'Cancelar']).map((o) => (typeof o === 'string' ? o : o.label)).filter(Boolean);
  return (
    <article className="hj-icard" data-kind={nudge ? 'nudge' : 'prompt'}>
      <div className="hj-icard-h">
        <span className="hj-icard-ic" style={{ background: nudge ? 'var(--warn)' : 'var(--indigo)' }}>{nudge ? <Bell size={15} /> : <ShieldCheck size={15} />}</span>
        <div className="grow hj-min">
          <b className="ellipsis">{p.title || (nudge ? 'Nudge' : 'Aprovação')}</b>
          <div className="hj-xs">{nudge ? 'Nudge proativo' : 'Aprovação'}{p.bot ? ' · ' + p.bot : ''}{p.created ? ' · ' + hhmm(p.created) : ''}</div>
        </div>
      </div>
      {p.question && <div className="hj-icard-body">{p.question}</div>}
      <div className="hj-acts">
        {opts.map((label, i) => (
          <button key={label} type="button" className={(i ? 'ghost ' : '') + 'small press'} disabled={busy === p.id + label}
            onClick={() => run(p.id + label, () => bridge.answerPrompt(p.id, label), 'Resposta enviada: ' + label).then(refresh)}>
            {!i && <CheckCircle2 size={14} />}{label}
          </button>
        ))}
        {chatHash(p.chatId) && <button type="button" className="ghost small icon press" aria-label="Ir ao chat" title="Ir ao chat" onClick={() => go(chatHash(p.chatId))}><MessageSquare size={15} /></button>}
      </div>
    </article>
  );
}

function ReviewRow({ tk, busy, run, refresh }) {
  const resumable = tk.interrupted && !tk.running;
  return (
    <div className="hj-tk" data-kind="review">
      <span className={'hj-tk-pri ' + (tk.priority || 'medium')} aria-hidden />
      <button type="button" className="hj-tk-info" onClick={() => go(itemHash('board', tk.id))} title={tk.title}>
        <b className="ellipsis">{tk.title}</b>
        <span className="hj-tk-meta"><span className="mono">{tk.id}</span><span>·</span><span className="ellipsis">{tk.bot || '—'}</span>
          <span className={'hj-pill sm ' + (tk.interrupted || tk.status === 'blocked' ? 'err' : 'warn')}>{tk.interrupted ? 'Interrompida' : tk.status === 'blocked' ? 'Bloqueada' : 'Revisar'}</span></span>
      </button>
      {resumable
        ? <button type="button" className="warn small press" disabled={busy === 'rr' + tk.id} onClick={() => run('rr' + tk.id, () => bridge.resumeTicket(tk.id), 'Retomando ' + tk.id).then(refresh)}><Play size={11} fill="currentColor" /> Retomar</button>
        : <button type="button" className="ghost small press" onClick={() => go(itemHash('board', tk.id))}>Revisar</button>}
    </div>
  );
}

const MAX_ITEMS = 4;
function InboxBlock({ ld }) {
  const [busy, run] = useAction();
  const [filter, setFilter] = useState('all');
  const [all, setAll] = useState(false);
  useEffect(() => {
    const onDraftEv = () => ld.reload(true);
    window.addEventListener('acp:draft-event', onDraftEv);
    return () => window.removeEventListener('acp:draft-event', onDraftEv);
  }, [ld]);
  const data = ld.data && !Array.isArray(ld.data) ? ld.data : null;
  if (ld.loading && !data) return <SkelCard rows={2} />;
  const refresh = () => { ld.reload(true); navRefresh(); };
  const items = [
    ...(data?.drafts || []).filter((d) => d.status !== 'sent' && d.status !== 'cancelled').map((d) => ({ kind: 'draft', d })),
    ...(data?.prompts || []).map((p) => ({ kind: p.kind === 'nudge' ? 'nudge' : 'prompt', p })),
    ...(data?.nudges || []).map((p) => ({ kind: 'nudge', p: { ...p, kind: 'nudge' } })),
    ...(data?.reviewTickets || []).map((tk) => ({ kind: 'review', tk })),
  ];
  const count = (k) => (k === 'all' ? items.length : items.filter((x) => x.kind === k).length);
  const list = filter === 'all' ? items : items.filter((x) => x.kind === filter);
  const shown = all ? list : list.slice(0, MAX_ITEMS);
  const flows = (data?.waitingWorkflows || []).length;
  return (
    <section className="card hj-card" aria-label="Aguardando sua decisão" id="hj-inbox">
      <BlockHead icon={Inbox} title="Aguardando sua decisão" count={items.length} countKind={items.length ? 'err' : 'ok'}>
        {(items.length > 0 || flows > 0) && <button type="button" className="ghost small press" onClick={() => go('#/inbox')}>Ver tudo</button>}
      </BlockHead>
      {!items.length ? (
        <Empty icon={CheckCircle2} title="Tudo em dia" text={flows ? `Nenhum rascunho ou aprovação pendente. ${flows} workflow(s) aguardando na Central.` : 'Nenhuma aprovação, rascunho ou nudge aguardando sua decisão agora.'} />
      ) : (
        <>
          <div className="hj-filters" role="tablist" aria-label="Filtrar pendências">
            {FILTERS.filter(([k]) => k === 'all' || count(k)).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={filter === k} className={'hj-chip press' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{l}{k !== 'all' ? ' ' + count(k) : ''}</button>
            ))}
          </div>
          <div className="hj-list">
            {shown.map((x) => (x.kind === 'draft'
              ? <DraftCard key={'d' + x.d.id} d={x.d} busy={busy} run={run} refresh={refresh} />
              : x.kind === 'review'
                ? <ReviewRow key={'r' + x.tk.id} tk={x.tk} busy={busy} run={run} refresh={refresh} />
                : <PromptCard key={'p' + x.p.id} p={x.p} busy={busy} run={run} refresh={refresh} />))}
            {!list.length && <div className="hj-xs" style={{ padding: '10px 4px' }}>Nenhum item neste filtro.</div>}
          </div>
          {list.length > MAX_ITEMS && (
            <button type="button" className="ghost small block press hj-more" onClick={() => setAll((v) => !v)}>{all ? 'Mostrar menos' : `Mostrar mais ${list.length - MAX_ITEMS}`}</button>
          )}
        </>
      )}
    </section>
  );
}

// ---------- 3) Execuções ativas ----------
function RunsBlock({ loading, activeBots, byBot, idleCount, failsToday, runLabel, onFlow }) {
  const f = useFmt();
  if (loading) return <SkelCard rows={2} />;
  const n = activeBots.length;
  return (
    <section className="card hj-card" aria-label="Execuções ativas">
      <BlockHead icon={Activity} title="Execuções ativas" live={n ? `${n} ao vivo` : ''} count={n ? undefined : '0 ativas'}>
        <button type="button" className="ghost small press" aria-label="Abrir Fluxo ao Vivo" onClick={() => onFlow()}><GitFork size={13} /><span className="hj-hide-m">Fluxo</span></button>
      </BlockHead>
      {!n ? (
        <Empty icon={Bot} tone="muted" title="Nenhum bot executando agora" text={`${idleCount} bots ociosos e prontos para novas tarefas.`}>
          <button type="button" className="ghost small press" onClick={() => go('#/chat')}><MessageSquare size={14} /> Nova conversa</button>
        </Empty>
      ) : (
        <div className="hj-list">
          {activeBots.map((b) => {
            const e = byBot[b.id];
            const run = e.run;
            const elapsed = Math.max(0, Date.now() - (run.started || Date.now()));
            const ch = chatHash(run.chatId);
            return (
              <div key={b.id} className="hj-run" style={{ '--bot': b.color || 'var(--accent)' }}>
                <span className="hj-run-av"><BotAvatar bot={b} size={36} /><i aria-hidden /></span>
                <div className="grow hj-min">
                  <b className="hj-run-name"><span className="ellipsis">{b.name}</span><span className="hj-run-time">{f.dur(elapsed)}</span></b>
                  <div className="hj-run-sub ellipsis">{runLabel(e)}</div>
                  <div className="hj-xs ellipsis">{[e.count > 1 ? e.count + ' ativas' : '', e.task?.cost ? '$' + e.task.cost.toFixed(2) : ''].filter(Boolean).join(' · ') || 'em execução'}</div>
                </div>
                <button type="button" className="ghost small icon press" aria-label={'Ver ' + b.name + ' no Fluxo ao Vivo'} title="Ver no Fluxo ao Vivo" onClick={() => onFlow(b.id)}><GitFork size={16} /></button>
                {ch && <button type="button" className="ghost small icon press" aria-label={'Ir ao chat de ' + b.name} title="Ir ao chat" onClick={() => go(ch)}><MessageSquare size={16} /></button>}
              </div>
            );
          })}
        </div>
      )}
      {n > 0 && (
        <div className="hj-idle">
          <span>+{idleCount} bots ociosos · {failsToday} {failsToday === 1 ? 'falha' : 'falhas'} hoje</span>
          <button type="button" className="ghost small press" onClick={() => go('#/bots')}>Ver todos</button>
        </div>
      )}
    </section>
  );
}

// ---------- 4) Tickets prioritários ----------
const ST_LABEL = { todo: 'A fazer', in_progress: 'Em andamento', review: 'Em revisão', blocked: 'Bloqueada', done: 'Concluída' };
function rankTicket(tk) {
  if (tk.interrupted) return 0;
  if (tk.status === 'blocked') return 1;
  if (tk.priority === 'high' && tk.status === 'in_progress') return 2;
  if (tk.priority === 'high') return 3;
  if (tk.status === 'in_progress') return 4;
  return 9;
}
function TicketsBlock({ ld, botsById }) {
  const [busy, run] = useAction();
  if (ld.loading && !ld.data) return <SkelCard rows={2} />;
  const all = Array.isArray(ld.data) ? ld.data : [];
  const list = all.filter((tk) => tk.status !== 'done' && rankTicket(tk) < 9)
    .sort((a, b) => rankTicket(a) - rankTicket(b) || new Date(b.updated || 0) - new Date(a.updated || 0));
  const shown = list.slice(0, 5);
  return (
    <section className="card hj-card" aria-label="Tickets prioritários">
      <BlockHead icon={SquareCheckBig} title="Tickets prioritários" count={list.length}>
        <button type="button" className="ghost small press" onClick={() => go('#/board')}>Abrir Board</button>
      </BlockHead>
      {!shown.length ? (
        <Empty icon={CheckCircle2} title="Sem tickets urgentes abertos" text="Nenhuma tarefa prioritária, bloqueada ou interrompida no Board.">
          <button type="button" className="ghost small press" onClick={() => go('#/board')}><Plus size={14} /> Nova tarefa</button>
        </Empty>
      ) : (
        <div className="hj-list tight">
          {shown.map((tk) => {
            const resumable = tk.interrupted && !tk.running;
            const stKind = tk.interrupted || tk.status === 'blocked' ? 'err' : tk.status === 'in_progress' ? 'accent' : '';
            const stText = tk.interrupted ? 'Interrompida' : ST_LABEL[tk.status] || tk.status;
            return (
              <div key={tk.id} className="hj-tk">
                <span className={'hj-tk-pri ' + (tk.priority || 'medium')} aria-label={'Prioridade ' + (tk.priority || 'medium')} />
                <button type="button" className="hj-tk-info" onClick={() => go(itemHash('board', tk.id))} title={tk.title}>
                  <b className="ellipsis">{tk.title}</b>
                  <span className="hj-tk-meta"><span className="mono">{tk.id}</span><span>·</span><span className="ellipsis">{botsById[tk.bot]?.name || tk.bot || '—'}</span><span className={'hj-pill sm ' + stKind}>{stText}</span></span>
                </button>
                {resumable
                  ? <button type="button" className="warn small press" disabled={busy === 'rs' + tk.id} onClick={() => run('rs' + tk.id, () => bridge.resumeTicket(tk.id), 'Retomando ' + tk.id).then(() => ld.reload(true))}><Play size={11} fill="currentColor" /> Retomar</button>
                  : <button type="button" className="ghost small icon press" aria-label={'Abrir ticket ' + tk.id} onClick={() => go(itemHash('board', tk.id))}><ChevronRight size={16} /></button>}
              </div>
            );
          })}
          {list.length > shown.length && <button type="button" className="ghost small block press hj-more" onClick={() => go('#/board')}>Ver mais {list.length - shown.length} no Board</button>}
        </div>
      )}
    </section>
  );
}

export default function Hoje({ me, intro, subTabs, briefing, schedules, inbox, tickets, bots, running, byBot, taskList, runLabel, onFlow, loadingRuns }) {
  const now = new Date();
  const h = now.getHours();
  const greet = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const first = String(me?.name || '').trim().split(/\s+/)[0];
  const botList = Array.isArray(bots) ? bots : [];
  const botsById = useMemo(() => Object.fromEntries(botList.map((b) => [b.id, b])), [botList]);
  const activeBots = botList.filter((b) => byBot[b.id]);
  // Execução de bot que não está na lista (ex.: removido) ainda aparece.
  for (const id of Object.keys(byBot)) if (!botsById[id]) activeBots.push({ id, name: id });
  const failsToday = taskList.filter((tk) => tk.status === 'error' && sameDay(tk.doneAt)).length;
  return (
    <div className="hj">
      <div className="hj-top">
        <div className="hj-greet">
          <h2>{greet}{first ? ', ' + first : ''}</h2>
          <span className="hj-sub">Central Hoje · {now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        </div>
        {subTabs}
      </div>
      {intro}
      <BriefingBlock ld={briefing} schedules={schedules} />
      <div className="hj-grid">
        <InboxBlock ld={inbox} />
        <div className="hj-col">
          <RunsBlock loading={loadingRuns} activeBots={activeBots} byBot={byBot} idleCount={Math.max(0, botList.length - activeBots.length)}
            failsToday={failsToday} runLabel={runLabel} onFlow={onFlow} />
          <TicketsBlock ld={tickets} botsById={botsById} />
        </div>
      </div>
      <p className="hj-foot"><Zap size={12} /> {running.length ? `${running.length} execução(ões) agora` : 'Nenhuma execução agora'} · atualiza sozinho</p>
    </div>
  );
}
