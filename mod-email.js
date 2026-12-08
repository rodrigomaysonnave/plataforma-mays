// ══════════════════════════════════════════════════════════════════════
// E-MAILS AUTOMÁTICOS — aberto por dentro de Campanhas     (migração 100)
//
// Carrega uma lista, escreve o e-mail, aperta Iniciar e a nuvem manda um
// por vez. A tela não envia nada: ela só grava; quem decide a hora é o
// banco (`email_reservar`) e quem envia é a função `email-disparo`.
//
// Três telas: lista de envios, editor e acompanhamento. Só admin.
// ══════════════════════════════════════════════════════════════════════

const ModEmail = (() => {
  'use strict';
  const { db, esc, avisar } = Plataforma;

  let alvo = null, voltarPara = null;
  let estado = { conta: null, limite_hoje: 20 };
  let lista = [];            // destinatários lidos do arquivo, ainda não gravados
  let imagem = null;
  let filtro = 'clicaram';
  let relogio = null;

  const SITUACAO = { rascunho: 'Rascunho', ativo: 'Enviando', pausado: 'Pausado', concluido: 'Concluído' };
  const STATUS = { fila: 'Na fila', enviando: 'Enviando', enviado: 'Enviado', erro: 'Erro', voltou: 'Voltou', saiu: 'Pediu para sair' };
  const el = id => document.getElementById(id);
  const quando = v => v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

  async function funcao(corpo) {
    const { data, error } = await supabaseClient.functions.invoke('email-disparo', { body: corpo });
    if (!error) return data;
    let msg = error.message;
    try { msg = (await error.context.json()).erro || msg; } catch (e) { /* resposta sem corpo */ }
    throw new Error(msg);
  }

  async function todas(construir) {
    let tudo = [];
    for (let de = 0; ; de += 1000) {
      const parte = await db(construir().range(de, de + 999), 'carregar a lista');
      tudo = tudo.concat(parte || []);
      if (!parte || parte.length < 1000) return tudo;
    }
  }

  const config = async () =>
    (await db(supabaseClient.from('email_config').select('*').eq('id', 1), 'ler o ritmo'))[0];

  async function montar(onde, voltar) {
    alvo = onde; voltarPara = voltar;
    alvo.innerHTML = '<div class="vazio"><p>Carregando…</p></div>';
    try { estado = await funcao({ acao: 'estado' }); }
    catch (e) { avisar('Não falei com o robô de e-mail: ' + e.message); }
    await telaLista();
  }

  function numeros(r) {
    const n = (v, rotulo, classe = '') => `<div class="em-num ${classe}"><b>${v || 0}</b><span>${rotulo}</span></div>`;
    return `<div class="em-numeros">${n(r.enviados, 'enviados')}${n(r.abriram, 'abriram')}${
      n(r.clicaram, 'clicaram', 'em-bom')}${n(r.voltaram, 'voltaram', r.voltaram ? 'em-ruim' : '')}${n(r.sairam, 'saíram')}</div>`;
  }

  const topo = (titulo, acoes, meta = '') => `
    <div class="secao-topo">
      <div class="secao-titulo"><div class="ponto"></div>
        <div><h2>${esc(titulo)}</h2>${meta ? `<div class="secao-meta">${esc(meta)}</div>` : ''}</div></div>
      <div class="secao-acoes">${acoes}</div>
    </div>`;

  // ══ 1. LISTA ════════════════════════════════════════════════════════

  async function telaLista() {
    clearInterval(relogio);
    const hojeZero = new Date(); hojeZero.setHours(0, 0, 0, 0);
    const [disparos, resumos, cfg, hojeR] = await Promise.all([
      db(supabaseClient.from('email_disparo').select('*').order('created_at', { ascending: false }), 'carregar envios'),
      db(supabaseClient.from('email_resumo').select('*'), 'carregar números'),
      config(),
      supabaseClient.from('email_destinatario').select('id', { count: 'exact', head: true })
        .gte('enviado_em', hojeZero.toISOString()),
    ]);
    const porId = new Map((resumos || []).map(r => [r.disparo_id, r]));

    const aviso = !estado.conta
      ? ['em-parado', 'Nenhuma caixa de envio conectada',
         'Na pasta plataforma, dê dois cliques em "Conectar e-mail de envio". Você já pode montar o e-mail e carregar a lista.']
      : cfg.pausa_motivo
      ? ['em-parado', 'Envio parado', cfg.pausa_motivo]
      : ['em-ok', `Enviando por ${estado.conta}`,
         `Hoje: ${hojeR.count || 0} de ${estado.limite_hoje}. Das ${cfg.hora_inicio}h às ${cfg.hora_fim}h, ${cfg.fim_de_semana ? 'todos os dias' : 'de segunda a sexta'}.`];

    alvo.innerHTML = `
      ${topo('E-mails automáticos', `<button class="btn" id="emVoltar">Voltar</button>
        <button class="btn btn-primario" id="emNovo">Novo envio</button>`, 'Um e-mail por vez, no ritmo abaixo.')}

      <div class="em-aviso ${aviso[0]}">
        <div><b>${esc(aviso[1])}</b><span>${esc(aviso[2])}</span></div>
        ${estado.conta && cfg.pausa_motivo ? '<button class="btn" id="emRetomar">Retomar</button>' : ''}
      </div>

      ${disparos.length ? `<div class="em-lista">${disparos.map(d => {
        const r = porId.get(d.id) || { total: 0 };
        return `<article class="em-cartao" data-abrir="${d.id}" tabindex="0">
          <div class="em-cartao-topo"><h3>${esc(d.nome)}</h3>
            <span class="em-selo em-selo-${d.status}">${SITUACAO[d.status]}</span></div>
          <div class="em-sub">${r.total || 0} contatos${r.na_fila && d.status !== 'rascunho' ? `, ${r.na_fila} na fila` : ''}</div>
          ${numeros(r)}
        </article>`;
      }).join('')}</div>`
      : '<div class="vazio"><div class="vazio-ico">✉</div><h3>Nenhum envio ainda</h3><p>Clique em Novo envio para escrever o primeiro.</p></div>'}

      <div class="ficha-secao">
        <div class="ficha-secao-topo"><h3>Ritmo</h3>
          <p>Vale para todos os envios juntos. No Gmail grátis, não passe de 30 por dia.</p></div>
        <div class="ficha-grade">
          <div class="campo campo-largo"><label for="emRemetente">Nome que aparece como remetente</label>
            <input type="text" id="emRemetente" value="${esc(cfg.remetente_nome)}"></div>
          <div class="campo"><label for="emTeto">Máximo por dia</label>
            <input type="number" id="emTeto" min="1" max="200" value="${cfg.teto_diario}"></div>
          <div class="campo"><label for="emDe">Começa às (hora)</label>
            <input type="number" id="emDe" min="0" max="23" value="${cfg.hora_inicio}"></div>
          <div class="campo"><label for="emAte">Termina às (hora)</label>
            <input type="number" id="emAte" min="1" max="24" value="${cfg.hora_fim}"></div>
          <div class="campo campo-largo">
            <label class="campo-check"><input type="checkbox" id="emAquecer"${cfg.aquecer ? ' checked' : ''}>
              <span>Aquecer a caixa: 20, 40 e 80 por dia nas primeiras semanas</span></label>
            <label class="campo-check"><input type="checkbox" id="emFds"${cfg.fim_de_semana ? ' checked' : ''}>
              <span>Enviar também no fim de semana</span></label></div>
          <div class="campo campo-largo"><button class="btn" id="emSalvarRitmo">Salvar ritmo</button></div>
        </div>
      </div>`;

    el('emVoltar').onclick = () => voltarPara();
    el('emNovo').onclick = () => telaEditor(null);
    if (el('emRetomar')) el('emRetomar').onclick = async () => {
      await db(supabaseClient.from('email_config').update({ pausa_motivo: null, proximo_envio_em: null }).eq('id', 1), 'retomar');
      telaLista();
    };
    el('emSalvarRitmo').onclick = async () => {
      const teto = +el('emTeto').value, de = +el('emDe').value, ate = +el('emAte').value;
      if (!(teto >= 1 && teto <= 200)) return avisar('O máximo por dia vai de 1 a 200.');
      if (!(de >= 0 && ate <= 24 && ate > de)) return avisar('A hora final precisa ser depois da inicial.');
      await db(supabaseClient.from('email_config').update({
        remetente_nome: el('emRemetente').value.trim() || 'Maysonnave Imóveis', teto_diario: teto,
        hora_inicio: de, hora_fim: ate, aquecer: el('emAquecer').checked, fim_de_semana: el('emFds').checked,
        proximo_envio_em: null,
      }).eq('id', 1), 'salvar o ritmo');
      try { estado = await funcao({ acao: 'estado' }); } catch (e) { /* segue com o anterior */ }
      avisar('Ritmo salvo.');
      telaLista();
    };
    alvo.querySelectorAll('[data-abrir]').forEach(c => {
      const abrir = () => {
        const d = disparos.find(x => x.id === c.dataset.abrir);
        d.status === 'rascunho' ? telaEditor(d) : telaAcompanhar(d.id);
      };
      c.onclick = abrir;
      c.onkeydown = e => { if (e.key === 'Enter') abrir(); };
    });
  }

  // ══ 2. EDITOR ═══════════════════════════════════════════════════════

  async function telaEditor(d) {
    clearInterval(relogio);
    lista = [];
    imagem = d?.imagem_url || null;
    const rascunho = !d || d.status === 'rascunho';
    let jaNaLista = 0;
    if (d) {
      const r = await supabaseClient.from('email_destinatario').select('id', { count: 'exact', head: true }).eq('disparo_id', d.id);
      jaNaLista = r.count || 0;
    }

    alvo.innerHTML = `
      ${topo(d ? d.nome : 'Novo envio', `<button class="btn" id="emVoltar">Voltar</button>
        ${d ? '<button class="btn btn-remover" id="emExcluir">Excluir</button>' : ''}
        <button class="btn" id="emSalvar">Salvar</button>
        <button class="btn" id="emTeste">Mandar teste para mim</button>
        ${rascunho ? '<button class="btn btn-primario" id="emIniciar">Iniciar envio</button>' : ''}`)}

      <div class="em-editor">
        <div class="ficha-secao">
          <div class="ficha-secao-topo"><h3>1. O e-mail</h3><p>Escreva {nome} onde quiser o primeiro nome da pessoa.</p></div>
          <div class="ficha-grade">
            <div class="campo campo-largo"><label for="emNome">Nome do envio (só você vê)</label>
              <input type="text" id="emNome" value="${esc(d?.nome ?? '')}" placeholder="Salas comerciais, dezembro"></div>
            <div class="campo campo-largo"><label for="emAssunto">Assunto</label>
              <input type="text" id="emAssunto" value="${esc(d?.assunto ?? '')}" placeholder="{nome}, uma sala nova no centro"></div>
            <div class="campo campo-largo"><label for="emCorpo">Texto</label>
              <textarea id="emCorpo" rows="9" placeholder="Olá, {nome}!&#10;&#10;Escreva aqui.">${esc(d?.corpo ?? '')}</textarea></div>
            <div class="campo campo-largo"><label for="emImagem">Foto (opcional)</label>
              <input type="file" id="emImagem" accept="image/jpeg,image/png">
              <div id="emImagemEstado" class="campo-dica"></div></div>
            <div class="campo"><label for="emBotao">Texto do botão</label>
              <input type="text" id="emBotao" value="${esc(d?.botao_texto ?? '')}" placeholder="Ver o imóvel"></div>
            <div class="campo"><label for="emLink">Link do botão</label>
              <input type="text" inputmode="url" id="emLink" value="${esc(d?.botao_url ?? '')}" placeholder="https://maysimoveis.com/…">
              <p class="campo-dica">É o clique aqui que mostra quem se interessou.</p></div>
          </div>
        </div>

        <div class="ficha-secao em-previa">
          <div class="ficha-secao-topo"><h3>Como chega</h3><p id="emPreviaAssunto">Comece a escrever.</p></div>
          <iframe id="emPrevia" title="Prévia do e-mail" sandbox></iframe>
        </div>
      </div>

      ${rascunho ? `<div class="ficha-secao">
        <div class="ficha-secao-topo"><h3>2. A lista</h3>
          <p>Planilha Excel ou CSV com as colunas nome e e-mail. Só gente que conhece você ou deixou o contato.</p></div>
        <div class="em-arquivo">
          <input type="file" id="emArquivo" accept=".csv,.xlsx,.xls">
          <div id="emListaEstado">${jaNaLista ? `${jaNaLista} contatos carregados. Escolher outro arquivo substitui.` : 'Nenhuma lista ainda.'}</div>
        </div>
      </div>` : ''}`;

    const campos = () => ({
      assunto: el('emAssunto').value.trim(), corpo: el('emCorpo').value.trim(), imagem_url: imagem,
      botao_texto: el('emBotao').value.trim() || null, botao_url: el('emLink').value.trim() || null,
    });

    let espera = null;
    const previa = () => {
      clearTimeout(espera);
      espera = setTimeout(async () => {
        if (!el('emPrevia')) return;
        try {
          const p = await funcao({ acao: 'previa', disparo: campos() });
          if (!el('emPrevia')) return;
          el('emPrevia').srcdoc = p.html;
          el('emPreviaAssunto').textContent = p.assunto ? 'Assunto: ' + p.assunto : 'Sem assunto ainda.';
        } catch (e) { if (el('emPreviaAssunto')) el('emPreviaAssunto').textContent = 'Prévia indisponível: ' + e.message; }
      }, 500);
    };
    ['emAssunto', 'emCorpo', 'emBotao', 'emLink'].forEach(i => el(i).addEventListener('input', previa));

    const mostrarImagem = () => {
      el('emImagemEstado').innerHTML = imagem
        ? 'Foto escolhida. <button type="button" class="btn btn-mini" id="emTirar">Tirar</button>' : 'Sem foto.';
      if (imagem) el('emTirar').onclick = () => { imagem = null; el('emImagem').value = ''; mostrarImagem(); previa(); };
    };
    el('emImagem').onchange = async () => {
      const f = el('emImagem').files[0];
      if (!f) return;
      el('emImagemEstado').textContent = 'Enviando a foto…';
      try { imagem = (await Fotos.enviarUma(f, 'campanhas')).url; }
      catch (e) { avisar('Não consegui enviar a foto: ' + e.message); }
      mostrarImagem(); previa();
    };
    mostrarImagem(); previa();

    if (el('emArquivo')) el('emArquivo').onchange = () => el('emArquivo').files[0] && lerArquivo(el('emArquivo').files[0]);

    async function salvar() {
      const nome = el('emNome').value.trim();
      if (!nome) { avisar('Dê um nome ao envio.'); el('emNome').focus(); return false; }
      const dados = { nome, ...campos() };
      if (dados.botao_url && !/^https?:\/\//i.test(dados.botao_url)) {
        avisar('O link do botão precisa começar com https://'); el('emLink').focus(); return false;
      }
      if (d) {
        await db(supabaseClient.from('email_disparo').update(dados).eq('id', d.id), 'salvar');
        d = { ...d, ...dados };
      } else {
        d = await db(supabaseClient.from('email_disparo')
          .insert({ ...dados, created_by: Plataforma.perfil?.id ?? null }).select('*').single(), 'criar o envio');
      }
      if (lista.length) {
        await db(supabaseClient.from('email_destinatario').delete().eq('disparo_id', d.id), 'trocar a lista');
        for (let i = 0; i < lista.length; i += 500)
          await db(supabaseClient.from('email_destinatario').insert(
            lista.slice(i, i + 500).map((p, j) => ({ ...p, disparo_id: d.id, ordem: i + j }))), 'gravar a lista');
        jaNaLista = lista.length;
        lista = [];
      }
      return true;
    }

    el('emVoltar').onclick = () => d && !rascunho ? telaAcompanhar(d.id) : telaLista();
    el('emSalvar').onclick = async () => { if (await salvar()) avisar('Salvo.'); };
    el('emTeste').onclick = async () => {
      const b = el('emTeste');
      b.disabled = true; b.textContent = 'Enviando…';
      try { avisar('Teste enviado para ' + (await funcao({ acao: 'teste', disparo: campos() })).para); }
      catch (e) { alert(e.message); }
      b.disabled = false; b.textContent = 'Mandar teste para mim';
    };
    if (el('emExcluir')) el('emExcluir').onclick = () => excluir(d);
    if (el('emIniciar')) el('emIniciar').onclick = async () => {
      if (!estado.conta) return alert('Conecte a caixa de envio antes. Você pode salvar o rascunho agora.');
      const total = lista.length || jaNaLista;
      if (!el('emAssunto').value.trim() || !el('emCorpo').value.trim()) return avisar('Falta o assunto ou o texto.');
      if (!total) return avisar('Carregue a lista antes.');
      if (!confirm(`Iniciar o envio para ${total} contatos?\n\nVai um por vez, no ritmo configurado. Você pode pausar quando quiser.`)) return;
      if (!await salvar()) return;
      await db(supabaseClient.from('email_disparo')
        .update({ status: 'ativo', iniciado_em: new Date().toISOString() }).eq('id', d.id), 'iniciar');
      avisar('Envio iniciado.');
      telaAcompanhar(d.id);
    };
  }

  // ── A lista: acha as colunas pelo cabeçalho ou pelo @ ───────────────
  function lerArquivo(arquivo) {
    const saida = el('emListaEstado');
    if (typeof XLSX === 'undefined') { saida.textContent = 'A biblioteca de planilha não carregou. Recarregue a página.'; return; }
    const csv = /\.csv$/i.test(arquivo.name);
    const leitor = new FileReader();
    leitor.onload = async e => {
      let linhas;
      try {
        const livro = XLSX.read(e.target.result, csv ? { type: 'string', raw: true } : { type: 'array' });
        linhas = XLSX.utils.sheet_to_json(livro.Sheets[livro.SheetNames[0]], { header: 1, defval: '' });
      } catch (err) { saida.textContent = 'Não consegui ler o arquivo.'; return; }

      const valido = v => /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test(v);
      const texto = v => String(v ?? '').trim();
      const cab = (linhas[0] || []).map(texto);
      const temCab = !cab.some(c => c.includes('@'));
      let iEmail = temCab ? cab.findIndex(c => /e-?mail/i.test(c)) : -1;
      if (iEmail < 0) {
        const amostra = linhas.slice(0, 30).find(l => l.some(c => texto(c).includes('@')));
        iEmail = amostra ? amostra.findIndex(c => texto(c).includes('@')) : -1;
      }
      if (iEmail < 0) { lista = []; saida.textContent = 'Não achei nenhuma coluna com e-mail.'; return; }
      let iNome = temCab ? cab.findIndex(c => /^(nome|name|contato|cliente)/i.test(c)) : -1;
      if (iNome < 0 && !temCab && iEmail !== 0) iNome = 0;

      const sairam = new Set((await todas(() => supabaseClient.from('email_descadastro').select('email').order('email'))).map(x => x.email));
      const vistos = new Set();
      let repetidos = 0, ruins = 0, fora = 0;
      lista = [];
      linhas.slice(temCab ? 1 : 0).forEach(l => {
        const email = texto(l[iEmail]).toLowerCase();
        if (!email) return;
        if (!valido(email)) ruins++;
        else if (vistos.has(email)) repetidos++;
        else if (sairam.has(email)) fora++;
        else { vistos.add(email); lista.push({ email, nome: iNome >= 0 ? texto(l[iNome]) || null : null }); }
      });
      saida.textContent = [`${lista.length} prontos para envio`,
        repetidos && `${repetidos} repetidos`, ruins && `${ruins} mal escritos`,
        fora && `${fora} que já saíram ou voltaram`, iNome < 0 && 'sem coluna de nome',
        lista.length && 'clique em Salvar para gravar'].filter(Boolean).join(' · ');
    };
    csv ? leitor.readAsText(arquivo, 'UTF-8') : leitor.readAsArrayBuffer(arquivo);
  }

  async function excluir(d) {
    if (!confirm(`Excluir "${d.nome}" com a lista e os números dele? Não dá para desfazer.`)) return;
    await db(supabaseClient.from('email_disparo').delete().eq('id', d.id), 'excluir');
    avisar('Envio excluído.');
    telaLista();
  }

  // ══ 3. ACOMPANHAMENTO ═══════════════════════════════════════════════

  async function telaAcompanhar(id) {
    clearInterval(relogio);
    const [ds, rs, pessoas, cfg] = await Promise.all([
      db(supabaseClient.from('email_disparo').select('*').eq('id', id), 'abrir o envio'),
      db(supabaseClient.from('email_resumo').select('*').eq('disparo_id', id), 'números'),
      todas(() => supabaseClient.from('email_destinatario')
        .select('id,nome,email,status,enviado_em,aberto_em,clicado_em,cliques,erro').eq('disparo_id', id).order('ordem')),
      config(),
    ]);
    const d = ds[0];
    if (!d) return telaLista();
    const r = rs[0] || {};

    const filtros = {
      clicaram: ['Clicaram', p => p.clicado_em],
      abriram: ['Abriram', p => p.aberto_em],
      problemas: ['Problemas', p => ['erro', 'voltou', 'saiu'].includes(p.status)],
      todos: ['Todos', () => true],
    };
    const vistos = pessoas.filter(filtros[filtro][1]);

    alvo.innerHTML = `
      ${topo(d.nome, `<button class="btn" id="emVoltar">Voltar</button>
        <button class="btn btn-remover" id="emExcluir">Excluir</button>
        ${d.status === 'pausado' ? '<button class="btn" id="emEditar">Editar e-mail</button>' : ''}
        <button class="btn" id="emBaixar">Baixar planilha</button>
        ${d.status === 'ativo' ? '<button class="btn btn-primario" id="emPausar">Pausar</button>' : ''}
        ${d.status === 'pausado' ? '<button class="btn btn-primario" id="emContinuar">Continuar</button>' : ''}`,
        `${SITUACAO[d.status]} · ${r.total || 0} contatos · ${r.na_fila || 0} na fila`)}

      ${cfg.pausa_motivo ? `<div class="em-aviso em-parado"><div><b>Envio parado</b><span>${esc(cfg.pausa_motivo)}</span></div></div>` : ''}
      <div class="em-bloco">${numeros(r)}
        <p class="campo-dica">"Abriu" é só um indício: alguns leitores abrem sozinhos e outros escondem. O clique é o sinal confiável.</p></div>

      <div class="cp-abas em-abas">${Object.entries(filtros).map(([k, [rotulo, f]]) =>
        `<button class="cp-aba${filtro === k ? ' ativo' : ''}" data-f="${k}">${rotulo} (${pessoas.filter(f).length})</button>`).join('')}</div>

      <div class="em-pessoas">${vistos.length ? vistos.slice(0, 300).map(p => `
        <div class="em-pessoa">
          <div><b>${esc(p.nome || p.email)}</b><span>${p.nome ? esc(p.email) : ''}</span></div>
          <div class="em-marcas">
            ${p.clicado_em ? `<span class="em-selo em-selo-clicou">Clicou ${quando(p.clicado_em)}</span>` : ''}
            ${!p.clicado_em && p.aberto_em ? `<span class="em-selo">Abriu ${quando(p.aberto_em)}</span>` : ''}
            <span class="em-selo em-selo-${p.status}" title="${esc(p.erro || '')}">${STATUS[p.status]}</span>
            <button class="btn btn-mini" data-tirar="${esc(p.email)}" title="Nunca mais enviar para este endereço">Tirar da lista</button>
          </div>
        </div>`).join('') + (vistos.length > 300 ? `<p class="campo-dica">Mostrando 300 de ${vistos.length}. A planilha tem todos.</p>` : '')
        : '<div class="vazio"><p>Ninguém aqui ainda.</p></div>'}</div>`;

    const situacao = async (status) => {
      await db(supabaseClient.from('email_disparo').update({ status }).eq('id', id), 'mudar a situação');
      telaAcompanhar(id);
    };
    el('emVoltar').onclick = () => telaLista();
    el('emExcluir').onclick = () => excluir(d);
    if (el('emEditar')) el('emEditar').onclick = () => telaEditor(d);
    if (el('emPausar')) el('emPausar').onclick = () => situacao('pausado');
    if (el('emContinuar')) el('emContinuar').onclick = () => situacao('ativo');
    el('emBaixar').onclick = () => {
      const folha = XLSX.utils.aoa_to_sheet([['Nome', 'E-mail', 'Situação', 'Enviado', 'Abriu', 'Clicou'],
        ...pessoas.map(p => [p.nome || '', p.email, STATUS[p.status], quando(p.enviado_em), quando(p.aberto_em), quando(p.clicado_em)])]);
      const livro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(livro, folha, 'Envio');
      XLSX.writeFile(livro, d.nome.replace(/[^\p{L}\p{N} _-]/gu, '').trim() + '.xlsx');
    };
    // Para quem respondeu o e-mail pedindo para sair: vale para todos os envios.
    alvo.querySelectorAll('[data-tirar]').forEach(b => b.onclick = async () => {
      const email = b.dataset.tirar;
      if (!confirm(`Nunca mais enviar para ${email}?`)) return;
      await db(supabaseClient.from('email_descadastro')
        .upsert({ email }, { onConflict: 'email', ignoreDuplicates: true }), 'tirar da lista');
      await db(supabaseClient.from('email_destinatario').update({ status: 'saiu' })
        .eq('email', email).eq('status', 'fila'), 'tirar da fila');
      avisar('Tirado da lista.');
      telaAcompanhar(id);
    });
    alvo.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = b.dataset.f; telaAcompanhar(id); });

    // Com envio rodando, os números se atualizam sozinhos enquanto a tela
    // estiver aberta; saiu dela, o relógio para.
    if (d.status === 'ativo') relogio = setInterval(() => {
      if (!el('emPausar')) return clearInterval(relogio);
      telaAcompanhar(id);
    }, 60000);
  }

  return { montar };
})();
