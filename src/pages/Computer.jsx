import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, Check, ChevronDown, ChevronRight, ChevronUp, ClipboardPaste, Clock, Copy, CornerDownLeft, Delete, Download, Ellipsis, ExternalLink, Eye, Globe, GraduationCap, Hand, History, Keyboard, KeyRound, Laptop, Lock, Maximize2, Minimize2, Minus, Monitor, MousePointer2, MousePointerClick, Move, PenTool, Pin, Play, Plus, Power, RefreshCw, Scan, Search, Send, ShieldCheck, SkipForward, Trash2, WifiOff, X, ZoomIn, ZoomOut } from 'lucide-react';
import { bridge } from '../api.js';
import { store, useT } from '../i18n.jsx';
import { Badge, Btn, Card, ErrorBox, Field, Modal, Sheet, useAction, useConfirm, useFmt, useLoad, useToast } from '../ui.jsx';
import { imageLink, openImage } from '../viewer.jsx';
import { ListGroup, Row, useIsMobile } from '../native.jsx';

function AnnotateModal({ currentUrl, onClose }) {
  const toast = useToast();
  const chats = useLoad(() => bridge.chats(), [], { cacheKey: '/bridge/chats' });
  const webChats = (chats.data || []).filter((c) => c.kind === 'web' && !c.archived);
  const [chatId, setChatId] = useState('');
  const [note, setNote] = useState('');
  const [rect, setRect] = useState(null);
  const [drag, setDrag] = useState(null);
  const [imgSrc] = useState(() => bridge.computerScreenshotUrl());
  const imgRef = useRef(null);
  const [busy, run] = useAction();

  useEffect(() => { if (!chatId && webChats.length) setChatId(webChats[0].id); }, [webChats, chatId]);

  const toRel = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)), y: Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)) };
  };
  const onDown = (e) => { const p = toRel(e); setDrag(p); setRect({ x: p.x, y: p.y, w: 0, h: 0 }); };
  const onMove = (e) => {
    if (!drag) return;
    const p = toRel(e);
    setRect({ x: Math.min(drag.x, p.x), y: Math.min(drag.y, p.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) });
  };
  const onUp = () => setDrag(null);

  const sendAnnotated = async (e) => {
    e.preventDefault();
    const targetId = chatId || webChats[0]?.id;
    if (!targetId) return toast('Crie uma conversa web primeiro', 'err');
    const img = imgRef.current;
    if (!img) return;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 1280;
    canvas.height = img.naturalHeight || 800;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (rect && rect.w > 0.01 && rect.h > 0.01) {
      ctx.strokeStyle = '#ff375f';
      ctx.lineWidth = Math.max(4, Math.round(canvas.width / 250));
      ctx.strokeRect(rect.x * canvas.width, rect.y * canvas.height, rect.w * canvas.width, rect.h * canvas.height);
      ctx.fillStyle = 'rgba(255,55,95,0.14)';
      ctx.fillRect(rect.x * canvas.width, rect.y * canvas.height, rect.w * canvas.width, rect.h * canvas.height);
    }
    const dataUrl = canvas.toDataURL('image/png');
    const b64 = dataUrl.split(',')[1] || '';
    const msg = `[Anotação na tela do Computador${currentUrl ? ' (' + currentUrl + ')' : ''}]\n${note.trim() || 'Veja a área destacada em vermelho nesta tela.'}`;
    const r = await run('send', () => bridge.send(targetId, msg, [{ name: 'tela-anotada.png', type: 'image/png', data: b64 }]), 'Anotação enviada ao chat');
    if (r) { onClose(); window.location.hash = '#/chat/' + targetId.slice(4); }
  };

  return (
    <Modal title="Anotar tela e enviar ao chat" onClose={onClose} wide>
      <form className="stack" onSubmit={sendAnnotated}>
        <p className="muted small" style={{ margin: 0 }}>Arraste sobre a captura para destacar a área desejada, adicione seu comentário e envie direto para o bot.</p>
        <div style={{ position: 'relative', userSelect: 'none', cursor: 'crosshair', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
          <img ref={imgRef} src={imgSrc} alt="Tela" style={{ width: '100%', display: 'block' }} crossOrigin="anonymous" />
          {rect && rect.w > 0.005 && (
            <div style={{
              position: 'absolute', left: (rect.x * 100) + '%', top: (rect.y * 100) + '%',
              width: (rect.w * 100) + '%', height: (rect.h * 100) + '%',
              border: '2px solid #ff375f', background: 'rgba(255,55,95,0.16)', pointerEvents: 'none',
            }} />
          )}
        </div>
        <div className="form-grid">
          <Field label="Enviar para conversa">
            <select value={chatId} onChange={(e) => setChatId(e.target.value)}>
              {webChats.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </Field>
          <Field label="Instrução / comentário">
            <input required value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: Clique neste botão ou corrija este valor" />
          </Field>
        </div>
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>Cancelar</button>
          <Btn icon={Send} disabled={busy === 'send' || !webChats.length}>Enviar anotação ao chat</Btn>
        </div>
      </form>
    </Modal>
  );
}

function TeachModal({ currentUrl, onClose }) {
  const t = useT();
  const toast = useToast();
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [steps, setSteps] = useState(currentUrl && currentUrl !== 'about:blank' ? `1. Abrir ${currentUrl}\n2. ` : '1. ');
  const [busy, run] = useAction();

  const save = async (e) => {
    e.preventDefault();
    const r = await run('teach', () => bridge.addSkill({
      name: name.trim(),
      description: goal.trim(),
      instructions: steps.trim(),
      source: 'taught',
    }), t('comp.taughtSaved'));
    if (r) { toast(t('comp.taughtSaved')); onClose(); }
  };

  return (
    <Modal title={t('comp.teachTitle')} onClose={onClose} wide>
      <form className="stack" onSubmit={save}>
        <p className="muted small" style={{ margin: 0 }}>{t('comp.teachIntro')}</p>
        <Field label={t('sk.name')}><input required autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t('comp.teachNamePh')} /></Field>
        <Field label={t('sk.desc')}><input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder={t('comp.teachGoalPh')} /></Field>
        <Field label={t('sk.instructions')} hint={t('comp.teachStepsHint')}>
          <textarea required rows={9} value={steps} onChange={(e) => setSteps(e.target.value)} />
        </Field>
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button disabled={busy === 'teach'}>{t('comp.teachSave')}</button>
        </div>
      </form>
    </Modal>
  );
}

function LocalBridgePanel({ embedded = false, onCount }) {
  const toast = useToast();
  const f = useFmt();
  const devs = useLoad(() => bridge.localDevices(), [], { interval: 10000 });
  const [name, setName] = useState('');
  const [paired, setPaired] = useState(null);
  const [busy, run] = useAction();

  useEffect(() => {
    if (!onCount) return;
    const list = devs.data || [];
    onCount({ total: list.length, online: list.filter((d) => d.online).length });
  }, [devs.data, onCount]);

  const pair = async (e) => {
    e.preventDefault();
    const r = await run('pair', () => bridge.localPair(name.trim() || 'Meu Computador'), 'Dispositivo pareado');
    if (r) { setPaired(r); setName(''); devs.reload(true); }
  };

  const inner = (
    <>
      <p className="muted small" style={{ marginTop: 0 }}>
        Conecte seu Mac, Linux ou Windows pessoal (estilo OpenAI Dots) para os bots acessarem arquivos locais ou abrirem sites no seu navegador pessoal. Conexão revogável a qualquer momento.
      </p>
      <form className="row wrap" onSubmit={pair} style={{ marginBottom: 10 }}>
        <input className="grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do computador (ex.: Meu MacBook Pro)" />
        <Btn icon={Plus} className="small" disabled={busy === 'pair'}>Parear novo PC/Mac</Btn>
      </form>
      {paired && (
        <div className="trigger-box stack" style={{ marginBottom: 10 }}>
          <div className="row between wrap">
            <b>Token gerado para "{paired.name}" (mostrado uma única vez)</b>
            <a className="btn small" href={bridge.localAgentUrl(paired.token)} download="local-bridge-agent.mjs">
              <Download size={14} /> Baixar local-bridge-agent.mjs
            </a>
          </div>
          <div className="row wrap">
            <code className="mono small grow ellipsis">node local-bridge-agent.mjs</code>
            <Btn icon={Copy} type="button" className="ghost small" onClick={() => { navigator.clipboard.writeText(paired.token); toast('Token copiado'); }}>Copiar token</Btn>
          </div>
          <p className="muted small" style={{ margin: 0 }}>Baixe o script acima (Node 22+, zero dependências) e rode no terminal do seu Mac/PC. O status muda para Online na hora.</p>
        </div>
      )}
      {!(devs.data || []).length && <p className="muted small">Nenhum computador local pareado ainda.</p>}
      {(devs.data || []).map((d) => (
        <div key={d.id} className="list-row wrap">
          <div className="grow">
            <div className="row wrap">
              <Laptop size={14} className="muted" />
              <b>{d.name}</b>
              <Badge kind={d.online ? 'ok' : 'muted'}>{d.online ? 'Online' : 'Offline'}</Badge>
              {d.os && <Badge kind="muted">{d.os}</Badge>}
            </div>
            <div className="muted small">{d.cwd ? d.cwd + ' · ' : ''}{d.lastSeen ? 'visto ' + f.ago(d.lastSeen) : 'nunca conectou'}</div>
          </div>
          <div className="row">
            {d.online && (
              <Btn icon={RefreshCw} className="ghost small" disabled={busy === 'ping' + d.id}
                onClick={() => run('ping' + d.id, () => bridge.localCall({ deviceId: d.id, action: 'info' })).then((r) => r && toast(`Conectado: ${r.hostname} (${r.platform})`))}>
                Testar
              </Btn>
            )}
            <Btn icon={Trash2} className="ghost danger-text small" disabled={busy === 'rev' + d.id}
              onClick={() => run('rev' + d.id, () => bridge.localRevoke(d.id), 'Acesso revogado').then(() => devs.reload(true))}>
              Revogar
            </Btn>
          </div>
        </div>
      ))}
    </>
  );

  if (embedded) return <div className="comp-disc-pad">{inner}</div>;
  return <Card title={`Meus Computadores — Local Bridge (${(devs.data || []).length})`} icon={Laptop}>{inner}</Card>;
}

function extractDomain(rawUrl) {
  if (!rawUrl) return '';
  try {
    const s = String(rawUrl).trim();
    if (!s || s === 'about:blank') return '';
    const u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    return (u.hostname || '').toLowerCase().replace(/^www\./, '');
  } catch { return ''; }
}

function secretMatchesDomain(secret, domain) {
  if (!secret || !domain) return false;
  const raw = String(secret.domain || '').trim().toLowerCase();
  if (!raw) return false;
  const sd = extractDomain(raw) || raw.replace(/^www\./, '');
  if (!sd) return false;
  return domain === sd || domain.endsWith('.' + sd) || sd.endsWith('.' + domain);
}

function formatMmSs(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function parseTs(v) {
  if (!v) return 0;
  if (typeof v === 'number' && Number.isFinite(v)) return v > 1e12 ? v : v * 1000;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : 0;
}

const DEFAULT_ZOOM = { mode: 'fit', scale: 1, fitScale: 1, min: 0.25, max: 4 };

function ZoomPointerControls({ zoom, pointerMode, human, mobile, onZoom, onPointerMode, compact = false }) {
  const isFit = zoom.mode === 'fit';
  const pct = Math.round((zoom.scale || 1) * 100);
  const canOut = !isFit && (zoom.scale || 1) > (zoom.min || 0.25) + 0.01;
  const canIn = (zoom.scale || 1) < (zoom.max || 4) - 0.01;

  return (
    <div className={'comp-zp-bar' + (compact ? ' compact' : '') + (mobile ? ' mobile' : '')} data-comp-zp="1" onPointerDown={(e) => e.stopPropagation()}>
      <div className="comp-zp-seg" role="group" aria-label="Modo de interação no canvas" data-zp-pointer-group="1">
        <button
          type="button"
          className={'comp-zp-btn' + (pointerMode === 'touch' ? ' on' : '')}
          aria-pressed={pointerMode === 'touch'}
          disabled={!human}
          onClick={() => onPointerMode('touch')}
          aria-label="Modo Toque"
          title="Toque / clique vai para a tela remota"
          data-zp-mode="touch"
        >
          <MousePointer2 size={13} />
          <span>Toque</span>
        </button>
        <button
          type="button"
          className={'comp-zp-btn' + (pointerMode === 'pan' ? ' on' : '')}
          aria-pressed={pointerMode === 'pan'}
          onClick={() => onPointerMode('pan')}
          aria-label="Modo Pan"
          title="Arrastar move a área ampliada e pinça faz zoom sem clicar no site"
          data-zp-mode="pan"
        >
          <Move size={13} />
          <span>Pan</span>
        </button>
        <button
          type="button"
          className={'comp-zp-btn' + (pointerMode === 'right' ? ' on warn' : '')}
          aria-pressed={pointerMode === 'right'}
          disabled={!human}
          onClick={() => onPointerMode(pointerMode === 'right' ? 'touch' : 'right')}
          aria-label="Clique direito"
          title="Próximo toque/clique envia clique direito"
          data-zp-mode="right"
        >
          <MousePointerClick size={13} />
          <span>{compact ? 'Dir.' : 'Clique dir.'}</span>
        </button>
      </div>

      <div className="comp-zp-seg" role="group" aria-label="Zoom do canvas" data-zp-zoom-group="1">
        <button
          type="button"
          className="comp-zp-btn icon"
          aria-label="Diminuir zoom"
          title="Diminuir zoom (-)"
          disabled={!canOut}
          onClick={() => onZoom('out')}
          data-zp-zoom="out"
        >
          <ZoomOut size={14} />
        </button>
        <button
          type="button"
          className={'comp-zp-btn' + (!isFit && Math.abs((zoom.scale || 1) - 1) < 0.04 ? ' on' : '')}
          aria-pressed={!isFit && Math.abs((zoom.scale || 1) - 1) < 0.04}
          title="Escala real 100%"
          onClick={() => onZoom('100')}
          data-zp-zoom="100"
        >
          <span>{isFit ? '100%' : `${pct}%`}</span>
        </button>
        <button
          type="button"
          className="comp-zp-btn icon"
          aria-label="Aumentar zoom"
          title="Aumentar zoom (+)"
          disabled={!canIn}
          onClick={() => onZoom('in')}
          data-zp-zoom="in"
        >
          <ZoomIn size={14} />
        </button>
        <button
          type="button"
          className={'comp-zp-btn' + (isFit ? ' on' : '')}
          aria-pressed={isFit}
          aria-label="Ajustar à tela"
          title="Ajustar à tela (0)"
          onClick={() => onZoom('fit')}
          data-zp-zoom="fit"
        >
          <Scan size={13} />
          <span>Ajustar</span>
        </button>
      </div>
    </div>
  );
}

const SPECIAL_KEYS = [
  { key: 'Escape', label: 'Esc' },
  { key: 'Tab', label: 'Tab' },
  { key: 'Enter', label: 'Enter', icon: CornerDownLeft },
  { key: 'Backspace', label: '⌫', aria: 'Backspace', icon: Delete },
  { key: 'ArrowUp', label: '↑', aria: 'Seta para cima', icon: ArrowUp },
  { key: 'ArrowDown', label: '↓', aria: 'Seta para baixo', icon: ArrowDown },
  { key: 'ArrowLeft', label: '←', aria: 'Seta para esquerda', icon: ArrowLeft },
  { key: 'ArrowRight', label: '→', aria: 'Seta para direita', icon: ArrowRight },
];

const SHORTCUT_KEYS = [
  { combo: 'ctrl+a', label: '⌘/Ctrl+A' },
  { combo: 'ctrl+c', label: '⌘/Ctrl+C' },
  { combo: 'ctrl+v', label: '⌘/Ctrl+V' },
];

function RemoteKeyboardBar({ onSendText, onSendKey, onSendCombo, onPasteClipboard, onSendClipboardText, feedback, onClose, floating = false }) {
  const [txt, setTxt] = useState('');
  const [pasteBox, setPasteBox] = useState(false);
  const [pasteTxt, setPasteTxt] = useState('');
  const pasteRef = useRef(null);

  const submitText = (e) => {
    e.preventDefault();
    if (!txt) return;
    onSendText(txt);
    setTxt('');
  };

  const handlePasteClick = async () => {
    const ok = await onPasteClipboard();
    if (!ok) {
      setPasteBox(true);
      setTimeout(() => pasteRef.current?.focus(), 20);
    }
  };

  const submitManualPaste = (e) => {
    e.preventDefault();
    if (!pasteTxt) return;
    onSendClipboardText(pasteTxt);
    setPasteTxt('');
    setPasteBox(false);
  };

  return (
    <div
      className={'comp-kbd-bar' + (floating ? ' floating' : '')}
      data-comp-kbd-bar="1"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="comp-kbd-top">
        <form className="comp-kbd-form" onSubmit={submitText}>
          <Keyboard size={15} className="muted" />
          <input
            value={txt}
            onChange={(e) => setTxt(e.target.value)}
            placeholder="Digitar no navegador remoto… (Enter envia)"
            aria-label="Digitar texto remoto"
            data-rkbd-input="1"
          />
          <button type="submit" className="comp-tbtn pri press" disabled={!txt} data-rkbd-send="1">
            <Send size={13} /><span>Enviar</span>
          </button>
        </form>
        <button
          type="button"
          className="comp-tbtn press"
          title="Colar área de transferência no navegador remoto"
          onClick={handlePasteClick}
          data-rkbd-paste="1"
        >
          <ClipboardPaste size={14} /><span>Colar</span>
        </button>
        <button type="button" className="comp-tbtn icon press" aria-label="Fechar teclado remoto" onClick={onClose} data-rkbd-close="1">
          <X size={15} />
        </button>
      </div>

      {pasteBox && (
        <form className="comp-kbd-paste-box" onSubmit={submitManualPaste} data-rkbd-paste-box="1">
          <input
            ref={pasteRef}
            value={pasteTxt}
            onChange={(e) => setPasteTxt(e.target.value)}
            placeholder="Cole o texto aqui e pressione Enter para colar na tela remota…"
            aria-label="Texto para colar na área de transferência remota"
          />
          <button type="submit" className="comp-tbtn pri press" disabled={!pasteTxt}>Colar na tela</button>
          <button type="button" className="comp-tbtn icon press" aria-label="Cancelar colagem" onClick={() => setPasteBox(false)}>
            <X size={14} />
          </button>
        </form>
      )}

      <div className="comp-kbd-keys" role="toolbar" aria-label="Teclas especiais e atalhos">
        {SPECIAL_KEYS.map(({ key, label, aria, icon: Icon }) => (
          <button
            key={key}
            type="button"
            className="comp-key-btn press"
            aria-label={aria || label}
            title={aria || label}
            data-rkey={key}
            onClick={() => onSendKey(key)}
          >
            {Icon ? <Icon size={13} /> : null}
            {(!Icon || key === 'Enter') && <span>{label}</span>}
          </button>
        ))}
        <span className="comp-key-sep" aria-hidden="true" />
        {SHORTCUT_KEYS.map(({ combo, label }) => (
          <button
            key={combo}
            type="button"
            className="comp-key-btn combo press"
            data-rcombo={combo}
            onClick={() => onSendCombo(combo)}
          >
            {label}
          </button>
        ))}
        {feedback && <span className="comp-kbd-fb" role="status" data-rkbd-fb="1">{feedback}</span>}
      </div>
    </div>
  );
}

function VaultListContent({ secrets, currentDomain, busy, onFill, autoFocus = true }) {
  const [q, setQ] = useState('');
  const inpRef = useRef(null);
  useEffect(() => {
    if (!autoFocus) return undefined;
    const tm = setTimeout(() => inpRef.current?.focus(), 20);
    return () => clearTimeout(tm);
  }, [autoFocus]);

  const norm = q.trim().toLowerCase();
  const filtered = secrets.filter((s) => !norm || [s.label, s.name, s.domain, s.username].filter(Boolean).join(' ').toLowerCase().includes(norm));
  const suggested = currentDomain ? filtered.filter((s) => secretMatchesDomain(s, currentDomain)) : [];
  const rest = filtered.filter((s) => !suggested.includes(s));

  const renderItem = (s, isSug) => (
    <button
      key={s.name}
      type="button"
      className={'comp-pi' + (isSug ? ' sugg' : '')}
      disabled={busy === 'fill'}
      data-vault-fill={s.name}
      onClick={() => onFill(s, isSug)}
    >
      <KeyRound size={15} />
      <span className="grow">
        <span className="comp-pi-title">
          {s.label || s.name}
          {s.hasTotp && <span className="comp-mini-pill">+2FA</span>}
        </span>
        {(s.domain || s.username) && <small className="comp-pi-sub">{s.domain || s.username}</small>}
      </span>
      {isSug ? <span className="comp-fill-tag">Preencher</span> : <ChevronRight size={15} className="muted" />}
    </button>
  );

  return (
    <>
      <label className="comp-pop-filter">
        <Search size={14} />
        <input ref={inpRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar no Cofre…" aria-label="Buscar no Cofre" />
      </label>
      <div className="comp-pop-scroll">
        {suggested.length > 0 && (
          <div className="comp-pop-group">
            <div className="comp-pop-lbl">Sugerido para {currentDomain}</div>
            {suggested.map((s) => renderItem(s, true))}
          </div>
        )}
        {rest.length > 0 && (
          <div className="comp-pop-group">
            <div className="comp-pop-lbl">{suggested.length ? 'Outras credenciais' : 'Credenciais de login'}</div>
            {rest.map((s) => renderItem(s, false))}
          </div>
        )}
        {!filtered.length && (
          <p className="muted small" style={{ padding: '10px 12px', margin: 0 }}>
            {secrets.length ? 'Nenhuma credencial encontrada.' : 'Nenhuma credencial de login cadastrada no Cofre.'}
          </p>
        )}
      </div>
      <div className="comp-pop-foot">
        <ShieldCheck size={14} />
        <span>Preenchimento cego: a senha vai direto para o navegador, sem passar pelo bot nem aparecer na tela.</span>
      </div>
    </>
  );
}

function ComputerMoreContent({ running, cursorEnabled, onToggleCursor, onAnnotate, onTeach, onScreenshot, onReconnect, onStop, onStart, busy }) {
  const t = useT();
  return (
    <>
      <div className="comp-pop-group">
        <button type="button" className="comp-pi" onClick={onToggleCursor} data-comp-act="cursor">
          <MousePointer2 size={16} />
          <span className="grow">
            <span className="comp-pi-title">{t('comp.cursor')}</span>
            <small className="comp-pi-sub">Mostra onde o bot está clicando</small>
          </span>
          <span className={'chat-sw' + (cursorEnabled ? ' on' : '')} aria-hidden="true" />
        </button>
        {running && (
          <>
            <button type="button" className="comp-pi" onClick={onAnnotate} data-comp-act="annotate">
              <PenTool size={16} />
              <span className="grow"><span className="comp-pi-title">Anotar tela e enviar ao chat</span></span>
            </button>
            <button type="button" className="comp-pi" onClick={onTeach} data-comp-act="teach">
              <GraduationCap size={16} />
              <span className="grow"><span className="comp-pi-title">{t('comp.teach')}</span></span>
            </button>
            <button type="button" className="comp-pi" onClick={onScreenshot} data-comp-act="screenshot">
              <Camera size={16} />
              <span className="grow"><span className="comp-pi-title">{t('comp.screenshot')}</span></span>
            </button>
            <button type="button" className="comp-pi" onClick={onReconnect} data-comp-act="reconnect">
              <RefreshCw size={16} />
              <span className="grow"><span className="comp-pi-title">{t('comp.reconnect')}</span></span>
            </button>
          </>
        )}
      </div>
      <div className="comp-pop-group">
        {running ? (
          <button type="button" className="comp-pi danger" disabled={busy === 'stop'} onClick={onStop} data-comp-act="stop">
            <Power size={16} />
            <span className="grow"><span className="comp-pi-title">{t('comp.stop')}</span></span>
          </button>
        ) : (
          <button type="button" className="comp-pi" disabled={busy === 'start'} onClick={onStart} data-comp-act="start">
            <Play size={16} />
            <span className="grow"><span className="comp-pi-title">{t('comp.start')}</span></span>
          </button>
        )}
      </div>
    </>
  );
}

const CURSOR_PREF_KEY = 'acp_computer_cursor';
const CURSOR_HIDE_MS = 6000;
const BADGE_HIDE_MS = 1800;

function clipText(val, max = 28) {
  const s = String(val ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function formatCursorBadge(ev, fillingLoginLabel) {
  const kind = ev?.kind;
  if (kind === 'type') {
    if (ev.sensitive === true) return { text: '🔒 ••••••', sensitive: true };
    const txt = clipText(ev.text, 28);
    return { text: txt ? `⌨ ${txt}` : '⌨ …', sensitive: false };
  }
  if (kind === 'key') {
    const k = clipText(ev.text || ev.label, 24);
    return k ? { text: `⌘ ${k}`, sensitive: false } : null;
  }
  if (kind === 'scroll') {
    const arrow = (Number(ev.deltaY) || 0) >= 0 ? '↓' : '↑';
    const lbl = clipText(ev.label, 20);
    return { text: lbl ? `${arrow} ${lbl}` : arrow, sensitive: false };
  }
  if (kind === 'navigate') {
    const lbl = clipText(ev.label || ev.text, 32);
    return lbl ? { text: `🌐 ${lbl}`, sensitive: false } : null;
  }
  if (kind === 'fill_login') {
    const lbl = clipText(ev.label, 28) || fillingLoginLabel;
    return { text: `🔐 ${lbl}`, sensitive: true };
  }
  if (kind === 'click' || kind === 'dblclick') {
    const lbl = clipText(ev.label, 28);
    return lbl ? { text: lbl, sensitive: false } : null;
  }
  return null;
}

function BotCursorOverlay({ visible, rect, fb, viewport, cursor, badge, ripples }) {
  if (!visible || !rect || rect.width <= 0 || rect.height <= 0) return null;
  if (!cursor && !ripples.length) return null;

  const refW = cursor?.w || fb?.w || 1280;
  const refH = cursor?.h || fb?.h || 800;
  const vpX = viewport && Number(viewport.w) > 0 ? Number(viewport.x) || 0 : 0;
  const vpY = viewport && Number(viewport.h) > 0 ? Number(viewport.y) || 0 : 0;
  const vpW = viewport && Number(viewport.w) > 0 ? Number(viewport.w) : refW;
  const vpH = viewport && Number(viewport.h) > 0 ? Number(viewport.h) : refH;
  const mapX = (fbX) => Math.max(0, Math.min(rect.width, ((fbX - vpX) / vpW) * rect.width));
  const mapY = (fbY) => Math.max(0, Math.min(rect.height, ((fbY - vpY) / vpH) * rect.height));
  const tx = cursor ? mapX(cursor.x) : 0;
  const ty = cursor ? mapY(cursor.y) : 0;
  const flipX = tx > rect.width - 190;
  const flipY = ty > rect.height - 76;

  return (
    <div
      className="bot-cursor-layer"
      aria-hidden="true"
      style={{
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      }}
    >
      {ripples.map((r) => {
        const rx = mapX(r.xNorm * refW);
        const ry = mapY(r.yNorm * refH);
        return (
          <div
            key={r.id}
            className={'bot-cursor-ripple' + (r.dbl ? ' dbl' : '') + (r.right ? ' right' : '')}
            style={{ transform: `translate3d(${rx}px, ${ry}px, 0)` }}
          >
            <span className="bot-cursor-ring ring-1" />
            {r.dbl && <span className="bot-cursor-ring ring-2" />}
          </div>
        );
      })}
      {cursor && (
        <div
          className="bot-cursor-node"
          style={{ transform: `translate3d(${tx}px, ${ty}px, 0)` }}
        >
          <svg
            className="bot-cursor-arrow"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M2.2 1.8L20.4 10.2C21.2 10.6 21.1 11.7 20.2 11.9L12.7 13.7L9.3 20.8C8.9 21.6 7.7 21.4 7.5 20.5L2.2 1.8Z"
              fill="#0a84ff"
              stroke="#ffffff"
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
          </svg>
          {(cursor.botName || badge?.text) && (
            <div className={'bot-cursor-tags' + (flipX ? ' flip-x' : '') + (flipY ? ' flip-y' : '')}>
              {cursor.botName && <span className="bot-cursor-pill">{clipText(cursor.botName, 20)}</span>}
              {badge?.text && (
                <span className={'bot-cursor-badge' + (badge.sensitive ? ' sensitive' : '')}>
                  {badge.text}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Computer() {
  const t = useT();
  const f = useFmt();
  const toast = useToast();
  const confirm = useConfirm();
  const st = useLoad(() => bridge.computerStatus(), [], { interval: 5000, cacheKey: '/bridge/computer/status' });
  const tl = useLoad(() => bridge.computerTimeline(), [], { interval: 15000 });
  const secs = useLoad(() => bridge.secrets(), [], { cacheKey: '/bridge/secrets' });
  const loginSecrets = useMemo(() => (secs.data || []).filter((s) => s.kind === 'login' || s.username || s.domain), [secs.data]);
  const [liveState, setLiveState] = useState(null);
  const [url, setUrl] = useState('');
  const [viewerKey, setViewerKey] = useState(0);
  const [teaching, setTeaching] = useState(false);
  const [annotating, setAnnotating] = useState(false);
  const [deskPop, setDeskPop] = useState(null); // null | 'vault' | 'more'
  const [mobileSheet, setMobileSheet] = useState(null); // null | 'vault' | 'more' | 'timeline' | 'bridge'
  const [discOpen, setDiscOpen] = useState(false);
  const [discTab, setDiscTab] = useState('tl'); // 'tl' | 'lb' | 'dt'
  const [lbStats, setLbStats] = useState({ total: 0, online: 0 });
  const [isNativeFs, setIsNativeFs] = useState(false);
  const [cssFs, setCssFs] = useState(false);
  const [hudOpen, setHudOpen] = useState(true);
  const [hudPinned, setHudPinned] = useState(false);
  const [hudPop, setHudPop] = useState(null); // null | 'vault'
  const [kbdOpen, setKbdOpen] = useState(false);
  const [kbdFeedback, setKbdFeedback] = useState('');
  const [needFilled, setNeedFilled] = useState(false);
  const [needTick, setNeedTick] = useState(() => Date.now());
  const needLocalStartRef = useRef(0);
  const popWrapRef = useRef(null);
  const kbdFbTimerRef = useRef(null);
  const msgSeqRef = useRef(0);
  const pendingClipRef = useRef(new Map());
  const hudTimerRef = useRef(null);
  const hudWrapRef = useRef(null);
  const isFullscreen = isNativeFs || cssFs;
  const [cursorEnabled, setCursorEnabled] = useState(() => store.get(CURSOR_PREF_KEY) !== '0');
  const [canvasRect, setCanvasRect] = useState(null);
  const [fbSize, setFbSize] = useState({ w: 1280, h: 800 });
  const [viewportRect, setViewportRect] = useState(null);
  const [vncState, setVncState] = useState('connecting'); // 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'legacy'
  const [vncAttempt, setVncAttempt] = useState(1);
  const [zoomState, setZoomState] = useState(DEFAULT_ZOOM);
  const [pointerMode, setPointerMode] = useState('touch'); // 'touch' | 'pan' | 'right'
  const [zoomSupported, setZoomSupported] = useState(false); // só quando o viewer novo (onda2) anuncia zoom
  const [sseState, setSseState] = useState('connecting'); // 'connecting' | 'ok' | 'error'
  const [cursor, setCursor] = useState(null);
  const [cursorBadge, setCursorBadge] = useState(null);
  const [ripples, setRipples] = useState([]);
  const [busy, run] = useAction();
  const frameRef = useRef(null);
  const wrapRef = useRef(null);
  const vncDiscTimerRef = useRef(null);
  const vncLegacyTimerRef = useRef(null);
  const vncReconnectFallbackRef = useRef(null);
  const vncProtocolSeenRef = useRef(false);
  const fbSizeRef = useRef(fbSize);
  fbSizeRef.current = fbSize;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const hideTimerRef = useRef(null);
  const badgeTimerRef = useRef(null);
  const rippleTimersRef = useRef(new Set());
  const rippleSeqRef = useRef(0);
  const mobile = useIsMobile();

  useEffect(() => { setLiveState(null); }, [st.data]);

  const d = st.data || liveState ? { ...(st.data || {}), ...(liveState || {}) } : null;
  const running = d?.status === 'running';
  const human = d?.control === 'human';
  const needs = d?.needsHuman?.active;

  const clearCursorVisuals = useCallback(() => {
    if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null; }
    if (badgeTimerRef.current) { clearTimeout(badgeTimerRef.current); badgeTimerRef.current = null; }
    for (const tm of rippleTimersRef.current) clearTimeout(tm);
    rippleTimersRef.current.clear();
    setCursor(null);
    setCursorBadge(null);
    setRipples([]);
  }, []);

  const toggleCursor = useCallback(() => {
    setCursorEnabled((prev) => {
      const next = !prev;
      store.set(CURSOR_PREF_KEY, next ? '1' : '0');
      return next;
    });
  }, []);

  const postViewer = useCallback((msg) => {
    const viewer = frameRef.current?.contentWindow;
    if (!viewer) return false;
    try {
      viewer.postMessage(msg, window.location.origin);
      return true;
    } catch { return false; }
  }, []);

  const clearVncTimers = useCallback(() => {
    if (vncDiscTimerRef.current) { clearTimeout(vncDiscTimerRef.current); vncDiscTimerRef.current = null; }
    if (vncLegacyTimerRef.current) { clearTimeout(vncLegacyTimerRef.current); vncLegacyTimerRef.current = null; }
    if (vncReconnectFallbackRef.current) { clearTimeout(vncReconnectFallbackRef.current); vncReconnectFallbackRef.current = null; }
  }, []);

  const requestCanvasRect = useCallback(() => {
    postViewer({ type: 'computer-rect-request' });
  }, [postViewer]);

  const requestViewState = useCallback(() => {
    postViewer({ type: 'computer-state-request' });
  }, [postViewer]);

  const zoomViewer = useCallback((action) => {
    if (!['fit', '100', 'in', 'out'].includes(action)) return;
    // O estado definitivo chega em computer-view-state; o otimista só evita o "atraso" visual do botão.
    if (action === 'fit') setZoomState((z) => ({ ...z, mode: 'fit' }));
    if (action === '100') setZoomState((z) => ({ ...z, mode: 'scale', scale: 1 }));
    postViewer({ type: 'computer-zoom', action });
  }, [postViewer]);

  const setViewerPointerMode = useCallback((mode) => {
    if (!['touch', 'pan', 'right'].includes(mode)) return;
    setPointerMode(mode);
    postViewer({ type: 'computer-pointer-mode', mode });
  }, [postViewer]);

  const syncViewerControl = useCallback(() => {
    postViewer({ type: 'viewOnly', value: !human });
    if (human) postViewer({ type: 'computer-focus' });
    postViewer({ type: 'computer-rect-request' });
    postViewer({ type: 'computer-state-request' });
  }, [human, postViewer]);

  const onViewerLoad = useCallback(() => {
    syncViewerControl();
    if (vncLegacyTimerRef.current) clearTimeout(vncLegacyTimerRef.current);
    // Degradação graciosa: se o viewer antigo em produção não emitir eventos novos de status em 2,2s,
    // esconde o skeleton para não bloquear o canvas.
    vncLegacyTimerRef.current = setTimeout(() => {
      vncLegacyTimerRef.current = null;
      if (!vncProtocolSeenRef.current) {
        setVncState((cur) => (cur === 'connecting' ? 'legacy' : cur));
      }
    }, 2200);
  }, [syncViewerControl]);

  const reconnectViewer = useCallback(() => {
    clearVncTimers();
    setVncState('reconnecting');
    const sent = postViewer({ type: 'computer-reconnect' });
    if (!sent || !vncProtocolSeenRef.current) {
      setViewerKey((k) => k + 1);
      return;
    }
    // Se o viewer não responder em 1,8s, recarrega o iframe como fallback seguro.
    vncReconnectFallbackRef.current = setTimeout(() => {
      vncReconnectFallbackRef.current = null;
      setViewerKey((k) => k + 1);
    }, 1800);
  }, [clearVncTimers, postViewer]);

  useEffect(() => { syncViewerControl(); }, [syncViewerControl]);

  useEffect(() => {
    if (!running) {
      clearVncTimers();
      setCanvasRect(null);
      setViewportRect(null);
      setVncState('connecting');
      setVncAttempt(1);
      setZoomState(DEFAULT_ZOOM);
      setPointerMode('touch');
      setZoomSupported(false);
      vncProtocolSeenRef.current = false;
    } else {
      setVncState('connecting');
      setVncAttempt(1);
      setZoomState(DEFAULT_ZOOM);
      setPointerMode('touch');
      setZoomSupported(false);
      vncProtocolSeenRef.current = false;
    }
  }, [running, viewerKey, clearVncTimers]);

  useEffect(() => () => clearVncTimers(), [clearVncTimers]);

  useEffect(() => {
    if (human || !running || !cursorEnabled) clearCursorVisuals();
    if (!human || !running) setKbdOpen(false);
  }, [human, running, cursorEnabled, clearCursorVisuals]);

  useEffect(() => () => {
    clearCursorVisuals();
    if (kbdFbTimerRef.current) clearTimeout(kbdFbTimerRef.current);
    for (const tm of pendingClipRef.current.values()) clearTimeout(tm);
    pendingClipRef.current.clear();
  }, [clearCursorVisuals]);

  const flashKbdFeedback = useCallback((msg) => {
    setKbdFeedback(msg);
    if (kbdFbTimerRef.current) clearTimeout(kbdFbTimerRef.current);
    kbdFbTimerRef.current = setTimeout(() => {
      kbdFbTimerRef.current = null;
      setKbdFeedback('');
    }, 2400);
  }, []);

  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin) return;
      const viewer = frameRef.current?.contentWindow;
      if (!viewer || e.source !== viewer) return;
      const msg = e.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'computer-connecting') {
        vncProtocolSeenRef.current = true;
        if (vncDiscTimerRef.current) { clearTimeout(vncDiscTimerRef.current); vncDiscTimerRef.current = null; }
        if (vncLegacyTimerRef.current) { clearTimeout(vncLegacyTimerRef.current); vncLegacyTimerRef.current = null; }
        if (vncReconnectFallbackRef.current) { clearTimeout(vncReconnectFallbackRef.current); vncReconnectFallbackRef.current = null; }
        const att = Number(msg.attempt) || 1;
        setVncAttempt(att);
        setVncState(msg.reconnect || att > 1 ? 'reconnecting' : 'connecting');
        return;
      }

      if (msg.type === 'computer-connected') {
        vncProtocolSeenRef.current = true;
        clearVncTimers();
        if (msg.fb && Number(msg.fb.w) > 0 && Number(msg.fb.h) > 0) {
          setFbSize({ w: Number(msg.fb.w), h: Number(msg.fb.h) });
        }
        setVncState('connected');
        requestCanvasRect();
        requestViewState();
        return;
      }

      if (msg.type === 'computer-disconnected') {
        vncProtocolSeenRef.current = true;
        if (vncLegacyTimerRef.current) { clearTimeout(vncLegacyTimerRef.current); vncLegacyTimerRef.current = null; }
        if (vncReconnectFallbackRef.current) { clearTimeout(vncReconnectFallbackRef.current); vncReconnectFallbackRef.current = null; }
        if (vncDiscTimerRef.current) clearTimeout(vncDiscTimerRef.current);
        const att = Number(msg.attempt) || 1;
        setVncAttempt(att);
        // Contrato: se não vier computer-connecting em ~2,5s após disconnected, mostra Desconectado.
        const waitMs = Math.max(1200, Math.min(2600, Number(msg.reconnectInMs) ? Number(msg.reconnectInMs) + 400 : 2500));
        setVncState('reconnecting');
        vncDiscTimerRef.current = setTimeout(() => {
          vncDiscTimerRef.current = null;
          setVncState('disconnected');
        }, waitMs);
        return;
      }

      if (msg.type === 'computer-view-state') {
        vncProtocolSeenRef.current = true;
        if (vncLegacyTimerRef.current) { clearTimeout(vncLegacyTimerRef.current); vncLegacyTimerRef.current = null; }
        if (msg.fb && Number(msg.fb.w) > 0 && Number(msg.fb.h) > 0) {
          setFbSize({ w: Number(msg.fb.w), h: Number(msg.fb.h) });
        }
        if (msg.viewport && Number(msg.viewport.w) > 0 && Number(msg.viewport.h) > 0) {
          setViewportRect({ x: Number(msg.viewport.x) || 0, y: Number(msg.viewport.y) || 0, w: Number(msg.viewport.w), h: Number(msg.viewport.h) });
        }
        if (msg.zoom && typeof msg.zoom === 'object') {
          setZoomSupported(true);
          setZoomState((prev) => ({
            mode: msg.zoom.mode === 'scale' ? 'scale' : 'fit',
            scale: Number(msg.zoom.scale) > 0 ? Number(msg.zoom.scale) : prev.scale,
            fitScale: Number(msg.zoom.fitScale) > 0 ? Number(msg.zoom.fitScale) : prev.fitScale,
            min: Number(msg.zoom.min) > 0 ? Number(msg.zoom.min) : prev.min,
            max: Number(msg.zoom.max) > 0 ? Number(msg.zoom.max) : prev.max,
          }));
        }
        if (msg.pointerMode === 'touch' || msg.pointerMode === 'pan' || msg.pointerMode === 'right') {
          setPointerMode(msg.pointerMode);
        }
        const att = Number(msg.attempt) || 1;
        setVncAttempt(att);
        if (msg.connected) {
          clearVncTimers();
          setVncState('connected');
        } else if (msg.connecting) {
          setVncState(att > 1 ? 'reconnecting' : 'connecting');
        } else {
          setVncState('disconnected');
        }
        return;
      }

        if (msg.type === 'computer-key-ack') {
          if (msg.ok === false) {
            const errMsg = msg.error === 'readonly' ? 'Assuma o controle para enviar teclas' : `Tecla não aceita (${msg.error || 'erro'})`;
            flashKbdFeedback(errMsg);
            toast(errMsg, 'err');
          } else {
            flashKbdFeedback(`Enviado: ${msg.combo || msg.key || 'tecla'}`);
          }
          return;
        }

        if (msg.type === 'computer-clipboard-ack') {
          if (msg.id && pendingClipRef.current.has(msg.id)) {
            clearTimeout(pendingClipRef.current.get(msg.id));
            pendingClipRef.current.delete(msg.id);
          }
          if (msg.ok) {
            const label = msg.pasted ? `Colado (${msg.chars || 0} car.)` : `Enviado (${msg.chars || 0} car.)`;
            flashKbdFeedback(label);
            toast(msg.pasted ? 'Texto colado no navegador remoto' : 'Texto enviado ao navegador remoto');
          } else {
            const errMap = {
              too_long: `Texto muito grande (máx. ${msg.max || 20000} caracteres)`,
              empty: 'Área de transferência vazia',
              readonly: 'Assuma o controle para colar',
              disconnected: 'Viewer VNC desconectado',
            };
            const errMsg = errMap[msg.error] || 'Não foi possível colar no navegador remoto';
            flashKbdFeedback(errMsg);
            toast(errMsg, 'err');
          }
          return;
        }

        if (msg.type === 'computer-pointer-ack') {
          if (msg.ok && msg.action === 'right-click') {
            toast('Clique direito enviado');
            setPointerMode((cur) => (cur === 'right' ? 'touch' : cur));
          }
          return;
        }

        if (msg.type === 'computer-canvas-rect') {
        if (msg.fb && Number(msg.fb.w) > 0 && Number(msg.fb.h) > 0) {
          setFbSize({ w: Number(msg.fb.w), h: Number(msg.fb.h) });
        }
        if (msg.viewport && Number(msg.viewport.w) > 0 && Number(msg.viewport.h) > 0) {
          setViewportRect({ x: Number(msg.viewport.x) || 0, y: Number(msg.viewport.y) || 0, w: Number(msg.viewport.w), h: Number(msg.viewport.h) });
        } else {
          setViewportRect(null);
        }
        if (msg.connected === true) {
          vncProtocolSeenRef.current = true;
          clearVncTimers();
          setVncState('connected');
        } else if (msg.connected === false) {
          vncProtocolSeenRef.current = true;
          if (!vncDiscTimerRef.current) setVncState('disconnected');
        }
        const r = msg.rect;
        if (r && Number(r.width) > 0 && Number(r.height) > 0) {
          setCanvasRect({
            left: Number(r.left) || 0,
            top: Number(r.top) || 0,
            width: Number(r.width),
            height: Number(r.height),
          });
        } else {
          setCanvasRect(null);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [requestCanvasRect, requestViewState, clearVncTimers, flashKbdFeedback, toast]);

  const clearHudTimer = useCallback(() => {
    if (hudTimerRef.current) { clearTimeout(hudTimerRef.current); hudTimerRef.current = null; }
  }, []);

  const bumpHud = useCallback((ms = 3200) => {
    setHudOpen(true);
    clearHudTimer();
    hudTimerRef.current = setTimeout(() => {
      hudTimerRef.current = null;
      setHudOpen(false);
    }, ms);
  }, [clearHudTimer]);

  useEffect(() => () => clearHudTimer(), [clearHudTimer]);

  useEffect(() => {
    let settleTimer = null;
    const onFsChange = () => {
      const active = document.fullscreenElement === wrapRef.current;
      setIsNativeFs(active);
      if (active) {
        setCssFs(false);
        setHudPop(null);
        bumpHud();
      } else {
        setHudPop(null);
        clearHudTimer();
      }
      requestCanvasRect();
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(requestCanvasRect, 140);
    };
    const onResize = () => {
      requestCanvasRect();
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(requestCanvasRect, 140);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('resize', onResize);
      if (settleTimer) clearTimeout(settleTimer);
    };
  }, [requestCanvasRect, bumpHud, clearHudTimer]);

  useEffect(() => {
    if (!isFullscreen) return undefined;
    document.documentElement.classList.add('comp-in-fs');
    return () => document.documentElement.classList.remove('comp-in-fs');
  }, [isFullscreen]);

  useEffect(() => {
    if (!isFullscreen) return;
    if (hudPinned || hudPop || needs) {
      clearHudTimer();
      setHudOpen(true);
    } else if (hudOpen) {
      bumpHud();
    }
  }, [isFullscreen, hudPinned, hudPop, needs, hudOpen, bumpHud, clearHudTimer]);

  useEffect(() => {
    if (!hudPop) return undefined;
    const onDown = (e) => { if (hudWrapRef.current && !hudWrapRef.current.contains(e.target)) setHudPop(null); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [hudPop]);

  const applyCursorEvent = useCallback((ev, { skipRipple = false } = {}) => {
    if (!ev || typeof ev !== 'object') return;
    if (ev.kind === 'hide') {
      clearCursorVisuals();
      return;
    }
    const refW = Number(ev.w) > 0 ? Number(ev.w) : (fbSizeRef.current.w || 1280);
    const refH = Number(ev.h) > 0 ? Number(ev.h) : (fbSizeRef.current.h || 800);
    const hasCoords = typeof ev.x === 'number' && Number.isFinite(ev.x) && typeof ev.y === 'number' && Number.isFinite(ev.y);
    const prev = cursorRef.current;
    const x = hasCoords ? ev.x : (prev ? prev.x : refW / 2);
    const y = hasCoords ? ev.y : (prev ? prev.y : refH / 2);

    setCursor({
      x,
      y,
      w: refW,
      h: refH,
      kind: ev.kind || 'move',
      button: ev.button || 'left',
      botId: ev.botId || prev?.botId || '',
      botName: ev.botName || prev?.botName || '',
      source: ev.source || '',
      ts: ev.ts || Date.now(),
    });

    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null;
      setCursor(null);
      setCursorBadge(null);
    }, CURSOR_HIDE_MS);

    if (!skipRipple && (ev.kind === 'click' || ev.kind === 'dblclick')) {
      const id = ++rippleSeqRef.current;
      const dbl = ev.kind === 'dblclick';
      const right = ev.button === 'right' || ev.button === 2;
      const xNorm = Math.max(0, Math.min(1, x / refW));
      const yNorm = Math.max(0, Math.min(1, y / refH));
      setRipples((list) => [...list.slice(-7), { id, xNorm, yNorm, dbl, right }]);
      const tm = setTimeout(() => {
        rippleTimersRef.current.delete(tm);
        setRipples((list) => list.filter((r) => r.id !== id));
      }, dbl ? 680 : 480);
      rippleTimersRef.current.add(tm);
    }

    const nextBadge = formatCursorBadge(ev, t('comp.fillingLogin'));
    if (nextBadge) {
      setCursorBadge({ id: Date.now() + Math.random(), ...nextBadge });
      if (badgeTimerRef.current) clearTimeout(badgeTimerRef.current);
      badgeTimerRef.current = setTimeout(() => {
        badgeTimerRef.current = null;
        setCursorBadge(null);
      }, BADGE_HIDE_MS);
    }
  }, [clearCursorVisuals, t]);

  const applyCursorRef = useRef(applyCursorEvent);
  applyCursorRef.current = applyCursorEvent;

  useEffect(() => {
    if (typeof EventSource === 'undefined') return undefined;
    setSseState('connecting');
    const es = new EventSource(bridge.computerEventsUrl());
    es.onopen = () => { setSseState('ok'); };
    es.onmessage = (m) => {
      setSseState('ok');
      if (!m.data) return;
      let ev;
      try { ev = JSON.parse(m.data); } catch { return; }
      if (!ev || typeof ev !== 'object') return;
      if (ev.type === 'hello') {
        if (ev.screen && Number(ev.screen.w) > 0 && Number(ev.screen.h) > 0) {
          setFbSize({ w: Number(ev.screen.w), h: Number(ev.screen.h) });
        }
        setLiveState((prev) => {
          const next = { ...(prev || {}) };
          if (ev.status !== undefined) next.status = ev.status;
          if (ev.control !== undefined) next.control = ev.control;
          return Object.keys(next).length ? next : prev;
        });
        if (ev.lastCursor && ev.lastCursor.kind !== 'hide') {
          const fresh = typeof ev.lastCursor.ts !== 'number' || (Date.now() - ev.lastCursor.ts) < CURSOR_HIDE_MS;
          if (fresh && ev.control !== 'human' && ev.status === 'running') {
            applyCursorRef.current(ev.lastCursor, { skipRipple: true });
          }
        }
      } else if (ev.type === 'computer_state') {
        setLiveState((prev) => {
          const next = { ...(prev || {}) };
          if (ev.status !== undefined) next.status = ev.status;
          if (ev.control !== undefined) next.control = ev.control;
          if (ev.currentUrl !== undefined) next.currentUrl = ev.currentUrl;
          if (ev.needsHuman !== undefined) {
            next.needsHuman = typeof ev.needsHuman === 'boolean'
              ? { ...(prev?.needsHuman || {}), active: ev.needsHuman }
              : ev.needsHuman;
          }
          return next;
        });
        if (ev.control === 'human' || (ev.status !== undefined && ev.status !== 'running')) {
          clearCursorVisuals();
        }
      } else if (ev.type === 'computer_cursor') {
        applyCursorRef.current(ev);
      }
    };
    es.onerror = () => {
      setSseState('error');
    };
    return () => { try { es.close(); } catch {} };
  }, [clearCursorVisuals]);

  const toggleRemoteKeyboard = useCallback(() => {
    if (!human || !running) return;
    setKbdOpen((v) => !v);
  }, [human, running]);

  const sendRemoteText = useCallback((text) => {
    const val = String(text || '');
    if (!val) return;
    postViewer({ type: 'computer-type', text: val });
    postViewer({ type: 'computer-focus' });
    flashKbdFeedback(`Digitado (${val.length} car.)`);
  }, [postViewer, flashKbdFeedback]);

  const sendRemoteKey = useCallback((key, modifiers) => {
    const id = 'k' + (++msgSeqRef.current);
    postViewer({ type: 'computer-key', key, ...(modifiers?.length ? { modifiers } : {}), id });
    postViewer({ type: 'computer-focus' });
    flashKbdFeedback(`Tecla ${key}`);
  }, [postViewer, flashKbdFeedback]);

  const sendRemoteCombo = useCallback((combo) => {
    const id = 'c' + (++msgSeqRef.current);
    postViewer({ type: 'computer-shortcut', combo, id });
    postViewer({ type: 'computer-focus' });
    flashKbdFeedback(`Atalho ${combo.toUpperCase()}`);
  }, [postViewer, flashKbdFeedback]);

  const sendRemoteClipboardText = useCallback((text) => {
    const val = String(text || '');
    if (!val) { toast('Nada para colar', 'err'); return false; }
    if (val.length > 20000) { toast('Texto excede o limite de 20.000 caracteres', 'err'); return false; }
    const id = 'cb' + (++msgSeqRef.current);
    const hasNonLatin1 = /[^\u0000-\u00FF]/.test(val);
    const payload = hasNonLatin1
      ? { type: 'clipboard', text: val, mode: 'type', id }
      : { type: 'clipboard', text: val, paste: true, id };
    postViewer(payload);
    postViewer({ type: 'computer-focus' });
    // Degradação graciosa: se viewer antigo não enviar computer-clipboard-ack em 450ms, dá feedback local.
    const tm = setTimeout(() => {
      pendingClipRef.current.delete(id);
      flashKbdFeedback(`Colado (${val.length} car.)`);
      toast('Texto colado no navegador remoto');
    }, 450);
    pendingClipRef.current.set(id, tm);
    return true;
  }, [postViewer, flashKbdFeedback, toast]);

  const pasteFromClipboard = useCallback(async () => {
    try {
      if (!navigator.clipboard?.readText) return false;
      const text = await navigator.clipboard.readText();
      if (!text) {
        toast('Área de transferência vazia', 'err');
        return true;
      }
      sendRemoteClipboardText(text);
      return true;
    } catch {
      return false;
    }
  }, [sendRemoteClipboardText, toast]);

  const start = async () => {
    const r = await run('start', () => bridge.computerStart(url.trim()), t('comp.started'));
    if (r) { st.reload(true); setViewerKey((k) => k + 1); }
  };
  const stop = async () => {
    const r = await run('stop', () => bridge.computerStop(), t('comp.stopped'));
    if (r) st.reload(true);
  };
  const toggleControl = async () => {
    const next = human ? 'bot' : 'human';
    const r = await run('ctrl', () => bridge.computerControl(next));
    if (r) {
      st.reload(true);
      toast(next === 'human' ? t('comp.youHaveControl') : t('comp.botHasControl'));
    }
  };
  const openUrl = async (e) => {
    e.preventDefault();
    const u = url.trim();
    if (!u) return;
    const norm = /^https?:\/\//i.test(u) ? u : 'https://' + u;
    const r = await run('open', () => bridge.computerOpen(norm));
    if (r) { setUrl(norm); st.reload(true); toast(t('comp.opened')); }
  };
  const resolveHuman = async (action) => {
    const r = await run('res', () => bridge.computerResolve(action), action === 'done' ? t('comp.resolvedDone') : t('comp.resolvedSkip'));
    if (r) st.reload(true);
  };
  const enterFullscreen = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    setDeskPop(null);
    setHudPop(null);
    bumpHud();
    if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {
        setCssFs(true);
        setTimeout(requestCanvasRect, 120);
      });
    } else {
      setCssFs(true);
      setTimeout(requestCanvasRect, 120);
    }
  }, [bumpHud, requestCanvasRect]);

  const exitFullscreen = useCallback(() => {
    setHudPop(null);
    clearHudTimer();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    setCssFs(false);
    setTimeout(requestCanvasRect, 120);
  }, [clearHudTimer, requestCanvasRect]);

  const fullscreen = useCallback(() => {
    if (isFullscreen) exitFullscreen();
    else enterFullscreen();
  }, [isFullscreen, enterFullscreen, exitFullscreen]);

  const teach = async () => { if (!human) await run('ctrl', () => bridge.computerControl('human')); st.reload(true); setTeaching(true); };
  const currentDomain = useMemo(() => extractDomain(d?.currentUrl || url), [d?.currentUrl, url]);
  const suggestedSecrets = useMemo(() => (currentDomain ? loginSecrets.filter((s) => secretMatchesDomain(s, currentDomain)) : []), [loginSecrets, currentDomain]);

  useEffect(() => {
    if (!deskPop) return undefined;
    const onDown = (e) => { if (popWrapRef.current && !popWrapRef.current.contains(e.target)) setDeskPop(null); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); setDeskPop(null); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [deskPop]);

  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      if (e.key === 'Escape') {
        if (hudPop) { e.preventDefault(); setHudPop(null); return; }
        if (cssFs) { e.preventDefault(); exitFullscreen(); return; }
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key.toLowerCase() === 'f' && running) {
          e.preventDefault();
          fullscreen();
        } else if (running && zoomSupported && (e.key === '+' || e.key === '=')) {
          e.preventDefault();
          zoomViewer('in');
        } else if (running && zoomSupported && (e.key === '-' || e.key === '_')) {
          e.preventDefault();
          zoomViewer('out');
        } else if (running && zoomSupported && e.key === '0') {
          e.preventDefault();
          zoomViewer('fit');
        } else if (e.key.toLowerCase() === 'h' && isFullscreen) {
          e.preventDefault();
          if (hudOpen && !hudPinned && !needs) {
            clearHudTimer();
            setHudOpen(false);
          } else {
            bumpHud();
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, isFullscreen, hudOpen, hudPinned, hudPop, needs, cssFs, fullscreen, exitFullscreen, bumpHud, clearHudTimer, zoomSupported, zoomViewer]);

  const fillFromVault = async (secret, isSuggested = false) => {
    if (!secret) return;
    if (!isSuggested && currentDomain && secret.domain && !secretMatchesDomain(secret, currentDomain)) {
      const ok = await confirm({
        title: 'Domínio diferente',
        body: `A credencial "${secret.label || secret.name}" é de ${secret.domain}, mas a página atual está em ${currentDomain}. Preencher mesmo assim?`,
        confirmLabel: 'Preencher',
      });
      if (!ok) return;
    }
    setDeskPop(null);
    setHudPop(null);
    setMobileSheet(null);
    const r = await run('fill', () => bridge.computerFillLogin({ name: secret.name }), 'Credenciais preenchidas sem expor a senha');
    if (r) {
      if (needs) setNeedFilled(true);
      tl.reload(true);
    }
  };

  useEffect(() => {
    if (!needs) {
      setNeedFilled(false);
      needLocalStartRef.current = 0;
      return undefined;
    }
    if (!needLocalStartRef.current) needLocalStartRef.current = Date.now();
    setNeedTick(Date.now());
    const id = setInterval(() => setNeedTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [needs]);

  const hudVisible = isFullscreen && (hudOpen || hudPinned || Boolean(hudPop) || Boolean(needs));
  const topSuggestedSecret = suggestedSecrets[0] || null;

  const needInfo = useMemo(() => {
    if (!needs) return null;
    const nh = d?.needsHuman || {};
    const startedAt = parseTs(nh.since || nh.at || nh.startedAt || nh.createdAt) || needLocalStartRef.current || needTick;
    const elapsedSec = Math.max(0, Math.floor((needTick - startedAt) / 1000));
    const expiresAt = parseTs(nh.expiresAt || nh.deadline);
    const limitSec = Number(nh.timeoutSec || nh.limitSec || 0) || (expiresAt > startedAt ? Math.round((expiresAt - startedAt) / 1000) : 0);
    const remainingSec = expiresAt > 0
      ? Math.max(0, Math.floor((expiresAt - needTick) / 1000))
      : (limitSec > 0 ? Math.max(0, limitSec - elapsedSec) : null);
    const progressPct = limitSec > 0 ? Math.min(100, Math.max(0, (elapsedSec / limitSec) * 100)) : null;
    const hasVaultStep = Boolean(topSuggestedSecret);
    const totalSteps = hasVaultStep ? 3 : 2;
    const step = !human ? 1 : (hasVaultStep && !needFilled ? 2 : totalSteps);
    const steps = hasVaultStep
      ? ['Assumir controle', 'Preencher do Cofre', 'Já fiz, devolver ao bot']
      : ['Assumir controle', 'Já fiz, devolver ao bot'];
    return {
      reason: nh.reason || t('comp.needsYou'),
      bot: nh.bot || nh.botName || '',
      chatTitle: nh.chatTitle || '',
      elapsedSec,
      remainingSec,
      progressPct,
      hasVaultStep,
      totalSteps,
      step,
      steps,
    };
  }, [needs, d?.needsHuman, needTick, topSuggestedSecret, human, needFilled, t]);

  const streamStatus = useMemo(() => {
    if (!running) return null;
    if (vncState === 'connected') return { kind: 'ok', label: `Conectado · ${fbSize.w}×${fbSize.h}`, state: 'connected' };
    if (vncState === 'connecting') return { kind: 'muted', label: 'Conectando…', state: 'connecting' };
    if (vncState === 'reconnecting') return { kind: 'warn', label: vncAttempt > 1 ? `Reconectando (#${vncAttempt})…` : 'Reconectando…', state: 'reconnecting' };
    if (vncState === 'disconnected') return { kind: 'err', label: 'Desconectado', state: 'disconnected' };
    return { kind: 'ok', label: 'Conectado', state: 'legacy' };
  }, [running, vncState, fbSize.w, fbSize.h, vncAttempt]);

  const zoomControls = (compact = false) => (running && zoomSupported ? (
    <ZoomPointerControls
      zoom={zoomState}
      pointerMode={pointerMode}
      human={human}
      mobile={mobile}
      compact={compact}
      onZoom={zoomViewer}
      onPointerMode={setViewerPointerMode}
    />
  ) : null);

  const sseAlert = sseState === 'error' && (
    <div className="comp-sse-alert" role="status" data-comp-sse-alert="1">
      <WifiOff size={14} />
      <span>Eventos ao vivo desconectados · reconectando automaticamente…</span>
    </div>
  );

  const screen = (
    <div
      ref={wrapRef}
      className={'computer-screen' + (human ? ' human' : '') + (isFullscreen ? ' is-fullscreen' : '') + (cssFs ? ' css-fullscreen' : '')}
      data-comp-fullscreen={isFullscreen ? '1' : '0'}
      data-vnc-state={running ? vncState : 'stopped'}
    >
      {running ? (
        <>
          <iframe
            key={viewerKey}
            ref={frameRef}
            src={bridge.computerViewerUrl(true)}
            title={t('comp.title')}
            className="computer-frame"
            tabIndex={0}
            onLoad={onViewerLoad}
          />
          {vncState === 'connecting' && (
            <div className="comp-vnc-skeleton" role="status" data-vnc-skeleton="1">
              <div className="comp-vnc-shimmer" />
              <div className="comp-vnc-skel-card">
                <span className="spin" />
                <span>Conectando à tela remota…</span>
              </div>
            </div>
          )}
          {(vncState === 'reconnecting' || vncState === 'disconnected') && (
            <div className={'comp-vnc-state-bar ' + (vncState === 'disconnected' ? 'err' : 'warn')} role="status" data-vnc-banner={vncState}>
              <span className={'nav-dot ' + (vncState === 'disconnected' ? 'err' : 'warn')} />
              <span>{vncState === 'disconnected' ? 'Conexão VNC perdida' : 'Reconectando à tela remota…'}</span>
              <button type="button" className="comp-tbtn press" onClick={reconnectViewer} data-vnc-reconnect="1">
                <RefreshCw size={13} /><span>Reconectar</span>
              </button>
            </div>
          )}
          <BotCursorOverlay
            visible={running && !human && cursorEnabled}
            rect={canvasRect}
            fb={fbSize}
            viewport={viewportRect}
            cursor={cursor}
            badge={cursorBadge}
            ripples={ripples}
          />
          {isFullscreen && (
            <>
              <button
                type="button"
                className={'comp-fs-handle' + (hudVisible ? ' off' : '')}
                aria-label="Mostrar controles"
                title="Mostrar controles (H)"
                data-fs-handle="1"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); bumpHud(); }}
              >
                <span className={'nav-dot ' + (human ? 'warn' : 'ok')} />
                <span>{human ? 'Você' : 'Bot'}</span>
                <ChevronDown size={14} />
              </button>

              <div
                ref={hudWrapRef}
                className={'comp-fs-hud' + (hudVisible ? '' : ' hidden')}
                data-fs-hud="1"
                data-fs-hud-open={hudVisible ? '1' : '0'}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseMove={() => { if (!hudPinned && !hudPop && !needs) bumpHud(); }}
              >
                <div className="comp-fs-cap">
                  <span className="comp-fs-st">
                    <span className={'nav-dot ' + (human ? 'warn' : 'ok')} />
                    <span className="comp-fs-st-lbl">{human ? t('comp.youHaveControl') : 'Bot no controle'}</span>
                  </span>
                  <span className="comp-fs-sep" />
                  <button
                    type="button"
                    className={'comp-fs-btn press ' + (human ? 'warn' : 'pri')}
                    disabled={busy === 'ctrl'}
                    onClick={toggleControl}
                    data-fs-ctrl="1"
                  >
                    {human ? <Eye size={15} /> : <Hand size={15} />}
                    <span className="comp-fs-lbl">{human ? t('comp.releaseControl') : t('comp.takeControl')}</span>
                  </button>
                  <button
                    type="button"
                    className={'comp-fs-btn icon press' + (kbdOpen ? ' active' : '')}
                    title="Teclado remoto e área de transferência"
                    aria-label="Teclado remoto"
                    aria-pressed={kbdOpen}
                    disabled={!human}
                    onClick={toggleRemoteKeyboard}
                    data-fs-kbd="1"
                  >
                    <Keyboard size={16} />
                  </button>
                  <div className="comp-popw">
                    <button
                      type="button"
                      className={'comp-fs-btn icon press' + (hudPop === 'vault' ? ' active' : '')}
                      title="Cofre"
                      aria-label="Cofre"
                      aria-haspopup="menu"
                      aria-expanded={hudPop === 'vault'}
                      onClick={() => setHudPop((p) => (p === 'vault' ? null : 'vault'))}
                      data-fs-vault-btn="1"
                    >
                      <KeyRound size={16} />
                      {suggestedSecrets.length > 0 && <span className="comp-sug-dot" />}
                    </button>
                    {hudPop === 'vault' && (
                      <div className="comp-pop comp-fs-pop" role="menu" data-fs-vault-pop="1">
                        <VaultListContent secrets={loginSecrets} currentDomain={currentDomain} busy={busy} onFill={fillFromVault} />
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className={'comp-fs-btn icon press' + (hudPinned ? ' active' : '')}
                    title={hudPinned ? 'Desafixar HUD' : 'Fixar HUD'}
                    aria-label={hudPinned ? 'Desafixar HUD' : 'Fixar HUD'}
                    aria-pressed={hudPinned}
                    onClick={() => setHudPinned((v) => !v)}
                    data-fs-pin="1"
                  >
                    <Pin size={15} />
                  </button>
                  <button
                    type="button"
                    className="comp-fs-btn icon press"
                    title="Sair da tela cheia (Esc)"
                    aria-label="Sair da tela cheia"
                    onClick={exitFullscreen}
                    data-fs-exit="1"
                  >
                    <Minimize2 size={16} />
                  </button>
                  <span className="comp-fs-sep" />
                  <button
                    type="button"
                    className="comp-fs-btn icon press"
                    title="Recolher controles (H)"
                    aria-label="Recolher controles"
                    disabled={Boolean(needs)}
                    onClick={() => { setHudPinned(false); setHudPop(null); clearHudTimer(); setHudOpen(false); }}
                    data-fs-hide="1"
                  >
                    <ChevronUp size={16} />
                  </button>
                </div>

                {zoomSupported && running && <div className="comp-fs-zp" data-fs-zp="1">{zoomControls(true)}</div>}

                {needs && needInfo && (
                  <div className="comp-fs-need" role="alert" data-fs-need="1" data-need-step={needInfo.step}>
                    <span className="comp-fs-need-ic"><AlertTriangle size={15} /></span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <b className="ellipsis" style={{ display: 'block' }}>{needInfo.reason}</b>
                      <div className="comp-fs-need-meta">
                        <span>Esperando há {formatMmSs(needInfo.elapsedSec)}</span>
                        {needInfo.remainingSec !== null && <span>· expira em {formatMmSs(needInfo.remainingSec)}</span>}
                        <span>· passo {needInfo.step}/{needInfo.totalSteps}</span>
                      </div>
                    </div>
                    {needInfo.step === 1 ? (
                      <button type="button" className="comp-tbtn pri press" disabled={busy === 'ctrl'} onClick={toggleControl} data-need-cta="take">
                        <Hand size={14} /><span>{t('comp.takeControl')}</span>
                      </button>
                    ) : (needInfo.hasVaultStep && needInfo.step === 2 && topSuggestedSecret) ? (
                      <>
                        <button type="button" className="comp-tbtn pri press" disabled={busy === 'fill'} onClick={() => fillFromVault(topSuggestedSecret, true)} data-need-cta="fill">
                          <KeyRound size={14} /><span>Preencher {topSuggestedSecret.label || topSuggestedSecret.name}</span>
                        </button>
                        <button type="button" className="comp-tbtn press" onClick={() => setNeedFilled(true)} data-need-cta="manual">
                          <span>Digitar</span>
                        </button>
                      </>
                    ) : (
                      <button type="button" className="comp-tbtn ok press" disabled={busy === 'res'} onClick={() => resolveHuman('done')} data-need-cta="done">
                        <Check size={14} /><span>Já fiz, devolver ao bot</span>
                      </button>
                    )}
                    <button type="button" className="comp-tbtn icon press" title={t('comp.skip')} aria-label={t('comp.skip')} disabled={busy === 'res'} onClick={() => resolveHuman('skip')} data-need-cta="skip">
                      <SkipForward size={14} />
                    </button>
                  </div>
                )}
              </div>
              {kbdOpen && human && (
                <RemoteKeyboardBar
                  floating
                  onSendText={sendRemoteText}
                  onSendKey={sendRemoteKey}
                  onSendCombo={sendRemoteCombo}
                  onPasteClipboard={pasteFromClipboard}
                  onSendClipboardText={sendRemoteClipboardText}
                  feedback={kbdFeedback}
                  onClose={() => setKbdOpen(false)}
                />
              )}
            </>
          )}
        </>
      ) : (
        <div className="computer-off">
          <Monitor size={42} className="muted" />
          <h3>{t('comp.offTitle')}</h3>
          <p className="muted small" style={{ maxWidth: 460, textAlign: 'center' }}>{t('comp.offHint')}</p>
          <Btn icon={Play} disabled={busy === 'start'} onClick={start}>{t('comp.start')}</Btn>
        </div>
      )}
    </div>
  );
  const needBanner = needs && needInfo && (
    mobile ? (
      <div className="computer-need-banner comp-mneed" role="alert" data-need-banner="mobile" data-need-step={needInfo.step}>
        <div className="comp-mneed-top">
          <span className="comp-need-ic sm"><AlertTriangle size={16} /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <b>{t('comp.needsYou')}</b>
            <div className="comp-need-why">{needInfo.reason}</div>
            <div className="comp-mneed-tm">
              <Clock size={12} />
              <span>Esperando há {formatMmSs(needInfo.elapsedSec)}</span>
              {needInfo.remainingSec !== null && <span>· expira em {formatMmSs(needInfo.remainingSec)}</span>}
              <span>· passo {needInfo.step}/{needInfo.totalSteps}</span>
            </div>
          </div>
        </div>
        {needInfo.progressPct !== null && (
          <div className="comp-need-bar full"><i style={{ width: `${needInfo.progressPct}%` }} /></div>
        )}
        <div className="comp-mneed-ctas">
          {needInfo.step === 1 ? (
            <button type="button" className="comp-tbtn pri press" disabled={busy === 'ctrl'} onClick={toggleControl} data-need-cta="take">
              <Hand size={15} /><span>{t('comp.takeControl')}</span>
            </button>
          ) : (needInfo.hasVaultStep && needInfo.step === 2 && topSuggestedSecret) ? (
            <>
              <button type="button" className="comp-tbtn pri press" disabled={busy === 'fill'} onClick={() => fillFromVault(topSuggestedSecret, true)} data-need-cta="fill">
                <KeyRound size={15} /><span>Preencher {topSuggestedSecret.label || topSuggestedSecret.name}</span>
              </button>
              <button type="button" className="comp-tbtn press" onClick={() => setNeedFilled(true)} data-need-cta="manual">
                <span>Digitar</span>
              </button>
            </>
          ) : (
            <button type="button" className="comp-tbtn ok press" disabled={busy === 'res'} onClick={() => resolveHuman('done')} data-need-cta="done">
              <Check size={15} /><span>Já fiz, devolver ao bot</span>
            </button>
          )}
          <button type="button" className="comp-tbtn icon press" title={t('comp.skip')} aria-label={t('comp.skip')} disabled={busy === 'res'} onClick={() => resolveHuman('skip')} data-need-cta="skip">
            <SkipForward size={15} />
          </button>
        </div>
      </div>
    ) : (
      <div className="computer-need-banner comp-need-guided" role="alert" data-need-banner="desktop" data-need-step={needInfo.step}>
        <span className="comp-need-ic"><AlertTriangle size={20} /></span>
        <div className="comp-need-main">
          <b>{t('comp.needsYou')}</b>
          <div className="comp-need-why">
            {needInfo.reason}
            {currentDomain && <> em <code className="mono">{currentDomain}</code></>}
            {needInfo.bot && <> · pedido por <b>{needInfo.bot}</b></>}
            {needInfo.chatTitle && <> no chat "{needInfo.chatTitle}"</>}
          </div>
          <div className="comp-need-tm">
            <Clock size={13} />
            <span>Esperando há <span>{formatMmSs(needInfo.elapsedSec)}</span></span>
            {needInfo.progressPct !== null && (
              <span className="comp-need-bar"><i style={{ width: `${needInfo.progressPct}%` }} /></span>
            )}
            {needInfo.remainingSec !== null && (
              <span className="muted">expira em <span>{formatMmSs(needInfo.remainingSec)}</span></span>
            )}
          </div>
        </div>
        <div className="comp-need-ctas">
          {needInfo.step === 1 ? (
            <button type="button" className="comp-tbtn pri press" disabled={busy === 'ctrl'} onClick={toggleControl} data-need-cta="take">
              <Hand size={15} /><span>{t('comp.takeControl')}</span>
            </button>
          ) : (needInfo.hasVaultStep && needInfo.step === 2 && topSuggestedSecret) ? (
            <>
              <button type="button" className="comp-tbtn pri press" disabled={busy === 'fill'} onClick={() => fillFromVault(topSuggestedSecret, true)} data-need-cta="fill">
                <KeyRound size={15} /><span>Preencher {topSuggestedSecret.label || topSuggestedSecret.name}</span>
              </button>
              <button type="button" className="comp-tbtn press" onClick={() => setNeedFilled(true)} data-need-cta="manual">
                <span>Digitar eu mesmo</span>
              </button>
            </>
          ) : (
            <button type="button" className="comp-tbtn ok press" disabled={busy === 'res'} onClick={() => resolveHuman('done')} data-need-cta="done">
              <Check size={15} /><span>Já fiz, devolver ao bot</span>
            </button>
          )}
          <button type="button" className="comp-tbtn icon press" title={t('comp.skip')} aria-label={t('comp.skip')} disabled={busy === 'res'} onClick={() => resolveHuman('skip')} data-need-cta="skip">
            <SkipForward size={15} />
          </button>
        </div>
        <div className="comp-need-steps">
          {needInfo.steps.map((lbl, idx) => {
            const num = idx + 1;
            const cls = num < needInfo.step ? 'done' : num === needInfo.step ? 'cur' : '';
            return (
              <span key={lbl} className={'comp-need-step ' + cls}>
                <span className="comp-need-step-n">{num < needInfo.step ? <Check size={12} /> : num}</span>
                <span>{lbl}</span>
              </span>
            );
          })}
        </div>
      </div>
    )
  );

  const frames = tl.data || [];
  const lastFrame = frames[0];
  const isHttps = /^https:\/\//i.test((url || d?.currentUrl || '').trim());

  if (mobile) {
    return (
      <div className="page page-list comp-page-mobile" data-comp-mobile="1">
        <ErrorBox error={st.error} onRetry={() => st.reload()} />
        <div className="comp-mhead-row">
          <span className={'comp-who' + (running ? (human ? ' human' : ' bot') : ' off')}>
            {running ? (
              human
                ? <><Hand size={14} /><span>{t('comp.youHaveControl')}</span></>
                : <><span className="nav-dot ok" /><span>Bot no controle</span></>
            ) : (
              <><span className="nav-dot" /><span>{t('comp.stoppedState')}</span></>
            )}
          </span>
          {streamStatus ? (
            <span className={'comp-stream-pill ' + streamStatus.kind} data-comp-stream-status={streamStatus.state}>
              <span className={'nav-dot ' + (streamStatus.kind === 'muted' ? 'warn' : streamStatus.kind)} />
              <span>{streamStatus.label}</span>
            </span>
          ) : (
            currentDomain && <span className="muted small ellipsis">{currentDomain}</span>
          )}
        </div>

        {sseAlert}
        {needBanner}

        <div className="comp-mview" data-comp-mview="1">
          {screen}
          <div className="comp-mbar" data-comp-mbar="1">
            {!running ? (
              <button type="button" className="pri press" disabled={busy === 'start'} onClick={start} data-mbar-ctrl="1">
                <Play size={18} />
                <span>Iniciar</span>
              </button>
            ) : human ? (
              <button type="button" className="warn press" disabled={busy === 'ctrl'} onClick={toggleControl} data-mbar-ctrl="1">
                <Eye size={18} />
                <span>Devolver</span>
              </button>
            ) : (
              <button type="button" className="pri press" disabled={busy === 'ctrl'} onClick={toggleControl} data-mbar-ctrl="1">
                <Hand size={18} />
                <span>Assumir</span>
              </button>
            )}
            <button type="button" className={'press' + (kbdOpen ? ' active' : '')} disabled={!running || !human} aria-pressed={kbdOpen} onClick={toggleRemoteKeyboard} data-mbar-kbd="1">
              <Keyboard size={18} />
              <span>Teclado</span>
            </button>
            <button type="button" className="press" disabled={!running} onClick={() => setMobileSheet('vault')} data-mbar-vault="1">
              <KeyRound size={18} />
              {suggestedSecrets.length > 0 && <span className="comp-msug-dot" />}
              <span>Cofre</span>
            </button>
            <button type="button" className="press" disabled={!running} onClick={fullscreen} data-mbar-fs="1">
              <Maximize2 size={18} />
              <span>Tela cheia</span>
            </button>
            <button type="button" className="icon press" aria-label="Mais ações" onClick={() => setMobileSheet('more')} data-mbar-more="1">
              <Ellipsis size={19} />
            </button>
          </div>
          {zoomControls(true)}
        </div>

        {running && human && kbdOpen && !isFullscreen && (
          <RemoteKeyboardBar
            onSendText={sendRemoteText}
            onSendKey={sendRemoteKey}
            onSendCombo={sendRemoteCombo}
            onPasteClipboard={pasteFromClipboard}
            onSendClipboardText={sendRemoteClipboardText}
            feedback={kbdFeedback}
            onClose={() => setKbdOpen(false)}
          />
        )}

        {running && (
          <form className="comp-murl" onSubmit={openUrl}>
            {isHttps ? <Lock size={15} className="comp-url-lock" /> : <Globe size={15} className="muted" />}
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={d?.currentUrl || 'https://...'}
              aria-label={t('comp.openUrl')}
            />
            <button type="submit" className="comp-tbtn press" disabled={busy === 'open' || !url.trim()}>{t('comp.go')}</button>
          </form>
        )}

        <div className="group comp-mgrp">
          <button type="button" className="group-row press" onClick={() => setMobileSheet('timeline')} data-mrow-tl="1">
            <span className="row-ic ic-dashboards"><History size={17} /></span>
            <span className="grow">
              <b>Linha do tempo</b>
              <small className="muted ellipsis">
                {frames.length} {frames.length === 1 ? 'frame' : 'frames'}{lastFrame ? ' · ' + f.ago(lastFrame.at) : ''}
              </small>
            </span>
            <ChevronRight size={17} className="chev" />
          </button>
          <button type="button" className="group-row press" onClick={() => setMobileSheet('bridge')} data-mrow-lb="1">
            <span className="row-ic ic-envs"><Laptop size={17} /></span>
            <span className="grow">
              <b>Local Bridge</b>
              <small className="muted ellipsis">
                {lbStats.total > 0 ? `${lbStats.online} de ${lbStats.total} online` : 'Conectar seu Mac ou PC pessoal'}
              </small>
            </span>
            <ChevronRight size={17} className="chev" />
          </button>
        </div>

        {d && (
          <ListGroup title={t('comp.details')} footer={t('comp.profileHint')}>
            <Row label="Display" value={<code className="mono">{d.display}</code>} />
            {d.cdpUrl && <Row label="CDP" value={<code className="mono">{d.cdpUrl}</code>} />}
          </ListGroup>
        )}

        {mobileSheet === 'vault' && (
          <Sheet title="Preencher do Cofre" onClose={() => setMobileSheet(null)}>
            <div data-msheet-vault="1">
              <VaultListContent secrets={loginSecrets} currentDomain={currentDomain} busy={busy} onFill={fillFromVault} autoFocus={false} />
            </div>
          </Sheet>
        )}
        {mobileSheet === 'more' && (
          <Sheet title="Mais ações" onClose={() => setMobileSheet(null)}>
            <div data-msheet-more="1">
              <ComputerMoreContent
                running={running}
                cursorEnabled={cursorEnabled}
                busy={busy}
                onToggleCursor={toggleCursor}
                onAnnotate={() => { setMobileSheet(null); setAnnotating(true); }}
                onTeach={() => { setMobileSheet(null); teach(); }}
                onScreenshot={() => { setMobileSheet(null); openImage(bridge.computerScreenshotUrl(), t('comp.screenshot')); }}
                onReconnect={() => { setMobileSheet(null); reconnectViewer(); }}
                onStop={() => { setMobileSheet(null); stop(); }}
                onStart={() => { setMobileSheet(null); start(); }}
              />
            </div>
          </Sheet>
        )}
        {mobileSheet === 'timeline' && (
          <Sheet title={`Linha do tempo (${frames.length})`} onClose={() => setMobileSheet(null)}>
            <div className="stack" style={{ gap: 10 }}>
              {running && (
                <Btn icon={Camera} className="small" disabled={busy === 'cap'} onClick={() => run('cap', () => bridge.computerCaptureTimeline('manual'), 'Frame salvo').then(() => tl.reload(true))}>
                  Capturar agora
                </Btn>
              )}
              {!frames.length && <p className="muted small">Os snapshots automáticos aparecem aqui conforme o bot navega, faz login ou pede ajuda.</p>}
              {frames.length > 0 && (
                <div className="comp-frames-grid">
                  {frames.slice(0, 12).map((fr) => (
                    <a key={fr.id} {...imageLink(bridge.computerTimelineFrameUrl(fr.id), fr.label + ' · ' + f.date(fr.at))} className="comp-frame-card">
                      <img src={bridge.computerTimelineFrameUrl(fr.id)} alt={fr.label} loading="lazy" />
                      <div className="small ellipsis"><b>{fr.label}</b></div>
                      <div className="muted small">{f.ago(fr.at)}</div>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </Sheet>
        )}
        {mobileSheet === 'bridge' && (
          <Sheet title="Meus Computadores — Local Bridge" onClose={() => setMobileSheet(null)}>
            <LocalBridgePanel embedded onCount={setLbStats} />
          </Sheet>
        )}

        {teaching && <TeachModal currentUrl={d?.currentUrl} onClose={() => setTeaching(false)} />}
        {annotating && <AnnotateModal currentUrl={d?.currentUrl} onClose={() => setAnnotating(false)} />}
      </div>
    );
  }

  const discSummary = [
    `${frames.length} ${frames.length === 1 ? 'frame' : 'frames'}${lastFrame ? ` · último: "${lastFrame.label}" ${f.ago(lastFrame.at)}` : ''}`,
    lbStats.total > 0 ? `Local Bridge (${lbStats.online}/${lbStats.total})` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="page comp-page-desktop">
      <ErrorBox error={st.error} onRetry={() => st.reload()} />
      {sseAlert}
      {needBanner}

      <div className="card comp-main-card">
        <div className="comp-tb" ref={popWrapRef} data-comp-toolbar="desktop">
          <span className={'comp-who' + (running ? (human ? ' human' : ' bot') : ' off')} data-comp-who="1">
            {running ? (
              human
                ? <><Hand size={14} /><span>{t('comp.youHaveControl')}</span></>
                : <><span className="nav-dot ok" /><span>Bot no controle</span></>
            ) : (
              <><span className="nav-dot" /><span>{t('comp.stoppedState')}</span></>
            )}
          </span>

          <form className="comp-url" onSubmit={openUrl}>
            {isHttps ? <Lock size={14} className="comp-url-lock" /> : <Globe size={14} className="muted" />}
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={d?.currentUrl || 'https://...'}
              aria-label={t('comp.openUrl')}
              disabled={!running}
            />
            <button type="submit" className="comp-url-go" disabled={!running || busy === 'open' || !url.trim()}>{t('comp.go')}</button>
          </form>

          {!running ? (
            <button type="button" className="comp-tbtn pri press" disabled={busy === 'start'} onClick={start}>
              <Play size={15} /><span>{t('comp.start')}</span>
            </button>
          ) : (
            <button
              type="button"
              className={'comp-tbtn press ' + (human ? 'warn' : 'pri')}
              disabled={busy === 'ctrl'}
              onClick={toggleControl}
              data-comp-ctrl="1"
            >
              {human ? <Eye size={15} /> : <Hand size={15} />}
              <span>{human ? t('comp.releaseControl') : t('comp.takeControl')}</span>
            </button>
          )}

          {running && human && (
            <button
              type="button"
              className={'comp-tbtn icon press' + (kbdOpen ? ' active' : '')}
              title="Teclado remoto e área de transferência"
              aria-label="Teclado remoto"
              aria-pressed={kbdOpen}
              onClick={toggleRemoteKeyboard}
              data-comp-kbd="1"
            >
              <Keyboard size={16} />
            </button>
          )}

          {running && (
            <div className="comp-popw">
              <button
                type="button"
                className={'comp-tbtn press' + (deskPop === 'vault' ? ' active' : '')}
                aria-haspopup="menu"
                aria-expanded={deskPop === 'vault'}
                onClick={() => setDeskPop((p) => (p === 'vault' ? null : 'vault'))}
                data-comp-vault-btn="1"
              >
                <KeyRound size={15} />
                <span>Cofre</span>
                {suggestedSecrets.length > 0 && <span className="comp-sug-dot" title={`Há credencial para ${currentDomain}`} />}
              </button>
              {deskPop === 'vault' && (
                <div className="comp-pop" role="menu" data-comp-vault-pop="1">
                  <VaultListContent secrets={loginSecrets} currentDomain={currentDomain} busy={busy} onFill={fillFromVault} />
                </div>
              )}
            </div>
          )}

          {running && (
            <button type="button" className="comp-tbtn icon press" title={`${t('pg.full')} (F)`} aria-label={t('pg.full')} onClick={fullscreen} data-comp-fs-btn="1">
              <Maximize2 size={16} />
            </button>
          )}

          <div className="comp-popw">
            <button
              type="button"
              className={'comp-tbtn icon press' + (deskPop === 'more' ? ' active' : '')}
              aria-label="Mais ações"
              aria-haspopup="menu"
              aria-expanded={deskPop === 'more'}
              onClick={() => setDeskPop((p) => (p === 'more' ? null : 'more'))}
              data-comp-more-btn="1"
            >
              <Ellipsis size={17} />
            </button>
            {deskPop === 'more' && (
              <div className="comp-pop comp-pop-sm" role="menu" data-comp-more-pop="1">
                <ComputerMoreContent
                  running={running}
                  cursorEnabled={cursorEnabled}
                  busy={busy}
                  onToggleCursor={toggleCursor}
                  onAnnotate={() => { setDeskPop(null); setAnnotating(true); }}
                  onTeach={() => { setDeskPop(null); teach(); }}
                  onScreenshot={() => { setDeskPop(null); openImage(bridge.computerScreenshotUrl(), t('comp.screenshot')); }}
                  onReconnect={() => { setDeskPop(null); reconnectViewer(); }}
                  onStop={() => { setDeskPop(null); stop(); }}
                  onStart={() => { setDeskPop(null); start(); }}
                />
              </div>
            )}
          </div>
        </div>

        {running && human && kbdOpen && !isFullscreen && (
          <RemoteKeyboardBar
            onSendText={sendRemoteText}
            onSendKey={sendRemoteKey}
            onSendCombo={sendRemoteCombo}
            onPasteClipboard={pasteFromClipboard}
            onSendClipboardText={sendRemoteClipboardText}
            feedback={kbdFeedback}
            onClose={() => setKbdOpen(false)}
          />
        )}

        {screen}

        {running && streamStatus && (
          <div className="comp-statusbar">
            <span className={'comp-stream-pill ' + streamStatus.kind} data-comp-stream-status={streamStatus.state}>
              <span className={'nav-dot ' + (streamStatus.kind === 'muted' ? 'warn' : streamStatus.kind)} />
              <span>{streamStatus.label}</span>
            </span>
            {currentDomain && <span className="muted small ellipsis">{currentDomain}</span>}
            {zoomSupported && <span className="comp-statusbar-zp">{zoomControls(false)}</span>}
            {vncState === 'disconnected' && (
              <button type="button" className="ghost small" style={{ marginLeft: zoomSupported ? 0 : 'auto', padding: '3px 9px' }} onClick={reconnectViewer}>
                <RefreshCw size={12} /> Reconectar
              </button>
            )}
          </div>
        )}
      </div>

      <div className="comp-disc" data-comp-disc="1">
        <button
          type="button"
          className="comp-disc-head"
          aria-expanded={discOpen}
          onClick={() => setDiscOpen((v) => !v)}
          data-comp-disc-toggle="1"
        >
          <ChevronRight size={16} className="comp-disc-chev" />
          <History size={16} />
          <span>Linha do tempo</span>
          <span className="comp-disc-sub ellipsis">{discSummary}</span>
        </button>
        <div className={'comp-disc-body' + (discOpen ? ' open' : '')} aria-hidden={!discOpen}>
          <div>
            <div className="comp-disc-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={discTab === 'tl'} className={discTab === 'tl' ? 'on' : ''} onClick={() => setDiscTab('tl')} data-comp-tab="tl">
                Linha do tempo ({frames.length})
              </button>
              <button type="button" role="tab" aria-selected={discTab === 'lb'} className={discTab === 'lb' ? 'on' : ''} onClick={() => setDiscTab('lb')} data-comp-tab="lb">
                Local Bridge ({lbStats.total})
              </button>
              <button type="button" role="tab" aria-selected={discTab === 'dt'} className={discTab === 'dt' ? 'on' : ''} onClick={() => setDiscTab('dt')} data-comp-tab="dt">
                Detalhes
              </button>
              {discTab === 'tl' && running && (
                <Btn icon={Camera} className="ghost small" style={{ marginLeft: 'auto' }} disabled={busy === 'cap'} onClick={() => run('cap', () => bridge.computerCaptureTimeline('manual'), 'Frame salvo').then(() => tl.reload(true))}>
                  Capturar agora
                </Btn>
              )}
            </div>

            {discTab === 'tl' && (
              <div className="comp-disc-pad">
                {!frames.length && <p className="muted small" style={{ margin: 0 }}>Os snapshots automáticos aparecem aqui conforme o bot navega, faz login ou pede ajuda.</p>}
                {frames.length > 0 && (
                  <div className="comp-frames-grid">
                    {frames.slice(0, 12).map((fr) => (
                      <a key={fr.id} {...imageLink(bridge.computerTimelineFrameUrl(fr.id), fr.label + ' · ' + f.date(fr.at))} className="comp-frame-card">
                        <img src={bridge.computerTimelineFrameUrl(fr.id)} alt={fr.label} loading="lazy" />
                        <div className="small ellipsis"><b>{fr.label}</b></div>
                        <div className="muted small">{f.ago(fr.at)}</div>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {discTab === 'lb' && <LocalBridgePanel embedded onCount={setLbStats} />}

            {discTab === 'dt' && (
              <div className="comp-disc-pad small">
                <div className="meta-line muted">
                  {d?.display && <span>Display <code className="mono">{d.display}</code></span>}
                  {d?.cdpUrl && <span>CDP <code className="mono">{d.cdpUrl}</code></span>}
                  <span>{t('comp.profileHint')}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {teaching && <TeachModal currentUrl={d?.currentUrl} onClose={() => setTeaching(false)} />}
      {annotating && <AnnotateModal currentUrl={d?.currentUrl} onClose={() => setAnnotating(false)} />}
    </div>
  );
}
