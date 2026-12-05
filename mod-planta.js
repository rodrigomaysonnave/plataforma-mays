// ══════════════════════════════════════════════════════════════════════
// SALA DE GUERRA · EMPREENDIMENTOS NA PLANTA (migração 94)
//
// Botoeira: espelho do prédio mostrando só as unidades com na_botoeira =
// true, com valor de tabela. Toque numa unidade abre a proposta: fluxo
// editável (entrada, mensais, balões, saldo nas chaves), VPL da proposta
// contra a VPL da tabela, cliente já cadastrado ou novo. Salvar cria o
// contato (se novo), o negócio na etapa Proposta e a proposta com o fluxo.
//
// Configurações: liga/desliga de cada unidade (venda tira, distrato
// devolve). Todo movimento fica em empreendimento_unidade_mov.
// ══════════════════════════════════════════════════════════════════════

(() => {
  'use strict';
  const { db, esc, avisar } = Plataforma;
  const ETAPA_PROPOSTA = '609d6bd3-ccee-4df5-b06a-60417c32b8b2';

  const brl = v => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const brl0 = v => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 });

  let vagas = [], alvo, foco, emp, unidades = [], movs = [], aba = 'botoeira', filtro = '', voltar, P = null, contatos = null;

  async function carregar() {
    [[emp], unidades] = await Promise.all([
      db(supabaseClient.from('empreendimento').select('id,nome').eq('id', foco.empreendimento_id), 'carregar empreendimento'),
      db(supabaseClient.from('empreendimento_unidade').select('*').eq('empreendimento_id', foco.empreendimento_id), 'carregar unidades'),
    ]);
    unidades.forEach(u => { u.n = +u.numero; });
    vagas = await db(supabaseClient.from('empreendimento_vaga').select('*').eq('empreendimento_id', foco.empreendimento_id)
      .order('ordem_pavimento'), 'carregar vagas');
    const numV = c => +(c.match(/\d+/) || [999])[0] + (c.startsWith('Spec') ? 1000 : 0);
    vagas.sort((a, b) => a.ordem_pavimento - b.ordem_pavimento || numV(a.codigo) - numV(b.codigo));
  }
  const pavimentos = () => [...new Set(vagas.map(v => v.pavimento))];
  const ajusteTxt = a => a == null ? 'sem preço' : +a === 0 ? 'embutido' : (+a > 0 ? '+ ' : '− ') + brl0(Math.abs(+a));
  const precoVaga = v => ajusteTxt(v.valor_upgrade);
  // Item de venda: vaga D sozinha, ou par de S (uma bolinha no painel).
  const parDe = v => v.par ? vagas.find(x => x.codigo === v.par) : null;
  const numCod = c => +(c.match(/\d+/) || [9999])[0];
  function itensVaga() {
    return vagas.filter(v => { const q = parDe(v); return !q || numCod(v.codigo) < numCod(q.codigo); }).map(v => {
      const q = parDe(v), aj = v.valor_upgrade ?? q?.valor_upgrade ?? null;
      return { id: v.id, nome: q ? `${v.codigo} + ${q.codigo}` : v.codigo, ajuste: aj, disponivel: v.disponivel && (!q || q.disponivel),
        pavimento: v.pavimento, medida: v.medida || q?.medida, categoria: v.categoria };
    });
  }

  // Configurações: preço de upgrade, medida e disponibilidade de cada vaga.
  function configVagas() {
    return `<div class="ficha-secao"><h3>Vagas de garagem</h3>
      <p class="secao-meta">Ajuste sobre o preço 30/70 da unidade: 0 = embutido na tabela, + acrescenta, − desconta. Vazio = ainda sem preço. Vagas S são vendidas em par (uma bolinha no painel): informe o par. Ajustar ou marcar uma vaga do par vale para as duas.</p>
      ${pavimentos().map(pv => { const vs = vagas.filter(v => v.pavimento === pv), d = vs.filter(v => v.disponivel).length;
        return `<div class="sp-vagas-pav"><h4>${esc(pv)}</h4><span class="secao-meta">${d} disponíveis de ${vs.length}</span></div>
        <div class="sp-vagas-cfg">${vs.map(v => `
          <div class="sp-vaga-cfg${v.disponivel ? '' : ' sp-vaga-off'}">
            <div class="sp-vaga-cab"><b>${esc(v.codigo)}</b>${v.categoria ? `<span class="sp-tag">${esc(v.categoria)}</span>` : ''}${v.par ? `<span class="sp-par">par ${esc(v.par)}</span>` : ''}
              <button type="button" class="sp-vaga-status" data-vaga-tog="${v.id}" title="Tocar para alternar">${v.disponivel ? 'Disponível' : 'Vendida'}</button></div>
            <label><span>Medida</span><input type="text" placeholder="—" value="${esc(v.medida || '')}" data-vaga="${v.id}" data-campo="medida"></label>
            <label><span>Ajuste R$ (+/−)</span><input type="number" step="1000" placeholder="—" value="${v.valor_upgrade ?? ''}" data-vaga="${v.id}" data-campo="valor_upgrade"></label>
            <label class="sp-vaga-parcampo"><span>Par</span><input type="text" placeholder="sozinha" value="${esc(v.par || '')}" data-vaga="${v.id}" data-campo="par"></label>
          </div>`).join('')}</div>`; }).join('')}
    </div>`;
  }

  async function carregarMovs() {
    const ids = unidades.map(u => u.id);
    movs = await db(supabaseClient.from('empreendimento_unidade_mov').select('*')
      .in('unidade_id', ids).order('quando', { ascending: false }).limit(40), 'carregar histórico');
  }

  let propostas = [];
  async function carregarPropostas() {
    propostas = await db(supabaseClient.from('proposta')
      .select('id,negocio_id,valor,fluxo,condicoes,situacao,created_at,unidade_id,vpl_tabela,vpl_proposta,contato(nome,telefone,email),perfil:created_by(nome,creci)')
      .eq('empreendimento_id', foco.empreendimento_id).order('created_at', { ascending: false }), 'carregar propostas');
  }
  function listaPropostas() {
    if (!propostas.length) return '<div class="vazio"><p>Nenhuma proposta salva ainda. Toque numa unidade na Botoeira para montar a primeira.</p></div>';
    const nU = id => (unidades.find(u => u.id === id) || {}).numero || '—';
    return `<table class="cad-tabela"><thead><tr><th>Data</th><th>Unidade</th><th>Cliente</th><th>Condição</th><th>Valor</th><th>VPL vs 30/70</th><th>Corretor</th><th></th></tr></thead><tbody>
      ${propostas.map(p => { const d = p.vpl_tabela ? (p.vpl_proposta / p.vpl_tabela - 1) * 100 : 0; return `<tr>
        <td>${new Date(p.created_at).toLocaleDateString('pt-BR')}</td><td><b>${esc(nU(p.unidade_id))}</b></td>
        <td>${esc(p.contato?.nome || '—')}</td><td>${esc((/Fluxo (.+?) \(/.exec(p.condicoes || '') || [])[1] || '—')}</td>
        <td>${brl(p.valor)}</td><td style="color:var(${d >= -0.005 ? '--verde' : '--vermelho'})">${d >= 0 ? '+' : ''}${d.toFixed(2)}%</td>
        <td>${esc(p.perfil?.nome || '—')}</td><td class="sp-acoes"><button class="btn btn-mini" data-pdf="${p.id}">PDF</button><button class="btn btn-mini btn-remover" data-apagar="${p.id}">Apagar</button></td></tr>`; }).join('')}
    </tbody></table>`;
  }

  const finais = () => [...new Set(unidades.map(u => u.final))].sort();
  const areaFinal = f => { const a = unidades.filter(u => u.final === f && !u.rotulo).map(u => +u.area_privativa); return a.length ? Math.round(a[0]) + ' m²' : ''; };

  function espelho(modo) {
    const fs = finais(), andares = [...new Set(unidades.map(u => u.andar))].sort((a, b) => b - a);
    let h = `<div class="sp-espelho" style="grid-template-columns:48px repeat(${fs.length},minmax(118px,1fr))"><div></div>` +
      fs.map(f => `<div class="sp-colcab"><b>Final ${esc(f)}</b>${areaFinal(f)}</div>`).join('');
    andares.forEach(a => {
      h += `<div class="sp-andar">${a}º</div>`;
      fs.forEach(f => {
        const u = unidades.find(x => x.andar === a && x.final === f);
        if (!u) { h += '<div class="sp-un sp-oculta"></div>'; return; }
        const rot = u.rotulo ? `<span class="sp-tag">${esc(u.rotulo)}</span>` : '';
        if (modo === 'botoeira') {
          h += u.na_botoeira && (!filtro || filtro === f)
            ? `<button class="sp-un sp-disp" data-un="${u.id}"><span class="sp-n">${esc(u.numero)}${rot}</span><span class="sp-v">${brl0(u.valor_tabela)}</span><span class="sp-a">${Math.round(u.area_privativa)} m²</span></button>`
            : !u.na_botoeira
              ? `<div class="sp-un sp-inerte" aria-disabled="true"><span class="sp-n">${esc(u.numero)}${rot}</span><span class="sp-v">vendida</span><span class="sp-a">${Math.round(u.area_privativa)} m²</span></div>`
              : '<div class="sp-un sp-vazia"></div>';
        } else {
          h += `<button class="sp-un ${u.na_botoeira ? 'sp-disp' : 'sp-vend'}" data-cfg="${u.id}"><span class="sp-n">${esc(u.numero)}${rot}</span><span class="sp-v">${u.na_botoeira ? 'na botoeira' : 'vendida'}</span><span class="sp-a">${brl0(u.valor_tabela)}</span></button>`;
        }
      });
    });
    return h + '</div>';
  }

  function desenhar() {
    const ds = unidades.filter(u => u.na_botoeira);
    const vgv = ds.reduce((s, u) => s + +u.valor_tabela, 0);
    const vgvVend = unidades.filter(u => !u.na_botoeira).reduce((s, u) => s + +u.valor_tabela, 0);
    const nomeU = id => (unidades.find(u => u.id === id) || {}).numero;
    alvo.innerHTML = `
      <div class="secao-topo">
        <div class="secao-titulo"><div class="ponto"></div>
          <div><h2>${esc(emp.nome)}</h2>
          <div class="secao-meta">Sala de guerra · na planta · ${esc(foco.tabela_nome || 'tabela')}${foco.tabela_data ? ' de ' + new Date(foco.tabela_data + 'T12:00').toLocaleDateString('pt-BR') : ''}</div></div>
        </div>
        <div class="secao-acoes">
          <button class="btn" id="spVoltar">← Sala de guerra</button>
          <button class="btn${aba === 'botoeira' ? ' btn-primario' : ''}" data-aba="botoeira">Botoeira</button>
          <button class="btn${aba === 'propostas' ? ' btn-primario' : ''}" data-aba="propostas">Propostas</button>
          <button class="btn${aba === 'config' ? ' btn-primario' : ''}" data-aba="config">Configurações</button>
        </div>
      </div>
      ${aba === 'propostas' ? listaPropostas() : aba === 'botoeira' ? `
        <div class="painel-numeros">
          <div class="num"><span class="num-v">${ds.length}</span><span class="num-r">Disponíveis de ${unidades.length}</span></div>
          <div class="num"><span class="num-v">${unidades.length - ds.length}</span><span class="num-r">Vendidas</span></div>
          <div class="num"><span class="num-v">${brl0(vgv)}</span><span class="num-r">VGV em estoque</span></div>
          <div class="num"><span class="num-v">${brl0(vgvVend)}</span><span class="num-r">VGV vendido (${Math.round(vgvVend / (vgv + vgvVend) * 100)}% do total)</span></div>
        </div>
        <div class="sp-filtros">
          <button class="sp-chip${!filtro ? ' on' : ''}" data-f="">Todas</button>
          ${finais().map(f => `<button class="sp-chip${filtro === f ? ' on' : ''}" data-f="${esc(f)}">Final ${esc(f)} · ${areaFinal(f)}</button>`).join('')}
        </div>
        <div class="sp-rolar">${espelho('botoeira')}</div>
        <p class="secao-meta">Só aparecem as unidades liberadas. Toque numa unidade para montar a proposta.</p>` : `
        <button class="btn btn-primario" data-aba="botoeira" style="margin-bottom:12px">← Voltar para a botoeira</button>
        <div class="sp-aviso">Toque na unidade para tirar ou devolver à botoeira. Venda tira; distrato devolve. Cada mudança fica registrada.</div>
        <div class="sp-linha">
          <label class="secao-meta">Taxa da VPL (% ao mês)</label><input type="number" step="0.05" id="spTaxa" value="${foco.taxa_vpl_mes}" class="sp-mini">
          <label class="secao-meta">Chaves no mês</label><input type="number" id="spChaves" value="${foco.chaves_mes}" class="sp-mini">
          <button class="btn" id="spSalvarCfg">Salvar</button>
        </div>
        <div class="sp-rolar">${espelho('config')}</div>
        ${configVagas()}
        <div class="ficha-secao"><h3>Movimentação</h3>
          <ul class="cfg-itens">${movs.map(m => `<li class="cfg-item"><div class="cfg-item-nome"><strong>${esc(nomeU(m.unidade_id))}</strong> · ${m.na_botoeira ? 'na botoeira' : 'vendida'} · ${new Date(m.quando).toLocaleString('pt-BR')}
            <br><span class="secao-meta">${esc(m.motivo || '')}</span></div></li>`).join('')}</ul></div>`}`;

    alvo.querySelector('#spVoltar').onclick = voltar;
    alvo.querySelectorAll('[data-aba]').forEach(b => b.onclick = async () => { aba = b.dataset.aba; if (aba === 'config') await carregarMovs(); if (aba === 'propostas') await carregarPropostas(); desenhar(); });
    alvo.querySelectorAll('[data-pdf]').forEach(b => b.onclick = () => {
      const p = propostas.find(x => x.id === b.dataset.pdf), u = unidades.find(x => x.id === p.unidade_id);
      const m = /Fluxo (.+?) \(desconto ([\d.]+)%\)\n?([\s\S]*)/.exec(p.condicoes || '') || [];
      exportarPDF({ u, fluxo: p.fluxo || [], tab: m[1] || '—', desc: +(m[2] || 0), cli: p.contato || {}, obs: m[3] || '', data: p.created_at, corretor: p.perfil,
        vagasP: (p.vagas || []).filter(v => v.ajuste !== undefined).map(v => ({ codigo: v.codigo, ajuste: +v.ajuste })) });
    });
    alvo.querySelectorAll('[data-apagar]').forEach(b => b.onclick = async () => {
      const p = propostas.find(x => x.id === b.dataset.apagar), nU = (unidades.find(u => u.id === p.unidade_id) || {}).numero;
      if (!confirm(`Apagar a proposta da unidade ${nU} para ${p.contato?.nome || 'o cliente'}?\n\nO negócio que ela criou no funil também sai. O cadastro do cliente fica.`)) return;
      await db(supabaseClient.from('proposta').delete().eq('id', p.id), 'apagar a proposta');
      if (p.negocio_id) {
        const resto = await db(supabaseClient.from('proposta').select('id').eq('negocio_id', p.negocio_id).limit(1), 'conferir negócio');
        if (!resto.length) await db(supabaseClient.from('negocio').delete().eq('id', p.negocio_id), 'apagar o negócio');
      }
      avisar('Proposta apagada.'); await carregarPropostas(); desenhar();
    });
    alvo.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = b.dataset.f; desenhar(); });
    alvo.querySelectorAll('[data-un]').forEach(b => b.onclick = () => abrirProposta(b.dataset.un));
    alvo.querySelectorAll('[data-cfg]').forEach(b => b.onclick = () => alternar(b.dataset.cfg));
    alvo.querySelectorAll('[data-vaga]').forEach(i => i.onchange = async () => {
      const v = vagas.find(x => x.id === i.dataset.vaga), c = i.dataset.campo;
      const val = c === 'valor_upgrade' ? (i.value === '' ? null : +i.value) : c === 'par' ? (i.value.trim().toUpperCase() || null) : (i.value.trim() || null);
      if (c === 'par') {
        const antigo = parDe(v); if (antigo) { await db(supabaseClient.from('empreendimento_vaga').update({ par: null }).eq('id', antigo.id), 'salvar par'); antigo.par = null; }
        const novo = val && vagas.find(x => x.codigo === val);
        if (val && !novo) { avisar(`Não existe a vaga ${val}.`); i.value = v.par || ''; return; }
        if (novo) { await db(supabaseClient.from('empreendimento_vaga').update({ par: v.codigo }).eq('id', novo.id), 'salvar par'); novo.par = v.codigo; }
      } else if (c === 'valor_upgrade' && parDe(v)) {
        const q = parDe(v); await db(supabaseClient.from('empreendimento_vaga').update({ valor_upgrade: val }).eq('id', q.id), 'salvar vaga'); q.valor_upgrade = val;
      }
      await db(supabaseClient.from('empreendimento_vaga').update({ [c]: val }).eq('id', v.id), 'salvar vaga');
      v[c] = val; if (c !== 'medida') { const y = window.scrollY; desenhar(); window.scrollTo(0, y); }
    });
    alvo.querySelectorAll('[data-vaga-tog]').forEach(b => b.onclick = async () => {
      const v = vagas.find(x => x.id === b.dataset.vagaTog);
      const alvos = [v, parDe(v)].filter(Boolean), nv = !v.disponivel;
      await db(supabaseClient.from('empreendimento_vaga').update({ disponivel: nv }).in('id', alvos.map(x => x.id)), 'salvar vaga');
      alvos.forEach(x => { x.disponivel = nv; }); const y = window.scrollY; desenhar(); window.scrollTo(0, y);
    });
    const sc = alvo.querySelector('#spSalvarCfg');
    if (sc) sc.onclick = async () => {
      const taxa = +alvo.querySelector('#spTaxa').value, chaves = +alvo.querySelector('#spChaves').value;
      await db(supabaseClient.from('empreendimento_foco').update({ taxa_vpl_mes: taxa, chaves_mes: chaves }).eq('id', foco.id), 'salvar configuração');
      foco.taxa_vpl_mes = taxa; foco.chaves_mes = chaves; avisar('Configuração salva.');
    };
  }

  async function alternar(id) {
    const u = unidades.find(x => x.id === id), novo = !u.na_botoeira;
    const motivo = prompt(novo ? `Devolver ${u.numero} à botoeira. Motivo (ex.: distrato):` : `Tirar ${u.numero} da botoeira. Motivo (ex.: vendida para…):`, novo ? 'Distrato' : 'Vendida');
    if (motivo === null) return;
    await db(supabaseClient.from('empreendimento_unidade').update({ na_botoeira: novo }).eq('id', id), 'atualizar unidade');
    await db(supabaseClient.from('empreendimento_unidade_mov').insert({ unidade_id: id, na_botoeira: novo, motivo, quem: Plataforma.perfil.id }), 'registrar movimento');
    u.na_botoeira = novo;
    await carregarMovs(); desenhar();
  }

  // ── Proposta / VPL ───────────────────────────────────────────────────
  // Tabelas da construtora (conferidas nas 72 unidades em 05/12/2026). Todas
  // partem do valor da 30/70 e dão desconto: cada 10% a mais pago antes das
  // chaves = 1% (40/60 a 70/30). Durante a obra (100% antes das chaves) é
  // 7,5% e à vista 15%: as duas fogem da regra, são da tabela.
  const TABELAS = [
    { id: '30/70', desc: 0, e: .10, m: .15, a: .05, s: .70 },
    { id: '40/60', desc: 1, e: .10, m: .20, a: .10, s: .60 },
    { id: '50/50', desc: 2, e: .10, m: .25, a: .15, s: .50 },
    { id: '60/40', desc: 3, e: .10, m: .30, a: .20, s: .40 },
    { id: '70/30', desc: 4, e: .10, m: .35, a: .25, s: .30 },
    { id: 'Durante a obra', desc: 7.5, e: .20, m: .40, a: .40, s: 0 },
    { id: 'À vista', desc: 15, vista: true },
    { id: 'Personalizado', pers: true },
  ];
  // Personalizado: desconto pela regra, proporcional (35% antes das chaves = 0,5%).
  const descPers = p => Math.max(0, (p.e + p.m + p.a - 30) / 10);

  function tabelaAtual(u, id, pers) {
    const t = TABELAS.find(x => x.id === id) || TABELAS[0];
    if (t.pers) { const d = descPers(pers); return { id: t.id, desc: d, e: pers.e / 100, m: pers.m / 100, a: pers.a / 100, s: Math.max(0, 1 - (pers.e + pers.m + pers.a) / 100) }; }
    if (t.id === '30/70' && u.fluxo) { const f = u.fluxo; return { id: t.id, desc: 0, e: f.entrada, m: f.mensais, a: f.anuais, s: f.saldo }; }
    return t;
  }

  function fluxoDe(u, id, pers) {
    const t = tabelaAtual(u, id, pers), v = (+u.valor_tabela + somaVagas()) * (1 - t.desc / 100);
    if (t.vista) return [{ tipo: 'À vista', qtd: 1, valor: v, mes1: 0, passo: 1 }];
    const l = [
      { tipo: 'Entrada', qtd: 1, valor: v * t.e, mes1: 0, passo: 1 },
      { tipo: 'Mensais', qtd: 42, valor: v * t.m / 42, mes1: 1, passo: 1 },
      { tipo: 'Anuais (balão)', qtd: 3, valor: v * t.a / 3, mes1: 12, passo: 12 },
    ];
    if (t.s > 0) l.push({ tipo: 'Saldo nas chaves', qtd: 1, valor: v * t.s, mes1: foco.chaves_mes, passo: 1 });
    return l.filter(x => x.valor > 0);
  }
  // O ajuste das vagas entra no valor 30/70 da unidade e recebe o desconto da tabela.
  const vagasEscolhidas = () => P ? P.vagasSel.map(id => itensVaga().find(x => x.id === id)).filter(Boolean) : [];
  const somaVagas = () => vagasEscolhidas().reduce((s, x) => s + +(x.ajuste || 0), 0);
  const comVagas = fl => fl.filter(l => !l.vaga);
  const fluxoTabela = u => fluxoDe(u, '30/70');
  const valorLiquido = () => (+P.u.valor_tabela + somaVagas()) * (1 - tabelaAtual(P.u, P.tab, P.pers).desc / 100);

  const total = fl => fl.reduce((s, l) => s + l.qtd * l.valor, 0);
  const vpl = fl => { const i = foco.taxa_vpl_mes / 100; let s = 0; fl.forEach(l => { for (let k = 0; k < l.qtd; k++) s += l.valor / Math.pow(1 + i, l.mes1 + k * l.passo); }); return s; };

  async function abrirProposta(id) {
    if (!contatos) contatos = await db(supabaseClient.from('contato').select('id,nome,telefone,email').eq('ativo', true).order('nome'), 'carregar clientes');
    const u = unidades.find(x => x.id === id);
    P = { u, manter: true, vagasSel: [], tab: '30/70', pers: { e: 10, m: 15, a: 5 }, fluxo: fluxoTabela(u), modo: 'existente', contatoId: '', novo: { nome: '', telefone: '', email: '' }, obs: '' };
    let fundo = document.querySelector('.sg-painel-fundo');
    if (!fundo) {
      fundo = document.createElement('div'); fundo.className = 'sg-painel-fundo';
      fundo.innerHTML = '<div class="sg-painel sp-painel" id="spPainel"></div>';
      fundo.addEventListener('click', e => { if (e.target === fundo) fechar(); });
      document.body.appendChild(fundo);
      requestAnimationFrame(() => fundo.querySelector('.sg-painel').classList.add('aberto'));
    }
    pintar();
  }
  function fechar() { document.querySelector('.sg-painel-fundo')?.remove(); P = null; }

  // Quando "manter o valor da tabela" está ligado, a diferença entre o total
  // e o valor da tabela escolhida vai para a linha de mensais (repartida
  // igual entre as parcelas). Não mexe se a linha editada for a própria mensal.
  function rebalancear(editada) {
    // Permuta antecipa o saldo: o valor dela sai do saldo nas chaves, sem
    // gerar desconto (decisão de 05/12/2026). Se o saldo não comportar, o
    // resto sai das mensais.
    const ed = P.fluxo[editada];
    const sd = P.fluxo.findIndex(l => /^saldo/i.test(l.tipo));
    if (ed && /permuta/i.test(ed.tipo) && sd >= 0) {
      const sl = P.fluxo[sd], novoS = sl.qtd * sl.valor + (valorLiquido() - total(P.fluxo));
      sl.valor = Math.max(0, novoS) / sl.qtd;
    }
    const m = P.fluxo.findIndex(l => /^mensa/i.test(l.tipo));
    if (m < 0 || m === editada) return;
    const l = P.fluxo[m];
    // 1) total nominal igual ao valor da tabela escolhida
    const novo = l.qtd * l.valor + (valorLiquido() - total(P.fluxo));
    if (novo < 0) { avisar('As outras parcelas já passam do valor da tabela: as mensais ficariam negativas. Ajuste manualmente.'); return; }
    l.valor = novo / l.qtd;
    // 2) VPL nunca abaixo da tabela 30/70: o que faltar em valor presente vai para as mensais
    const falta = vpl(comVagas(fluxoTabela(P.u))) - vpl(P.fluxo);
    if (falta > 0.005) {
      const i = foco.taxa_vpl_mes / 100; let fator = 0;
      for (let k = 0; k < l.qtd; k++) fator += 1 / Math.pow(1 + i, l.mes1 + k * l.passo);
      l.valor += falta / fator;
    }
  }
  const entradaTravada = l => /^entrada/i.test(l.tipo) && P.tab !== 'Personalizado';
  const mesTxt = m => { const d = new Date(); d.setMonth(d.getMonth() + (+m || 0)); return +m === 0 ? 'assinatura' : d.toLocaleDateString('pt-BR', { month: '2-digit', year: 'numeric' }); };

  function pintar() {
    const el = document.getElementById('spPainel'); if (!el) return;
    const u = P.u, vT = vpl(comVagas(fluxoTabela(u))), vP = vpl(P.fluxo), tP = total(P.fluxo), dif = (vP / vT - 1) * 100;
    const ok = dif >= -0.005;
    el.innerHTML = `
      <div class="sg-painel-topo">
        <div><h2>Unidade ${esc(u.numero)} ${u.rotulo ? `<span class="sp-tag">${esc(u.rotulo)}</span>` : ''}</h2>
          <div class="secao-meta">${esc(emp.nome)} · ${u.andar}º andar · final ${esc(u.final)} · ${Math.round(u.area_privativa)} m² · tabela ${brl(u.valor_tabela)}</div></div>
        <button class="sg-painel-fechar" id="spFechar" type="button">×</button>
      </div>

      <div class="ficha-secao"><h3>Cliente</h3>
        <div class="sp-linha">
          <button class="sp-chip${P.modo === 'existente' ? ' on' : ''}" data-modo="existente">Já cadastrado</button>
          <button class="sp-chip${P.modo === 'novo' ? ' on' : ''}" data-modo="novo">Novo cliente</button>
        </div>
        ${P.modo === 'existente' ? `
          <input list="spContatos" id="spBuscaCli" placeholder="Buscar cliente pelo nome ou telefone…" value="${esc((contatos.find(c => c.id === P.contatoId) || {}).nome || '')}">
          <datalist id="spContatos">${contatos.map(c => `<option value="${esc(c.nome)}">${esc(c.telefone || '')}</option>`).join('')}</datalist>` : `
          <div class="sp-g2">
            <input id="spNNome" placeholder="Nome completo" value="${esc(P.novo.nome)}">
            <input id="spNTel" placeholder="WhatsApp" value="${esc(P.novo.telefone)}">
            <input id="spNEmail" placeholder="E-mail" value="${esc(P.novo.email)}">
          </div>`}
      </div>

      <div class="ficha-secao"><h3>Vagas de garagem</h3>
        <p class="secao-meta">Escolha a vaga da unidade. Embutida não muda o preço; + acrescenta e − desconta no valor 30/70, e o desconto da tabela vale sobre o total.</p>
        <div class="sp-linha">
          <select id="spVagaSel"><option value="">Escolher vaga…</option>
            ${pavimentos().map(pv => `<optgroup label="${esc(pv)}">${itensVaga().filter(v => v.pavimento === pv && v.disponivel && !P.vagasSel.includes(v.id)).map(v =>
              `<option value="${v.id}">${esc(v.nome)}${v.categoria ? ' · ' + esc(v.categoria) : ''}${v.medida ? ' · ' + esc(v.medida) : ''} · ${ajusteTxt(v.ajuste)}</option>`).join('')}</optgroup>`).join('')}
          </select>
          <button class="btn btn-mini" id="spVagaAdd" type="button">Escolher</button>
        </div>
        ${P.vagasSel.length ? `<div class="sp-linha">${vagasEscolhidas().map(v =>
          `<span class="sp-chip on">${esc(v.nome)} · ${ajusteTxt(v.ajuste)} <button class="sp-chip-x" data-vaga-del="${v.id}" type="button">×</button></span>`).join('')}</div>` : ''}
      </div>

      <div class="ficha-secao"><h3>Fluxo da proposta</h3>
        <div class="sp-linha sp-tabelas">${TABELAS.map(t => `<button class="sp-chip${P.tab === t.id ? ' on' : ''}" data-tab="${esc(t.id)}">${esc(t.id)}${t.desc ? ` <small>−${String(t.desc).replace('.', ',')}%</small>` : ''}</button>`).join('')}</div>
        ${P.tab === 'Personalizado' ? `<div class="sp-linha">
          <label class="secao-meta">Entrada % (mín. 10)</label><input type="number" min="10" class="sp-mini" data-pers="e" value="${P.pers.e}">
          <label class="secao-meta">Mensais %</label><input type="number" class="sp-mini" data-pers="m" value="${P.pers.m}">
          <label class="secao-meta">Anuais %</label><input type="number" class="sp-mini" data-pers="a" value="${P.pers.a}">
          <span class="secao-meta">Saldo nas chaves ${Math.max(0, 100 - P.pers.e - P.pers.m - P.pers.a)}% · desconto ${descPers(P.pers).toFixed(2).replace('.', ',')}% (cada 10% antes das chaves acima de 30% = 1%)</span>
        </div>` : ''}
        <p class="secao-meta">Tabela ${esc(P.tab)}: ${brl(u.valor_tabela)}${somaVagas() ? ` ${somaVagas() > 0 ? '+' : '−'} vaga ${brl(Math.abs(somaVagas()))}` : ''} − ${tabelaAtual(u, P.tab, P.pers).desc.toString().replace('.', ',')}% = <b>${brl(valorLiquido())}</b></p>
        <div class="sp-rolar"><table class="cad-tabela sp-fluxo"><thead><tr><th>Parcela</th><th>Qtd</th><th>Valor unitário</th><th title="Mês do primeiro vencimento">1º mês</th><th title="Intervalo entre parcelas, em meses">A cada</th><th>Subtotal</th><th></th></tr></thead><tbody>
        ${P.fluxo.map((l, i) => `<tr>
          <td><input data-i="${i}" data-k="tipo" value="${esc(l.tipo)}"></td>
          <td><input data-i="${i}" data-k="qtd" type="number" value="${l.qtd}" class="sp-mini"></td>
          <td><input data-i="${i}" data-k="valor" type="number" step="0.01" value="${l.valor.toFixed(2)}"${entradaTravada(l) ? ' disabled title="Na tabela pré-definida a entrada é o percentual da tabela"' : ''}></td>
          <td><input data-i="${i}" data-k="mes1" type="number" value="${l.mes1}" class="sp-mini"><small class="sp-data">${mesTxt(l.mes1)}</small></td>
          <td><input data-i="${i}" data-k="passo" type="number" value="${l.passo}" class="sp-mini"></td>
          <td class="sp-dir">${brl(l.qtd * l.valor)}</td>
          <td class="sp-acoes">${l.qtd === 1 && !l.vaga ? `<button class="btn btn-mini" data-dividir="${i}" type="button" title="Dividir em duas parcelas">÷2</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="sp-manter">Valor e VPL travados na tabela: o que mudar em entrada, balões, saldo ou datas é compensado nas mensais.</p>
        <div class="sp-linha">
          <button class="btn btn-mini" id="spBalao">+ Balão</button>
          <button class="btn btn-mini" id="spPermuta">+ Permuta</button>
          <button class="btn btn-mini" id="spReset">Voltar ao fluxo da tabela escolhida</button>
        </div>
        <div class="sp-resumo">
          <div><span class="secao-meta">Total nominal</span><b>${brl(tP)}</b><span class="secao-meta">${tP >= valorLiquido() ? '+' : ''}${brl(tP - valorLiquido())} vs tabela ${esc(P.tab)}</span></div>
          <div><span class="secao-meta">VPL tabela 30/70 (${foco.taxa_vpl_mes}% a.m.)</span><b>${brl(vT)}</b></div>
          <div class="${ok ? 'sp-ok' : 'sp-ruim'}"><span class="secao-meta">VPL proposta</span><b>${brl(vP)}</b><span class="secao-meta">${dif >= 0 ? '+' : ''}${dif.toFixed(2)}% · ${brl(vP - vT)}</span></div>
        </div>
        <p class="secao-meta">${ok ? 'Proposta igual ou melhor que a tabela em valor presente.' : 'Abaixo da tabela em valor presente: precisa de aprovação da construtora.'}</p>
        <textarea id="spObs" rows="2" placeholder="Observações (vaga de garagem, condições, validade…)">${esc(P.obs)}</textarea>
      </div>
      <div class="sp-linha"><button class="btn btn-primario" id="spSalvar">Salvar e exportar PDF</button><button class="btn" id="spSoSalvar">Só salvar</button></div>`;

    el.querySelector('#spFechar').onclick = fechar;
    el.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { P.modo = b.dataset.modo; pintar(); });
    const busca = el.querySelector('#spBuscaCli');
    if (busca) busca.onchange = () => { const c = contatos.find(x => x.nome === busca.value.trim()); P.contatoId = c ? c.id : ''; };
    ['Nome:nome', 'Tel:telefone', 'Email:email'].forEach(p => { const [a, k] = p.split(':'); const i = el.querySelector('#spN' + a); if (i) i.oninput = () => { P.novo[k] = i.value; }; });
    el.querySelector('#spObs').oninput = e => { P.obs = e.target.value; };
    el.querySelectorAll('[data-k]').forEach(i => i.onchange = () => {
      const idx = +i.dataset.i, l = P.fluxo[idx], k = i.dataset.k;
      if (k === 'qtd') { const sub = l.qtd * l.valor, q = Math.max(1, Math.round(+i.value) || 1); l.qtd = q; l.valor = sub / q; } // mesmo subtotal, só reparte
      else l[k] = k === 'tipo' ? i.value : (+i.value || (k === 'passo' ? 1 : 0));
      if (k === 'valor' && /^entrada/i.test(l.tipo) && P.tab === 'Personalizado') {
        const ent = P.fluxo.filter(x => /^entrada/i.test(x.tipo)).reduce((t, x) => t + x.qtd * x.valor, 0), min = valorLiquido() * 0.10;
        if (ent < min - 0.005) { l.valor += (min - ent) / l.qtd; avisar('A entrada mínima é 10% do valor. Ajustei para o mínimo.'); }
      }
      if (k !== 'tipo') rebalancear(idx);
      pintar();
    });
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const l = P.fluxo.splice(+b.dataset.del, 1)[0]; if (l?.vaga) P.vagasSel = P.vagasSel.filter(x => x !== l.vaga); else rebalancear(-1); pintar(); });
    el.querySelectorAll('[data-dividir]').forEach(b => b.onclick = () => {
      const idx = +b.dataset.dividir, l = P.fluxo[idx], base = l.tipo.replace(/ \d+\/\d+$/, '');
      P.fluxo.splice(idx, 1, { ...l, tipo: `${base} 1/2`, valor: l.valor / 2 }, { ...l, tipo: `${base} 2/2`, valor: l.valor / 2, mes1: l.mes1 + 1 });
      rebalancear(-1); pintar();
    });

    const antesSaldo = () => Math.max(0, P.fluxo.findIndex(l => /saldo/i.test(l.tipo)));
    el.querySelector('#spBalao').onclick = () => { P.fluxo.splice(antesSaldo(), 0, { tipo: 'Balão', qtd: 1, valor: 50000, mes1: 6, passo: 1 }); rebalancear(-1); pintar(); };
    el.querySelector('#spPermuta').onclick = () => { P.fluxo.splice(antesSaldo(), 0, { tipo: 'Permuta / dação', qtd: 1, valor: 0, mes1: 0, passo: 1 }); rebalancear(-1); pintar(); };
    el.querySelector('#spReset').onclick = () => { P.fluxo = comVagas(fluxoDe(u, P.tab, P.pers)); pintar(); };
    el.querySelector('#spVagaAdd').onclick = () => { const id = el.querySelector('#spVagaSel').value; if (!id) return;
      const v = itensVaga().find(x => x.id === id); if (v.ajuste == null) avisar(`${v.nome} ainda não tem preço no sistema: entra como embutida.`);
      P.vagasSel.push(id); P.fluxo = fluxoDe(u, P.tab, P.pers); pintar(); };
    el.querySelectorAll('[data-vaga-del]').forEach(b => b.onclick = () => { P.vagasSel = P.vagasSel.filter(x => x !== b.dataset.vagaDel); P.fluxo = fluxoDe(u, P.tab, P.pers); pintar(); });
    el.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { P.tab = b.dataset.tab; P.fluxo = comVagas(fluxoDe(u, P.tab, P.pers)); pintar(); });
    el.querySelectorAll('[data-pers]').forEach(i => i.onchange = () => { P.pers[i.dataset.pers] = Math.max(i.dataset.pers === 'e' ? 10 : 0, +i.value || 0); if (i.dataset.pers === 'e' && +i.value < 10) avisar('A entrada mínima é 10%.'); P.fluxo = comVagas(fluxoDe(u, P.tab, P.pers)); pintar(); });
    el.querySelector('#spSalvar').onclick = () => salvarProposta(true);
    el.querySelector('#spSoSalvar').onclick = () => salvarProposta(false);
  }

  async function salvarProposta(exportar) {
    const u = P.u;
    let contatoId = P.contatoId;
    if (P.modo === 'novo') {
      if (!P.novo.nome.trim()) { avisar('Informe o nome do cliente.'); return; }
      const [c] = await db(supabaseClient.from('contato').insert({
        nome: P.novo.nome.trim(), telefone: P.novo.telefone.trim() || null, email: P.novo.email.trim() || null,
        corretor_id: Plataforma.perfil.id, created_by: Plataforma.perfil.id,
      }).select('id,nome,telefone,email'), 'cadastrar o cliente');
      contatoId = c.id; contatos.push(c);
    }
    if (!contatoId) { avisar('Escolha um cliente da lista ou cadastre um novo.'); return; }
    const tP = total(P.fluxo), vT = vpl(comVagas(fluxoTabela(u))), vP = vpl(P.fluxo);
    const [neg] = await db(supabaseClient.from('negocio').insert({
      contato_id: contatoId, empreendimento_id: emp.id, etapa_id: ETAPA_PROPOSTA, temperatura: 'quente',
      valor: tP, corretor_id: Plataforma.perfil.id, created_by: Plataforma.perfil.id,
      obs: `${emp.nome} · unidade ${u.numero}`,
    }).select('id'), 'criar o negócio');
    await db(supabaseClient.from('proposta').insert({
      negocio_id: neg.id, contato_id: contatoId, empreendimento_id: emp.id, unidade_id: u.id,
      valor: tP, fluxo: P.fluxo, taxa_vpl_mes: foco.taxa_vpl_mes, vpl_tabela: vT.toFixed(2), vpl_proposta: vP.toFixed(2), vagas: vagasEscolhidas().map(v => ({ id: v.id, codigo: v.nome, ajuste: +(v.ajuste || 0) })),
      condicoes: `Fluxo ${P.tab} (desconto ${tabelaAtual(u, P.tab, P.pers).desc}%)` + (P.obs ? `\n${P.obs}` : ''), situacao: 'rascunho', created_by: Plataforma.perfil.id,
    }), 'salvar a proposta');
    avisar(`Proposta da unidade ${u.numero} salva. Negócio criado no funil, etapa Proposta.`);
    if (exportar) {
      const cli = contatos.find(c => c.id === contatoId) || {};
      exportarPDF({ u, fluxo: P.fluxo, tab: P.tab, desc: tabelaAtual(u, P.tab, P.pers).desc, cli, obs: P.obs, data: new Date(),
        vagasP: vagasEscolhidas().map(v => ({ codigo: v.nome, ajuste: +(v.ajuste || 0) })) });
    }
    fechar();
  }

  // ── PDF da proposta ─────────────────────────────────────────────────
  // Abre a proposta formatada numa janela e chama a impressão: no Mac é
  // "Salvar como PDF". Vai para o cliente, então não mostra VPL.
  function exportarPDF({ u, fluxo, tab, desc, cli, obs, data, corretor, vagasP = [] }) {
    const ajV = vagasP.reduce((s, v) => s + v.ajuste, 0), base = +u.valor_tabela + ajV;
    const d0 = new Date(data);
    const venc = m => { const d = new Date(d0); d.setMonth(d.getMonth() + m); return d.toLocaleDateString('pt-BR', { month: '2-digit', year: 'numeric' }); };
    const tot = total(fluxo), liq = base * (1 - desc / 100);
    const linhas = fluxo.filter(l => l.qtd * l.valor > 0.005).map(l => {
      const ult = l.mes1 + (l.qtd - 1) * l.passo;
      const quando = l.qtd > 1 ? `${venc(l.mes1)} a ${venc(ult)}${l.passo > 1 ? ` (a cada ${l.passo} meses)` : ''}` : (l.mes1 === 0 ? 'Na assinatura' : venc(l.mes1));
      return `<tr><td>${esc(l.tipo)}</td><td class="c">${l.qtd}×</td><td class="r">${brl(l.valor)}</td><td>${quando}</td><td class="r"><b>${brl(l.qtd * l.valor)}</b></td></tr>`;
    }).join('');
    const quem = corretor || Plataforma.perfil;
    const w = window.open('', '_blank');
    w.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
      <title>Proposta ${esc(emp.nome)} ${esc(u.numero)} - ${esc(cli.nome || '')}</title>
      <style>
        @page{size:A4;margin:16mm}
        *{box-sizing:border-box}
        body{font-family:Georgia,'Times New Roman',serif;color:#1f1b14;margin:0;font-size:11pt}
        .topo{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #8f6c12;padding-bottom:10px;margin-bottom:18px}
        .topo img{height:64px}
        .topo .t{text-align:right;font-family:system-ui,sans-serif;font-size:9pt;color:#5f574a}
        h1{font-size:20pt;margin:0 0 2px;font-weight:normal}
        h2{font-family:system-ui,sans-serif;font-size:9pt;letter-spacing:.12em;text-transform:uppercase;color:#8f6c12;margin:22px 0 8px}
        .sub{color:#5f574a;font-family:system-ui,sans-serif;font-size:10pt}
        .grade{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;font-family:system-ui,sans-serif}
        .grade div{background:#f4efe4;border-radius:6px;padding:8px 10px}
        .grade span{display:block;font-size:8pt;color:#5f574a;text-transform:uppercase;letter-spacing:.06em}
        .grade b{font-size:11pt}
        table{width:100%;border-collapse:collapse;font-family:system-ui,sans-serif;font-size:10pt}
        th{text-align:left;font-size:8pt;text-transform:uppercase;letter-spacing:.06em;color:#5f574a;border-bottom:1px solid #cfc6b4;padding:6px}
        td{padding:7px 6px;border-bottom:1px solid #eee6d6}
        .r{text-align:right;white-space:nowrap}.c{text-align:center}
        tfoot td{border-top:2px solid #8f6c12;border-bottom:0;font-size:11pt}
        .obs{font-family:system-ui,sans-serif;font-size:10pt;white-space:pre-wrap;background:#f4efe4;border-radius:6px;padding:10px}
        .rodape{margin-top:28px;font-family:system-ui,sans-serif;font-size:8.5pt;color:#5f574a;border-top:1px solid #cfc6b4;padding-top:10px}
        .ass{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:46px;font-family:system-ui,sans-serif;font-size:9pt;text-align:center}
        .ass div{border-top:1px solid #1f1b14;padding-top:6px}
      </style></head><body>
      <div class="topo"><img src="${location.origin}/logo-maysonnave-preto.png" alt="Maysonnave Imóveis">
        <div class="t">Proposta de compra<br>${d0.toLocaleDateString('pt-BR')}</div></div>
      <h1>${esc(emp.nome)} · Unidade ${esc(u.numero)}</h1>
      <div class="sub">${u.andar}º andar · final ${esc(u.final)} · ${Math.round(u.area_privativa)} m² privativos${u.rotulo ? ' · ' + esc(u.rotulo) : ''}</div>

      <h2>Proponente</h2>
      <div class="grade" style="grid-template-columns:2fr 1fr 1.4fr">
        <div><span>Nome</span><b>${esc(cli.nome || '')}</b></div>
        <div><span>Telefone</span><b>${esc(cli.telefone || '—')}</b></div>
        <div><span>E-mail</span><b>${esc(cli.email || '—')}</b></div>
      </div>

      <h2>Condição</h2>
      <div class="grade">
        <div><span>Tabela</span><b>${esc(tab)}</b></div>
        <div><span>Valor de tabela${ajV ? ' (com vaga)' : ''}</span><b>${brl(base)}</b></div>
        <div><span>Desconto</span><b>${String(+desc.toFixed(2)).replace('.', ',')}%</b></div>
        <div><span>Valor da proposta</span><b>${brl(tot)}</b></div>
      </div>

      <p class="sub">${vagasP.length ? 'Vaga de garagem: ' + vagasP.map(v => `${esc(v.codigo)}${v.ajuste ? ` (${v.ajuste > 0 ? '+' : '−'} ${brl(Math.abs(v.ajuste))} sobre a tabela)` : ' (embutida no preço)'}`).join(', ') + '.' : 'Vaga de garagem dupla padrão inclusa; vaga a definir.'}</p>

      <h2>Forma de pagamento</h2>
      <table><thead><tr><th>Parcela</th><th class="c">Qtd</th><th class="r">Valor</th><th>Vencimento</th><th class="r">Subtotal</th></tr></thead>
        <tbody>${linhas}</tbody>
        <tfoot><tr><td colspan="4"><b>Total</b></td><td class="r"><b>${brl(tot)}</b></td></tr></tfoot></table>
      ${Math.abs(tot - liq) > 1 ? `<p class="sub">Valor da tabela ${esc(tab)} com desconto: ${brl(liq)}.</p>` : ''}

      ${obs ? `<h2>Observações</h2><div class="obs">${esc(obs)}</div>` : ''}

      <div class="ass"><div>${esc(cli.nome || 'Proponente')}</div><div>${esc(quem.nome || '')}${quem.creci ? ' · CRECI ' + esc(quem.creci) : ''}</div></div>
      <div class="rodape">Proposta sujeita à aprovação da construtora e à disponibilidade da unidade na data do aceite. Vencimentos estimados a partir da data desta proposta; o saldo nas chaves vence na entrega do empreendimento. Maysonnave Imóveis · CRECI/RS 61580.</div>
      <script>window.onload=()=>setTimeout(()=>window.print(),400)<\/script>
      </body></html>`);
    w.document.close();
  }

  window.SalaPlanta = {
    async abrir(alvoEl, focoLinha, aoVoltar) {
      alvo = alvoEl; foco = focoLinha; voltar = aoVoltar; aba = 'botoeira'; filtro = ''; contatos = null;
      alvo.innerHTML = '<div class="vazio"><p>Carregando…</p></div>';
      await carregar(); desenhar();
    },
    fechar,
  };
})();
