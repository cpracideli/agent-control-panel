import test from 'node:test';
import assert from 'node:assert/strict';
import { nextDockHideState } from './dockAutoHide.js';

test('chat: rolar para cima esconde apos limiar de 10px, rolar para baixo mostra, perto do fundo sempre visivel', () => {
  const base = { scrollHeight: 2000, clientHeight: 700, isChat: true };
  // maxScroll = 1300; perto do fundo (1250 -> distBottom=50 <= 80) sempre visivel
  let st = nextDockHideState(null, { ...base, scrollTop: 1250, hidden: false });
  assert.equal(st.nextHidden, false);

  // Sai da zona de 80px do fundo (1150 -> distBottom=150), ainda inicializando prev ou acumulando
  st = nextDockHideState(st, { ...base, scrollTop: 1150, hidden: st.nextHidden });
  assert.equal(st.nextHidden, true);

  // Pequeno jitter para baixo (< 10px) nao reabre a dock
  st = nextDockHideState(st, { ...base, scrollTop: 1156, hidden: st.nextHidden });
  assert.equal(st.nextHidden, true);

  // Mais 6px para baixo (acumulado 12px >= 10px) reabre a dock
  st = nextDockHideState(st, { ...base, scrollTop: 1162, hidden: st.nextHidden });
  assert.equal(st.nextHidden, false);

  // Sobe 15px -> esconde novamente
  st = nextDockHideState(st, { ...base, scrollTop: 1147, hidden: st.nextHidden });
  assert.equal(st.nextHidden, true);

  // Chega perto do fundo (distBottom = 60 <= 80) -> sempre mostra
  st = nextDockHideState(st, { ...base, scrollTop: 1240, hidden: st.nextHidden });
  assert.equal(st.nextHidden, false);
});

test('paginas comuns: rolar para baixo esconde, para cima mostra, topo (<40px) sempre visivel', () => {
  const base = { scrollHeight: 1800, clientHeight: 700, isChat: false };
  // Topo (< 40px) sempre visivel
  let st = nextDockHideState(null, { ...base, scrollTop: 20, hidden: false });
  assert.equal(st.nextHidden, false);

  // Desce alem de 40px (20 -> 55, delta = +35 >= 10) -> esconde
  st = nextDockHideState(st, { ...base, scrollTop: 55, hidden: st.nextHidden });
  assert.equal(st.nextHidden, true);

  // Sobe 5px (< 10px) -> continua escondida
  st = nextDockHideState(st, { ...base, scrollTop: 50, hidden: st.nextHidden });
  assert.equal(st.nextHidden, true);

  // Sobe mais 6px (total 11px >= 10px) -> mostra
  st = nextDockHideState(st, { ...base, scrollTop: 44, hidden: st.nextHidden });
  assert.equal(st.nextHidden, false);

  // Desce de novo -> esconde
  st = nextDockHideState(st, { ...base, scrollTop: 120, hidden: st.nextHidden });
  assert.equal(st.nextHidden, true);

  // Volta para o topo (< 40px) -> sempre mostra
  st = nextDockHideState(st, { ...base, scrollTop: 10, hidden: st.nextHidden });
  assert.equal(st.nextHidden, false);
});

test('pagina sem rolagem suficiente mantem dock sempre visivel', () => {
  const st = nextDockHideState(null, { scrollHeight: 710, clientHeight: 700, scrollTop: 10, isChat: false, hidden: true });
  assert.equal(st.nextHidden, false);
});
