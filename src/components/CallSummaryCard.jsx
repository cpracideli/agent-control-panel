// Card acionável de resumo pós-ligação (ticket ca4843 — contrato onda2-contrato-frontend.md §2).
import { useEffect, useState } from 'react';
import {
  AlertTriangle, ArrowRight, CalendarClock, Check, CheckCircle2, CheckSquare, Clock, ExternalLink,
  Headphones, ListChecks, Loader2, Mail, PhoneCall, PhoneIncoming, PhoneOutgoing, Send, Sparkles, UserRound,
} from 'lucide-react';
import { api, bridge } from '../api.js';
import { Badge, Btn, useToast } from '../ui.jsx';

const ACTION_ICON = {
  ticket: CheckSquare,
  draft: Mail,
  followup: CalendarClock,
};

function formatDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (!s) return '0s';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return r ? `${m}m ${String(r).padStart(2, '0')}s` : `${m}m`;
  return `${r}s`;
}

function sourceLabel(source) {
  if (source === 'wacalls') return 'WhatsApp';
  if (source === 'voice-live') return 'Painel';
  return source ? String(source) : '';
}

function directionLabel(direction) {
  if (direction === 'outbound') return 'Saída';
  if (direction === 'inbound') return 'Recebida';
  if (direction === 'panel') return 'Painel';
  return direction ? String(direction) : '';
}

function headerIcon(source, direction) {
  if (source === 'voice-live' || direction === 'panel') return Headphones;
  if (direction === 'inbound') return PhoneIncoming;
  if (direction === 'outbound') return PhoneOutgoing;
  return PhoneCall;
}

function normalizeNavHash(url) {
  const str = String(url || '').trim();
  if (!str) return '';
  const idx = str.indexOf('#');
  if (idx >= 0) return str.slice(idx);
  if (str.startsWith('/')) return '#' + str;
  return '#/' + str.replace(/^\/+/, '');
}

