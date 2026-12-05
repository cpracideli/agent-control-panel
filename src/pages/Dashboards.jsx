import { useEffect, useRef, useState } from 'react';
import { LayoutTemplate, Code, Copy, Database, ExternalLink, FileCode2, Globe, History, Lock, Monitor, MoreHorizontal, Plus, RefreshCw, RotateCcw, Save, Search, Smartphone, Sparkles, Trash2, X } from 'lucide-react';
import { api, bridge } from '../api.js';
import { useT } from '../i18n.jsx';
import { Badge, Btn, ErrorBox, Field, IconButton, Modal, Sheet, Skeleton, useAction, useConfirm, useFmt, useLoad, useToast } from '../ui.jsx';
import { AddButton, HeaderActions, ListGroup, ListRow, openContextMenu, useIsMobile } from '../native.jsx';
import { docLink } from '../viewer.jsx';
import TemplateGallery from './PageTemplates.jsx';
import { BotSelect } from './Bots.jsx';

const MINI_APP_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Checklist Interativo</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 20px; background: #0b0d12; color: #f8fafc; }
  .wrap { max-width: 560px; margin: 0 auto; }
  h1 { margin: 0 0 12px; font-size: 22px; }
  .row { display: flex; gap: 8px; margin-bottom: 14px; }
  input { flex: 1; padding: 10px 12px; border-radius: 10px; border: 1px solid #334155; background: #161a24; color: #f8fafc; font-size: 16px; }
  button { padding: 10px 14px; border-radius: 10px; border: 0; background: #0a84ff; color: #fff; font-weight: 600; cursor: pointer; }
  .item { display: flex; align-items: center; gap: 10px; background: #161a24; padding: 11px 14px; border-radius: 12px; margin-bottom: 8px; }
  .done { text-decoration: line-through; opacity: .55; }
  .del { background: transparent; color: #f87171; padding: 4px 8px; margin-left: auto; }
</style>
</head>
<body>
<div class="wrap">
  <h1>✅ Lista Interativa (Mini-App)</h1>
  <div class="row"><input id="inp" placeholder="Adicionar item..." /><button id="add">Adicionar</button></div>
  <div id="list">Carregando...</div>
</div>
<script>
  let state = { items: [] };
  const listEl = document.getElementById('list');
  const inp = document.getElementById('inp');
  async function save() { if (window.PageData) await window.PageData.set(state); render(); }
  function render() {
    listEl.innerHTML = '';
    if (!state.items.length) { listEl.innerHTML = '<p style="opacity:.6">Nenhum item ainda.</p>'; return; }
    state.items.forEach((it, idx) => {
      const d = document.createElement('div'); d.className = 'item';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!it.done; cb.style.flex = '0';
      cb.onchange = () => { state.items[idx].done = cb.checked; save(); };
      const sp = document.createElement('span'); sp.textContent = it.text; if (it.done) sp.className = 'done';
      const rm = document.createElement('button'); rm.className = 'del'; rm.textContent = '✕';
      rm.onclick = () => { state.items.splice(idx, 1); save(); };
      d.append(cb, sp, rm); listEl.appendChild(d);
    });
  }
  document.getElementById('add').onclick = () => { const v = inp.value.trim(); if (!v) return; state.items.push({ text: v, done: false }); inp.value = ''; save(); };
  inp.onkeydown = (e) => { if (e.key === 'Enter') document.getElementById('add').click(); };
  (window.PageData ? window.PageData.get() : Promise.resolve({})).then((d) => { if (d && Array.isArray(d.items)) state = d; render(); }).catch(render);
</script>
</body>
</html>`;

function PageDataModal({ page, onClose, onSaved }) {
  const toast = useToast();
  const ld = useLoad(() => bridge.pageData(page.id), [page.id]);
  const [raw, setRaw] = useState('');
  const [busy, run] = useAction();
  useEffect(() => {
    if (ld.data !== undefined && ld.data !== null) setRaw(JSON.stringify(ld.data, null, 2));
  }, [ld.data]);
  const save = async () => {
    let parsed;
    try { parsed = JSON.parse(raw || '{}'); } catch { return toast('JSON inválido', 'err'); }
    const r = await run('save', () => bridge.setPageData(page.id, parsed), 'Dados do Mini-App salvos');
    if (r) { onSaved?.(); onClose(); }
  };
  return (
    <Modal title={'Dados persistentes — ' + page.title} onClose={onClose} wide>
      <div className="stack">
        <p className="muted small" style={{ margin: 0 }}>
          Estado JSON salvo no SQLite e acessível via <code className="mono">window.PageData</code> dentro da página (e em <code className="mono">/p/{page.id}/TOKEN/data</code> se pública).
        </p>
        <ErrorBox error={ld.error} onRetry={() => ld.reload()} />
        <textarea rows={14} className="mono" value={raw} onChange={(e) => setRaw(e.target.value)} />
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>Cancelar</button>
          <Btn icon={Save} disabled={busy === 'save' || ld.loading} onClick={save}>Salvar JSON</Btn>
        </div>
      </div>
    </Modal>
  );
}

const SAMPLE_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Dashboard</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 24px; background: #0f172a; color: #f8fafc; }
  h1 { margin: 0 0 8px; font-size: 24px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; margin-top: 18px; }
  .card { background: #1e293b; border-radius: 14px; padding: 16px; }
  .val { font-size: 28px; font-weight: 700; color: #38bdf8; margin-top: 4px; }
</style>
</head>
<body>
  <h1>Painel Resumo</h1>
  <div class="grid">
    <div class="card"><div>Total</div><div class="val">128</div></div>
    <div class="card"><div>Status</div><div class="val">Ativo</div></div>
  </div>
</body>
</html>`;

function publicUrlOf(p) {
  if (!p?.public || !p?.shareToken) return '';
  return window.location.origin + '/p/' + encodeURIComponent(p.id) + '/' + encodeURIComponent(p.shareToken);
}

function PageForm({ initial, bots, onClose, onSaved }) {
  const t = useT();
  const editing = Boolean(initial?.id);
  const full = useLoad(() => (editing ? bridge.page(initial.id) : Promise.resolve(null)), [initial?.id]);
  const [f, setF] = useState({
    title: initial?.title || '',
    description: initial?.description || '',
    bot: initial?.bot || 'default',
    public: Boolean(initial?.public),
    html: initial?.html || (editing ? null : SAMPLE_HTML),
  });
  const [busy, run] = useAction();
  const htmlVal = f.html ?? full.data?.html ?? '';
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const body = { title: f.title.trim(), description: f.description, bot: f.bot, public: Boolean(f.public), html: htmlVal };
    const r = editing
      ? await run('save', () => bridge.patchPage(initial.id, body), t('pg.saved'))
      : await run('save', () => bridge.addPage(body), t('pg.created'));
    if (r) { onSaved(r); onClose(); }
  };

  return (
    <Modal title={editing ? t('pg.editTitle', { n: initial.title }) : t('pg.newTitle')} onClose={onClose} wide>
      <form className="stack" onSubmit={submit}>
        <ErrorBox error={full.error} onRetry={() => full.reload()} />
        <div className="form-grid">
          <Field label={t('pg.name')}><input required autoFocus={!editing} value={f.title} onChange={set('title')} placeholder={t('pg.namePh')} maxLength={120} /></Field>
          <Field label={t('bots.label')}><BotSelect bots={bots || []} value={f.bot} onChange={(bot) => setF((cur) => ({ ...cur, bot }))} label={t('bots.label')} /></Field>
        </div>
        <Field label={t('pg.desc')}><input value={f.description} onChange={set('description')} placeholder={t('pg.descPh')} maxLength={300} /></Field>
        <label className="check">
          <input type="checkbox" checked={f.public} onChange={(e) => setF({ ...f, public: e.target.checked })} />
          <span><b>{t('pg.public')}</b> — {t('pg.publicHint')}</span>
        </label>
        <Field label={t('pg.html')}>
          <textarea rows={14} className="mono" required value={htmlVal} onChange={(e) => setF({ ...f, html: e.target.value })} />
        </Field>
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button disabled={busy === 'save' || (editing && full.loading)}>{t('common.save')}</button>
        </div>
      </form>
    </Modal>
  );
}

function PageHistoryModal({ page, onClose, onRestored }) {
  const t = useT();
  const f = useFmt();
  const full = useLoad(() => bridge.page(page.id), [page.id]);
  const [busy, run] = useAction();
  const list = (full.data?.history || page.history || []).slice().reverse();
  return (
    <Modal title={t('pg.historyTitle', { n: page.title })} onClose={onClose} wide>
      <ErrorBox error={full.error} onRetry={() => full.reload()} />
      {!list.length && <p className="muted">{t('bots.historyNone')}</p>}
      {list.map((h) => (
        <div key={h.at} className="list-row wrap">
          <div className="grow">
            <div className="row wrap"><b>{f.date(h.at)}</b>{h.title && <Badge>{h.title}</Badge>}</div>
            <pre className="history-preview">{(h.html || '').slice(0, 600)}</pre>
          </div>
          <Btn icon={RotateCcw} className="ghost small" disabled={busy === h.at}
            onClick={async () => {
              const r = await run(h.at, () => bridge.restorePage(page.id, h.at), t('pg.restored'));
              if (r) { onRestored(); onClose(); }
            }}>{t('bots.restore')}</Btn>
        </div>
      ))}
    </Modal>
  );
}

function hashPageId() {
  const m = /^#\/(?:dashboards|pages)\/([^/?#]+)/.exec(window.location.hash || '');
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

const PG_FILTERS = [['all', 'Todas'], ['mini', 'Mini-Apps'], ['pub', 'Públicas']];

function PageIcon({ p, size = 15 }) {
  return <span className={'pg-ic' + (p.hasData ? ' mini' : '')}>{p.hasData ? <Sparkles size={size} /> : <FileCode2 size={size} />}</span>;
}

// Barra de ações de uma página — mesmo conjunto no desktop (prévia) e no mobile (sheet).
function PageActions({ p, mobile, busy, onData, onEdit, onHistory, onTogglePublic, onDelete, onCopy }) {
  const t = useT();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !menuRef.current?.contains(e.target)) setMenu(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [menu]);
  const pubUrl = publicUrlOf(p);
  const tab = <a className={'btn ghost small press' + (mobile ? '' : ' icon')} aria-label="Abrir em nova aba" title="Abrir em nova aba" {...docLink(bridge.pageRawUrl(p.id), p.title, 'text/html')}><ExternalLink size={15} />{mobile && ' Nova aba'}</a>;
  if (mobile) {
    return (
      <div className="pg-m-actbar">
        {pubUrl && <Btn icon={Copy} className="small" onClick={onCopy}>Copiar link</Btn>}
        <Btn icon={Database} className="ghost small" onClick={onData}>Dados</Btn>
        <Btn icon={Code} className="ghost small" onClick={onEdit}>Editar</Btn>
        <Btn icon={p.public ? Lock : Globe} className="ghost small" disabled={busy === 'pub' + p.id} onClick={onTogglePublic}>{p.public ? 'Tornar privada' : 'Publicar'}</Btn>
        {tab}
        <Btn icon={History} className="ghost small" disabled={!p.history?.length && !p.revisions} onClick={onHistory}>Histórico</Btn>
        <Btn icon={Trash2} className="ghost small danger-text" onClick={onDelete}>{t('common.remove')}</Btn>
      </div>
    );
  }
  return (
    <div className="pg-prev-acts">
      <Btn icon={Database} className="ghost small" onClick={onData}>Dados</Btn>
      <Btn icon={Code} className="ghost small" onClick={onEdit}>Editar</Btn>
      {pubUrl
        ? <Btn icon={Copy} className="small" onClick={onCopy}>Link</Btn>
        : <Btn icon={Globe} className="ghost small" disabled={busy === 'pub' + p.id} onClick={onTogglePublic}>Publicar</Btn>}
      {tab}
      <span className="pg-more-wrap" ref={menuRef}>
        <IconButton icon={MoreHorizontal} label={t('pg.more')} onClick={() => setMenu((v) => !v)} />
        {menu && (
          <div className="pg-more-menu pg-more-down">
            <button type="button" className="pg-menu-item" disabled={busy === 'pub' + p.id} onClick={() => { setMenu(false); onTogglePublic(); }}>
              {p.public ? <Lock size={14} /> : <Globe size={14} />}<span>{p.public ? 'Tornar privada' : 'Tornar pública'}</span>
            </button>
            <button type="button" className="pg-menu-item" onClick={() => { setMenu(false); onHistory(); }}>
              <History size={14} /><span>Histórico</span>
            </button>
            <button type="button" className="pg-menu-item danger-text" onClick={() => { setMenu(false); onDelete(); }}>
              <Trash2 size={14} /><span>{t('common.remove')}</span>
            </button>
          </div>
        )}
      </span>
    </div>
  );
}

// Prévia sandbox: o HTML vem de /api/page-preview/ID com o PageData trocado por postMessage (ver server.js);
// aqui o pai atende só GET/PUT/PATCH em /pages/<id>/data da própria página.
function PreviewFrame({ p, narrow, rev, onData }) {
  const ref = useRef(null);
  const onDataRef = useRef(onData);
  onDataRef.current = onData;
  const src = '/api/page-preview/' + encodeURIComponent(p.id) + '?v=' + encodeURIComponent(p.updated || '') + '-' + rev;
  useEffect(() => {
    const path = '/bridge/pages/' + encodeURIComponent(p.id) + '/data';
    const on = async (e) => {
      const win = ref.current?.contentWindow;
      const d = e.data;
      if (!win || e.source !== win || !d || d.type !== 'pagedata-req') return;
      const reply = (o) => win.postMessage({ type: 'pagedata-res', rid: d.rid, ...o }, '*');
      const m = String(d.method || '').toUpperCase();
      try {
        if (!['GET', 'PUT', 'PATCH'].includes(m)) throw new Error('método inválido');
        const data = m === 'GET' ? await api('GET', path, undefined, {}) : await api(m, path, d.body && typeof d.body === 'object' ? d.body : {});
        reply({ ok: true, data });
        if (m !== 'GET') onDataRef.current?.();
      } catch (err) { reply({ ok: false, error: err.message, status: err.status || 0 }); }
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [p.id]);
  return (
    <div className={'pg-canvas' + (narrow ? ' narrow' : '')}>
      <iframe ref={ref} key={src} src={src} title={'Prévia: ' + p.title} className="page-frame" sandbox="allow-scripts allow-forms allow-popups" />
    </div>
  );
}

export default function Dashboards() {
  const t = useT();
  const f = useFmt();
  const toast = useToast();
  const confirm = useConfirm();
  const mobile = useIsMobile();
  const pages = useLoad(() => bridge.pages(), [], { interval: 20000, cacheKey: '/bridge/pages' });
  const bots = useLoad(() => bridge.bots(), [], { cacheKey: '/bridge/bots' });
  const [form, setForm] = useState(null);
  const [history, setHistory] = useState(null);
  const [dataModal, setDataModal] = useState(null);
  const [gallery, setGallery] = useState(false);
  const [busy, run] = useAction();
  const [q, setQ] = useState('');
  const [flt, setFlt] = useState('all');
  const [selId, setSelId] = useState('');
  const [sheetId, setSheetId] = useState('');
  const [narrow, setNarrow] = useState(false);
  const [rev, setRev] = useState(0);
  const all = Array.isArray(pages.data) ? pages.data : [];
  const ql = q.trim().toLowerCase();
  const list = all.filter((p) => {
    if (flt === 'mini' && !p.hasData) return false;
    if (flt === 'pub' && !p.public) return false;
    if (ql && !`${p.title} ${p.description || ''} ${p.botName || ''} ${p.bot || ''} ${p.id}`.toLowerCase().includes(ql)) return false;
    return true;
  });
  const sel = list.find((p) => p.id === selId) || list[0] || null;
  const sheetPage = all.find((p) => p.id === sheetId) || null;

  // Deep link: #/dashboards/ID (ou #/pages/ID, normalizado no App) abre a Página direto na prévia.
  const [linkedId, setLinkedId] = useState(hashPageId);
  useEffect(() => {
    const onHash = () => setLinkedId(hashPageId());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    if (!linkedId || !pages.data) return;
    const found = pages.data.find((p) => p.id === linkedId);
    if (found) {
      setQ(''); setFlt('all'); setSelId(found.id);
      if (mobile) setSheetId(found.id);
    } else toast(t('pg.notFound'), 'err');
    setLinkedId('');
  }, [linkedId, pages.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const select = (p) => {
    setSelId(p.id);
    if (mobile) setSheetId(p.id);
    const h = '#/dashboards/' + encodeURIComponent(p.id);
    if (window.location.hash !== h) window.history.replaceState(window.history.state, '', h);
  };
  const closeSheet = () => {
    setSheetId('');
    if (hashPageId()) window.history.replaceState(window.history.state, '', '#/dashboards');
  };
  const reload = () => pages.reload(true);
  const actionsFor = (p) => ({
    busy,
    onData: () => setDataModal(p),
    onEdit: () => setForm(p),
    onHistory: () => setHistory(p),
    onCopy: () => { navigator.clipboard?.writeText(publicUrlOf(p)); toast(t('common.copied')); },
    onTogglePublic: () => run('pub' + p.id, () => bridge.patchPage(p.id, { public: !p.public }), p.public ? 'Página agora é privada' : 'Página publicada').then(reload),
    onDelete: async () => {
      if (await confirm(t('pg.removeConfirm', { n: p.title }))) {
        const r = await run('d' + p.id, () => bridge.deletePage(p.id), t('common.removed'));
        if (r !== undefined) { if (sheetId === p.id) closeSheet(); reload(); }
      }
    },
  });
  const newMini = () => setForm({ title: 'Lista Interativa', description: 'Mini-App com estado persistente via window.PageData', html: MINI_APP_HTML });
  const modals = (
    <>
      {form && <PageForm initial={form} bots={bots.data} onClose={() => setForm(null)} onSaved={(r) => { reload(); setRev((n) => n + 1); if (r?.id) setSelId(r.id); }} />}
      {gallery && <TemplateGallery bots={bots.data || []} onClose={() => setGallery(false)} onCreated={reload} />}
      {history && <PageHistoryModal page={history} onClose={() => setHistory(null)} onRestored={() => { reload(); setRev((n) => n + 1); }} />}
      {dataModal && <PageDataModal page={dataModal} onClose={() => setDataModal(null)} onSaved={() => { reload(); setRev((n) => n + 1); }} />}
    </>
  );
  const search = (
    <label className="pg-search">
      <Search size={15} />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar páginas e mini-apps…" aria-label="Buscar páginas e mini-apps" />
      {q && <button type="button" className="ghost small icon press" aria-label="Limpar busca" onClick={() => setQ('')}><X size={14} /></button>}
    </label>
  );
  const chips = (
    <div className="pg-chips" role="tablist" aria-label="Filtrar páginas">
      {PG_FILTERS.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={flt === k} className={'pg-chip press' + (flt === k ? ' on' : '')} onClick={() => setFlt(k)}>
          {l}{k === 'all' ? ` (${all.length})` : ''}
        </button>
      ))}
    </div>
  );
  const emptyList = pages.data && (
    <div className="pg-empty">
      <b>{all.length ? 'Nenhuma página encontrada' : t('pg.none')}</b>
      {all.length > 0 && <button type="button" className="ghost small press" onClick={() => { setQ(''); setFlt('all'); }}>Limpar filtro</button>}
    </div>
  );

  if (mobile) {
    return (
      <div className="page page-list pg-mobile">
        <HeaderActions>
          <AddButton label={t('pg.new')} items={[
            { icon: Plus, label: t('pg.new'), onClick: () => setForm({}) },
            { icon: Sparkles, label: 'Novo Mini-App', onClick: newMini },
            { icon: LayoutTemplate, label: 'Modelos', onClick: () => setGallery(true) },
          ]} />
        </HeaderActions>
        <ErrorBox error={pages.error} onRetry={() => pages.reload()} />
        <div className="pg-m-top">{search}{chips}</div>
        {!pages.data && pages.loading && <Skeleton rows={4} />}
        {list.length > 0 ? (
          <ListGroup>
            {list.map((p) => (
              <ListRow key={p.id} leading={<PageIcon p={p} size={17} />} title={p.title}
                badges={p.hasData ? <Badge kind="ok">App</Badge> : null}
                subtitle={[p.botName || p.bot, f.ago(p.updated), p.public ? t('pg.publicBadge') : t('pg.privateBadge')].filter(Boolean).join(' · ')}
                onOpen={() => select(p)}
                onLongPress={(rect) => { const a = actionsFor(p); openContextMenu({ rect, title: p.title, items: [
                  { icon: Database, label: 'Dados', onClick: a.onData },
                  { icon: Code, label: t('common.edit'), onClick: a.onEdit },
                  { icon: p.public ? Lock : Globe, label: p.public ? 'Tornar privada' : 'Publicar', onClick: a.onTogglePublic },
                  { icon: Trash2, label: t('common.remove'), danger: true, onClick: a.onDelete },
                ] }); }} />
            ))}
          </ListGroup>
        ) : emptyList}
        {sheetPage && (
          <Sheet title={sheetPage.title} onClose={closeSheet}>
            <div className="pg-m-sheet">
              <div className="pg-meta muted small">
                {[sheetPage.botName || sheetPage.bot, t('pg.revs', { n: sheetPage.revisions || 1 }), f.ago(sheetPage.updated), sheetPage.public ? t('pg.publicBadge') : t('pg.privateBadge')].filter(Boolean).join(' · ')}
              </div>
              {sheetPage.description && <p className="small" style={{ margin: 0 }}>{sheetPage.description}</p>}
              <div className="pg-m-frame"><PreviewFrame p={sheetPage} rev={rev} /></div>
              <PageActions p={sheetPage} mobile {...actionsFor(sheetPage)} />
            </div>
          </Sheet>
        )}
        {modals}
      </div>
    );
  }

  return (
    <div className="page page-wide pg-page">
      <ErrorBox error={pages.error} onRetry={() => pages.reload()} />
      <header className="pg-head">
        <h2>Páginas e Mini-Apps <span className="hj-pill">{all.length}</span></h2>
        <span className="grow" />
        <Btn icon={LayoutTemplate} className="ghost small" onClick={() => setGallery(true)}>Modelos</Btn>
        <Btn icon={Sparkles} className="ghost small" onClick={newMini}>Novo Mini-App</Btn>
        <Btn icon={Plus} className="small" onClick={() => setForm({})}>{t('pg.new')}</Btn>
      </header>
      <div className="pg-split">
        <aside className="pg-list" aria-label="Lista de páginas">
          <div className="pg-list-top">{search}{chips}</div>
          <div className="pg-items">
            {!pages.data && pages.loading && <Skeleton rows={5} />}
            {list.map((p) => (
              <button key={p.id} type="button" className={'pg-item press' + (sel?.id === p.id ? ' on' : '')} aria-current={sel?.id === p.id ? 'true' : undefined} onClick={() => select(p)}>
                <span className="pg-item-h"><PageIcon p={p} /><b className="ellipsis">{p.title}</b></span>
                <span className="pg-item-desc ellipsis">{p.description || '/' + p.id}</span>
                <span className="pg-item-meta">
                  <Badge kind={p.public ? 'ok' : 'muted'}>{p.public ? t('pg.publicBadge') : t('pg.privateBadge')}</Badge>
                  {p.hasData && <Badge kind="accent">Mini-App</Badge>}
                  <span className="grow" />
                  <span className="muted">{f.ago(p.updated)}</span>
                </span>
              </button>
            ))}
            {!list.length && emptyList}
          </div>
        </aside>
        <section className="pg-prev" aria-label="Prévia rápida">
          {sel ? (
            <>
              <div className="pg-prev-bar">
                <div className="grow pg-min">
                  <div className="pg-prev-title"><b className="ellipsis">{sel.title}</b><span className="hj-pill">{t('pg.revs', { n: sel.revisions || 1 })}</span></div>
                  <div className="muted small mono ellipsis">/p/{sel.id} · {sel.botName || sel.bot} · {Math.max(1, Math.round((sel.size || 0) / 1024))} KB</div>
                </div>
                <div className="seg" role="group" aria-label="Largura da prévia">
                  <button type="button" className={!narrow ? 'on' : ''} aria-pressed={!narrow} title="Prévia Desktop" aria-label="Prévia Desktop" onClick={() => setNarrow(false)}><Monitor size={14} /></button>
                  <button type="button" className={narrow ? 'on' : ''} aria-pressed={narrow} title="Prévia Mobile 390px" aria-label="Prévia Mobile 390px" onClick={() => setNarrow(true)}><Smartphone size={14} /></button>
                </div>
                <PageActions p={sel} {...actionsFor(sel)} />
              </div>
              <div className="pg-prev-stage">
                <div className="pg-prev-chrome"><span className="hj-live"><i aria-hidden />Prévia ao vivo</span><span className="muted small grow">{narrow ? '390px (Mobile)' : 'Desktop'}</span>
                  <IconButton icon={RefreshCw} label="Recarregar prévia" onClick={() => setRev((n) => n + 1)} /></div>
                <PreviewFrame p={sel} narrow={narrow} rev={rev} />
              </div>
            </>
          ) : (
            <div className="pg-empty big"><FileCode2 size={22} /><b>{all.length ? 'Selecione uma página' : t('pg.none')}</b></div>
          )}
        </section>
      </div>
      {modals}
    </div>
  );
}
