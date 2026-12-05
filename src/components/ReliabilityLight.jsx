// Semáforo de confiabilidade (ticket 0cb331): invisível quando tudo está saudável; uma faixa (desktop) ou pílula (mobile)
// só quando há alerta ativo, com popover/sheet de detalhes e ação corretiva direta.
// Fonte: GET /api/reliability (server.js → ponte /admin/reliability). Se a ponte ainda não tem o endpoint, vem
// { available: false } com 200 e o semáforo simplesmente não aparece (sem erro no console).
import { useCallback, useEffect, useRef, useState } from 'react';
import { BellOff, CalendarClock, ChevronDown, ChevronRight, KeyRound, RefreshCw, ScrollText, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { api } from '../api.js';
import { Sheet, useToast } from '../ui.jsx';
import { useIsMobile } from '../native.jsx';

const POLL_MS = 60000;
const CAT = {
  quiet: { label: 'Rotina quiet', icon: CalendarClock, cta: ScrollText },
  provider: { label: 'Provedor IA', icon: Sparkles, cta: SlidersHorizontal },
  token: { label: 'Credencial', icon: KeyRound, cta: RefreshCw },
};
const EMPTY = { available: false, healthy: true, severity: 'ok', alerts: [] };

export async function fetchReliability(fresh) {
  try {
    const r = await fetch('/api/reliability' + (fresh ? '?fresh=1' : ''), { credentials: 'same-origin' });
    if (!r.ok) return EMPTY;
    const d = await r.json();
    return d && Array.isArray(d.alerts) ? d : EMPTY;
  } catch { return EMPTY; }
}

// Poll leve (60 s e ao voltar o foco). Devolve a visão atual e um setter para respostas de snooze.
export function useReliability(enabled) {
  const [data, setData] = useState(EMPTY);
  const load = useCallback(async (fresh) => { const d = await fetchReliability(fresh); setData(d); return d; }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    load();
    const id = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    const onVis = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('acp:reliability-refresh', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('acp:reliability-refresh', onVis); };
  }, [enabled, load]);
  return [data, setData, load];
}

const toHash = (href) => {
  const h = String(href || '');
  const i = h.indexOf('#');
  return i >= 0 ? h.slice(i) : '';
};

function ago(a) {
  if (!a.since) return '';
  const t = new Date(a.since).getTime();
  if (!Number.isFinite(t)) return '';
  const diff = Date.now() - t;
  const abs = Math.abs(diff);
  const v = abs < 3600e3 ? Math.max(1, Math.round(abs / 60e3)) + ' min' : abs < 86400e3 ? Math.round(abs / 3600e3) + 'h' : Math.round(abs / 86400e3) + ' d';
  if (a.category === 'token') return diff < 0 ? 'expira em ' + v : 'expirou há ' + v;
  return 'há ' + v;
}

