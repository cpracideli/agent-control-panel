import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import {
  AVATAR_VIDEO_STATES,
  bridge,
  normalizeAvatarVideoState,
} from '../api.js';

const CROSSFADE_MS = 200;
const EMPTY_SLOT = Object.freeze({ url: null, state: null, ready: false });
const preloadedVideoUrls = new Set();

function isSaveDataEnabled() {
  try {
    const conn = navigator?.connection || navigator?.mozConnection || navigator?.webkitConnection;
    if (!conn) return false;
    if (conn.saveData) return true;
    const et = String(conn.effectiveType || '').toLowerCase();
    return et === 'slow-2g' || et === '2g';
  } catch {
    return false;
  }
}

export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    if (mq.addEventListener) {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  return reduced;
}

export default function BotAnimatedAvatar({
  bot,
  size = 56,
  state = 'idle',
  videoState: videoStateProp,
  play = true,
  preloadStates = false,
  reducedMotion,
  showStatusDot = false,
  className = '',
  ariaLabel,
}) {
  const osReduced = usePrefersReducedMotion();
  const isReduced = reducedMotion !== undefined ? Boolean(reducedMotion) : osReduced;
  const botId = bot?.id || '';
  const posterSrc = bot?.avatar || '';
  const requestedVideoState = normalizeAvatarVideoState(videoStateProp || state);

  const resolved = useMemo(
    () => bridge.resolveBotAvatarVideo(bot, requestedVideoState),
    [bot, requestedVideoState],
  );

  const [failedUrls, setFailedUrls] = useState(() => new Set());
  const [imgErr, setImgErr] = useState(false);
  const [slots, setSlots] = useState([EMPTY_SLOT, EMPTY_SLOT]);
  const [activeSlot, setActiveSlot] = useState(0);
  const [pendingSlot, setPendingSlot] = useState(null);
  const [exitingSlot, setExitingSlot] = useState(null);

  const wrapRef = useRef(null);
  const videoRefs = useRef([null, null]);
  const inViewRef = useRef(true);
  const prevBotIdRef = useRef(botId);
  const cleanupTimerRef = useRef(null);
  const rafRef = useRef(null);
  const promotingRef = useRef(new Set());
  const stateRef = useRef({ slots, activeSlot, pendingSlot, exitingSlot });
  stateRef.current = { slots, activeSlot, pendingSlot, exitingSlot };

  const clearTimers = useCallback(() => {
    if (cleanupTimerRef.current) {
      clearTimeout(cleanupTimerRef.current);
      cleanupTimerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    clearTimers();
    for (const v of videoRefs.current) {
      if (v) { try { v.pause(); } catch {} }
    }
  }, [clearTimers]);

  // Reset image error state when bot or poster changes.
  useEffect(() => {
    setImgErr(false);
  }, [botId, posterSrc]);

  // Reset per-bot video error history when bot changes.
  useEffect(() => {
    setFailedUrls(new Set());
    promotingRef.current.clear();
  }, [botId]);

  // Effective URL after accounting for runtime errors (state -> idle -> poster fallback).
  const { effectiveUrl, effectiveResolvedState } = useMemo(() => {
    const primaryUrl = resolved.url;
    if (primaryUrl && !failedUrls.has(primaryUrl)) {
      return { effectiveUrl: primaryUrl, effectiveResolvedState: resolved.resolvedState };
    }
    const idleUrl = resolved.urls.idle || null;
    if (idleUrl && !failedUrls.has(idleUrl)) {
      return { effectiveUrl: idleUrl, effectiveResolvedState: 'idle' };
    }
    return { effectiveUrl: null, effectiveResolvedState: null };
  }, [resolved, failedUrls]);

  const shouldUseVideo = Boolean(effectiveUrl && play && !isReduced);

  // Sync A/B video slots whenever bot, playback flag or effectiveUrl changes.
  useEffect(() => {
    const botChanged = prevBotIdRef.current !== botId;
    prevBotIdRef.current = botId;

    if (!shouldUseVideo || !effectiveUrl) {
      clearTimers();
      promotingRef.current.clear();
      for (const v of videoRefs.current) {
        if (v) { try { v.pause(); } catch {} }
      }
      setSlots((cur) => (cur[0].url || cur[1].url ? [EMPTY_SLOT, EMPTY_SLOT] : cur));
      setActiveSlot(0);
      setPendingSlot(null);
      setExitingSlot(null);
      return;
    }

    if (botChanged) {
      clearTimers();
      promotingRef.current.clear();
      for (const v of videoRefs.current) {
        if (v) { try { v.pause(); } catch {} }
      }
      setSlots([{ url: effectiveUrl, state: effectiveResolvedState, ready: false }, EMPTY_SLOT]);
      setActiveSlot(0);
      setPendingSlot(0);
      setExitingSlot(null);
      return;
    }

    const { slots: curSlots, activeSlot: curActive, pendingSlot: curPending } = stateRef.current;
    const activeData = curSlots[curActive] || EMPTY_SLOT;

    // Same effective URL is already active -> keep playing continuously with zero reload/cut.
    if (activeData.url === effectiveUrl) {
      if (curPending !== null && curPending !== curActive) {
        const pv = videoRefs.current[curPending];
        if (pv) { try { pv.pause(); } catch {} }
        promotingRef.current.delete(`${curPending}:${curSlots[curPending]?.url || ''}`);
        setSlots((prev) => prev.map((s, i) => (i === curPending ? EMPTY_SLOT : s)));
        setPendingSlot(null);
      }
      if (activeData.state !== effectiveResolvedState) {
        setSlots((prev) => prev.map((s, i) => (i === curActive ? { ...s, state: effectiveResolvedState } : s)));
      }
      return;
    }

    // No ready video playing yet -> load directly into the active slot (poster stays visible underneath).
    if (!activeData.url || !activeData.ready) {
      clearTimers();
      promotingRef.current.clear();
      const other = curActive === 0 ? 1 : 0;
      const ov = videoRefs.current[other];
      if (ov) { try { ov.pause(); } catch {} }
      setSlots((prev) => prev.map((_, i) => (
        i === curActive
          ? { url: effectiveUrl, state: effectiveResolvedState, ready: false }
          : EMPTY_SLOT
      )));
      setPendingSlot(curActive);
      setExitingSlot(null);
      return;
    }

    // Crossfade A/B: keep active slot playing while loading the next state in the inactive slot.
    const nextSlot = curActive === 0 ? 1 : 0;
    if (curSlots[nextSlot]?.url === effectiveUrl && curPending === nextSlot) {
      return;
    }
    if (cleanupTimerRef.current) {
      clearTimeout(cleanupTimerRef.current);
      cleanupTimerRef.current = null;
    }
    const nv = videoRefs.current[nextSlot];
    if (nv) { try { nv.pause(); } catch {} }
    promotingRef.current.delete(`${nextSlot}:${curSlots[nextSlot]?.url || ''}`);
    setExitingSlot((e) => (e === nextSlot ? null : e));
    setSlots((prev) => prev.map((s, i) => (
      i === nextSlot
        ? { url: effectiveUrl, state: effectiveResolvedState, ready: false }
        : s
    )));
    setPendingSlot(nextSlot);
  }, [botId, shouldUseVideo, effectiveUrl, effectiveResolvedState, clearTimers]);

  const canPlayNow = useCallback(() => (
    typeof document === 'undefined' || (document.visibilityState !== 'hidden' && inViewRef.current)
  ), []);

  const handleSlotReady = useCallback((slotIdx, slotUrl) => {
    const token = `${slotIdx}:${slotUrl}`;
    const curSlot = stateRef.current.slots[slotIdx];
    if (!curSlot || curSlot.url !== slotUrl || curSlot.ready) return;
    if (promotingRef.current.has(token)) return;
    promotingRef.current.add(token);

    const v = videoRefs.current[slotIdx];
    if (v) {
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
    }

    const commitPromote = () => {
      promotingRef.current.delete(token);
      const latest = stateRef.current;
      if (!latest.slots[slotIdx] || latest.slots[slotIdx].url !== slotUrl) return;
      const curActive = latest.activeSlot;
      if (slotIdx !== curActive) {
        const prevSlot = curActive;
        if (cleanupTimerRef.current) {
          clearTimeout(cleanupTimerRef.current);
          cleanupTimerRef.current = null;
        }
        setExitingSlot(prevSlot);
        setActiveSlot(slotIdx);
        setPendingSlot((p) => (p === slotIdx ? null : p));
        setSlots((prev) => prev.map((s, i) => (i === slotIdx ? { ...s, ready: true } : s)));
        cleanupTimerRef.current = setTimeout(() => {
          cleanupTimerRef.current = null;
          const prevVid = videoRefs.current[prevSlot];
          if (prevVid) { try { prevVid.pause(); } catch {} }
          setSlots((prev) => prev.map((s, i) => (i === prevSlot ? EMPTY_SLOT : s)));
          setExitingSlot((e) => (e === prevSlot ? null : e));
        }, CROSSFADE_MS + 40);
      } else {
        setPendingSlot((p) => (p === slotIdx ? null : p));
        setSlots((prev) => prev.map((s, i) => (i === slotIdx ? { ...s, ready: true } : s)));
      }
    };

    const schedulePromote = () => {
      if (v && !canPlayNow()) {
        try { v.pause(); } catch {}
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        commitPromote();
      } else {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          commitPromote();
        });
      }
    };

    if (v && canPlayNow()) {
      try {
        const p = v.play();
        if (p && typeof p.then === 'function') {
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(guard);
            schedulePromote();
          };
          const guard = setTimeout(done, 140);
          p.then(done, done);
          return;
        }
      } catch {}
    }
    schedulePromote();
  }, [canPlayNow]);

  // Catch instant cache hits where readyState >= 2 before React attaches event handlers.
  useEffect(() => {
    if (!shouldUseVideo) return;
    slots.forEach((slot, idx) => {
      if (!slot.url || slot.ready) return;
      const v = videoRefs.current[idx];
      if (v && v.readyState >= 2) {
        handleSlotReady(idx, slot.url);
      }
    });
  }, [shouldUseVideo, slots, handleSlotReady]);

  const handleSlotError = useCallback((slotIdx, slotUrl) => {
    promotingRef.current.delete(`${slotIdx}:${slotUrl}`);
    const v = videoRefs.current[slotIdx];
    if (v) { try { v.pause(); } catch {} }
    if (stateRef.current.pendingSlot === slotIdx) {
      setPendingSlot(null);
      setSlots((prev) => prev.map((s, i) => (i === slotIdx ? EMPTY_SLOT : s)));
    }
    setFailedUrls((prev) => {
      if (prev.has(slotUrl)) return prev;
      const next = new Set(prev);
      next.add(slotUrl);
      return next;
    });
  }, []);

  // Pause when off-screen or background tab; resume active/exiting slots when visible again.
  useEffect(() => {
    if (!shouldUseVideo) return undefined;

    const syncPlay = () => {
      const hidden = document.visibilityState === 'hidden' || !inViewRef.current;
      const { activeSlot: curActive, exitingSlot: curExiting, slots: curSlots } = stateRef.current;
      videoRefs.current.forEach((v, idx) => {
        if (!v || !curSlots[idx]?.url) return;
        v.muted = true;
        v.defaultMuted = true;
        v.playsInline = true;
        if (hidden) {
          try { v.pause(); } catch {}
        } else if (idx === curActive || idx === curExiting) {
          const p = v.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      });
    };

    syncPlay();
    document.addEventListener('visibilitychange', syncPlay);

    let io = null;
    if (typeof IntersectionObserver !== 'undefined' && wrapRef.current) {
      io = new IntersectionObserver((entries) => {
        const entry = entries[0];
        inViewRef.current = !entry || entry.isIntersecting;
        syncPlay();
      }, { threshold: 0.05 });
      io.observe(wrapRef.current);
    }

    return () => {
      document.removeEventListener('visibilitychange', syncPlay);
      if (io) io.disconnect();
      inViewRef.current = true;
    };
  }, [shouldUseVideo, botId]);

  // Lightweight sequential preload of available state videos for the active chat bot only.
  const preloadSignature = useMemo(() => {
    if (!preloadStates || !play || isReduced) return '';
    return AVATAR_VIDEO_STATES
      .map((st) => resolved.urls[st] || '')
      .filter(Boolean)
      .join('|');
  }, [preloadStates, play, isReduced, resolved.urls]);

  useEffect(() => {
    if (!preloadSignature || isSaveDataEnabled()) return undefined;
    const candidates = Array.from(new Set(preloadSignature.split('|').filter(Boolean)))
      .filter((u) => u !== effectiveUrl && !preloadedVideoUrls.has(u) && !failedUrls.has(u));
    if (!candidates.length) return undefined;

    const ctrl = new AbortController();
    let cancelled = false;
    let idleId = null;
    let timerId = null;

    const run = async () => {
      for (const url of candidates) {
        if (cancelled || ctrl.signal.aborted) return;
        if (preloadedVideoUrls.has(url)) continue;
        try {
          const r = await fetch(url, { credentials: 'same-origin', signal: ctrl.signal });
          if (r.ok) {
            await r.arrayBuffer();
            preloadedVideoUrls.add(url);
          }
        } catch {
          if (cancelled || ctrl.signal.aborted) return;
        }
      }
    };

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(() => { if (!cancelled) run(); }, { timeout: 600 });
    } else {
      timerId = setTimeout(() => { if (!cancelled) run(); }, 350);
    }

    return () => {
      cancelled = true;
      ctrl.abort();
      if (idleId !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [preloadSignature, botId, effectiveUrl, failedUrls]);

  const color = bot?.color || '#0a84ff';
  const hasPoster = Boolean(posterSrc && !imgErr);
  const mediaKind = shouldUseVideo ? 'video' : (hasPoster ? 'image' : 'icon');
  const activeReadyState = slots[activeSlot]?.ready ? slots[activeSlot].state : effectiveResolvedState;
  const isTransitioning = Boolean(pendingSlot !== null || exitingSlot !== null);

  return (
    <span
      ref={wrapRef}
      className={`muse-orb${size <= 40 ? ' sm' : ''}${className ? ' ' + className : ''}`}
      data-state={state}
      data-avatar-state={state}
      data-video-state={requestedVideoState}
      data-video-resolved-state={shouldUseVideo ? (activeReadyState || 'none') : 'none'}
      data-video-transitioning={isTransitioning ? '1' : '0'}
      data-media={mediaKind}
      style={{ '--orb-size': `${size}px`, '--muse-color': color }}
      aria-hidden={ariaLabel ? undefined : true}
      aria-label={ariaLabel || undefined}
    >
      <span className="muse-orb-aura" aria-hidden="true" />
      <span className="muse-orb-ring" aria-hidden="true" />
      <span className="muse-orb-orbital" aria-hidden="true" />
      <span className="muse-orb-media">
        {shouldUseVideo ? (
          <>
            {hasPoster ? (
              <img
                className="muse-orb-poster"
                src={posterSrc}
                alt=""
                aria-hidden="true"
                onError={() => setImgErr(true)}
              />
            ) : (
              <span className="muse-orb-fallback muse-orb-poster" aria-hidden="true">
                <Bot size={Math.max(14, Math.round(size * 0.46))} />
              </span>
            )}
            {slots.map((slot, idx) => {
              if (!slot.url) return null;
              const isActive = idx === activeSlot && slot.ready;
              const isExiting = idx === exitingSlot && !isActive;
              const role = isActive ? 'active' : (isExiting ? 'exiting' : 'pending');
              const cls = `muse-orb-video is-${role}`;
              return (
                <video
                  key={`slot-${idx}-${slot.url}`}
                  ref={(el) => { videoRefs.current[idx] = el; }}
                  className={cls}
                  data-slot={idx}
                  data-slot-role={role}
                  data-video-state={slot.state || ''}
                  src={slot.url}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  disablePictureInPicture
                  onLoadedData={() => handleSlotReady(idx, slot.url)}
                  onCanPlay={() => handleSlotReady(idx, slot.url)}
                  onError={() => handleSlotError(idx, slot.url)}
                />
              );
            })}
          </>
        ) : hasPoster ? (
          <img
            className="muse-orb-img"
            src={posterSrc}
            alt=""
            onError={() => setImgErr(true)}
          />
        ) : (
          <span className="muse-orb-fallback">
            <Bot size={Math.max(14, Math.round(size * 0.46))} />
          </span>
        )}
      </span>
      {showStatusDot && <span className="muse-orb-dot" aria-hidden="true" />}
    </span>
  );
}
