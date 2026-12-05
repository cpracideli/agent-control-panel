import { useEffect, useRef, useState } from 'react';
import { Bot, Brain, Check, Copy, Download, History, LayoutGrid, List, MessageSquare, Pencil, Plus, RotateCcw, Search, ShieldCheck, Sparkles, Star, Trash2, Upload, Wand2, X } from 'lucide-react';
import { bridge } from '../api.js';
import { useT } from '../i18n.jsx';
import { Badge, Btn, Card, ErrorBox, Field, IconButton, Modal, Skeleton, useAction, useConfirm, useFmt, useLoad, useToast } from '../ui.jsx';
import { hashItemParts, itemHash, replaceHash, useHashItem } from '../lib/deepLink.js';
import { AddButton, DetailSheet, Disclosure, HeaderActions, ListGroup, ListRow, openContextMenu, useIsMobile } from '../native.jsx';
import BotAnimatedAvatar from '../components/BotAnimatedAvatar.jsx';

const COLORS = ['#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#bf5af2', '#64d2ff', '#ffd60a', '#8e8e93'];
const AUTO_OPTS = [['', 'Herdar'], ['on', 'Ligado'], ['off', 'Desligado']];
// Chip discreto quando o bot sobrescreve o /auto global (nada quando ambos herdam).
export function botAutoChip(b) {
  const tr = b?.autoTier || '', pr = b?.autoProvider || '';
  if (!tr && !pr) return null;
  if (tr === pr) return tr === 'on' ? 'Auto: ligado' : 'Auto: fixo';
  const part = (v, name) => v === 'on' ? name + ' auto' : v === 'off' ? name + ' fixo' : null;
  return [part(tr, 'Modelo'), part(pr, 'Provedor')].filter(Boolean).join(' · ');
}
const EMOJIS = ['🤖', '🔎', '📊', '✍️', '💼', '🧑‍💻', '📅', '💰', '🏠', '❤️', '🎯', '✨'];

export function BotAvatar({ bot, size = 40, className = '' }) {
  const [imgErr, setImgErr] = useState(false);
  useEffect(() => { setImgErr(false); }, [bot?.avatar]);
  return (
    <span className={'bot-avatar' + (className ? ' ' + className : '')} style={{ width: size, height: size, fontSize: size * 0.5, background: (bot?.color || '#8e8e93') + '33', borderColor: (bot?.color || '#8e8e93') + '66' }} aria-hidden>
      {bot?.avatar && !imgErr ? <img src={bot.avatar} alt="" onError={() => setImgErr(true)} /> : (bot?.emoji || <Bot size={size * 0.5} />)}
    </span>
  );
}

