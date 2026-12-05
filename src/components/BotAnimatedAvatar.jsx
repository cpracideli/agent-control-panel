import { useEffect, useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import { bridge } from '../api.js';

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
  play = true,
  reducedMotion,
  showStatusDot = false,
  className = '',
  ariaLabel,
}) {
  const osReduced = usePrefersReducedMotion();
  const isReduced = reducedMotion !== undefined ? Boolean(reducedMotion) : osReduced;
  const videoUrl = bridge.botAvatarVideoUrl(bot);
  const posterSrc = bot?.avatar || '';
  const [videoErr, setVideoErr] = useState(false);
  const [imgErr, setImgErr] = useState(false);
  const wrapRef = useRef(null);
  const videoRef = useRef(null);
  const inViewRef = useRef(true);

  useEffect(() => {
    setVideoErr(false);
  }, [bot?.id, videoUrl]);

  useEffect(() => {
    setImgErr(false);
  }, [bot?.id, posterSrc]);

  const shouldUseVideo = Boolean(videoUrl && play && !isReduced && !videoErr);

  // Manage autoplay reliability (iOS Safari / PWA) and pause when off-screen or background tab.
  useEffect(() => {
    const v = videoRef.current;
    if (!shouldUseVideo || !v) return undefined;
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;

    const syncPlay = () => {
      if (!videoRef.current) return;
      if (document.visibilityState === 'hidden' || !inViewRef.current) {
        try { videoRef.current.pause(); } catch {}
      } else {
        const p = videoRef.current.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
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
  }, [shouldUseVideo, videoUrl, bot?.id]);

  const color = bot?.color || '#0a84ff';
  const hasPoster = Boolean(posterSrc && !imgErr);
  const mediaKind = shouldUseVideo ? 'video' : (hasPoster ? 'image' : 'icon');
  const videoKey = `${bot?.id || 'bot'}:${videoUrl || ''}`;

  return (
    <span
      ref={wrapRef}
      className={`muse-orb${size <= 40 ? ' sm' : ''}${className ? ' ' + className : ''}`}
      data-state={state}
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
          <video
            key={videoKey}
            ref={videoRef}
            className="muse-orb-video"
            src={videoUrl}
            poster={hasPoster ? posterSrc : undefined}
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            disablePictureInPicture
            onError={() => setVideoErr(true)}
          />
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