function AlertCard({ a, mobile, onDone, onSnoozed }) {
  const toast = useToast();
  const [log, setLog] = useState(false);
  const [busy, setBusy] = useState('');
  const meta = CAT[a.category] || CAT.quiet;
  const Ic = meta.icon;
  const Cta = meta.cta;
  const sev = a.severity === 'err' ? 'err' : 'warn';
  const go = (href) => { const h = toHash(href); if (h) { onDone(); window.location.hash = h; } };
  const secondary = async () => {
    const s = a.secondary;
    if (!s) return;
    if (s.endpoint && s.method) {
      setBusy('sec');
      try {
        await api(String(s.method).toUpperCase(), String(s.endpoint).replace(/^\/admin\//, '/bridge/'), s.method.toUpperCase() === 'GET' ? undefined : {});
        toast(s.label + ': ok');
        window.dispatchEvent(new Event('acp:reliability-refresh'));
      } catch (e) { toast(e.message, 'err'); }
      setBusy('');
    } else go(s.href);
  };
  const snooze = async () => {
    setBusy('mute');
    try {
      const r = await api('POST', '/bridge/reliability/snooze', { id: a.id, hours: 6 });
      toast((meta.label) + ' silenciado por 6h');
      onSnoozed(r);
    } catch (e) { toast(e.message, 'err'); }
    setBusy('');
  };
  return (
    <article className={'sem-card sev-' + sev} data-alert={a.id}>
      <div className="sem-card-top">
        <span className="sem-card-ic"><Ic size={16} /></span>
        <div className="grow sem-min">
          <div className="sem-card-title"><b>{a.title || a.short}</b><span className={'sem-pill ' + sev}>{meta.label}</span></div>
          {ago(a) && <div className="sem-xs">{ago(a)}{a.count > 1 ? ' · ' + a.count + 'x' : ''}</div>}
        </div>
        {a.log && <button type="button" className="ghost small press" aria-expanded={log} onClick={() => setLog((v) => !v)}>{log ? 'Ocultar log' : 'Detalhe'}</button>}
      </div>
      {a.detail && <div className="sem-detail">{a.detail}</div>}
      {log && a.log && <pre className="sem-log">{a.log}</pre>}
      <div className={'sem-acts' + (mobile ? ' m' : '')}>
        {a.action && <button type="button" className={(sev === 'err' ? 'danger' : 'warn') + ' small press'} onClick={() => go(a.action.href)}><Cta size={14} /> {a.action.label}</button>}
        {a.secondary && <button type="button" className="ghost small press" disabled={busy === 'sec'} onClick={secondary}>{a.secondary.label}</button>}
        {!mobile && <span className="grow" />}
        <button type="button" className="ghost small press" disabled={busy === 'mute'} title="Silenciar por 6 horas" onClick={snooze}><BellOff size={14} /> Silenciar 6h</button>
      </div>
    </article>
  );
}

export default function ReliabilityLight({ data, setData }) {
  const mobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const popRef = useRef(null);
  const alerts = Array.isArray(data?.alerts) ? data.alerts : [];
  const n = alerts.length;
  const sev = alerts.some((a) => a.severity === 'err') ? 'err' : 'warn';
  useEffect(() => { if (!n) setOpen(false); }, [n]);
  useEffect(() => {
    if (!open || mobile) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e) => { if (popRef.current && !popRef.current.contains(e.target) && !e.target.closest?.('.sem-bar')) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [open, mobile]);
  if (!n) return null;
  const first = alerts[0];
  const firstMeta = CAT[first.category] || CAT.quiet;
  const onSnoozed = (r) => { if (r && Array.isArray(r.alerts)) setData({ available: true, ...r }); else window.dispatchEvent(new Event('acp:reliability-refresh')); };
  const cards = alerts.map((a) => <AlertCard key={a.id} a={a} mobile={mobile} onDone={() => setOpen(false)} onSnoozed={onSnoozed} />);
  const label = n === 1 ? firstMeta.label : n + ' alertas';

  if (mobile) {
    return (
      <>
        <button type="button" className={'sem-mpill press sev-' + sev} aria-expanded={open} aria-label={'Saúde do painel: ' + label} onClick={() => setOpen(true)}>
          <span className={'sem-dot ' + sev} aria-hidden />
          <span className="sem-mtxt"><b>{n === 1 ? firstMeta.label : n + ' alertas de saúde'}</b><span className="ellipsis">{first.short || first.title}</span></span>
          <ChevronRight size={16} />
        </button>
        {open && (
          <Sheet title={'Alertas (' + n + ')'} onClose={() => setOpen(false)}>
            <div className="sem-list">{cards}</div>
          </Sheet>
        )}
      </>
    );
  }
  return (
    <>
      <div className={'sem-bar sev-' + sev} role="status">
        <button type="button" className="sem-hit" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
          <span className={'sem-dot ' + sev} aria-hidden />
          <span className={'sem-pill ' + sev}>{label}</span>
          <span className="sem-txt ellipsis">{n === 1 ? first.short || first.title : `${n} alertas ativos · ${first.short || first.title}`}</span>
          <ChevronDown size={16} className={'sem-chev' + (open ? ' up' : '')} />
        </button>
        {n === 1 && first.action
          ? <button type="button" className={(sev === 'err' ? 'danger' : 'warn') + ' small press'} onClick={() => { const h = toHash(first.action.href); if (h) window.location.hash = h; }}>{first.action.label}</button>
          : <button type="button" className="ghost small press" onClick={() => setOpen((v) => !v)}>{open ? 'Fechar' : 'Revisar'}</button>}
      </div>
      {open && (
        <div ref={popRef} className="sem-pop" role="dialog" aria-label="Saúde e Confiabilidade">
          <div className="sem-pop-h">
            <span className={'sem-dot ' + sev} aria-hidden />
            <b>Saúde e Confiabilidade ({n})</b>
            <span className={'sem-pill ' + sev}>{sev === 'err' ? 'Ação recomendada' : 'Atenção'}</span>
            <span className="grow" />
            <button type="button" className="ghost small icon press" aria-label="Fechar" onClick={() => setOpen(false)}><X size={16} /></button>
          </div>
          <div className="sem-list">{cards}</div>
        </div>
      )}
    </>
  );
}
