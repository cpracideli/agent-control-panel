// Deep links por aba: #/board/ID, #/bots/ID, #/skills/SLUG, #/memory/<tab>/<item>...
// O App troca de aba via hashchange ou via evento acp:navigate (que usa replaceState e NÃO dispara hashchange),
// então as páginas escutam os dois para abrir o item alvo mesmo já estando montadas.
import { useEffect, useRef, useState } from 'react';

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Segmentos depois de #/<page>/ (decodificados). [] quando o hash é de outra aba ou não tem item. */
export function hashItemParts(page, raw = typeof window !== 'undefined' ? window.location.hash : '') {
  const m = /^#\/?([^/?#]+)((?:\/[^?#]*)?)/.exec(String(raw || ''));
  if (!m || m[1] !== page) return [];
  return m[2].split('/').filter(Boolean).map(decode);
}

export const itemHash = (page, ...parts) => '#/' + page + parts.filter(Boolean).map((p) => '/' + encodeURIComponent(p)).join('');

/** Troca o hash sem gerar entrada nova no histórico nem disparar hashchange. */
export function replaceHash(hash) {
  if (typeof window === 'undefined' || window.location.hash === hash) return;
  window.history.replaceState(window.history.state, '', hash);
}

/**
 * Retorna [parts, clear]: parts = segmentos do item pedido no hash da aba `page` (ou null quando nada foi pedido).
 * Cada navegação nova gera um array novo, então dá para reagir mesmo pedindo o mesmo item duas vezes.
 * clear() consome o pedido (a página chama depois de abrir o item).
 * onLeave (opcional) roda quando o hash vai para OUTRA aba: as páginas ficam montadas na pilha de navegação,
 * então o detalhe aberto (modal/sheet fixo) precisa fechar para não cobrir a aba nova.
 */
export function useHashItem(page, onLeave) {
  const leaveRef = useRef(onLeave);
  leaveRef.current = onLeave;
  const [req, setReq] = useState(() => {
    const p = hashItemParts(page);
    return p.length ? p : null;
  });
  useEffect(() => {
    const sync = (raw) => {
      const p = hashItemParts(page, raw);
      if (p.length) setReq(p);
      else if (!new RegExp('^#/?' + page + '(?:$|[/?#])').test(String(raw || ''))) leaveRef.current?.();
    };
    const onHash = () => sync(window.location.hash);
    const onNav = (e) => {
      const d = e?.detail;
      if (d?.hash) sync(String(d.hash));
      else if (d?.chatId) sync('#/chat/' + encodeURIComponent(String(d.chatId).replace(/^web:/, '')));
    };
    const onRoute = (e) => sync(e?.detail?.hash ?? window.location.hash);
    window.addEventListener('hashchange', onHash);
    window.addEventListener('acp:navigate', onNav);
    window.addEventListener('acp:route', onRoute);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('acp:navigate', onNav);
      window.removeEventListener('acp:route', onRoute);
    };
  }, [page]);
  return [req, () => setReq(null)];
}