export function BotSelect({ bots = [], value, onChange, label, emptyLabel, emptyValue = '', emptyBot, className = '' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const selected = bots.find((bot) => bot.id === value);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  const choose = (id) => { setOpen(false); if (id !== value) onChange(id); };
  return (
    <div className={'bot-picker bot-select' + (className ? ' ' + className : '')} ref={ref}>
      <button type="button" className="bot-picker-btn" aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {selected ? <BotAvatar bot={selected} size={20} /> : emptyBot ? <BotAvatar bot={emptyBot} size={20} /> : <Bot size={16} />}
        <span className="ellipsis">{selected?.name || emptyLabel || ''}</span>
      </button>
      {open && (
        <ul className="bot-picker-menu" role="listbox" aria-label={label}>
          {emptyLabel && (
            <li role="option" aria-selected={value === emptyValue}>
            <button type="button" className={'bot-picker-item' + (value === emptyValue ? ' on' : '')} onClick={() => choose(emptyValue)}>
              {emptyBot ? <BotAvatar bot={emptyBot} size={24} /> : <Bot size={16} />}<span className="grow ellipsis">{emptyLabel}</span>{value === emptyValue && <Check size={15} className="bot-picker-chk" />}
              </button>
            </li>
          )}
          {bots.map((bot) => (
            <li key={bot.id} role="option" aria-selected={bot.id === value}>
              <button type="button" className={'bot-picker-item' + (bot.id === value ? ' on' : '')} onClick={() => choose(bot.id)}>
                <BotAvatar bot={bot} size={24} /><span className="grow ellipsis">{bot.name}</span>{bot.id === value && <Check size={15} className="bot-picker-chk" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function resizeAvatar(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size; canvas.height = size;
        const ctx = canvas.getContext('2d');
        const min = Math.min(img.width, img.height);
        const sx = (img.width - min) / 2, sy = (img.height - min) / 2;
        ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function BotForm({ initial, defaultBot, providers, mcpNames, onClose, onSaved }) {
  const t = useT();
  const toast = useToast();
  const editing = Boolean(initial?.id);
  const [f, setF] = useState({ name: '', emoji: '✨', avatar: '', color: COLORS[0], description: '', instructions: '', provider: '', model: '', effort: '', agyModel: '', agyEffort: '', dsModel: '', memory: 'own', approvalMode: 'auto', allowRules: '', blockRules: '', policyEnforce: false, sandboxed: false, mcp: null, ...initial, autoTier: initial?.autoTier || '', autoProvider: initial?.autoProvider || '' });
  const [avatarHint, setAvatarHint] = useState('');
  const [autoGenAvatar, setAutoGenAvatar] = useState(!editing && !initial?.avatar);
  const [genBusy, setGenBusy] = useState(false);
  const [busy, run] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pickAvatar = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await resizeAvatar(file);
    setF((cur) => ({ ...cur, avatar: dataUrl }));
    setAutoGenAvatar(false);
    e.target.value = '';
  };
  const generateAvatar = async () => {
    if (genBusy) return;
    setGenBusy(true);
    try {
      const payload = { name: f.name.trim() || 'Bot', description: f.description, instructions: f.instructions, color: f.color, emoji: f.emoji, hint: avatarHint.trim() };
      const r = editing
        ? await bridge.generateBotAvatarFor(f.id, { ...payload, save: false })
        : await bridge.generateBotAvatar(payload);
      if (r?.avatar) {
        setF((cur) => ({ ...cur, avatar: r.avatar }));
        setAutoGenAvatar(false);
        toast(t('bots.avatarGenerated'));
      }
    } catch (e) {
      toast(e.message || t('bots.avatarGenError'), 'err');
    } finally {
      setGenBusy(false);
    }
  };
  const provs = providers?.providers || [];
  const effProvider = f.provider || (!initial?.isDefault && defaultBot?.provider) || providers?.defaultProvider || 'claude';
  const agy = effProvider === 'antigravity';
  const ds = effProvider === 'deepseek';
  const prov = provs.find((p) => p.id === effProvider) || provs[0];
  const agyModel = agy && prov?.models.find((m) => m.id === f.agyModel);
  const dsModelVal = f.dsModel || f.model;
  const efforts = agy ? (agyModel ? agyModel.efforts : []) : (prov?.efforts || []);
  const limited = Array.isArray(f.mcp);
  const toggleMcp = (n) => setF({ ...f, mcp: f.mcp.includes(n) ? f.mcp.filter((x) => x !== n) : [...f.mcp, n] });
  const submit = async (e) => {
    e.preventDefault();
    const body = { name: f.name.trim(), emoji: f.emoji, avatar: f.avatar || '', color: f.color, description: f.description, instructions: f.instructions,
      provider: f.provider, model: agy ? '' : (ds ? dsModelVal : f.model), effort: agy ? '' : f.effort, agyModel: agy ? f.agyModel : '', agyEffort: agy ? f.agyEffort : '', dsModel: ds ? dsModelVal : '', memory: f.memory,
      approvalMode: f.approvalMode || 'auto', allowRules: f.allowRules || '', blockRules: f.blockRules || '', policyEnforce: Boolean(f.policyEnforce), sandboxed: Boolean(f.sandboxed), mcp: f.mcp, autoTier: f.autoTier || '', autoProvider: f.autoProvider || '' };
    const r = editing ? await run('save', () => bridge.patchBot(f.id, body), t('bots.saved')) : await run('save', () => bridge.addBot(body), t('bots.created'));
    if (r) {
      if (!editing && !f.avatar && autoGenAvatar && r.id) {
        bridge.generateBotAvatarFor(r.id, { async: true, hint: avatarHint.trim() })
          .then(() => toast(t('bots.avatarBgStarted')))
          .catch(() => {});
      }
      onSaved(r);
      onClose();
    }
  };
  return (
    <Modal title={editing ? t('bots.editTitle', { n: initial.name }) : t('bots.newTitle')} onClose={onClose} wide>
      <form className="stack" onSubmit={submit}>
        <div className="form-grid">
          <Field label={t('bots.name')}><input required autoFocus={!editing} value={f.name} onChange={set('name')} placeholder={t('bots.namePh')} maxLength={40} /></Field>
          <Field label={t('bots.emoji')}>
            <div className="stack">
              <div className="row wrap">
                <span className="bot-avatar-preview">
                  <BotAvatar bot={f} size={42} />
                  {genBusy && <span className="bot-avatar-gen-spin" aria-label={t('bots.avatarGenerating')}><span className="spin" /></span>}
                </span>
                <label className="btn ghost small" style={{ cursor: 'pointer' }}>
                  {t('bots.uploadImg')}
                  <input type="file" accept="image/*" hidden onChange={pickAvatar} />
                </label>
                <Btn icon={Wand2} type="button" className="small" disabled={genBusy} onClick={generateAvatar}>
                  {genBusy ? t('bots.avatarGenerating') : (f.avatar ? t('bots.avatarRegen') : t('bots.avatarGenAi'))}
                </Btn>
                {f.avatar && <button type="button" className="ghost small" onClick={() => setF({ ...f, avatar: '' })}>{t('bots.removeImg')}</button>}
              </div>
              <input value={avatarHint} onChange={(e) => setAvatarHint(e.target.value)} maxLength={140} placeholder={t('bots.avatarHintPh')} />
              {!editing && !f.avatar && (
                <label className="check small">
                  <input type="checkbox" checked={autoGenAvatar} onChange={(e) => setAutoGenAvatar(e.target.checked)} />
                  <span>{t('bots.avatarAutoGen')}</span>
                </label>
              )}
              <div className="row wrap emoji-pick">
                <input className="emoji-input" value={f.emoji} onChange={set('emoji')} maxLength={8} aria-label={t('bots.emoji')} />
                {EMOJIS.map((x) => <button type="button" key={x} className={'ghost small' + (f.emoji === x ? ' on' : '')} onClick={() => setF({ ...f, emoji: x, avatar: '' })}>{x}</button>)}
              </div>
            </div>
          </Field>
          <Field label={t('bots.color')}>
            <div className="row wrap">{COLORS.map((c) => <button type="button" key={c} className={'color-dot' + (f.color === c ? ' on' : '')} style={{ background: c }} aria-label={c} onClick={() => setF({ ...f, color: c })} />)}</div>
          </Field>
        </div>
        <Field label={t('bots.description')} hint={t('bots.descriptionHint')}><input value={f.description} onChange={set('description')} maxLength={300} placeholder={t('bots.descriptionPh')} /></Field>
        <Field label={t('bots.instructions')} hint={t('bots.instructionsHint')}>
          <textarea rows={9} value={f.instructions} onChange={set('instructions')} placeholder={t('bots.instructionsPh')} />
        </Field>
        <div className="form-grid">
          <Field label={t('chat.provider')}>
            <select value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value, model: '', effort: '', agyModel: '', agyEffort: '', dsModel: '' })}>
              <option value="">{t('bots.inherit')}</option>
              {provs.map((p) => <option key={p.id} value={p.id} disabled={!p.installed}>{p.name}</option>)}
            </select>
          </Field>
          <Field label={t('chat.model')}>
            <select value={agy ? f.agyModel : (ds ? dsModelVal : f.model)} onChange={(e) => setF(agy ? { ...f, agyModel: e.target.value, agyEffort: '' } : ds ? { ...f, dsModel: e.target.value, model: e.target.value } : { ...f, model: e.target.value })}>
              <option value="">{t('bots.inherit')}</option>
              {(prov?.models || []).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
          {efforts.length > 0 && (
            <Field label={t('chat.effort')}>
              <select value={agy ? f.agyEffort : f.effort} onChange={(e) => setF(agy ? { ...f, agyEffort: e.target.value } : { ...f, effort: e.target.value })}>
                <option value="">{t('bots.inherit')}</option>
                {efforts.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </Field>
          )}
          <Field label={t('bots.memory')} hint={t('bots.memoryHint')}>
            <select value={f.memory} onChange={set('memory')}><option value="own">{t('bots.memOwn')}</option><option value="shared">{t('bots.memShared')}</option></select>
          </Field>
          <Field label={t('bots.approval')} hint={t('bots.approvalHint')}>
            <select value={f.approvalMode || 'auto'} onChange={set('approvalMode')}>
              <option value="auto">{t('bots.appAuto')}</option>
              <option value="when_asked">Só quando eu pedir</option>
              <option value="ask">{t('bots.appAsk')}</option>
              <option value="handoff">Passar para mim (Handoff)</option>
              <option value="never">{t('bots.appNever')}</option>
            </select>
          </Field>
        </div>
        <div className="bot-auto">
          <b className="with-ic"><Wand2 size={14} /> Roteamento Automático (/auto)</b>
          <span className="muted small">Herdar segue as Configurações. Ligado/Desligado vale só para este bot; a trava da conversa tem prioridade.</span>
          <div className="bot-auto-grid">
            {[['autoTier', 'Modelo automático'], ['autoProvider', 'Provedor automático']].map(([k, label]) => (
              <div key={k} className="bot-auto-row">
                <span className="small">{label}</span>
                <div className="seg" role="radiogroup" aria-label={label}>
                  {AUTO_OPTS.map(([v, l]) => (
                    <button type="button" key={v || 'inherit'} role="radio" aria-checked={(f[k] || '') === v} className={(f[k] || '') === v ? 'on' : ''} onClick={() => setF({ ...f, [k]: v })}>{l}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        <Disclosure className="trigger-box" summary={<b className="with-ic"><ShieldCheck size={14} /> {t('bots.rulesTitle')}</b>}>
          <div className="stack" style={{ marginTop: 10 }}>
            <label className="check">
              <input type="checkbox" checked={Boolean(f.policyEnforce)} onChange={(e) => setF({ ...f, policyEnforce: e.target.checked })} />
              <span><b>Aplicar regras no servidor (PreToolUse)</b> · Valida ferramentas fora do prompt do modelo</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={Boolean(f.sandboxed)} onChange={(e) => setF({ ...f, sandboxed: e.target.checked })} />
              <span><b>Sandbox isolado (chaves fora do ambiente)</b> · Remove tokens sensíveis do env e bloqueia leitura direta de arquivos do Cofre</span>
            </label>
            <div className="form-grid">
              <Field label={t('bots.allowRules')}><textarea rows={3} value={f.allowRules || ''} onChange={set('allowRules')} placeholder={t('bots.allowPh')} /></Field>
              <Field label={t('bots.blockRules')}><textarea rows={3} value={f.blockRules || ''} onChange={set('blockRules')} placeholder={t('bots.blockPh')} /></Field>
            </div>
          </div>
        </Disclosure>
        <Field label={t('bots.mcp')} hint={agy ? t('bots.mcpAgy') : t('bots.mcpHint')}>
          <div className="stack">
            <div className="seg">
              <button type="button" className={!limited ? 'on' : ''} onClick={() => setF({ ...f, mcp: null })}>{t('bots.mcpAll')}</button>
              <button type="button" className={limited ? 'on' : ''} onClick={() => setF({ ...f, mcp: limited ? f.mcp : [] })}>{t('bots.mcpSome')}</button>
            </div>
            {limited && (
              <div className="row wrap">
                {!mcpNames.length && <span className="muted small">{t('bots.mcpNone')}</span>}
                {mcpNames.map((n) => (
                  <label key={n} className="check chip-check"><input type="checkbox" checked={f.mcp.includes(n)} onChange={() => toggleMcp(n)} />{n}</label>
                ))}
              </div>
            )}
          </div>
        </Field>
        <div className="row end"><button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button><button disabled={busy === 'save'}>{t('common.save')}</button></div>
      </form>
    </Modal>
  );
}

function MemoryModal({ bot, onClose }) {
  const t = useT();
  const mem = useLoad(() => bridge.botMemory(bot.id), [bot.id]);
  const [text, setText] = useState(null);
  const [busy, run] = useAction();
  const value = text ?? mem.data?.content ?? '';
  const save = async () => { if (await run('save', () => bridge.saveBotMemory(bot.id, value), t('mem.saved'))) onClose(); };
  return (
    <Modal title={t('bots.memoryTitle', { n: bot.name })} onClose={onClose} wide>
      <div className="stack">
        <ErrorBox error={mem.error} onRetry={() => mem.reload()} />
        <p className="muted small">{t('bots.memoryHelp')}{mem.data?.file && <> <span className="mono">{mem.data.file}</span></>}</p>
        <textarea rows={14} className="mono" value={value} onChange={(e) => setText(e.target.value)} placeholder={t('bots.memoryPh')} />
        <div className="row between"><span className="muted small">{t('bots.bytes', { n: new Blob([value]).size })}</span>
          <div className="row"><button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button><button disabled={busy === 'save' || mem.loading} onClick={save}>{t('common.save')}</button></div>
        </div>
      </div>
    </Modal>
  );
}

function HistoryModal({ bot, onClose, onRestored }) {
  const t = useT();
  const f = useFmt();
  const [busy, run] = useAction();
  const list = (bot.history || []).slice().reverse();
  return (
    <Modal title={t('bots.historyTitle', { n: bot.name })} onClose={onClose} wide>
      {!list.length && <p className="muted">{t('bots.historyNone')}</p>}
      {list.map((h) => (
        <div key={h.at} className="list-row wrap">
          <div className="grow">
            <div className="row wrap"><b>{f.date(h.at)}</b><Badge>{t('bots.via.' + (h.via || 'panel'))}</Badge></div>
            <pre className="history-preview">{h.instructions || t('common.empty')}</pre>
          </div>
          <Btn icon={RotateCcw} className="ghost small" disabled={busy === h.at} onClick={async () => { const r = await run(h.at, () => bridge.restoreBot(bot.id, h.at), t('bots.restored')); if (r) { onRestored(); onClose(); } }}>{t('bots.restore')}</Btn>
        </div>
      ))}
    </Modal>
  );
}

const GROK_EXPORT_PROMPT = `Export your complete configuration as a single JSON object (format "grok-bot-export") without any passwords, API keys, or private personal data. Include:
{
  "format": "grok-bot-export",
  "name": "...",
  "description": "...",
  "instructions": "...",
  "rules": ["..."],
  "skills": [{ "name": "...", "description": "...", "steps": "..." }],
  "routines": [{ "name": "...", "cron": "...", "trigger": "...", "prompt": "..." }]
}
Reply with only the JSON block.`;

function TemplatesModal({ onClose, onCreated }) {
  const t = useT();
  const tpls = useLoad(() => bridge.botTemplates(), []);
  const [busy, run] = useAction();
  const useTpl = async (tpl) => {
    const r = await run(tpl.id, () => bridge.botFromTemplate(tpl.id), t('bots.tplCreated'));
    if (r) { onCreated(r); onClose(); }
  };
  return (
    <Modal title={t('bots.tplTitle')} onClose={onClose} wide>
      <ErrorBox error={tpls.error} onRetry={() => tpls.reload()} />
      <p className="muted small" style={{ marginTop: 0 }}>{t('bots.tplIntro')}</p>
      <div className="bot-grid">
        {(tpls.data || []).map((tpl) => (
          <div key={tpl.id} className="bot-card">
            <div className="row">
              <BotAvatar bot={tpl} size={40} />
              <div className="grow">
                <b>{tpl.name}</b>
                <div className="muted small ellipsis-2">{tpl.description}</div>
              </div>
            </div>
            {tpl.example && <pre className="history-preview" style={{ maxHeight: 82 }}>{tpl.example}</pre>}
            <div className="row wrap bot-badges">
              {tpl.skill && <span className="chip">+ 1 skill</span>}
              {tpl.routine && <span className="chip">+ 1 rotina pausada</span>}
              {tpl.approvalMode && <span className="chip">{t('bots.app.' + tpl.approvalMode)}</span>}
            </div>
            <Btn icon={Plus} className="small block" disabled={busy === tpl.id} onClick={() => useTpl(tpl)}>{t('bots.tplUse')}</Btn>
          </div>
        ))}
      </div>
    </Modal>
  );
}

function ImportBotModal({ onClose, onImported }) {
  const t = useT();
  const toast = useToast();
  const [tab, setTab] = useState('grok');
  const [text, setText] = useState('');
  const [busy, run] = useAction();
  const onFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result || ''));
    reader.readAsText(f);
    e.target.value = '';
  };
  const submit = async (e) => {
    e.preventDefault();
    const r = await run('imp', () => bridge.botImport(text), t('bots.imported'));
    if (r) { onImported(r); onClose(); }
  };
  return (
    <Modal title={t('bots.importTitle')} onClose={onClose} wide>
      <form className="stack" onSubmit={submit}>
        <div className="seg">
          <button type="button" className={tab === 'grok' ? 'on' : ''} onClick={() => setTab('grok')}>{t('bots.importGrok')}</button>
          <button type="button" className={tab === 'json' ? 'on' : ''} onClick={() => setTab('json')}>{t('bots.importJson')}</button>
        </div>
        {tab === 'grok' && (
          <div className="trigger-box stack">
            <div className="row between wrap">
              <b className="small">{t('bots.importGrokStep1')}</b>
              <Btn icon={Copy} type="button" className="ghost small" onClick={() => { navigator.clipboard.writeText(GROK_EXPORT_PROMPT); toast(t('common.copied')); }}>
                {t('bots.copyExportPrompt')}
              </Btn>
            </div>
            <pre className="history-preview" style={{ maxHeight: 110 }}>{GROK_EXPORT_PROMPT}</pre>
          </div>
        )}
        <div className="row wrap">
          <label className="btn ghost small" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> {t('bots.importFile')}
            <input type="file" accept=".json,.txt" hidden onChange={onFile} />
          </label>
          <span className="muted small">{t('bots.importHint')}</span>
        </div>
        <Field label="JSON">
          <textarea required rows={9} className="mono" value={text} onChange={(e) => setText(e.target.value)} placeholder='{"format":"grok-bot-export","name":"..."}' />
        </Field>
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button disabled={busy === 'imp' || !text.trim()}>{t('bots.importBtn')}</button>
        </div>
      </form>
    </Modal>
  );
}

// Times padrão dos bots (285135). Um bot pode declarar `team` próprio; os demais caem em "Outros".
export const BOT_TEAMS = ['Engenharia', 'Pessoal', 'Operação'];
const TEAM_OF = {
  po: 'Engenharia', design: 'Engenharia', arquiteto: 'Engenharia', scrum: 'Engenharia', frontend: 'Engenharia', backend: 'Engenharia', qa: 'Engenharia', infra: 'Engenharia',
  default: 'Pessoal', familia: 'Pessoal', viagens: 'Pessoal', tradutor: 'Pessoal', video: 'Pessoal',
  email: 'Operação', arquivista: 'Operação', trabalho: 'Operação', radar: 'Operação',
};
export const botTeam = (b) => (typeof b?.team === 'string' && b.team.trim()) || TEAM_OF[b?.id] || 'Outros';
const FAV_KEY = 'acp_bot_favs';
function useBotFavs() {
  const [favs, setFavs] = useState(() => { try { const v = JSON.parse(localStorage.getItem(FAV_KEY) || 'null'); return Array.isArray(v) ? v : null; } catch { return null; } });
  const toggle = (id, current) => {
    const base = favs || current;
    const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
    setFavs(next);
    try { localStorage.setItem(FAV_KEY, JSON.stringify(next)); } catch {}
  };
  return [favs, toggle];
}
const FAV_STRIP = 5;

function StarBtn({ on, name, onToggle, inline }) {
  const props = {
    className: 'bot-star press' + (on ? ' on' : ''),
    'aria-pressed': on,
    'aria-label': (on ? 'Remover dos favoritos: ' : 'Fixar nos favoritos: ') + name,
    title: on ? 'Remover dos favoritos' : 'Fixar nos favoritos',
    onClick: (e) => { e.stopPropagation(); e.preventDefault(); onToggle(); },
  };
  const icon = <Star size={16} fill={on ? 'currentColor' : 'none'} />;
  // Dentro de uma linha que já é <button> (ListRow), um <span role="button"> evita botão aninhado.
  if (inline) return <span role="button" tabIndex={0} {...props} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') props.onClick(e); }}>{icon}</span>;
  return <button type="button" {...props}>{icon}</button>;
}

export default function Bots() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const bots = useLoad(() => bridge.bots(), [], { interval: 30000, cacheKey: '/bridge/bots' });
  const providers = useLoad(() => bridge.providers(), [], { cacheKey: '/bridge/providers' });
  const mcp = useLoad(() => bridge.mcp(), [], { cacheKey: '/bridge/mcp' });
  const [form, setForm] = useState(null);
  const [memory, setMemory] = useState(null);
  const [history, setHistory] = useState(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [impOpen, setImpOpen] = useState(false);
  const [busy, run] = useAction();
  const mobile = useIsMobile();
  const [detail, setDetail] = useState(null);
  const [q, setQ] = useState('');
  const [team, setTeam] = useState('all');
  const [layout, setLayout] = useState(() => { try { return localStorage.getItem('acp_bots_layout') === 'list' ? 'list' : 'grid'; } catch { return 'grid'; } });
  const setLayoutPref = (v) => { setLayout(v); try { localStorage.setItem('acp_bots_layout', v); } catch {} };
  const [favIds, toggleFavRaw] = useBotFavs();
  const ov = useLoad(() => bridge.overview(), [], { interval: 15000 });
  const defaultBot = (bots.data || []).find((b) => b.isDefault || b.id === 'default') || null;
  const anyGenerating = (bots.data || []).some((b) => b.avatarGenerating);
  useEffect(() => {
    if (!anyGenerating) return undefined;
    const id = setInterval(() => bots.reload(true), 5000);
    return () => clearInterval(id);
  }, [anyGenerating]); // eslint-disable-line react-hooks/exhaustive-deps
  const mcpNames = mcp.data ? [...new Set([
    ...['user', 'local', 'project'].flatMap((s) => Object.keys(mcp.data.claude?.[s] || {})),
    ...Object.keys(mcp.data.copilot?.servers || {}),
    ...Object.keys(mcp.data.copilot?.workspace || {}),
  ])].sort() : [];
  const provLabel = (b) => {
    const effP = b.provider || (!b.isDefault && defaultBot?.provider) || providers.data?.defaultProvider || 'claude';
    const p = (providers.data?.providers || []).find((x) => x.id === b.provider);
    const agyMode = effP === 'antigravity';
    const dsMode = effP === 'deepseek';
    const model = agyMode ? b.agyModel : (dsMode ? (b.dsModel || b.model) : b.model);
    const effort = agyMode ? b.agyEffort : b.effort;
    return [p ? p.name : '', model, effort].filter(Boolean).join(' · ');
  };
  const chatWith = async (b) => {
    const c = await run('chat' + b.id, () => bridge.newWeb({ bot: b.id, title: t('bots.chatTitle', { n: b.name }) }));
    if (c) window.location.hash = '#/chat/' + c.id.slice(4);
  };
  const exportBot = async (b) => {
    const data = await run('exp' + b.id, () => bridge.botExport(b.id));
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = b.id + '-bot-recipe.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(t('bots.exported'));
  };
  const removeBot = async (b) => (await confirm(t('bots.removeConfirm', { n: b.name }))) && run('d' + b.id, () => bridge.deleteBot(b.id), t('common.removed')).then(() => bots.reload(true));
  const chips = (b) => [
    provLabel(b) || t('bots.inheritModel'),
    b.memory === 'own' ? t('bots.memOwnShort', { n: b.memorySize }) : t('bots.memSharedShort'),
    b.approvalMode && b.approvalMode !== 'auto' ? t('bots.app.' + b.approvalMode) : null,
    Array.isArray(b.mcp) ? t('bots.mcpCount', { n: b.mcp.length }) : null,
    botAutoChip(b),
    b.instructions ? t('bots.hasInstructions') : null,
    t('bots.stats', { c: b.chats, r: b.routines }),
  ].filter(Boolean);
  const modals = (
    <>
      {form && <BotForm initial={form} defaultBot={defaultBot} providers={providers.data} mcpNames={mcpNames} onClose={() => setForm(null)} onSaved={() => bots.reload(true)} />}
      {memory && <MemoryModal bot={memory} onClose={() => { setMemory(null); bots.reload(true); }} />}
      {history && <HistoryModal bot={history} onClose={() => setHistory(null)} onRestored={() => bots.reload(true)} />}
      {tplOpen && <TemplatesModal onClose={() => setTplOpen(false)} onCreated={() => bots.reload(true)} />}
      {impOpen && <ImportBotModal onClose={() => setImpOpen(false)} onImported={() => bots.reload(true)} />}
    </>
  );

  const botList = Array.isArray(bots.data) ? bots.data : [];
  const runningBots = new Set((ov.data?.running || []).map((r) => r.bot).filter(Boolean));
  const byUse = [...botList].sort((a, b) => (b.chats || 0) - (a.chats || 0));
  const effFavs = favIds || byUse.slice(0, FAV_STRIP).map((b) => b.id); // sem escolha salva: os mais usados
  const isFav = (b) => effFavs.includes(b.id);
  const toggleFav = (b) => toggleFavRaw(b.id, effFavs);
  const favStrip = botList.filter(isFav).sort((a, b) => (b.chats || 0) - (a.chats || 0)).slice(0, 8);
  const teams = [...BOT_TEAMS, ...[...new Set(botList.map(botTeam))].filter((x) => !BOT_TEAMS.includes(x)).sort()];
  const teamCount = (tm) => botList.filter((b) => botTeam(b) === tm).length;
  const ql = q.trim().toLowerCase();
  const filtered = botList.filter((b) => (team === 'all' || botTeam(b) === team)
    && (!ql || `${b.name} ${b.id} ${botTeam(b)} ${b.description || ''} ${provLabel(b)}`.toLowerCase().includes(ql)));
  const groups = teams.filter((tm) => team === 'all' || tm === team)
    .map((tm) => [tm, filtered.filter((b) => botTeam(b) === tm).sort((a, b) => Number(isFav(b)) - Number(isFav(a)) || (b.chats || 0) - (a.chats || 0))])
    .filter(([, items]) => items.length);
  const showFavs = !ql && team === 'all' && favStrip.length > 0;
  const searchBox = (
    <label className="pg-search bots-search">
      <Search size={15} />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Buscar entre ${botList.length} bots…`} aria-label="Buscar bots" />
      {q && <button type="button" className="ghost small icon press" aria-label="Limpar busca" onClick={() => setQ('')}><X size={14} /></button>}
    </label>
  );
  const teamChips = (
    <div className="pg-chips bots-chips" role="tablist" aria-label="Filtrar por time">
      <button type="button" role="tab" aria-selected={team === 'all'} className={'pg-chip press' + (team === 'all' ? ' on' : '')} onClick={() => setTeam('all')}>Todos ({botList.length})</button>
      {teams.filter((tm) => teamCount(tm)).map((tm) => (
        <button key={tm} type="button" role="tab" aria-selected={team === tm} className={'pg-chip press' + (team === tm ? ' on' : '')} onClick={() => setTeam(tm)}>{tm} ({teamCount(tm)})</button>
      ))}
    </div>
  );
  const noResults = (
    <div className="pg-empty">
      <b>{ql ? `Nenhum bot encontrado para "${q}"` : 'Nenhum bot neste time'}</b>
      <span className="small">Tente buscar por nome, time ({BOT_TEAMS.join(', ')}) ou tarefa.</span>
      <button type="button" className="ghost small press" onClick={() => { setQ(''); setTeam('all'); }}>Limpar busca</button>
    </div>
  );

  // Deep link #/bots/ID (Cmd+K, Command, URL direta) abre a ficha do bot — no desktop também, como sheet.
  const [linked, clearLinked] = useHashItem('bots', () => setDetail(null));
  useEffect(() => {
    if (!linked || !bots.data) return;
    if (bots.data.some((b) => b.id === linked[0])) setDetail(linked[0]);
    else { toast(t('bots.notFound'), 'err'); replaceHash('#/bots'); }
    clearLinked();
  }, [linked, bots.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const openDetail = (id) => { setDetail(id); replaceHash(itemHash('bots', id)); };
  const closeDetail = () => { setDetail(null); if (hashItemParts('bots').length) replaceHash('#/bots'); };
  const sel = (bots.data || []).find((b) => b.id === detail);
  const detailSheet = sel && (
    <DetailSheet title={sel.name} onClose={closeDetail}
      header={<>
        <span className="bots-detail-orb">
          <BotAnimatedAvatar bot={sel} size={76} state={runningBots.has(sel.id) ? 'thinking' : 'idle'} showStatusDot />
        </span>
        <h2>{sel.name} {sel.isDefault && <Badge>{t('bots.default')}</Badge>}</h2>
        <p className="muted">{sel.description || t('bots.noDescription')}</p>
        <div className="row wrap center" style={{ gap: 6 }}><span className="hj-pill">{botTeam(sel)}</span>{runningBots.has(sel.id) && <span className="hj-live"><i aria-hidden />Ativo</span>}</div>
        <div className="row wrap center bot-badges">{chips(sel).map((c) => <span key={c} className="chip">{c}</span>)}</div>
      </>}
      actions={[
        { icon: MessageSquare, label: t('bots.chat'), kind: 'primary', disabled: busy === 'chat' + sel.id, onClick: () => chatWith(sel) },
        { icon: Star, label: isFav(sel) ? 'Remover dos favoritos' : 'Fixar nos favoritos', onClick: () => toggleFav(sel) },
        { icon: Pencil, label: t('common.edit'), onClick: () => setForm(sel) },
        sel.memory === 'own' && { icon: Brain, label: t('bots.memory'), onClick: () => setMemory(sel) },
        { icon: History, label: t('bots.history'), disabled: !sel.history?.length, onClick: () => setHistory(sel) },
        { icon: Download, label: t('bots.export'), onClick: () => exportBot(sel) },
        !sel.isDefault && { icon: Trash2, label: t('common.remove'), kind: 'danger', onClick: () => removeBot(sel) },
      ]} />
  );

  if (mobile) {
    return (
      <div className="page page-list bots-mobile">
        <HeaderActions>
          <AddButton label={t('bots.new')} items={[
            { icon: Plus, label: t('bots.new'), onClick: () => setForm({}) },
            { icon: Sparkles, label: t('bots.templates'), onClick: () => setTplOpen(true) },
            { icon: Upload, label: t('bots.import'), onClick: () => setImpOpen(true) },
          ]} />
        </HeaderActions>
        <ErrorBox error={bots.error} onRetry={() => bots.reload()} />
        <div className="pg-m-top">{searchBox}{teamChips}</div>
        {showFavs && (
          <section className="bots-m-favs" aria-label="Favoritos e mais usados">
            <div className="group-label row between"><span>Favoritos e mais usados</span><span>{favStrip.length}</span></div>
            <div className="bots-m-favrow">
              {favStrip.map((b) => (
                <button key={b.id} type="button" className="bots-m-fav press" onClick={() => openDetail(b.id)}>
                  <span className="row between"><BotAvatar bot={b} size={32} /><span className="muted small">{b.chats || 0}</span></span>
                  <b className="ellipsis">{b.name}</b>
                  <span className="muted small ellipsis">{botTeam(b)}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {groups.map(([tm, items]) => (
          <ListGroup key={tm} title={<span className="row between"><span>{tm}</span><span>{items.length}</span></span>}>
            {items.map((b) => (
              <ListRow key={b.id} leading={<span className="bots-av-wrap"><BotAvatar bot={b} size={40} />{runningBots.has(b.id) && <i className="bots-live" aria-label="em execução" />}</span>} title={b.name}
                badges={<>{b.isDefault && <Badge>{t('bots.default')}</Badge>}{b.avatarGenerating && <Badge kind="warn">{t('bots.avatarGenerating')}</Badge>}</>}
                subtitle={b.description || t('bots.noDescription')}
                trailing={<StarBtn inline on={isFav(b)} name={b.name} onToggle={() => toggleFav(b)} />}
                onOpen={() => openDetail(b.id)}
                onLongPress={(rect) => openContextMenu({ rect, title: b.name, items: [
                  { icon: MessageSquare, label: t('bots.chat'), onClick: () => chatWith(b) },
                  { icon: Star, label: isFav(b) ? 'Remover dos favoritos' : 'Fixar nos favoritos', onClick: () => toggleFav(b) },
                  { icon: Pencil, label: t('common.edit'), onClick: () => setForm(b) },
                  { icon: Download, label: t('bots.export'), onClick: () => exportBot(b) },
                  !b.isDefault && { icon: Trash2, label: t('common.remove'), danger: true, onClick: () => removeBot(b) },
                ] })}
                swipe={[
                  { icon: Pencil, label: t('common.edit'), kind: 'accent', onClick: () => setForm(b) },
                  !b.isDefault && { icon: Trash2, label: t('common.remove'), kind: 'danger', onClick: () => removeBot(b) },
                ].filter(Boolean)} />
            ))}
          </ListGroup>
        ))}
        {bots.data && !groups.length && noResults}
        {detailSheet}
        {modals}
      </div>
    );
  }

  const card = (b) => (
    <article key={b.id} className={'bot-card bots-card' + (layout === 'list' ? ' list' : '')} data-bot={b.id}>
      <div className="bots-card-top">
        <span className="bots-av-wrap"><BotAvatar bot={b} size={layout === 'list' ? 36 : 40} />{runningBots.has(b.id) && <i className="bots-live" aria-label="em execução" />}</span>
        <button type="button" className="bots-card-name" onClick={() => openDetail(b.id)} title={'Abrir ficha de ' + b.name}>
          <span className="row" style={{ gap: 6 }}><b className="ellipsis">{b.name}</b>{b.isDefault && <span className="hj-pill sm">{t('bots.default')}</span>}{b.avatarGenerating && <Badge kind="warn"><span className="spin" /> {t('bots.avatarGenerating')}</Badge>}</span>
          <span className="muted small">{b.chats || 0} conversas</span>
        </button>
        <StarBtn on={isFav(b)} name={b.name} onToggle={() => toggleFav(b)} />
      </div>
      <p className="bots-card-desc muted small">{b.description || t('bots.noDescription')}</p>
      <div className="bots-card-chips">
        <span className="hj-pill sm">{provLabel(b) || t('bots.inheritModel')}</span>
        {botAutoChip(b) && <span className="hj-pill sm" title="Override do /auto neste bot">{botAutoChip(b)}</span>}
        {runningBots.has(b.id) && <span className="hj-live"><i aria-hidden />Ativo</span>}
      </div>
      <div className="bots-card-acts">
        <Btn icon={MessageSquare} className="small" disabled={busy === 'chat' + b.id} onClick={() => chatWith(b)}>{t('bots.chat')}</Btn>
        <span className="grow" />
        <button type="button" className="ghost small press" onClick={() => openDetail(b.id)}>Detalhes</button>
      </div>
    </article>
  );

  return (
    <div className="page page-wide bots-page">
      <ErrorBox error={bots.error} onRetry={() => bots.reload()} />
      <header className="pg-head bots-head">
        <h2>Bots <span className="hj-pill">{botList.length}</span></h2>
        {searchBox}
        <span className="grow" />
        <div className="seg" role="group" aria-label="Layout">
          <button type="button" className={layout === 'grid' ? 'on' : ''} aria-pressed={layout === 'grid'} aria-label="Grade" title="Grade" onClick={() => setLayoutPref('grid')}><LayoutGrid size={14} /></button>
          <button type="button" className={layout === 'list' ? 'on' : ''} aria-pressed={layout === 'list'} aria-label="Lista compacta" title="Lista compacta" onClick={() => setLayoutPref('list')}><List size={14} /></button>
        </div>
        <Btn icon={Sparkles} className="ghost small" onClick={() => setTplOpen(true)}>{t('bots.templates')}</Btn>
        <Btn icon={Upload} className="ghost small" onClick={() => setImpOpen(true)}>{t('bots.import')}</Btn>
        <Btn icon={Plus} className="small" onClick={() => setForm({})}>{t('bots.new')}</Btn>
      </header>
      {teamChips}
      {showFavs && (
        <section className="bots-favs" aria-label="Favoritos e mais usados">
          <div className="bots-sec-h"><Star size={15} fill="currentColor" /><h3>Favoritos e mais usados</h3><span className="muted small">Fixe qualquer bot na estrela</span></div>
          <div className="bots-fav-strip">
            {favStrip.map((b) => (
              <div key={b.id} className="bots-fav">
                <button type="button" className="bots-fav-main" onClick={() => openDetail(b.id)} title={'Abrir ficha de ' + b.name}>
                  <BotAvatar bot={b} size={34} />
                  <span className="bots-min"><b className="ellipsis">{b.name}</b><span className="muted small">{b.chats || 0} chats</span></span>
                </button>
                <button type="button" className="ghost small icon press" aria-label={'Conversar com ' + b.name} title="Conversar" disabled={busy === 'chat' + b.id} onClick={() => chatWith(b)}><MessageSquare size={16} /></button>
              </div>
            ))}
          </div>
        </section>
      )}
      {!bots.data && bots.loading && <Skeleton rows={4} />}
      {groups.map(([tm, items]) => (
        <section key={tm} className="bots-team" aria-label={tm}>
          <div className="bots-sec-h"><h3>{tm}</h3><span className="hj-pill">{items.length}</span></div>
          <div className={layout === 'list' ? 'bots-list' : 'bots-grid'}>{items.map(card)}</div>
        </section>
      ))}
      {bots.data && !groups.length && noResults}
      {detailSheet}
      {modals}
    </div>
  );
}
