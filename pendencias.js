// ══════════════════════════════════════════════════════════════════════
// PENDÊNCIAS — o que o sino conta e o Início mostra no topo
//
// O sino contava só lead do site. Em 18/11/2026 entrou um imóvel pelo
// /anunciar e a Plataforma não deu um pio: o aviso veio só por e-mail.
// Agora existe uma lista única do que está esperando alguém agir, e as
// duas superfícies leem dela. O que aparece no sino é exatamente o que
// aparece no Início, nunca um número diferente do outro.
//
// Entra aqui só o que pede AÇÃO e some quando a ação é feita, ou quando a
// pessoa clica na notificação ou em "Limpar tudo" (migração 99). Limpar não
// resolve nada nos módulos; só item NOVO volta a avisar. Negócio
// parado fica fora de propósito: são dezenas, mudam devagar, e um sino que
// nunca zera vira decoração que ninguém olha depois da primeira semana.
// Esses continuam nos blocos do Início.
//
// Cada fonte traz só o id e, quando o mesmo registro pode voltar a pedir
// atenção (mensagem nova, prazo remarcado), a coluna `marca` que muda. O RLS
// decide o que cada pessoa enxerga; as fontes marcadas `admin` nem são
// consultadas para corretor, porque para ele dariam zero de qualquer jeito.
// ══════════════════════════════════════════════════════════════════════

