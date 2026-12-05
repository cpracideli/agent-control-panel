import { Component, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { localCache } from './api.js';
import { store, useI18n, useT } from './i18n.jsx';
import { canScrollHorizontally, computeVelocity, hasActiveTextSelection, readTranslateXY, releaseDurationMs, rubberBand, shouldSnapDismiss } from './lib/gestures.js';

// ---------- theme: system | light | dark | terminal ----------
const ThemeCtx = createContext(null);
export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => store.get('acp_theme') || (store.get('acp_chat_style') === 'terminal' ? 'terminal' : 'system'));
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      const color = theme === 'terminal' ? '#141413' : dark ? '#000000' : '#f2f2f7';
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.setAttribute('content', color); m.removeAttribute('media'); });
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => { try { document.cookie = 'acp_theme=' + theme + '; path=/; max-age=31536000; SameSite=Lax'; } catch { /* cookies off */ } }, [theme]);
  const setTheme = useCallback((t) => { store.set('acp_theme', t); setThemeState(t); }, []);
  return <ThemeCtx.Provider value={{ theme, setTheme }}>{children}</ThemeCtx.Provider>;
}
export const useTheme = () => useContext(ThemeCtx);

// ---------- toasts ----------
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  // action opcional: { label, onClick } vira um link rápido dentro do toast (ex.: "Abrir" o item criado).
  const push = useCallback((text, kind = 'ok', action) => {
    const id = Math.random();
    setItems((x) => [...x, { id, text, kind, action }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), kind === 'err' ? 7000 : action ? 6500 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={'toast ' + t.kind}>
            {t.kind === 'err' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}<span>{t.text}</span>
            {t.action && <button type="button" className="toast-act press" onClick={() => { setItems((x) => x.filter((y) => y.id !== t.id)); t.action.onClick(); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// Every mounted useLoad registers its reload here so pull-to-refresh can revalidate the whole screen.
const loaders = new Set();
export const refreshAll = () => Promise.allSettled([...loaders].map((fn) => fn(true)));

// ---------- data loading (local-first: hydrate from cache immediately, revalidate in background) ----------
export function useLoad(fn, deps = [], { interval, cacheKey } = {}) {
  const [state, setState] = useState(() => {
    const cached = cacheKey ? localCache.get(cacheKey) : undefined;
    return cached !== undefined ? { data: cached, error: null, loading: false } : { data: null, error: null, loading: true };
  });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  const reload = useCallback(async (quiet) => {
    if (!quiet) setState((s) => (s.data !== null ? s : { ...s, loading: true }));
    try {
      const data = await fnRef.current();
      if (keyRef.current) localCache.set(keyRef.current, data);
      setState({ data, error: null, loading: false });
    } catch (e) {
      setState((s) => ({ ...s, error: e.message, loading: false }));
    }
  }, []);
  useEffect(() => {
    const cached = cacheKey ? localCache.get(cacheKey) : undefined;
    if (cached !== undefined) setState({ data: cached, error: null, loading: false });
    reload(cached !== undefined);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loaders.add(reload); return () => { loaders.delete(reload); }; }, [reload]);
  useEffect(() => {
    if (!interval) return undefined;
    const t = setInterval(() => { if (!document.hidden) reload(true); }, interval);
    return () => clearInterval(t);
  }, [interval, reload]);
  return { ...state, reload };
}

// Runs an async action with a busy flag and a toast for the outcome.
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const run = useCallback(async (key, fn, okText) => {
    setBusy(key);
    try { const r = await fn(); if (okText) toast(okText); return r; }
    catch (e) { toast(e.message, 'err'); return undefined; }
    finally { setBusy(null); }
  }, [toast]);
  return [busy, run];
}

// ---------- listas longas: mostra N e expande ----------
export function useMore(list, n = 8) {
  const t = useT();
  const [all, setAll] = useState(false);
  const arr = Array.isArray(list) ? list : [];
  if (arr.length <= n + 2) return [arr, null];
  const btn = (
    <button type="button" className="more-btn" aria-expanded={all} onClick={() => setAll((v) => !v)}>
      {all ? t('common.showLess') : t('common.showAll', { n: arr.length })}
    </button>
  );
  return [all ? arr : arr.slice(0, n), btn];
}

// ---------- small components ----------
export const Card = ({ id, title, icon: Icon, actions, children, className = '' }) => (
  <section id={id} className={'card ' + className}>
    {(title || actions) && (
      <header className="card-h">
        <h3>{Icon && <Icon size={16} className="h-ic" />}{title}</h3>
        <div className="row wrap">{actions}</div>
      </header>
    )}
    {children}
  </section>
);

export const Badge = ({ kind = 'muted', children }) => <span className={'badge ' + kind}>{children}</span>;

export function ErrorBox({ error, onRetry }) {
  const t = useT();
  if (!error) return null;
  return (
    <div className="errbox" role="alert">
      <AlertTriangle size={18} className="errbox-ic" />
      <span className="grow">{error}</span>
      {onRetry && <button type="button" className="errbox-retry small" onClick={onRetry}><RotateCcw size={14} /> {t('common.retryBtn')}</button>}
    </div>
  );
}

// Placeholder rows that shimmer while a list loads (instead of "Loading…").
export function Skeleton({ rows = 3, lines = 2, avatar = true, className = '' }) {
  return (
    <div className={'skel ' + className} aria-busy="true" aria-label="…">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skel-row">
          {avatar && <span className="skel-box skel-av" />}
          <span className="skel-lines">
            {Array.from({ length: lines }, (_, j) => <span key={j} className="skel-box skel-line" style={{ width: j ? 45 + ((i * 17 + j * 23) % 35) + '%' : 60 + ((i * 13) % 30) + '%' }} />)}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------- swipe-to-dismiss for bottom sheets (iOS-like) ----------
// Mobile only. Drag from the grabber/header always moves the sheet; drag from the content
// only when it is scrolled to the top (a scroll that reaches the top hands off to the drag,
// like UIKit). Release past ~25% of the height or with a downward flick dismisses; otherwise
// it springs back. Closing by button / backdrop / Esc also slides down.
const MOBILE_Q = '(max-width: 820px)';
const isMobile = () => typeof window !== 'undefined' && window.matchMedia(MOBILE_Q).matches;
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const SCRIM = 0.35;

function useSwipeDismiss(onClose, bodySel) {
  const bgRef = useRef(null);
  const panelRef = useRef(null);
  const closing = useRef(false);
  const closeTimerRef = useRef(0);
  const cb = useRef(onClose);
  cb.current = onClose;

  const animateOut = useCallback((velocity = 0) => {
    if (closing.current) return;
    closing.current = true;
    clearTimeout(closeTimerRef.current);
    const panel = panelRef.current, bg = bgRef.current;
    if (!panel || !bg || !isMobile() || reduceMotion()) { cb.current(); return; }
    const h = panel.getBoundingClientRect().height + 40;
    const cur = Math.max(0, readTranslateXY(panel).y);
    const ms = velocity > 0 ? releaseDurationMs(h - cur, velocity, 150, 320, 280) : 280;
    panel.style.animation = 'none';
    panel.style.transform = `translateY(${cur}px)`;
    void panel.offsetHeight;
    panel.style.transition = `transform ${ms}ms cubic-bezier(.32, .72, 0, 1)`;
    panel.style.transform = `translateY(${h}px)`;
    bg.style.animation = 'none';
    bg.style.transition = `background-color ${ms}ms linear`;
    bg.style.backgroundColor = 'rgba(0,0,0,0)';
    closeTimerRef.current = setTimeout(() => cb.current(), ms);
  }, []);

  useEffect(() => {
    const panel = panelRef.current, bg = bgRef.current;
    if (!panel || !bg) return undefined;
    let s = null; // gesture state

    const start = (e) => {
      if (e.touches.length !== 1 || !isMobile()) return;
      if (hasActiveTextSelection()) return;
      if (e.target.closest('input[type="range"], [data-no-swipe]')) return;
      const t = e.touches[0];
      const body = bodySel ? panel.querySelector(bodySel) : null;
      const onHandle = Boolean(e.target.closest('.sheet-grab, .sheet-h, .modal-h'));
      // Interruptible: catching the sheet mid-close or mid-snap-back freezes it at its exact live Y.
      const liveY = readTranslateXY(panel).y;
      const caughtMidFlight = closing.current || liveY > 2;
      if (closing.current) {
        clearTimeout(closeTimerRef.current);
        closing.current = false;
      }
      if (caughtMidFlight) {
        panel.style.animation = 'none';
        bg.style.animation = 'none';
        panel.style.transition = 'none';
        bg.style.transition = 'none';
        panel.style.transform = `translateY(${liveY}px)`;
      }
      s = {
        x0: t.clientX,
        y0: t.clientY,
        baseY: caughtMidFlight ? Math.max(0, liveY) : 0,
        y: caughtMidFlight ? Math.max(0, liveY) : 0,
        dragging: caughtMidFlight,
        locked: false,
        onHandle,
        scroller: onHandle ? null : (bodySel ? (body && body.contains(e.target) ? body : null) : panel),
        h: Math.max(120, panel.getBoundingClientRect().height),
        samples: [[t.clientY, e.timeStamp]],
      };
      if (caughtMidFlight) panel.classList.add('dragging');
    };
    const move = (e) => {
      if (!s) return;
      const t = e.touches[0];
      const dx = t.clientX - s.x0, dy = t.clientY - s.y0;
      if (!s.dragging) {
        if (s.locked) return;
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          s.locked = true;
          return;
        }
        if (canScrollHorizontally(e.target, panel, dx) && Math.abs(dx) > Math.abs(dy) * 0.7) {
          s.locked = true;
          return;
        }
        const atTop = !s.scroller || s.scroller.scrollTop <= 0;
        if (dy > 0 && atTop) {
          s.dragging = true; s.y0 = t.clientY;
          panel.style.animation = 'none'; bg.style.animation = 'none';
          panel.style.transition = 'none'; bg.style.transition = 'none';
          panel.classList.add('dragging');
        } else if (!s.scroller && dy < 0) {
          s.dragging = true; s.y0 = t.clientY;
          panel.style.animation = 'none'; bg.style.animation = 'none';
          panel.style.transition = 'none'; bg.style.transition = 'none';
          panel.classList.add('dragging');
        } else {
          // Content is scrolling; when it hits the top while pulling down, seamlessly hand off.
          if (s.scroller && s.scroller.scrollTop <= 0 && dy > 0) { s.y0 = t.clientY; }
          return;
        }
      }
      if (e.cancelable) e.preventDefault();
      let y = s.baseY + (t.clientY - s.y0);
      if (y < 0) y = -rubberBand(-y, s.h, 0.35);
      panel.style.transform = `translateY(${y}px)`;
      const p = Math.max(0, Math.min(1, y / Math.min(s.h, window.innerHeight)));
      bg.style.backgroundColor = `rgba(0,0,0,${SCRIM * (1 - p)})`;
      s.y = y;
      s.samples.push([t.clientY, e.timeStamp]);
      if (s.samples.length > 8) s.samples.shift();
    };
    const end = (e) => {
      if (!s) return;
      const g = s; s = null;
      if (!g.dragging) return;
      panel.classList.remove('dragging');
      const v = computeVelocity(g.samples, e.timeStamp, 100, 150); // px/ms, + = down
      const y = g.y || 0;
      const h = Math.min(g.h, window.innerHeight);
      if (shouldSnapDismiss({ offset: y, size: h, velocity: v, distanceRatio: 0.25, velocityThreshold: 0.45, minFlickDistance: 24, reverseCancelVelocity: -0.2 })) {
        haptic(6);
        animateOut(Math.max(v, 0.8));
        return;
      }
      const reduced = reduceMotion();
      const ms = reduced ? 160 : releaseDurationMs(Math.abs(y), v, 180, 320, 260);
      const curve = reduced ? 'ease-out' : 'cubic-bezier(.32, .72, 0, 1)';
      panel.style.transition = `transform ${ms}ms ${curve}`;
      panel.style.transform = 'translateY(0)';
      bg.style.transition = `background-color ${ms}ms ease-out`;
      bg.style.backgroundColor = `rgba(0,0,0,${SCRIM})`;
    };

    panel.addEventListener('touchstart', start, { passive: true });
    panel.addEventListener('touchmove', move, { passive: false });
    panel.addEventListener('touchend', end);
    panel.addEventListener('touchcancel', end);
    const block = (e) => { if (e.target === bg && e.cancelable) e.preventDefault(); };
    bg.addEventListener('touchmove', block, { passive: false });
    return () => {
      clearTimeout(closeTimerRef.current);
      panel.removeEventListener('touchstart', start); panel.removeEventListener('touchmove', move);
      panel.removeEventListener('touchend', end); panel.removeEventListener('touchcancel', end);
      bg.removeEventListener('touchmove', block);
    };
  }, [animateOut, bodySel]);

  return { bgRef, panelRef, close: animateOut };
}

// Forms open as sheets. On phones the header follows iOS: "Cancel" on the left, the title in the
// middle and the primary action on the right. The primary action is adopted from the form's own
// footer (a `.row.end` holding a ghost Cancel + one primary button), so pages keep their markup and
// desktop keeps the footer. Its label and disabled state are mirrored live.
function useAdoptedFooter(bodyRef) {
  const [primary, setPrimary] = useState(null); // { label, disabled }
  const btnRef = useRef(null);
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return undefined;
    let mo2 = null;
    const scan = () => {
      const feet = [...body.querySelectorAll('form > .row.end:last-child')];
      const foot = feet.find((f) => {
        const bs = [...f.children].filter((c) => c.tagName === 'BUTTON');
        return bs.length === 2 && f.children.length === 2 && bs[0].classList.contains('ghost') && !bs[1].classList.contains('ghost');
      });
      const btn = foot ? foot.children[1] : null;
      if (btn === btnRef.current) return;
      btnRef.current?.closest('.row.end')?.classList.remove('adopted-foot');
      mo2?.disconnect(); mo2 = null;
      btnRef.current = btn;
      if (!btn) { setPrimary(null); return; }
      foot.classList.add('adopted-foot');
      const sync = () => setPrimary({ label: btn.textContent.trim(), disabled: btn.disabled });
      sync();
      mo2 = new MutationObserver(sync);
      mo2.observe(btn, { attributes: true, attributeFilter: ['disabled'], childList: true, subtree: true, characterData: true });
    };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(body, { childList: true, subtree: true });
    return () => { mo.disconnect(); mo2?.disconnect(); };
  }, [bodyRef]);
  return [primary, () => btnRef.current?.click()];
}

export function Modal({ title, onClose, children, wide }) {
  const t = useT();
  const { bgRef, panelRef, close } = useSwipeDismiss(onClose, '.modal-body');
  const bodyRef = useRef(null);
  const [primary, firePrimary] = useAdoptedFooter(bodyRef);
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [close]);
  return createPortal(
    <div ref={bgRef} className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={panelRef} className={'modal' + (wide ? ' wide' : '') + (primary ? ' has-primary' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grab modal-grab" aria-hidden />
        <header className="card-h modal-h">
          <button type="button" className="modal-cancel" onClick={close}>{t('common.cancel')}</button>
          <h3>{title}</h3>
          {primary
            ? <button type="button" className="modal-primary" disabled={primary.disabled} onClick={firePrimary}>{primary.label}</button>
            : <span className="modal-h-spacer" aria-hidden />}
          <IconButton icon={X} className="ghost modal-x" label={t('common.close')} onClick={close} />
        </header>
        <div className="modal-body" ref={bodyRef}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export const IconButton = ({ icon: Icon, label, className = 'ghost', size = 16, ...p }) => (
  <button type="button" className={className + ' icon'} aria-label={label} title={label} {...p}><Icon size={size} /></button>
);

// Button with a leading icon.
export const Btn = ({ icon: Icon, children, className = '', ...p }) => (
  <button className={className + (Icon ? ' has-ic' : '')} {...p}>{Icon && <Icon size={15} />}{children && <span>{children}</span>}</button>
);

export const Field = ({ label, hint, children }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
);

// ---------- formatting (locale-aware) ----------
export function useFmt() {
  const { lang } = useI18n();
  return {
    dur: (ms) => (!ms ? '0 s' : ms >= 60000 ? (ms / 60000).toFixed(1).replace(/[.,]0$/, '') + ' min' : Math.round(ms / 1000) + ' s'),
    date: (iso) => (iso ? new Date(iso).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' }) : ''),
    ago: (t) => {
      if (!t) return '';
      const s = Math.round((Date.now() - new Date(t).getTime()) / 1000);
      if (s < 60) return s + ' s';
      if (s < 3600) return Math.round(s / 60) + ' min';
      if (s < 86400) return Math.round(s / 3600) + ' h';
      return Math.round(s / 86400) + ' d';
    },
    usd: (n) => {
      const v = Number(n) || 0;
      if (v > 0 && v < 0.0001) return '< $0.0001';
      return new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD', minimumFractionDigits: v >= 1 ? 2 : 4, maximumFractionDigits: v >= 1 ? 2 : 4 }).format(v);
    },
  };
}

// Light haptic tap (Android/Chrome; iOS Safari ignores navigator.vibrate). Respects reduced motion.
export function haptic(pattern = 8) {
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    navigator.vibrate?.(pattern);
  } catch { /* not supported */ }
}

// confirm(text, { danger }) -> Promise<boolean>. Rendered as an iOS-style action sheet:
// message + wide action button in one group, Cancel in a separate group below
// (bottom of the screen on phones, centered alert-like card on desktop).
const ConfirmCtx = createContext(() => Promise.resolve(false));
export const useConfirm = () => useContext(ConfirmCtx);
export function ConfirmProvider({ children }) {
  const t = useT();
  const [req, setReq] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const ask = useCallback((text, opts = {}) => new Promise((resolve) => {
    setLeaving(false);
    setReq({ text, danger: opts.danger !== false, label: opts.label, resolve });
  }), []);
  const close = useCallback((ok) => {
    if (!req || leaving) return;
    if (ok) haptic(req.danger ? [10, 30, 10] : 8);
    setLeaving(true);
    const done = () => { req.resolve(ok); setReq(null); setLeaving(false); };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) done(); else setTimeout(done, 200);
  }, [req, leaving]);
  useEffect(() => {
    if (!req) return undefined;
    const k = (e) => { if (e.key === 'Escape') close(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [req, close]);
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {req && (
        <div className={'asheet-bg' + (leaving ? ' leaving' : '')} onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
          <div className="asheet" role="alertdialog" aria-modal="true" aria-labelledby="asheet-msg">
            <div className="asheet-group">
              <p id="asheet-msg" className="asheet-msg">{req.text}</p>
              <button type="button" autoFocus className={'asheet-btn' + (req.danger ? ' destructive' : '')} onClick={() => close(true)}>{req.label || t('common.confirm')}</button>
            </div>
            <div className="asheet-group">
              <button type="button" className="asheet-btn cancel" onClick={() => close(false)}>{t('common.cancel')}</button>
            </div>
          </div>
        </div>
      )}
    </ConfirmCtx.Provider>
  );
}

// iOS-style page sheet: slides up from the bottom on phones, centered card on desktop.
export function Sheet({ title, onClose, children }) {
  const t = useT();
  const { bgRef, panelRef, close } = useSwipeDismiss(onClose, '.sheet-body');
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, [close]);
  return (
    <div ref={bgRef} className="sheet-bg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={panelRef} className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grab" aria-hidden />
        <header className="sheet-h">
          <h2>{title}</h2>
          <button type="button" className="sheet-close press" aria-label={t('common.close')} onClick={close}><X size={17} /></button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

// Catches render errors inside a screen so a single view failure never freezes the whole app.
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }
  componentDidCatch(error) {
    // Keep console visibility without crashing the whole tree
    console.error('[ErrorBoundary]', error);
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const msg = error?.message || String(error);
    return (
      <div className="page">
        <div className="errbox" role="alert">
          <AlertTriangle size={16} />
          <span className="grow">Erro nesta tela: {msg}</span>
          <button type="button" className="ghost small" onClick={() => this.setState({ error: null })}>
            <RotateCcw size={14} />Tentar novamente
          </button>
        </div>
      </div>
    );
  }
}
