// Native-feeling building blocks for phones: inset-grouped lists, swipe actions,
// detail sheets and header actions. Desktop keeps the original card layouts.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { Sheet, haptic } from './ui.jsx';
import { useT } from './i18n.jsx';
import { computeVelocity, rubberBand } from './lib/gestures.js';

const MOBILE_Q = '(max-width: 820px)';
export function useIsMobile() {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_Q).matches);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_Q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}

// Each screen in the navigation stack provides its own nav-bar slot (and whether it is the visible one).
export const ScreenCtx = createContext({ actionsEl: null, active: true });
export const useScreen = () => useContext(ScreenCtx);

// Renders its children into this screen's navigation bar on phones.
export function HeaderActions({ children }) {
  const mobile = useIsMobile();
  const { actionsEl } = useScreen();
  if (!mobile || !actionsEl) return null;
  return createPortal(children, actionsEl);
}

// Round "+" in the navigation bar. One item acts directly; several open a small action list.
export function AddButton({ items, label }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  const list = items.filter(Boolean);
  if (!list.length) return null;
  const tap = () => { haptic(8); if (list.length === 1) list[0].onClick(); else setOpen(true); };
  return (
    <>
      <button type="button" className="nav-round press icon" aria-label={label || list[0].label} title={label || list[0].label} onClick={tap} disabled={list.length === 1 && list[0].disabled}>
        <Plus size={20} />
      </button>
      {open && (
        <Sheet title={label || t('common.add')} onClose={() => setOpen(false)}>
          <div className="group">
            {list.map((it) => (
              <button key={it.label} type="button" className="group-row press" disabled={it.disabled} onClick={() => { setOpen(false); it.onClick(); }}>
                {it.icon && <span className="row-ic ic-plain"><it.icon size={17} /></span>}
                <span className="grow">{it.label}</span>
                <ChevronRight size={17} className="chev" />
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

export function ListGroup({ title, children, footer, className = '' }) {
  return (
    <section className={'nlist-section ' + className}>
      {title && <div className="group-label">{title}</div>}
      <div className="group nlist">{children}</div>
      {footer && <div className="nlist-foot muted small">{footer}</div>}
    </section>
  );
}

// Only one row shows its swipe actions at a time (like Mail).
const SWIPE_EVT = 'nlist-swipe-open';
const ACTION_W = 76;

/**
 * A list row: leading visual, title (+ badges), subtitle and a chevron. Tap opens the detail.
 * `swipe` = [{ icon, label, onClick, kind: 'danger' | 'accent' | 'muted' }] revealed by dragging left.
 * `onLongPress(rect)` is called after a ~450 ms press without movement (context menu).
 */
export function ListRow({ leading, title, badges, subtitle, trailing, onOpen, swipe = [], onLongPress, className = '' }) {
  const id = useRef(Math.random().toString(36).slice(2));
  const rowRef = useRef(null);
  const btnRef = useRef(null);
  const [isOpen, setOpen] = useState(false);
  const openRef = useRef(isOpen);
  openRef.current = isOpen;
  const max = swipe.length * ACTION_W;
  const maxRef = useRef(max);
  maxRef.current = max;
  const lpCbRef = useRef(onLongPress);
  lpCbRef.current = onLongPress;
  const st = useRef(null);

  useEffect(() => {
    const on = (e) => { if (e.detail !== id.current) setOpen(false); };
    window.addEventListener(SWIPE_EVT, on);
    return () => window.removeEventListener(SWIPE_EVT, on);
  }, []);

  const open = () => { setOpen(true); haptic(10); window.dispatchEvent(new CustomEvent(SWIPE_EVT, { detail: id.current })); };

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return undefined;
    const applyTransform = (x, dragging) => {
      const btn = btnRef.current;
      if (!btn) return;
      btn.style.transition = dragging ? 'none' : '';
      btn.style.transform = x ? `translateX(${x}px)` : '';
      el.classList.toggle('swiping', Boolean(x) || openRef.current);
    };
    const start = (e) => {
      if (e.touches.length !== 1) return;
      const p = e.touches[0];
      const curOpen = openRef.current;
      const curMax = maxRef.current;
      st.current = { x0: p.clientX, y0: p.clientY, base: curOpen ? -curMax : 0, pos: curOpen ? -curMax : 0, dragging: false, locked: false, moved: false, samples: [[p.clientX, e.timeStamp]] };
      if (lpCbRef.current) {
        st.current.lp = setTimeout(() => {
          const s = st.current;
          if (!s || s.moved) return;
          s.longPressed = true; haptic(12);
          lpCbRef.current?.(el.getBoundingClientRect());
        }, 450);
      }
    };
    const move = (e) => {
      const s = st.current;
      if (!s) return;
      const p = e.touches[0];
      const mx = p.clientX - s.x0, my = p.clientY - s.y0;
      if (Math.abs(mx) > 6 || Math.abs(my) > 6) { s.moved = true; clearTimeout(s.lp); }
      const curMax = maxRef.current;
      if (s.locked || !curMax) return;
      if (!s.dragging) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        if (Math.abs(my) > Math.abs(mx) || (!openRef.current && mx > 0)) { s.locked = true; return; }
        s.dragging = true;
        s.x0 = p.clientX;
      }
      if (e.cancelable) e.preventDefault();
      let next = s.base + (p.clientX - s.x0);
      if (next > 0) next = rubberBand(next, 90, 0.25);
      else if (next < -curMax) next = -curMax - rubberBand(-next - curMax, 120, 0.45);
      s.pos = next;
      s.samples.push([p.clientX, e.timeStamp]);
      if (s.samples.length > 8) s.samples.shift();
      applyTransform(next, true);
    };
    const end = (e) => {
      const s = st.current;
      st.current = null;
      if (!s) return;
      clearTimeout(s.lp);
      const curMax = maxRef.current;
      if (s.dragging) {
        const v = computeVelocity(s.samples, e.timeStamp, 100, 150); // negative = left (open)
        const shouldOpen = s.pos < -curMax * 0.45 || (v < -0.45 && s.pos < -18);
        const shouldClose = v > 0.45 && s.pos > -curMax + 18;
        const nextOpen = shouldClose ? false : shouldOpen;
        applyTransform(nextOpen ? -curMax : 0, false);
        if (nextOpen) { if (!openRef.current) open(); } else setOpen(false);
      }
      if (s.longPressed || s.dragging) {
        el.dataset.suppress = '1';
        setTimeout(() => { if (el) delete el.dataset.suppress; }, 350);
      }
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      clearTimeout(st.current?.lp);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);

  const click = (e) => {
    if (rowRef.current?.dataset.suppress) { e.preventDefault(); return; }
    if (isOpen) { setOpen(false); return; }
    onOpen?.();
  };
  return (
    <div ref={rowRef} className={'nrow-wrap ' + (isOpen ? 'swiping ' : '') + className}
      onContextMenu={onLongPress ? (e) => { e.preventDefault(); onLongPress(rowRef.current.getBoundingClientRect()); } : undefined}>
      {max > 0 && (
        <div className="nrow-actions" aria-hidden={!isOpen} style={{ width: max }}>
          {swipe.map((a) => (
            <button key={a.label} type="button" className={'nrow-act ' + (a.kind || 'accent')} disabled={a.disabled} aria-label={a.label}
              onClick={(e) => { e.stopPropagation(); setOpen(false); a.onClick(); }}>
              <a.icon size={19} /><span>{a.label}</span>
            </button>
          ))}
        </div>
      )}
      <button ref={btnRef} type="button" className="nrow press" onClick={click}
        style={{ transform: isOpen ? `translateX(${-max}px)` : undefined }}>
        {leading && <span className="nrow-lead">{leading}</span>}
        <span className="nrow-text">
          <span className="nrow-title"><b className="ellipsis">{title}</b>{badges}</span>
          {subtitle && <span className="nrow-sub">{subtitle}</span>}
        </span>
        {trailing}
        <ChevronRight size={17} className="chev" />
      </button>
    </div>
  );
}

/** Detail screen as a sheet: a header block, optional body and a list of actions. */
export function DetailSheet({ title, header, children, actions = [], onClose }) {
  return (
    <Sheet title={title} onClose={onClose}>
      {header && <div className="detail-head">{header}</div>}
      {children}
      {actions.filter(Boolean).length > 0 && (
        <div className="group detail-actions">
          {actions.filter(Boolean).map((a) => (
            <button key={a.label} type="button" className={'group-row press' + (a.kind === 'danger' ? ' danger-text' : '') + (a.kind === 'primary' ? ' primary-row' : '')}
              disabled={a.disabled} onClick={() => { onClose(); setTimeout(a.onClick, 0); }}>
              <span className={'row-ic ' + (a.kind === 'danger' ? 'ic-logout' : 'ic-plain')}><a.icon size={17} /></span>
              <span className="grow">{a.label}</span>
              {a.kind !== 'danger' && <ChevronRight size={17} className="chev" />}
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}

// ---------- context menu (long press) ----------
// openContextMenu({ rect, title, items: [{ icon, label, onClick, danger }] }) from anywhere;
// <ContextMenuHost /> (mounted once in App) renders it over a blurred backdrop, next to the pressed element.
const CTX_EVT = 'acp-context-menu';
let activeTouches = 0;
if (typeof window !== 'undefined') {
  const trackTouch = (e) => { activeTouches = e.touches?.length || 0; };
  window.addEventListener('touchstart', trackTouch, { capture: true, passive: true });
  window.addEventListener('touchend', trackTouch, { capture: true, passive: true });
  window.addEventListener('touchcancel', trackTouch, { capture: true, passive: true });
}
export function openContextMenu(menu) {
  haptic(12);
  window.dispatchEvent(new CustomEvent(CTX_EVT, { detail: { ...menu, fromTouch: menu?.fromTouch ?? activeTouches > 0 } }));
}

export function ContextMenuHost() {
  const [menu, setMenu] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const panelRef = useRef(null);
  const openedAt = useRef(0);
  const armed = useRef(true);
  const armTimer = useRef(null);
  const [pos, setPos] = useState(null);
  useEffect(() => {
    const on = (e) => {
      clearTimeout(armTimer.current);
      openedAt.current = Date.now();
      armed.current = !e.detail?.fromTouch;
      setLeaving(false);
      setPos(null);
      setMenu(e.detail);
    };
    window.addEventListener(CTX_EVT, on);
    return () => { window.removeEventListener(CTX_EVT, on); clearTimeout(armTimer.current); };
  }, []);
  useEffect(() => {
    if (!menu || armed.current) return undefined;
    const armLater = () => {
      clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => { armed.current = true; }, 420);
    };
    if (activeTouches === 0) armLater();
    window.addEventListener('touchend', armLater, true);
    window.addEventListener('touchcancel', armLater, true);
    return () => {
      window.removeEventListener('touchend', armLater, true);
      window.removeEventListener('touchcancel', armLater, true);
    };
  }, [menu]);
  useEffect(() => {
    if (!menu) return undefined;
    const k = (e) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  useEffect(() => {
    // place the menu below the pressed element when there's room, otherwise above it
    if (!menu || !panelRef.current) return;
    const r = menu.rect || { top: window.innerHeight / 2, bottom: window.innerHeight / 2, left: 16, right: window.innerWidth - 16 };
    const h = panelRef.current.offsetHeight, w = panelRef.current.offsetWidth;
    const vh = window.visualViewport?.height || window.innerHeight, vw = window.innerWidth;
    let top = r.bottom + 8;
    if (top + h > vh - 12) top = Math.max(12, r.top - h - 8);
    if (top + h > vh - 12) top = Math.max(12, vh - h - 12);
    const left = Math.min(Math.max(12, (r.left + r.right) / 2 - w / 2), vw - w - 12);
    setPos({ top, left, origin: top < r.top ? 'bottom' : 'top' });
  }, [menu]);
  // the finger lifting at the end of the long press must not dismiss the menu or trigger an item beneath it
  const armNow = () => { clearTimeout(armTimer.current); armed.current = true; };
  const close = (fromBackdrop) => { if (leaving || (fromBackdrop === true && Date.now() - openedAt.current < 450)) return; setLeaving(true); setTimeout(() => { setMenu(null); setLeaving(false); }, 160); };
  if (!menu) return null;
  return createPortal(
    <div className={'ctx-bg' + (leaving ? ' leaving' : '')}
      onMouseDown={(e) => { if (e.target === e.currentTarget && armed.current) close(true); }}
      onTouchStart={(e) => { if (e.target === e.currentTarget && e.touches.length === 1) { armNow(); close(true); } }}>
      <div ref={panelRef} className="ctx-menu" role="menu" aria-label={menu.title || ''} onTouchStart={armNow}
        style={pos ? { top: pos.top, left: pos.left, transformOrigin: pos.origin + ' center' } : { visibility: 'hidden' }}>
        {menu.title && <div className="ctx-title">{menu.title}</div>}
        {menu.items.filter(Boolean).map((it) => (
          <button key={it.label} type="button" role="menuitem" className={'ctx-item' + (it.danger ? ' danger' : '')} disabled={it.disabled}
            onClick={(e) => { if (!armed.current) { e.preventDefault(); e.stopPropagation(); return; } close(); setTimeout(it.onClick, 0); }}>
            <span className="grow">{it.label}</span>{it.icon && <it.icon size={18} />}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

// Long-press handlers for any element (touch: ~450 ms still; mouse: right click).
export function useLongPress(cb, ms = 450) {
  const st = useRef(null);
  const fired = useRef(0);
  const cancel = () => { if (st.current) { clearTimeout(st.current.t); st.current = null; } };
  return {
    onTouchStart: (e) => {
      if (e.touches.length !== 1) return;
      const p = e.touches[0], el = e.currentTarget;
      st.current = { x: p.clientX, y: p.clientY, t: setTimeout(() => { st.current = null; fired.current = Date.now(); window.getSelection?.()?.removeAllRanges(); cb(el.getBoundingClientRect(), el); }, ms) };
    },
    onTouchMove: (e) => { const s = st.current; if (!s) return; const p = e.touches[0]; if (Math.abs(p.clientX - s.x) > 8 || Math.abs(p.clientY - s.y) > 8) cancel(); },
    onTouchEnd: cancel,
    onTouchCancel: cancel,
    onContextMenu: (e) => { if (e.target.closest?.('a, input, textarea')) return; e.preventDefault(); cancel(); fired.current = Date.now(); cb(e.currentTarget.getBoundingClientRect(), e.currentTarget); },
    // the tap that ends a long press must not also act as a click
    onClickCapture: (e) => { if (Date.now() - fired.current < 600) { e.preventDefault(); e.stopPropagation(); } },
  };
}

// A <button> that also opens a context menu on long press.
export function LongPressButton({ onLongPress, children, ...props }) {
  const lp = useLongPress((rect, el) => onLongPress(rect, el));
  return <button type="button" {...props} {...lp}>{children}</button>;
}

// Disclosure row: a chevron that rotates and content that slides open (replaces <details>).
// `open` is the initial state and re-opens it when it turns true (e.g. a delegation starts running).
export function Disclosure({ summary, children, open: openProp = false, className = '', summaryClassName = '' }) {
  const [open, setOpen] = useState(Boolean(openProp));
  useEffect(() => { if (openProp) setOpen(true); }, [openProp]);
  return (
    <div className={'disc ' + className + (open ? ' open' : '')}>
      <button type="button" className={'disc-sum ' + summaryClassName} aria-expanded={open} onClick={() => { haptic(6); setOpen((o) => !o); }}>
        <ChevronRight size={15} className="disc-chev" aria-hidden />
        <span className="disc-label">{summary}</span>
      </button>
      <div className="disc-body" aria-hidden={!open}>
        <div className="disc-inner">{children}</div>
      </div>
    </div>
  );
}

// ---------- pull to refresh ----------
// Drag down while the screen is at the top: the content follows with resistance, a spinner appears,
// and past the threshold releasing revalidates every useLoad on screen (refreshAll), with a haptic tick.
export function PullToRefresh({ enabled, onRefresh, scrollEl }) {
  const t = useT();
  const [state, setState] = useState({ y: 0, phase: 'idle' }); // idle | pull | ready | loading | done
  const ref = useRef(state);
  ref.current = state;
  useEffect(() => {
    const main = scrollEl;
    if (!main || !enabled) return undefined;
    const TH = 72;
    let s = null;
    const set = (v) => { ref.current = v; setState(v); };
    let off;
    const paint = (y) => {
      clearTimeout(off);
      main.style.setProperty('--ptr', y + 'px');
      if (y > 0) main.classList.add('ptr-on'); else off = setTimeout(() => main.classList.remove('ptr-on'), 420);
    };
    const start = (e) => {
      if (e.touches.length !== 1 || main.scrollTop > 0 || ref.current.phase === 'loading') { s = null; return; }
      if (e.target.closest?.('.sheet-bg, .modal-bg, .ctx-bg, .nrow-wrap.swiping, input, textarea, select')) { s = null; return; }
      s = { y0: e.touches[0].clientY, x0: e.touches[0].clientX, active: false, ready: false };
    };
    const move = (e) => {
      if (!s) return;
      const dy = e.touches[0].clientY - s.y0, dx = e.touches[0].clientX - s.x0;
      if (!s.active) {
        if (dy < 8 || Math.abs(dx) > dy || main.scrollTop > 0) { if (dy < -4 || Math.abs(dx) > 10) s = null; return; }
        s.active = true; s.y0 = e.touches[0].clientY; main.classList.add('ptr-dragging');
      }
      if (e.cancelable) e.preventDefault();
      const y = Math.max(0, e.touches[0].clientY - s.y0);
      const eased = Math.min(140, y * 0.5 + Math.sqrt(y) * 2); // rubber band
      const ready = eased >= TH;
      if (ready !== s.ready) { s.ready = ready; if (ready) haptic(10); }
      paint(eased);
      set({ y: eased, phase: ready ? 'ready' : 'pull' });
    };
    const end = async () => {
      if (!s) return;
      const g = s; s = null;
      main.classList.remove('ptr-dragging');
      if (!g.active) return;
      if (!g.ready) { paint(0); set({ y: 0, phase: 'idle' }); return; }
      paint(56); set({ y: 56, phase: 'loading' });
      const t0 = Date.now();
      try { await onRefresh(); } finally {
        await new Promise((r) => setTimeout(r, Math.max(0, 600 - (Date.now() - t0))));
        haptic(6); paint(0); set({ y: 0, phase: 'idle' });
      }
    };
    main.addEventListener('touchstart', start, { passive: true });
    main.addEventListener('touchmove', move, { passive: false });
    main.addEventListener('touchend', end);
    main.addEventListener('touchcancel', end);
    return () => {
      main.removeEventListener('touchstart', start); main.removeEventListener('touchmove', move);
      main.removeEventListener('touchend', end); main.removeEventListener('touchcancel', end);
      clearTimeout(off); main.style.removeProperty('--ptr'); main.classList.remove('ptr-dragging', 'ptr-on');
    };
  }, [enabled, onRefresh, scrollEl]);
  if (!enabled || state.phase === 'idle') return null;
  const p = Math.min(1, state.y / 72);
  return (
    <div className={'ptr ptr-' + state.phase} aria-live="polite" aria-label={state.phase === 'loading' ? t('ptr.loading') : state.phase === 'ready' ? t('ptr.release') : t('ptr.pull')}>
      <span className="ptr-spinner" style={{ opacity: p, transform: state.phase === 'loading' ? undefined : `rotate(${p * 270}deg) scale(${0.6 + p * 0.4})` }} />
    </div>
  );
}

/**
 * Settings-style row for dashboards: tinted icon, label (+ subtitle), value on the right and an optional
 * chevron. With onClick it is a button (action row); `kind="danger"` / `"accent"` colors the label.
 */
export function Row({ icon: Icon, tint = 'ic-plain', label, sub, value, onClick, chevron, kind, disabled, children, className = '' }) {
  const inner = (
    <>
      {Icon && <span className={'row-ic ' + tint}><Icon size={17} /></span>}
      <span className="grow vrow-text">
        <span className="vrow-label">{label}</span>
        {sub && <small className="muted vrow-sub">{sub}</small>}
      </span>
      {value != null && value !== false && <span className="vrow-value">{value}</span>}
      {children}
      {chevron && <ChevronRight size={17} className="chev" />}
    </>
  );
  const cls = 'group-row vrow' + (kind ? ' vrow-' + kind : '') + (onClick ? ' press' : '') + (className ? ' ' + className : '');
  return onClick
    ? <button type="button" className={cls} disabled={disabled} onClick={onClick}>{inner}</button>
    : <div className={cls}>{inner}</div>;
}