function navigateToUrl(url) {
  const hash = normalizeNavHash(url);
  if (!hash) return;
  let chatId = '';
  if (hash.startsWith('#/chat/')) {
    const raw = decodeURIComponent(hash.slice('#/chat/'.length).split(/[/?#]/)[0] || '');
    if (raw) chatId = raw.startsWith('web:') ? raw : 'web:' + raw;
  }
  window.dispatchEvent(new CustomEvent('acp:navigate', { detail: { hash, ...(chatId ? { chatId } : {}) } }));
}

function doneLabel(actionId, done) {
  const id = done?.id;
  if (actionId === 'ticket') return id ? `Ticket #${id}` : 'Ticket criado';
  if (actionId === 'draft') return id ? `Rascunho #${id}` : 'Rascunho criado';
  if (actionId === 'followup') return 'Follow-up agendado';
  return id ? `#${id}` : 'Concluído';
}

function toastSuccessText(actionId, result, alreadyDone) {
  if (alreadyDone) return 'Ação já realizada anteriormente';
  if (actionId === 'ticket') return result?.id ? `Ticket #${result.id} criado` : 'Ticket criado';
  if (actionId === 'draft') return 'Rascunho criado na Inbox';
  if (actionId === 'followup') return 'Follow-up agendado';
  return 'Ação executada';
}

function endpointToBridgePath(endpoint) {
  if (!endpoint || typeof endpoint !== 'string') return '';
  const clean = endpoint.trim();
  if (clean.startsWith('/api/bridge/')) return clean.slice('/api'.length);
  if (clean.startsWith('/bridge/')) return clean;
  if (clean.startsWith('/admin/')) return '/bridge/' + clean.slice('/admin/'.length);
  return '';
}

export default function CallSummaryCard({ card, onCardUpdate }) {
  const toast = useToast();
  const [cur, setCur] = useState(card);
  const [busyAction, setBusyAction] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [draftToOpen, setDraftToOpen] = useState(false);
  const [draftToVal, setDraftToVal] = useState('');
  const [draftActionRef, setDraftActionRef] = useState(null);

  useEffect(() => {
    setCur(card);
  }, [card]);

  if (!cur) return null;

  const HeaderIcon = headerIcon(cur.source, cur.direction);
  const srcLbl = sourceLabel(cur.source);
  const dirLbl = directionLabel(cur.direction);
  const metaParts = [];
  if (srcLbl) metaParts.push(srcLbl);
  if (dirLbl && dirLbl !== srcLbl) metaParts.push(dirLbl);
  if (cur.peer) metaParts.push(cur.peer);
  if (cur.durationSec !== undefined && cur.durationSec !== null) metaParts.push(formatDuration(cur.durationSec));

  const keyPoints = Array.isArray(cur.keyPoints) ? cur.keyPoints.filter(Boolean) : [];
  const decisions = Array.isArray(cur.decisions) ? cur.decisions.filter(Boolean) : [];
  const nextSteps = Array.isArray(cur.nextSteps) ? cur.nextSteps.filter((s) => s && (typeof s === 'string' || s.text)) : [];
  const actions = Array.isArray(cur.actions) ? cur.actions : [];
  const doneMap = cur.done || {};

  const runAction = async (action, overrides = {}) => {
    if (!action || action.disabled || busyAction) return;
    if (action.id === 'draft') {
      const targetTo = String(overrides.to ?? action.prefill?.to ?? '').trim();
      if (!targetTo) {
        setDraftActionRef(action);
        setDraftToVal('');
        setDraftToOpen(true);
        setErrorMsg('');
        return;
      }
    }
    setBusyAction(action.id);
    setErrorMsg('');
    try {
      const bridgePath = endpointToBridgePath(action.endpoint);
      const res = bridgePath
        ? await api(action.method || 'POST', bridgePath, overrides)
        : await bridge.callSummaryAction(cur.summaryId, action.id, overrides);

      const nextCard = res?.summary?.card
        ? res.summary.card
        : {
            ...cur,
            done: {
              ...(cur.done || {}),
              ...(res?.result ? { [action.id]: res.result } : {}),
            },
          };
      setCur(nextCard);
      onCardUpdate?.(nextCard);
      if (action.id === 'draft') {
        setDraftToOpen(false);
        setDraftToVal('');
        setDraftActionRef(null);
      }
      const resUrl = res?.result?.url || nextCard.done?.[action.id]?.url || '';
      toast(
        toastSuccessText(action.id, res?.result, Boolean(res?.alreadyDone)),
        'ok',
        resUrl ? { label: 'Abrir', onClick: () => navigateToUrl(resUrl) } : undefined,
      );
      window.dispatchEvent(new Event('acp:nav-refresh'));
    } catch (e) {
      const msg = e?.message || 'Erro ao executar ação';
      if (action.id === 'draft' && e?.status === 400) {
        setDraftActionRef(action);
        setDraftToOpen(true);
        setErrorMsg(msg);
      } else {
        setErrorMsg(msg);
        toast(msg, 'err');
      }
    } finally {
      setBusyAction('');
    }
  };

  const submitDraftTo = (e) => {
    e.preventDefault();
    const to = draftToVal.trim();
    if (!to || !draftActionRef) return;
    runAction(draftActionRef, { to });
  };

  return (
    <section className="cs-card" data-call-summary={cur.summaryId || ''} aria-label={cur.title || 'Resumo da ligação'}>
      <header className="cs-head">
        <span className="cs-ic" aria-hidden><HeaderIcon size={16} /></span>
        <div className="grow cs-title-wrap">
          <div className="cs-title-row">
            <b className="cs-title">{cur.title || 'Resumo da ligação'}</b>
            {cur.fallback && (
              <Badge kind="muted">
                <Sparkles size={11} /> Resumo básico
              </Badge>
            )}
          </div>
          {metaParts.length > 0 && (
            <div className="meta-line muted small cs-meta">
              {metaParts.map((part, i) => <span key={i}>{part}</span>)}
            </div>
          )}
        </div>
      </header>

      {keyPoints.length > 0 && (
        <div className="cs-sec">
          <div className="cs-sec-h"><ListChecks size={13} /><span>Pontos-chave</span></div>
          <ul className="cs-list">
            {keyPoints.map((pt, i) => <li key={i}>{pt}</li>)}
          </ul>
        </div>
      )}

      {decisions.length > 0 && (
        <div className="cs-sec">
          <div className="cs-sec-h"><CheckCircle2 size={13} /><span>Decisões</span></div>
          <ul className="cs-list">
            {decisions.map((dec, i) => <li key={i}>{dec}</li>)}
          </ul>
        </div>
      )}

      {nextSteps.length > 0 && (
        <div className="cs-sec">
          <div className="cs-sec-h"><ArrowRight size={13} /><span>Próximos passos</span></div>
          <ul className="cs-list cs-steps">
            {nextSteps.map((step, i) => {
              const text = typeof step === 'string' ? step : step.text;
              const owner = typeof step === 'object' ? step.owner : '';
              const due = typeof step === 'object' ? step.due : '';
              return (
                <li key={i} className="cs-step">
                  <span className="cs-step-txt">{text}</span>
                  {(owner || due) && (
                    <span className="cs-step-tags">
                      {owner && <span className="cs-tag"><UserRound size={11} />{owner}</span>}
                      {due && <span className="cs-tag"><Clock size={11} />{due}</span>}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {errorMsg && (
        <div className="cs-err small" role="alert">
          <AlertTriangle size={14} />
          <span>{errorMsg}</span>
        </div>
      )}

      {draftToOpen && (
        <form className="cs-draft-to" onSubmit={submitDraftTo}>
          <label className="small muted" htmlFor={'cs-to-' + (cur.summaryId || 'draft')}>
            Informe o destinatário ({draftActionRef?.prefill?.channel === 'email' ? 'e-mail' : 'WhatsApp'}) para criar o rascunho:
          </label>
          <div className="row wrap" style={{ gap: 6 }}>
            <input
              id={'cs-to-' + (cur.summaryId || 'draft')}
              className="grow"
              autoFocus
              required
              value={draftToVal}
              onChange={(e) => setDraftToVal(e.target.value)}
              placeholder={draftActionRef?.prefill?.channel === 'email' ? 'nome@empresa.com' : '5511999998888'}
              disabled={busyAction === 'draft'}
            />
            <Btn icon={busyAction === 'draft' ? Loader2 : Send} className="small" type="submit" disabled={!draftToVal.trim() || busyAction === 'draft'}>
              Criar rascunho
            </Btn>
            <button type="button" className="ghost small" onClick={() => { setDraftToOpen(false); setErrorMsg(''); }}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {actions.length > 0 && (
        <div className="cs-actions" role="group" aria-label="Ações do resumo">
          {actions.map((act) => {
            const done = doneMap[act.id];
            if (done) {
              return (
                <button
                  key={act.id}
                  type="button"
                  className="cs-done-chip press"
                  data-cs-done={act.id}
                  title={done.title || doneLabel(act.id, done)}
                  onClick={() => done.url && navigateToUrl(done.url)}
                >
                  <Check size={13} />
                  <span>{doneLabel(act.id, done)}</span>
                  {done.url && <ExternalLink size={11} />}
                </button>
              );
            }
            const Icon = ACTION_ICON[act.id] || CheckSquare;
            const isBusy = busyAction === act.id;
            const isDisabled = Boolean(act.disabled || busyAction);
            return (
              <div key={act.id} className="cs-act-slot">
                <button
                  type="button"
                  className="ghost small cs-act-btn press"
                  data-cs-action={act.id}
                  disabled={isDisabled}
                  title={act.disabled && act.disabledReason ? act.disabledReason : act.label}
                  onClick={() => runAction(act)}
                >
                  {isBusy ? <Loader2 size={13} className="spin-ic" /> : <Icon size={13} />}
                  <span>{act.label}</span>
                </button>
                {act.disabled && act.disabledReason && (
                  <span className="cs-disabled-reason muted">{act.disabledReason}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
