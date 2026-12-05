// Ações de captura em 1 toque nas mensagens do Chat (ticket 974e3e): Virar Ticket, Salvar na Memória e Criar Rascunho.
// Abre um formulário curto já preenchido com a mensagem (e o contexto do bot/chat) e, ao salvar, mostra um toast
// com link direto para o item criado.
import { useState } from 'react';
import { BookmarkPlus, MailPlus, TicketPlus } from 'lucide-react';
import { bridge } from '../api.js';
import { Field, Modal, useToast } from '../ui.jsx';
import { BotSelect } from '../pages/Bots.jsx';

export const CAPTURE_KINDS = {
  ticket: { label: 'Virar Ticket', icon: TicketPlus },
  memory: { label: 'Salvar na Memória', icon: BookmarkPlus },
  draft: { label: 'Criar Rascunho', icon: MailPlus },
};

const plain = (s) => String(s || '')
  .replace(/```[\s\S]*?```/g, ' ')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^[#>\-*+\s]+|[*_`~]+/gm, '')
  .replace(/[ \t]+/g, ' ')
  .trim();

export function suggestTitle(text, max = 80) {
  const lines = plain(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => !/^\(?(?:Áudio|Audio)\s+transcrito\b/i.test(l)) || lines[0] || '';
  const sentence = (line.match(/^(.{12,}?[.!?])(\s|$)/) || [])[1] || line;
  return sentence.length > max ? sentence.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : sentence;
}

const slugify = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'nota-do-chat';

export default function CaptureModal({ kind, m, chat, bots = [], onClose }) {
  const toast = useToast();
  const text = String(m?.text || m?.transcript || '').trim();
  const botId = m?.bot || chat?.bot || 'default';
  const botName = bots.find((b) => b.id === botId)?.name || botId;
  const chatHash = chat?.id?.startsWith('web:') ? '#/chat/' + chat.id.slice(4) : '';
  const when = m?.at ? new Date(m.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  const origin = `Origem: chat "${chat?.title || 'sem título'}"${chatHash ? ' (' + chatHash + ')' : ''} · ${m?.role === 'user' ? 'mensagem do Caio' : 'resposta de ' + botName}${when ? ' em ' + when : ''}.`;
  const [f, setF] = useState(() => ({
    title: suggestTitle(text),
    description: kind === 'memory' ? plain(text).replace(/\s+/g, ' ').slice(0, 140) : text + '\n\n' + origin,
    priority: 'medium',
    bot: botId,
    type: 'project',
    body: kind === 'memory' ? text + '\n\n_' + origin + '_' : text,
    channel: 'whatsapp',
    to: '',
    subject: suggestTitle(text, 70),
  }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((cur) => ({ ...cur, [k]: e.target.value }));
  const meta = CAPTURE_KINDS[kind];
  const go = (hash) => { window.location.hash = hash; };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (kind === 'ticket') {
        const r = await bridge.addTicket({ title: f.title.trim(), description: f.description, priority: f.priority, bot: f.bot });
        const id = r?.id || r?.ticket?.id;
        toast(id ? `Ticket ${id} criado` : 'Ticket criado', 'ok', id ? { label: 'Abrir', onClick: () => go('#/board/' + encodeURIComponent(id)) } : { label: 'Board', onClick: () => go('#/board') });
      } else if (kind === 'memory') {
        const r = await bridge.saveLocalMemory({ name: slugify(f.title), title: f.title.trim(), description: f.description.replace(/\n/g, ' ').trim(), type: f.type, body: f.body });
        const file = r?.file;
        toast('Salvo na memória', 'ok', { label: 'Abrir', onClick: () => go(file ? '#/memory/local/' + encodeURIComponent(file) : '#/memory') });
      } else {
        const r = await bridge.addDraft({
          channel: f.channel, to: f.to.trim(), body: f.body, bot: botId, chatId: chat?.id || '', note: 'Criado a partir do chat',
          ...(f.channel === 'email' ? { subject: f.subject } : {}),
        });
        const id = r?.id || r?.draft?.id;
        window.dispatchEvent(new Event('acp:nav-refresh'));
        toast('Rascunho criado para revisão', 'ok', { label: 'Revisar', onClick: () => go(id ? '#/inbox?draft=' + encodeURIComponent(id) : '#/inbox') });
      }
      onClose();
    } catch (err) {
      toast(err.message, 'err');
      setBusy(false);
    }
  };

  return (
    <Modal title={meta.label} onClose={onClose}>
      <form className="stack capture-form" onSubmit={submit} data-capture={kind}>
        <blockquote className="capture-quote">{plain(text).slice(0, 220)}{plain(text).length > 220 ? '…' : ''}</blockquote>
        {kind === 'ticket' && (
          <>
            <Field label="Título"><input autoFocus required maxLength={140} value={f.title} onChange={set('title')} /></Field>
            <div className="form-grid">
              <Field label="Prioridade">
                <select value={f.priority} onChange={set('priority')}>
                  <option value="low">Baixa</option><option value="medium">Média</option><option value="high">Alta</option>
                </select>
              </Field>
              <Field label="Bot responsável"><BotSelect bots={bots} value={f.bot} onChange={(bot) => setF((cur) => ({ ...cur, bot }))} label="Bot responsável" /></Field>
            </div>
            <Field label="Descrição"><textarea rows={6} value={f.description} onChange={set('description')} /></Field>
          </>
        )}
        {kind === 'memory' && (
          <>
            <Field label="Título"><input autoFocus required maxLength={100} value={f.title} onChange={set('title')} /></Field>
            <div className="form-grid">
              <Field label="Tipo">
                <select value={f.type} onChange={set('type')}>
                  <option value="project">Projeto</option><option value="user">Sobre o Caio</option><option value="feedback">Preferência / correção</option><option value="reference">Referência</option>
                </select>
              </Field>
              <Field label="Resumo (1 linha)"><input required maxLength={200} value={f.description} onChange={set('description')} /></Field>
            </div>
            <Field label="Conteúdo"><textarea rows={6} required value={f.body} onChange={set('body')} /></Field>
            <p className="muted small" style={{ margin: 0 }}>Vai para a memória geral (aba Memória › Local), compartilhada por todos os bots.</p>
          </>
        )}
        {kind === 'draft' && (
          <>
            <div className="form-grid">
              <Field label="Canal">
                <select value={f.channel} onChange={set('channel')}>
                  <option value="whatsapp">WhatsApp</option><option value="email">E-mail</option>
                </select>
              </Field>
              <Field label="Para"><input autoFocus required value={f.to} onChange={set('to')} inputMode={f.channel === 'email' ? 'email' : 'tel'} placeholder={f.channel === 'email' ? 'nome@empresa.com' : '5511999998888'} /></Field>
            </div>
            {f.channel === 'email' && <Field label="Assunto"><input value={f.subject} onChange={set('subject')} maxLength={160} /></Field>}
            <Field label="Mensagem"><textarea rows={6} required value={f.body} onChange={set('body')} /></Field>
            <p className="muted small" style={{ margin: 0 }}>Nada é enviado agora: o rascunho fica em Aguardando para você aprovar.</p>
          </>
        )}
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>Cancelar</button>
          <button disabled={busy}>{kind === 'ticket' ? 'Criar ticket' : kind === 'memory' ? 'Salvar' : 'Criar rascunho'}</button>
        </div>
      </form>
    </Modal>
  );
}