const Pendencias = (() => {
  'use strict';
  const { esc, irPara, hoje } = Plataforma;

  const listar = (tabela, colunas = 'id') => supabaseClient.from(tabela).select(colunas);
  const plural = (n, um, varios) => n === 1 ? um : varios;

  // A ordem é a de prioridade: gente esperando resposta primeiro, dinheiro
  // em seguida, rotina por último. `urgente` pinta de vermelho.
  const FONTES = [
    { chave: 'anuncios', admin: true, urgente: true, ir: ['anuncios'],
      rotulo: n => plural(n, 'Imóvel enviado por proprietário', 'Imóveis enviados por proprietários'),
      dica: 'Esperando a sua análise',
      marca: 'enviado_em',
      consulta: () => listar('anuncio_proprietario', 'id,enviado_em').eq('situacao', 'em_analise') },

    // Migração 86. Com um pedido só, abre direto a ficha do imóvel.
    { chave: 'ajustes', admin: true, urgente: true,
      ir: p => p.n === 1 && p.primeiro ? ['imoveis', p.primeiro.imovel_id] : ['imoveis'],
      rotulo: n => plural(n, 'Proprietário pediu ajuste no anúncio', 'Proprietários pediram ajuste no anúncio'),
      dica: 'Corrija a ficha e envie de novo para ele aprovar',
      marca: 'respondido_em',
      consulta: () => listar('aprovacao_proprietario', 'id,imovel_id,respondido_em')
        .eq('situacao', 'ajuste').is('resolvido_em', null) },

    { chave: 'leads', urgente: true, ir: ['leads'],
      rotulo: n => plural(n, 'Lead do site sem resposta', 'Leads do site sem resposta'),
      dica: 'Quanto antes, maior a chance',
      // `excluido_em` é a lixeira da migração 39.
      consulta: () => listar('lead_site').eq('atendido', false).is('excluido_em', null) },

    { chave: 'conversas', urgente: true, ir: ['sdr', 'conversas'],
      rotulo: n => plural(n, 'Conversa no WhatsApp esperando você', 'Conversas no WhatsApp esperando você'),
      dica: 'A IA pediu ajuda ou ela está desligada',
      // Mesmo critério do filtro "Preciso responder" de mod-conversas.js.
      marca: 'ultima_mensagem_em',
      consulta: () => listar('wa_conversa', 'id,ultima_mensagem_em').eq('ativo', true)
        .or('precisa_humano.is.true,and(nao_lidas.gt.0,sdr_modo.neq.automatico)') },

    { chave: 'cobrancas', urgente: true, ir: ['locacoes', 'painel'],
      rotulo: n => plural(n, 'Aluguel atrasado', 'Aluguéis atrasados'),
      dica: 'Passou do vencimento sem pagamento',
      marca: 'vencimento',
      consulta: () => listar('locacao_cobranca', 'id,vencimento').not('cancelada', 'is', true)
        .is('pago_em', null).lt('vencimento', hoje()) },

    { chave: 'repasses', ir: ['locacoes', 'painel'],
      rotulo: n => plural(n, 'Repasse ao proprietário a fazer', 'Repasses aos proprietários a fazer'),
      dica: 'Aluguel recebido, falta repassar',
      consulta: () => listar('locacao_repasse').is('repassado_em', null).gt('liquido', 0) },

    { chave: 'pagar', admin: true, ir: ['financeiro', 'pagar'],
      rotulo: n => plural(n, 'Conta a pagar vencida', 'Contas a pagar vencidas'),
      dica: 'Financeiro',
      marca: 'vencimento',
      consulta: () => listar('lancamento', 'id,vencimento').neq('tipo', 'receita').is('pago_em', null).lt('vencimento', hoje()) },

    { chave: 'receber', admin: true, ir: ['financeiro', 'receber'],
      rotulo: n => plural(n, 'Valor a receber vencido', 'Valores a receber vencidos'),
      dica: 'Financeiro',
      marca: 'vencimento',
      consulta: () => listar('lancamento', 'id,vencimento').eq('tipo', 'receita').is('pago_em', null).lt('vencimento', hoje()) },

    { chave: 'tarefas', ir: ['inicio'],
      rotulo: n => plural(n, 'Tarefa vencida', 'Tarefas vencidas'),
      dica: 'Prazo já passou',
      marca: 'prazo',
      consulta: () => listar('tarefa', 'id,prazo').eq('feita', false).lt('prazo', hoje()) },

    { chave: 'posts_revisao', admin: true, ir: ['redes', 'calendario'],
      rotulo: n => plural(n, 'Post esperando aprovação', 'Posts esperando aprovação'),
      dica: 'Redes sociais',
      marca: 'updated_at',
      consulta: () => listar('rede_post', 'id,updated_at').eq('status', 'revisao') },

    { chave: 'posts_falhou', ir: ['redes', 'calendario'],
      rotulo: n => plural(n, 'Post que não foi publicado', 'Posts que não foram publicados'),
      dica: 'Redes sociais',
      marca: 'updated_at',
      consulta: () => listar('rede_post', 'id,updated_at').eq('status', 'falhou') },

    { chave: 'acessos', admin: true, ir: ['corretores', 'equipe'],
      rotulo: n => plural(n, 'Pedido de acesso para aprovar', 'Pedidos de acesso para aprovar'),
      dica: 'Equipe',
      consulta: () => listar('perfil').eq('aprovado', false).eq('ativo', true) },
  ];

  // Início e sino pedem a lista quase ao mesmo tempo quando se entra no
  // Início (o sino reconsulta a cada troca de módulo). A consulta em
  // andamento serve aos dois; depois dela, cada pedido conta de novo, porque
  // quem pede costuma ter acabado de resolver alguma coisa.
  let emAndamento = null;

  // O que foi limpo nesta aba, por pessoa: vale na hora, sem esperar a
  // gravação no banco (o clique já troca de tela e reconta).
  const limpasAqui = new Set();
  const marcaDe = (chave, item) => `${Plataforma.perfil.id}|${chave}|${item}`;

  async function lidas() {
    try {
      const { data, error } = await supabaseClient.from('pendencia_lida')
        .select('chave,itens').eq('usuario_id', Plataforma.perfil.id);
      if (error) console.warn('notificações lidas', error.message);
      return new Map((data || []).map(l => [l.chave, new Set(l.itens)]));
    } catch (e) { console.warn('notificações lidas', e); return new Map(); }
  }

  async function buscar() {
    const perfil = Plataforma.perfil;
    if (!perfil) return [];
    const admin = perfil.papel === 'admin';
    const fontes = FONTES.filter(f => admin || !f.admin);
    const [guardadas, ...linhas] = await Promise.all([lidas(), ...fontes.map(async f => {
      try {
        const { data, error } = await f.consulta();
        // Uma fonte que falha (rede, tabela sem acesso) some da lista em vez
        // de derrubar as outras.
        if (error) { console.warn('pendência', f.chave, error.message); return []; }
        return data || [];
      } catch (e) { console.warn('pendência', f.chave, e); return []; }
    })]);
    return fontes.map((f, i) => {
      const todos = linhas[i].map(r => ({ ...r, item: f.marca ? `${r.id}:${r[f.marca]}` : String(r.id) }));
      const novos = todos.filter(r => !(guardadas.get(f.chave) || new Set()).has(r.item)
        && !limpasAqui.has(marcaDe(f.chave, r.item)));
      return { ...f, n: novos.length, primeiro: novos[0], itens: todos.map(r => r.item) };
    }).filter(p => p.n > 0);
  }

  // Marca como vistas as notificações recebidas (uma ou todas).
  async function limpar(lista) {
    if (!lista.length) return;
    lista.forEach(p => p.itens.forEach(item => limpasAqui.add(marcaDe(p.chave, item))));
    const { error } = await supabaseClient.from('pendencia_lida').upsert(lista.map(p => ({
      usuario_id: Plataforma.perfil.id, chave: p.chave, itens: p.itens, atualizado_em: new Date().toISOString(),
    })), { onConflict: 'usuario_id,chave' });
    if (error) console.warn('limpar notificações', error.message);
  }

  async function limparTudo(lista) {
    pintarSino([]);
    if (blocoAlvo && blocoAlvo.isConnected) pintarInicio(blocoAlvo, []);
    await limpar(lista);
  }

  function carregar() {
    if (!emAndamento) emAndamento = buscar().finally(() => { emAndamento = null; });
    return emAndamento;
  }

  const total = lista => lista.reduce((s, p) => s + p.n, 0);

  // ── Lista clicável, a mesma no sino e no Início ───────────────────
  function itemHtml(p, i, classe) {
    return `<button type="button" class="${classe}${p.urgente ? ' pend-urgente' : ''}" data-pend="${i}">
        <span class="pend-n">${p.n > 99 ? '99+' : p.n}</span>
        <span class="pend-txt"><b>${esc(p.rotulo(p.n))}</b><small>${esc(p.dica)}</small></span>
        <span class="pend-seta" aria-hidden="true">›</span>
      </button>`;
  }

  function ligarItens(caixa, lista, depois) {
    caixa.querySelectorAll('[data-pend]').forEach(b => b.addEventListener('click', () => {
      const p = lista[Number(b.dataset.pend)];
      if (depois) depois();
      limpar([p]).then(atualizarSino);
      const [modulo, arg] = typeof p.ir === 'function' ? p.ir(p) : p.ir;
      irPara(modulo, arg);
    }));
  }

  // ── Bloco do Início ───────────────────────────────────────────────
  async function blocoInicio(alvo) {
    let lista;
    try { lista = await carregar(); }
    catch (e) { alvo.innerHTML = ''; return; }
    blocoAlvo = alvo;
    pintarInicio(alvo, lista);
    pintarSino(lista);
  }

  let blocoAlvo = null;

  function pintarInicio(alvo, lista) {
    const n = total(lista);
    alvo.innerHTML = lista.length ? `
      <section class="pend-inicio">
        <h3>Precisa de você agora<span class="pend-total">${n}</span>
          <button type="button" class="pend-limpar">Limpar tudo</button></h3>
        <div class="pend-grade">${lista.map((p, i) => itemHtml(p, i, 'pend-cartao')).join('')}</div>
      </section>` : `
      <div class="pend-inicio pend-em-dia"><span class="pend-ok" aria-hidden="true">✓</span>
        Nenhuma notificação nova.</div>`;
    ligarItens(alvo, lista);
    const botao = alvo.querySelector('.pend-limpar');
    if (botao) botao.addEventListener('click', () => limparTudo(lista));
  }

  // ── Sino ──────────────────────────────────────────────────────────
  let painel = null;

  function pintarSino(lista) {
    const botao = document.getElementById('topoSino');
    const rot = document.getElementById('topoSinoN');
    if (!botao || !rot) return;
    const n = total(lista);
    rot.hidden = n === 0;
    rot.textContent = n > 99 ? '99+' : String(n);
    botao.classList.toggle('tem-pendente', n > 0);
    botao.title = n ? `${n} pendência${n > 1 ? 's' : ''}` : 'Nada pendente';
    botao.setAttribute('aria-label', botao.title);
    // Número também na aba do navegador: com a Plataforma atrás de outra
    // janela, é o único lugar onde dá pra ver que chegou coisa.
    const semNumero = document.title.replace(/^\(\d+\+?\) /, '');
    document.title = n ? `(${n > 99 ? '99+' : n}) ${semNumero}` : semNumero;
    if (painel && !painel.hidden) desenharPainel(lista);
  }

  async function atualizarSino() {
    try { pintarSino(await carregar()); } catch (e) { /* rede: tenta de novo no próximo ciclo */ }
  }

  function desenharPainel(lista) {
    painel.innerHTML = `
      <div class="sino-cab">Pendências${lista.length ? `<span class="pend-total">${total(lista)}</span>
        <button type="button" class="pend-limpar">Limpar tudo</button>` : ''}</div>
      ${lista.length
        ? `<div class="sino-lista">${lista.map((p, i) => itemHtml(p, i, 'sino-item')).join('')}</div>`
        : '<p class="sino-vazio"><span class="pend-ok" aria-hidden="true">✓</span> Nenhuma notificação nova.</p>'}
      <button type="button" class="sino-ver">Abrir o Início</button>`;
    ligarItens(painel, lista, fecharPainel);
    const botao = painel.querySelector('.pend-limpar');
    // stopPropagation: o painel se redesenha e o clique "de fora" o fecharia.
    if (botao) botao.addEventListener('click', e => { e.stopPropagation(); limparTudo(lista); });
    painel.querySelector('.sino-ver').addEventListener('click', () => { fecharPainel(); irPara('inicio'); });
  }

  // Posição calculada a partir do sino. No computador ele fica à direita e
  // o painel abre alinhado a ele; no celular a barra quebra e o sino vai
  // para a esquerda, onde o mesmo alinhamento jogava o painel para fora da
  // tela. Por isso a borda esquerda é presa entre 16 px e o limite direito.
  function posicionar() {
    const r = document.getElementById('topoSino').getBoundingClientRect();
    // clientWidth desconta a barra de rolagem; 100vw no CSS não desconta.
    const tela = document.documentElement.clientWidth;
    const largura = Math.min(380, tela - 32);
    painel.style.width = `${largura}px`;
    const esquerda = Math.max(16, Math.min(r.right - largura, tela - 16 - largura));
    painel.style.top = `${Math.round(r.bottom + 8)}px`;
    painel.style.left = `${Math.round(esquerda)}px`;
  }

  async function abrirPainel() {
    if (!painel) {
      painel = document.createElement('div');
      painel.className = 'sino-painel';
      painel.setAttribute('role', 'dialog');
      painel.setAttribute('aria-label', 'Pendências');
      document.body.appendChild(painel);
    }
    painel.innerHTML = '<p class="sino-vazio">Carregando…</p>';
    painel.hidden = false;
    posicionar();
    document.getElementById('topoSino').setAttribute('aria-expanded', 'true');
    try {
      const lista = await carregar();
      desenharPainel(lista);
      pintarSino(lista);
    } catch (e) {
      painel.innerHTML = '<p class="sino-vazio">Não consegui carregar as pendências.</p>';
    }
  }

  function fecharPainel() {
    if (!painel || painel.hidden) return;
    painel.hidden = true;
    document.getElementById('topoSino').setAttribute('aria-expanded', 'false');
  }

  function iniciar() {
    const botao = document.getElementById('topoSino');
    if (!botao) return;
    botao.setAttribute('aria-haspopup', 'dialog');
    botao.setAttribute('aria-expanded', 'false');
    botao.addEventListener('click', e => {
      e.stopPropagation();
      if (painel && !painel.hidden) fecharPainel(); else abrirPainel();
    });
    document.addEventListener('click', e => {
      if (painel && !painel.hidden && !painel.contains(e.target)) fecharPainel();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharPainel(); });
    window.addEventListener('resize', () => { if (painel && !painel.hidden) posicionar(); });
  }

  document.addEventListener('DOMContentLoaded', iniciar);

  return { carregar, atualizarSino, blocoInicio };
})();
