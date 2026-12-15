// ══════════════════════════════════════════════════════════════════════
// MÓDULO: IMÓVEIS
//
// Duas telas: a LISTA (catálogo, colunas, filtros) e a FICHA (cadastro em
// seções). Ficha em página inteira e não em janela flutuante: são doze
// seções, e formulário longo dentro de modal é desconfortável de usar.
//
// Os seletores são alimentados pelas tabelas de Configurações. Nenhuma lista
// escrita aqui dentro — foi exatamente esse o defeito do sistema anterior,
// onde não existia "Casa" porque os tipos viviam dentro do HTML.
// ══════════════════════════════════════════════════════════════════════

(() => {
  'use strict';
  const { db, esc, avisar } = Plataforma;

  let apoio = null;      // listas de configuração, carregadas uma vez
  let alvoEl = null;
  let editando = null;   // id do imóvel aberto, ou 'novo'
  // Como "Publicar no site" e "Autorização" estavam ao abrir a ficha. O
  // proprietário pode aprovar pelo e-mail com a ficha aberta aqui (migração
  // 86); salvar a tela antiga não pode desfazer a aprovação dele.
  let pubAoAbrir = null;

  // Filtro e rolagem da lista sobrevivem à ida até a ficha. Sem isso, o
  // "Voltar à lista" redesenhava tudo do zero e obrigava a filtrar de novo.
  // Vendido sai da lista por padrão: é histórico, não estoque. Continua a
  // um clique no seletor de situação ("Vendido" ou "Toda situação").
  const filtros = { imBusca: '', imFinalidade: '', imTipo: '', imCidade: '', imStatus: 'sem_vendidos' };
  let rolagemLista = 0;

  const FINALIDADES = [['venda','Venda'],['aluguel','Aluguel'],['venda_aluguel','Venda e aluguel']];
  const SITUACOES   = [['novo','Novo'],['usado','Usado'],['em_construcao','Em construção'],
                       ['na_planta','Na planta'],['reformar','Para reformar']];
  const STATUS      = [['disponivel','Disponível'],['reservado','Reservado'],['vendido','Vendido'],
                       ['alugado','Alugado'],['suspenso','Suspenso']];

  const rotulo = (lista, v) => (lista.find(x => x[0] === v) || [,'—'])[1];

  const moeda = v => v == null ? null :
    Number(v) >= 1e6 ? `R$ ${(v/1e6).toLocaleString('pt-BR',{maximumFractionDigits:2})} M`
                     : `R$ ${(v/1e3).toLocaleString('pt-BR',{maximumFractionDigits:0})} k`;

  // Preço conforme a modalidade: aluguel mora em `valor_aluguel`, venda em
  // `valor`. Ler só `valor` deixava imóvel de aluguel como "sem valor".
  const mensal = v => v == null ? null : `R$ ${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}/mês`;
  const precoLista = im =>
    im.finalidade === 'aluguel' ? mensal(im.valor_aluguel)
    : im.finalidade === 'venda_aluguel' ? [moeda(im.valor), mensal(im.valor_aluguel)].filter(Boolean).join(' · ') || null
    : moeda(im.valor);

  const num = v => v == null || v === '' ? null : Number(v);

  // ── SEO ────────────────────────────────────────────────────────────
  // As mesmas regras que o gerador do site aplica quando o campo está vazio.
  // Mostrar aqui como sugestão evita o defeito do site atual dele, onde
  // nenhuma página tem resumo porque o campo era opcional e ninguém preenchia.
  function sugestaoSeo(dados) {
    const t = (apoio.tipos.find(x => x.id === dados.tipo_imovel_id) || {}).nome || 'Imóvel';
    const b = (apoio.bairros.find(x => x.id === dados.bairro_id) || {}).nome;
    const c = (apoio.cidades.find(x => x.id === dados.cidade_id) || {}).nome || 'Pelotas';
    const fin = dados.finalidade === 'aluguel' ? 'para alugar'
              : dados.finalidade === 'venda_aluguel' ? 'à venda ou para alugar' : 'à venda';

    const titulo = [`${t} ${fin}`, b && `no ${b}`, `${c}/RS`].filter(Boolean).join(' ');

    const partes = [];
    if (dados.dormitorios) partes.push(`${dados.dormitorios} dormitório${dados.dormitorios>1?'s':''}`);
    if (dados.suites)      partes.push(`${dados.suites} suíte${dados.suites>1?'s':''}`);
    if (dados.vagas)       partes.push(`${dados.vagas} vaga${dados.vagas>1?'s':''}`);
    if (dados.area_util)   partes.push(`${Number(dados.area_util).toLocaleString('pt-BR')} m²`);
    else if (dados.area_total) partes.push(`terreno de ${Number(dados.area_total).toLocaleString('pt-BR')} m²`);

    const rs = v => Number(v).toLocaleString('pt-BR', {maximumFractionDigits:0});
    const valor = dados.finalidade === 'aluguel'
      ? (dados.valor_aluguel ? ` Aluguel de R$ ${rs(dados.valor_aluguel)} por mês.` : '')
      : (dados.valor ? ` Por R$ ${rs(dados.valor)}.` : '')
        + (dados.finalidade === 'venda_aluguel' && dados.valor_aluguel ? ` Aluguel de R$ ${rs(dados.valor_aluguel)} por mês.` : '');

    const desc = `${t} ${fin}${b ? ` no bairro ${b}` : ''}, em ${c}/RS.`
      + (partes.length ? ` ${partes.join(', ')}.` : '')
      + valor
      + ' Fale com Rodrigo Maysonnave, corretor e perito avaliador.';

    return { titulo: titulo.slice(0, 60), descricao: desc.slice(0, 158) };
  }

  async function carregarApoio() {
    if (apoio) return apoio;
    const pega = (t, extra) => supabaseClient.from(t).select(extra || 'id,nome').eq('ativo', true).order('ordem').order('nome');
    const [tipos, subtipos, cidades, bairros, zonas, caracts, origens, props, empreendimentos, corretores, cfgs] = await Promise.all([
      db(pega('tipo_imovel','id,nome,segmento'), 'carregar tipos'),
      db(supabaseClient.from('subtipo_imovel').select('id,nome,tipo_imovel_id').eq('ativo',true).order('ordem'), 'carregar subtipos'),
      db(pega('cidade'), 'carregar cidades'),
      db(pega('bairro'), 'carregar bairros'),
      db(pega('zona'), 'carregar zonas'),
      db(pega('caracteristica'), 'carregar características'),
      db(pega('origem_captacao'), 'carregar origens'),
      db(supabaseClient.from('proprietario').select('id,nome,telefone,email').eq('ativo',true).order('nome'), 'carregar proprietários'),
      db(supabaseClient.from('empreendimento').select('id,nome,bairro_id,endereco').eq('ativo',true).order('nome'), 'carregar empreendimentos'),
      db(supabaseClient.from('perfil_equipe').select('id,nome').eq('ativo',true).order('nome'), 'carregar corretores'),
      db(supabaseClient.from('configuracao').select('site_url').limit(1), 'carregar configuração'),
    ]);
    apoio = { tipos, subtipos, cidades, bairros, zonas, caracts, origens, props, empreendimentos, corretores,
              siteUrl: (cfgs[0] && cfgs[0].site_url) || null };
    return apoio;
  }

  const opcoes = (lista, sel, vazio = '—') =>
    `<option value="">${vazio}</option>` + lista.map(o =>
      `<option value="${o.id ?? o[0]}"${String(o.id ?? o[0]) === String(sel ?? '') ? ' selected' : ''}>${esc(o.nome ?? o[1])}</option>`).join('');

  // ══════════════════════════════════════════════════════════════════
  // LISTA
  // ══════════════════════════════════════════════════════════════════
  function selosOnde(im) {
    const s = [];
    if (im.no_mural)            s.push(['mural','Mural']);
    if (im.publicar_no_site)    s.push(['vitrine','Site']);
    if (im.divulgacao_restrita) s.push(['restrito','Restrito']);
    if (im.destaque)            s.push(['autorizado','Destaque']);
    if (im.alto_padrao)         s.push(['vitrine','Alto padrão']);
    if (im.rascunho) return '<span class="cad-selo cad-selo-restrito">Rascunho</span>';
    return s.length ? s.map(([c,t]) => `<span class="cad-selo cad-selo-${c}">${t}</span>`).join('')
                    : '<span class="cad-selo cad-selo-vazio">nenhum</span>';
  }

  function linha(im) {
    const t = apoio.tipos.find(x => x.id === im.tipo_imovel_id);
    const b = apoio.bairros.find(x => x.id === im.bairro_id);
    const cid = apoio.cidades.find(x => x.id === im.cidade_id);
    const det = [
      im.dormitorios ? `${im.dormitorios} dorm` : null,
      im.suites      ? `${im.suites} suíte${im.suites>1?'s':''}` : null,
      im.vagas       ? `${im.vagas} vaga${im.vagas>1?'s':''}` : null,
    ].filter(Boolean).join(' · ');
    const areas = [
      im.area_util  ? `${Number(im.area_util).toLocaleString('pt-BR')} m² úteis` : null,
      im.area_total ? `${Number(im.area_total).toLocaleString('pt-BR')} m² terreno` : null,
    ].filter(Boolean).join(' · ');

    // Capa marcada; sem marcação, a primeira da ordem (mesma regra da galeria).
    const fotos = (im.imovel_foto || []).slice().sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
    const capa = fotos.find(f => f.capa) || fotos[0];

    return `
      <tr class="cad-linha" data-id="${im.id}">
        <td class="cad-capa">${capa
          ? `<img src="${esc(capa.url_thumb || capa.url)}" alt="" loading="lazy">`
          : '<span class="cad-capa-vazia">sem foto</span>'}</td>
        <td class="cad-codigo">${esc(im.codigo || '—')}</td>
        <td><span class="cad-fin">${esc(rotulo(FINALIDADES, im.finalidade))}</span></td>
        <td>${esc(t ? t.nome : '—')}</td>
        <td class="cad-end">
          <div class="cad-end-rua">${esc(im.titulo || im.endereco || 'sem título')}</div>
          <div class="cad-end-sub">${esc(b ? b.nome : '—')}${cid ? ' · ' + esc(cid.nome) : ''}${im.endereco && im.titulo ? ' · ' + esc(im.endereco) : ''}</div>
        </td>
        <td class="cad-num">${areas || '—'}</td>
        <td class="cad-num">${det || '—'}</td>
        <td class="cad-valor">${precoLista(im) || '<span class="cad-vazio">sem valor</span>'}</td>
        <td><span class="cad-selo cad-selo-${im.status === 'disponivel' ? 'autorizado' : 'restrito'}">${esc(rotulo(STATUS, im.status))}</span></td>
        <td class="cad-onde">${selosOnde(im)}</td>
      </tr>`;
  }

  function filtrar(lista) {
    const q   = (document.getElementById('imBusca')?.value || '').trim().toLowerCase();
    const fin = document.getElementById('imFinalidade')?.value || '';
    const tp  = document.getElementById('imTipo')?.value || '';
    const st  = document.getElementById('imStatus')?.value || '';
    const cd  = document.getElementById('imCidade')?.value || '';
    return lista.filter(im => {
      if (fin && im.finalidade !== fin) return false;
      if (tp  && im.tipo_imovel_id !== tp) return false;
      if (cd  && im.cidade_id !== cd) return false;
      if (st === 'sem_vendidos' ? im.status === 'vendido' : st && im.status !== st) return false;
      if (q) {
        const b = apoio.bairros.find(x => x.id === im.bairro_id);
        const c = apoio.cidades.find(x => x.id === im.cidade_id);
        const alvo = [im.codigo, im.titulo, im.endereco, b && b.nome, c && c.nome].filter(Boolean).join(' ').toLowerCase();
        if (!alvo.includes(q)) return false;
      }
      return true;
    });
  }

  async function desenharLista() {
    // Só as colunas da miniatura vêm junto: a foto grande não desce na lista.
    const todos = await db(supabaseClient.from('imovel')
      .select('*, imovel_foto(url_thumb,url,capa,ordem)')
      .order('created_at', { ascending: false }), 'carregar imóveis');
    const lista = filtrar(todos);
    const corpo = document.getElementById('imCorpo');
    const meta  = document.getElementById('imMeta');

    const st = document.getElementById('imStatus')?.value || '';
    const vendidos = todos.filter(im => im.status === 'vendido').length;
    meta.textContent = lista.length === todos.length
      ? `${todos.length} imóvel${todos.length === 1 ? '' : 'is'} no catálogo`
      : `${lista.length} de ${todos.length} imóveis`;
    if (st === 'sem_vendidos' && vendidos)
      meta.textContent += ` · ${vendidos} vendido${vendidos === 1 ? '' : 's'} oculto${vendidos === 1 ? '' : 's'}`;

    if (!todos.length) {
      corpo.innerHTML = `
        <div class="vazio">
          <div class="vazio-ico">◎</div>
          <h3>Nenhum imóvel cadastrado ainda</h3>
          <p>Comece pelo botão <strong>Cadastrar imóvel</strong>, ali em cima à direita.</p>
        </div>`;
      return;
    }
    if (!lista.length) {
      corpo.innerHTML = `<div class="vazio"><div class="vazio-ico">◎</div>
        <h3>Nenhum imóvel com esse filtro</h3><p>Ajuste a busca ou limpe os filtros.</p></div>`;
      return;
    }

    corpo.innerHTML = `
      <div class="cad-tabela-scroll">
        <table class="cad-tabela">
          <thead><tr>
            <th></th><th>Código</th><th>Finalidade</th><th>Tipo</th><th>Imóvel</th>
            <th>Áreas</th><th>Detalhes</th><th>Valor</th><th>Situação</th><th>Onde aparece</th>
          </tr></thead>
          <tbody>${lista.map(linha).join('')}</tbody>
        </table>
      </div>`;
    corpo.querySelectorAll('.cad-linha').forEach(tr =>
      tr.addEventListener('click', () => { rolagemLista = window.scrollY; abrirFicha(tr.dataset.id); }));
  }

  // `voltando`: vem da ficha, então devolve também o ponto da rolagem.
  async function montarLista(voltando) {
    await carregarApoio();
    // No filtro entram só as cidades que têm imóvel no catálogo.
    const usadas = new Set((await db(supabaseClient.from('imovel').select('cidade_id'), 'carregar cidades dos imóveis'))
      .map(im => im.cidade_id));
    alvoEl.innerHTML = `
      <div class="secao-topo">
        <div class="secao-titulo">
          <div class="ponto"></div>
          <div><h2>Imóveis</h2><div class="secao-meta" id="imMeta">Carregando…</div></div>
        </div>
        <div class="secao-acoes">
          <input type="search" id="imBusca" placeholder="Código, título, endereço, bairro, cidade…">
          <select id="imFinalidade"><option value="">Toda finalidade</option>
            ${FINALIDADES.map(([v,r]) => `<option value="${v}">${r}</option>`).join('')}</select>
          <select id="imTipo"><option value="">Todo tipo</option>
            ${apoio.tipos.map(t => `<option value="${t.id}">${esc(t.nome)}</option>`).join('')}</select>
          <select id="imCidade"><option value="">Toda cidade</option>
            ${apoio.cidades.filter(c => usadas.has(c.id)).map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select>
          <select id="imStatus"><option value="sem_vendidos">Sem vendidos</option>
            <option value="">Toda situação</option>
            ${STATUS.map(([v,r]) => `<option value="${v}">${r}</option>`).join('')}</select>
          <button class="btn btn-primario" id="imNovo">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1v12M1 7h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
            Cadastrar imóvel
          </button>
        </div>
      </div>
      <div id="imCorpo"></div>`;

    document.getElementById('imNovo').addEventListener('click', () => abrirFicha('novo'));
    Object.keys(filtros).forEach(id => {
      const el = document.getElementById(id);
      el.value = filtros[id];
      // Tipo apagado nas Configurações não existe mais no seletor: zera.
      if (el.value !== filtros[id]) filtros[id] = el.value = '';
      el.addEventListener('input', () => { filtros[id] = el.value; desenharLista(); });
    });
    await desenharLista();
    window.scrollTo(0, voltando ? rolagemLista : 0);
  }

  // ══════════════════════════════════════════════════════════════════
  // FICHA
  // ══════════════════════════════════════════════════════════════════
  const secao = (titulo, dica, dentro) => `
    <div class="ficha-secao">
      <div class="ficha-secao-topo">
        <h3>${titulo}</h3>${dica ? `<p>${dica}</p>` : ''}
      </div>
      <div class="ficha-grade">${dentro}</div>
    </div>`;

  const campo = (rot, dentro, largo) =>
    `<div class="campo${largo === 'duplo' ? ' campo-duplo' : largo ? ' campo-largo' : ''}">${rot ? `<label>${rot}</label>` : ''}${dentro}</div>`;

  const txt = (id, v, ph = '') => `<input type="text" id="${id}" value="${esc(v ?? '')}" placeholder="${ph}">`;
  const nmr = (id, v, ph = '', passo = '1') =>
    `<input type="number" id="${id}" value="${v ?? ''}" placeholder="${ph}" step="${passo}" min="0">`;

  async function abrirFicha(id) {
    // Imóvel novo nasce JÁ no banco, marcado como rascunho. É o que permite
    // enviar foto durante o cadastro: foto precisa de um imóvel existente pra
    // se ligar, e obrigar a salvar antes quebrava o jeito natural de trabalhar
    // (quem chega com as fotos na mão quer soltar tudo junto).
    if (id === 'novo') {
      // Quem está cadastrando é o agenciador por padrão — ele muda na
      // ficha se o imóvel veio de outra pessoa da equipe.
      const r = await db(supabaseClient.from('imovel')
        .insert({ rascunho: true, finalidade: 'venda', status: 'disponivel',
                  agenciador_id: Plataforma.perfil && Plataforma.perfil.id })
        .select('id'), 'iniciar o cadastro');
      id = r[0].id;
    }
    editando = id;
    await carregarApoio();
    const im = (await db(supabaseClient.from('imovel').select('*').eq('id', id).limit(1), 'abrir imóvel'))[0];
    const novo = !!im.rascunho;
    pubAoAbrir = { site: !!im.publicar_no_site, autoriz: !!im.autorizacao_venda };

    const marcadas = (await db(supabaseClient.from('imovel_caracteristica')
      .select('caracteristica_id').eq('imovel_id', id), 'carregar características')).map(x => x.caracteristica_id);

    // Sala de guerra não é coluna de imovel — é uma tabela à parte
    // (imovel_foco, ver sql/51_sala_guerra.sql), pra guardar quem
    // adicionou e quando. O checkbox aqui só reflete se existe uma linha
    // ativa pra este imóvel.
    const [focoAtivo] = novo ? [] : await db(supabaseClient.from('imovel_foco')
      .select('id').eq('imovel_id', id).eq('ativo', true).limit(1), 'verificar sala de guerra');

    alvoEl.innerHTML = `
      <div class="secao-topo">
        <div class="secao-titulo">
          <div class="ponto"></div>
          <div>
            <h2>${esc(im.codigo || 'Imóvel')}${novo ? ' <span class="cad-selo cad-selo-restrito">Rascunho</span>' : ''}</h2>
            <div class="secao-meta">${novo ? 'Rascunho. Já dá para enviar fotos; ele só entra no catálogo ao salvar.' : esc(im.titulo || im.endereco || '')}</div>
          </div>
        </div>
        <div class="secao-acoes">
          ${botaoVerNoSite(im)}
          <button class="btn btn-remover" id="imExcluir">Excluir</button>
          <button class="btn" id="imVoltar">Voltar à lista</button>
          <button class="btn btn-primario" id="imSalvar">Salvar</button>
        </div>
      </div>

      ${secao('Finalidade e tipo', 'O tipo define quais campos fazem sentido adiante.',
        campo('Finalidade', `<select id="fFinalidade">${FINALIDADES.map(([v,r]) => `<option value="${v}"${im.finalidade===v?' selected':''}>${r}</option>`).join('')}</select>`) +
        campo('Tipo', `<select id="fTipo">${opcoes(apoio.tipos, im.tipo_imovel_id, 'Selecione')}</select>`) +
        campo('Subtipo', `<select id="fSubtipo">${opcoes(apoio.subtipos.filter(s => s.tipo_imovel_id === im.tipo_imovel_id), im.subtipo_imovel_id)}</select>`) +
        campo('Situação', `<select id="fSituacao">${opcoes(SITUACOES, im.situacao)}</select>`)
      )}

      ${secao('Localização', '',
        campo('Endereço', txt('fEndereco', im.endereco, 'Rua e nome'), true) +
        campo('Número', txt('fNumero', im.numero)) +
        campo('Complemento', txt('fComplemento', im.complemento)) +
        campo('Bairro', `<select id="fBairro">${opcoes(apoio.bairros, im.bairro_id)}</select>`) +
        campo('Cidade', `<select id="fCidade">${opcoes(apoio.cidades, im.cidade_id)}</select>`) +
        campo('Zona', `<select id="fZona">${opcoes(apoio.zonas, im.zona_id)}</select>`) +
        campo('CEP', txt('fCep', im.cep))
      )}

      ${secao('Proprietário', '',
        campo('Proprietário',
          `<div class="linha-com-botao">
             <select id="fProprietario">${opcoes(apoio.props, im.proprietario_id, 'Nenhum')}</select>
             <button class="btn" id="propNovo" type="button">+ Novo</button>
           </div>
           <div class="prop-form" id="propForm" hidden>
             <input type="text" id="propNome" placeholder="Nome completo">
             <input type="text" id="propTelefone" placeholder="Telefone">
             <input type="email" id="propEmail" placeholder="E-mail (opcional)">
             <button class="btn btn-primario" id="propSalvar" type="button">Salvar proprietário</button>
             <button class="btn" id="propCancelar" type="button">Cancelar</button>
           </div>`, 'duplo') +
        campo('Telefone do proprietário',
          `<div class="linha-com-botao">
             <input type="tel" id="fPropTelefone" placeholder="(53) 99999-9999">
             <a class="btn" id="propWhats" target="_blank" rel="noopener">WhatsApp</a>
           </div>`, 'duplo') +
        campo('E-mail do proprietário',
          `<div class="linha-com-botao">
             <input type="email" id="fPropEmail" placeholder="nome@exemplo.com">
             <a class="btn" id="propEmailBtn">Enviar e-mail</a>
           </div>`, 'duplo') +
        campo('Empreendimento', `<select id="fEmpreendimento">${opcoes(apoio.empreendimentos, im.empreendimento_id, 'Nenhum (imóvel avulso)')}</select>`) +
        campo('Agenciador',
          `<select id="fAgenciador">${opcoes(apoio.corretores, im.agenciador_id, 'Sem agenciador')}</select>
           <p class="campo-dica">Quem trouxe este imóvel pra carteira — diferente de quem toca a venda.</p>`)
      )}

      ${secao('Valores', 'Guardados como número, então dá para filtrar por faixa e somar a carteira.',
        campo('Valor de venda (R$)', nmr('fValor', im.valor, 'Ex: 850000', '0.01')) +
        campo('Valor de aluguel (R$)', nmr('fValorAluguel', im.valor_aluguel, '', '0.01')) +
        campo('IPTU (R$)', nmr('fIptu', im.iptu, '', '0.01')) +
        campo('Condomínio (R$)', nmr('fCondominio', im.condominio, '', '0.01')) +
        campo('', `<label class="check"><input type="checkbox" id="fFinanciamento"${im.aceita_financiamento?' checked':''}> Aceita financiamento</label>`) +
        campo('', `<label class="check"><input type="checkbox" id="fPermuta"${im.aceita_permuta?' checked':''}> Aceita permuta</label>`)
      )}

      ${secao('Medidas e detalhes', 'Preencha o que fizer sentido para o tipo. Terreno usa testada e profundidade; apartamento usa dormitórios e vagas.',
        campo('Dormitórios', nmr('fDormitorios', im.dormitorios)) +
        campo('Suítes', nmr('fSuites', im.suites)) +
        campo('Banheiros', nmr('fBanheiros', im.banheiros)) +
        campo('Vagas', nmr('fVagas', im.vagas)) +
        campo('Área útil (m²)', nmr('fAreaUtil', im.area_util, 'construída', '0.01')) +
        campo('Área total (m²)', nmr('fAreaTotal', im.area_total, 'terreno', '0.01')) +
        campo('Testada (m)', nmr('fTestada', im.testada, '', '0.01')) +
        campo('Profundidade (m)', nmr('fProfundidade', im.profundidade, '', '0.01')) +
        campo('Ano de construção', nmr('fAno', im.ano_construcao, 'Ex: 2018')) +
        campo('Andar', nmr('fAndar', im.andar)) +
        campo('Total de andares', nmr('fTotalAndares', im.total_andares))
      )}

      ${secao('Características', 'A lista sai das Configurações. Falta alguma? Adicione lá e ela aparece aqui.',
        `<div class="chips" id="fCaracteristicas">${apoio.caracts.map(c => `
          <label class="chip"><input type="checkbox" value="${c.id}"${marcadas.includes(c.id)?' checked':''}> ${esc(c.nome)}</label>`).join('')}</div>`
      )}

      ${secao('Fotos', 'A capa é a que aparece no cartão e no site. Cada foto sobe em duas versões: grande para a galeria e miniatura para as listas.',
            '<div class="fotos" id="fotosImovel" style="grid-column:1/-1"></div>')}

      ${secao('Anúncio', 'O que aparece no site. Diferente das notas internas, que ninguém de fora vê.',
        campo('', `<button class="btn btn-mini" id="imGerarIA">✨ Gerar com IA</button>
          <p class="campo-dica">Escreve título, descrição e o SEO (próxima seção) juntos, a partir
            dos dados já preenchidos acima. Mostra um rascunho pra revisar antes de usar.</p>
          <div id="imTextoIA"></div>`, true) +
        campo('Título', txt('fTitulo', im.titulo, 'Ex: Apartamento 3 dormitórios no Centro'), true) +
        campo('Selo', txt('fSelo', im.selo, 'Ex: Vista para o mar, Abaixo do preço')) +
        campo('Descrição pública', `<textarea id="fDescricao" rows="5" placeholder="Texto do anúncio">${esc(im.descricao_publica ?? '')}</textarea>`, true)
      )}

      ${secao('Endereço na web e busca',
        'Como este imóvel aparece no Google e no WhatsApp. Deixe em branco para usar o texto automático: assim nenhuma página fica sem resumo.',
        campo('Endereço da página',
          `<div class="seo-url"><span>/imovel/</span>${txt('fSlug', im.slug, 'gerado automaticamente')}</div>
           <p class="campo-dica">Muda o link já compartilhado e o que o Google indexou. Só altere se souber o efeito.</p>`, true) +
        campo('Título na busca', txt('fMetaTitulo', im.meta_titulo, ''), true) +
        campo('Resumo na busca', `<textarea id="fMetaDescricao" rows="3" placeholder="">${esc(im.meta_descricao ?? '')}</textarea>`, true) +
        `<div class="seo-previa" id="seoPrevia" style="grid-column:1/-1"></div>`
      )}

      ${secao('Divulgação', 'Links das peças. Aparecem como botão quando existem.',
        campo('Landing page', txt('fLinkLp', im.link_lp, 'https://')) +
        campo('Vídeo no YouTube', txt('fLinkVideo', im.link_video, 'https://')) +
        campo('Tour 360°', txt('fLinkTour', im.link_tour360, 'https://')) +
        campo('Link do anúncio', txt('fLinkAnuncio', im.link_anuncio, 'https://'))
      )}

      ${secao('Onde este imóvel aparece', 'Publicação e vitrines da home são marcações independentes e fáceis de confundir. Por isso ficam juntas.',
        `<div class="onde">
          <label class="check"><input type="checkbox" id="fMural"${im.no_mural?' checked':''}>
            <span><strong>No mural</strong><em>Aparece no teu radar de trabalho. Não tem nada a ver com o site.</em></span></label>
          <label class="check"><input type="checkbox" id="fSalaGuerra"${focoAtivo?' checked':''}>
            <span><strong>Sala de guerra</strong><em>Entra na tela de venda ativa da equipe, com negócios ligados e alerta de estagnação.</em></span></label>
          <label class="check"><input type="checkbox" id="fAutorizacao"${im.autorizacao_venda?' checked':''}>
            <span><strong>Autorização de venda registrada</strong><em>Sem isto o imóvel não pode ser publicado. O banco recusa.</em></span></label>
          <label class="check"><input type="checkbox" id="fSite"${im.publicar_no_site?' checked':''}>
            <span><strong>Publicar no site</strong><em>Vai para a vitrine pública. Exige autorização de venda.</em></span></label>
          <label class="check"><input type="checkbox" id="fRestrita"${im.divulgacao_restrita?' checked':''}>
            <span><strong>Divulgação restrita</strong><em>O proprietário não autoriza rede social nem WhatsApp. Mostrar ao vivo. Impede a publicação no site.</em></span></label>
        </div>
        <p class="campo-dica" style="grid-column:1/-1;margin:14px 0 6px">
          <strong>Vitrines da home</strong> — a home é seleção, não catálogo. Só entra na página
          inicial quem for marcado aqui; o resto continua achável pela busca.</p>
        <div class="onde">
          <label class="check"><input type="checkbox" id="fDestaque"${im.destaque?' checked':''}>
            <span><strong>Novidade</strong><em>Vitrine "Novidade" da home.</em></span></label>
          <label class="check"><input type="checkbox" id="fAltoPadrao"${im.alto_padrao?' checked':''}>
            <span><strong>Alto padrão</strong><em>Vitrine "Alto padrão" da home.
              É curadoria sua, não faixa de preço: quem decide o padrão é quem conhece o imóvel.</em></span></label>
          <label class="check"><input type="checkbox" id="fVitrineCondominio"${im.vitrine_condominio?' checked':''}>
            <span><strong>Casas em condomínio</strong><em>Vitrine "Casas em condomínio" da home.</em></span></label>
          <label class="check"><input type="checkbox" id="fVitrineApartamento"${im.vitrine_apartamento?' checked':''}>
            <span><strong>Apartamentos selecionados</strong><em>Vitrine "Apartamentos selecionados" da home.</em></span></label>
          <label class="check"><input type="checkbox" id="fVitrineLancamento"${im.vitrine_lancamento?' checked':''}>
            <span><strong>Lançamento</strong><em>Vitrine "Lançamentos" da home.</em></span></label>
          <label class="check"><input type="checkbox" id="fVitrineSc"${im.vitrine_sc?' checked':''}>
            <span><strong>Imóvel em SC</strong><em>Vitrine "Imóveis em SC" da home.</em></span></label>
        </div>`
      )}

      ${Plataforma.perfil && Plataforma.perfil.papel === 'admin' ? secao('Aprovação do proprietário',
        'O proprietário recebe o anúncio por e-mail e aprova. A aprovação vale como autorização de venda e publica o imóvel no site.',
        '<div class="apr-bloco" id="imAprovacao"></div>') : ''}

      ${secao('Situação e captação', '',
        campo('Situação comercial', `<select id="fStatus">${STATUS.map(([v,r]) => `<option value="${v}"${im.status===v?' selected':''}>${r}</option>`).join('')}</select>`) +
        campo('Origem da captação', `<select id="fOrigem">${opcoes(apoio.origens, im.origem_captacao_id)}</select>`) +
        campo('Captado em', `<input type="date" id="fCaptadoEm" value="${im.captado_em ?? ''}">`)
      )}

      ${secao('Notas internas', 'Só a equipe vê. Nunca sai daqui, nem para o site nem para portal.',
        campo('', `<textarea id="fObs" rows="4" placeholder="Condições, histórico com o proprietário, o que não vai para o anúncio">${esc(im.obs_internas ?? '')}</textarea>`, true)
      )}

      <div class="ficha-rodape">
        <button class="btn" id="imVoltar2">Voltar à lista</button>
        <button class="btn btn-primario" id="imSalvar2">Salvar</button>
      </div>`;

    function atualizarPrevia() {
      const dados = {
        tipo_imovel_id: document.getElementById('fTipo').value,
        bairro_id: document.getElementById('fBairro').value,
        cidade_id: document.getElementById('fCidade').value,
        finalidade: document.getElementById('fFinalidade').value,
        dormitorios: num(document.getElementById('fDormitorios').value),
        suites: num(document.getElementById('fSuites').value),
        vagas: num(document.getElementById('fVagas').value),
        area_util: num(document.getElementById('fAreaUtil').value),
        area_total: num(document.getElementById('fAreaTotal').value),
        valor: num(document.getElementById('fValor').value),
        valor_aluguel: num(document.getElementById('fValorAluguel').value),
      };
      const sug = sugestaoSeo(dados);
      const tit = document.getElementById('fMetaTitulo');
      const des = document.getElementById('fMetaDescricao');
      tit.placeholder = sug.titulo;
      des.placeholder = sug.descricao;
      const tituloUsado = tit.value.trim() || sug.titulo;
      const descUsada   = des.value.trim() || sug.descricao;
      const slug = document.getElementById('fSlug').value.trim() || '(gerado ao salvar)';
      document.getElementById('seoPrevia').innerHTML = `
        <div class="seo-cartao">
          <div class="seo-rot">Como fica no Google</div>
          <div class="seo-url-previa">maysimoveis.com › imovel › ${esc(slug)}</div>
          <div class="seo-titulo-previa">${esc(tituloUsado)}</div>
          <div class="seo-desc-previa">${esc(descUsada)}</div>
          <div class="seo-conta">${tituloUsado.length}/60 no título · ${descUsada.length}/158 no resumo</div>
        </div>`;
    }
    ['fTipo','fBairro','fCidade','fFinalidade','fDormitorios','fSuites','fVagas',
     'fAreaUtil','fAreaTotal','fValor','fValorAluguel','fMetaTitulo','fMetaDescricao','fSlug']
      .forEach(i => document.getElementById(i).addEventListener('input', atualizarPrevia));
    atualizarPrevia();

    // ── Gerar com IA (anúncio + SEO, numa chamada só) ──────────────────
    // Mesmo padrão da "Sugestão do agente" em Campanhas: escreve, mostra um
    // rascunho pra revisar, e só entra nos campos quando o usuário confirmar
    // — nada substitui o que já estava escrito sem essa confirmação.
    function dadosParaIA() {
      const nomeDe = (lista, id) => (lista.find(x => x.id === id) || {}).nome || null;
      const g = i => document.getElementById(i).value;
      return {
        tipo: nomeDe(apoio.tipos, g('fTipo')),
        subtipo: nomeDe(apoio.subtipos, g('fSubtipo')),
        finalidade: rotulo(FINALIDADES, g('fFinalidade')),
        situacao: g('fSituacao') ? rotulo(SITUACOES, g('fSituacao')) : null,
        empreendimento: g('fEmpreendimento') ? nomeDe(apoio.empreendimentos, g('fEmpreendimento')) : null,
        rua: g('fEndereco').trim() || null,
        bairro: nomeDe(apoio.bairros, g('fBairro')),
        cidade: nomeDe(apoio.cidades, g('fCidade')),
        dormitorios: num(g('fDormitorios')),
        suites: num(g('fSuites')),
        vagas: num(g('fVagas')),
        areaUtil: num(g('fAreaUtil')),
        areaTotal: num(g('fAreaTotal')),
        valor: num(g('fValor')),
        valorAluguel: num(g('fValorAluguel')),
        selo: g('fSelo').trim() || null,
        caracteristicas: [...document.querySelectorAll('#fCaracteristicas input:checked')]
          .map(i => (apoio.caracts.find(c => c.id === i.value) || {}).nome).filter(Boolean),
      };
    }

    document.getElementById('imGerarIA').addEventListener('click', async () => {
      const botao = document.getElementById('imGerarIA');
      const caixa = document.getElementById('imTextoIA');
      const dados = dadosParaIA();
      if (!dados.tipo || !dados.finalidade || !dados.cidade) {
        avisar('Preencha ao menos Tipo, Finalidade e Cidade antes de gerar com IA.');
        return;
      }
      botao.disabled = true;
      caixa.innerHTML = '<div class="cp-sugestao cp-sugestao-espera">A IA está escrevendo…</div>';

      const { data, error } = await supabaseClient.functions.invoke('gerar-texto-imovel', { body: dados });
      botao.disabled = false;

      let motivo = (error && error.message) || (data && data.error);
      if (error && error.context && typeof error.context.json === 'function') {
        try { const corpo = await error.context.json(); if (corpo && corpo.error) motivo = corpo.error; } catch (e) {}
      }
      if (motivo || !(data && data.titulo)) {
        caixa.innerHTML = `<div class="cp-sugestao cp-sugestao-erro">
          Não consegui gerar: ${esc(motivo || 'resposta vazia')}.
          ${/not found|404|Failed to send/i.test(motivo || '')
            ? 'A função "gerar-texto-imovel" ainda não foi publicada neste projeto.' : ''}</div>`;
        return;
      }

      caixa.innerHTML = `
        <div class="cp-sugestao">
          <div class="cp-sugestao-rot">Rascunho da IA. Revise antes de usar.</div>
          <label class="campo-dica">Título</label>
          <input type="text" id="iaTitulo" value="${esc(data.titulo)}">
          <label class="campo-dica">Descrição pública</label>
          <textarea id="iaDescricao" rows="4">${esc(data.descricao)}</textarea>
          <label class="campo-dica">Título na busca</label>
          <input type="text" id="iaMetaTitulo" value="${esc(data.metaTitulo)}">
          <label class="campo-dica">Resumo na busca</label>
          <textarea id="iaMetaDescricao" rows="3">${esc(data.metaDescricao)}</textarea>
          <div class="cp-anot-btns" style="margin-top:8px">
            <button class="btn btn-mini btn-primario" id="iaUsar">Usar</button>
            <button class="btn btn-mini" id="iaDescartar">Descartar</button>
          </div>
        </div>`;

      document.getElementById('iaDescartar').addEventListener('click', () => { caixa.innerHTML = ''; });
      document.getElementById('iaUsar').addEventListener('click', () => {
        document.getElementById('fTitulo').value = document.getElementById('iaTitulo').value;
        document.getElementById('fDescricao').value = document.getElementById('iaDescricao').value;
        document.getElementById('fMetaTitulo').value = document.getElementById('iaMetaTitulo').value;
        document.getElementById('fMetaDescricao').value = document.getElementById('iaMetaDescricao').value;
        caixa.innerHTML = '';
        atualizarPrevia();
      });
    });

    Fotos.montar(document.getElementById('fotosImovel'),
                 { tabela: 'imovel_foto', coluna: 'imovel_id', id, pasta: 'imoveis', baixavel: true,
                   nomeArquivo: (im.codigo || im.titulo || 'imovel').toString().replace(/[^\w-]+/g, '-') });

    // Subtipo segue o tipo escolhido
    document.getElementById('fTipo').addEventListener('change', e => {
      const subs = apoio.subtipos.filter(s => s.tipo_imovel_id === e.target.value);
      document.getElementById('fSubtipo').innerHTML = opcoes(subs, null);
    });

    // Empreendimento escolhido preenche bairro e endereço — só o que estiver
    // vazio, pra não sobrescrever o que já foi digitado à mão.
    document.getElementById('fEmpreendimento').addEventListener('change', e => {
      const emp = apoio.empreendimentos.find(x => x.id === e.target.value);
      if (!emp) return;
      const fBairro = document.getElementById('fBairro');
      const fEndereco = document.getElementById('fEndereco');
      if (emp.bairro_id && !fBairro.value) fBairro.value = emp.bairro_id;
      if (emp.endereco && !fEndereco.value.trim()) fEndereco.value = emp.endereco;
      atualizarPrevia();
    });

    ['imVoltar','imVoltar2'].forEach(i => document.getElementById(i).addEventListener('click', voltar));
    ['imSalvar','imSalvar2'].forEach(i => document.getElementById(i).addEventListener('click', salvar));
    document.getElementById('imExcluir').addEventListener('click', () => excluir(novo));
    ligarProprietario();
    ligarVerNoSite();
    if (typeof Aprovacao !== 'undefined') Aprovacao.montar(document.getElementById('imAprovacao'), id);
  }

  // Diz a verdade sobre o estado em vez de abrir uma página que não existe.
  // Três situações diferentes, três respostas diferentes.
  function botaoVerNoSite(im) {
    if (!apoio.siteUrl) {
      return `<button class="btn" id="imVerSite" data-motivo="sem-site"
                title="O endereço do site ainda não foi configurado">Ver no site</button>`;
    }
    if (!im.publicar_no_site) {
      return `<button class="btn" id="imVerSite" data-motivo="nao-publicado"
                title="Este imóvel não está publicado">Ver no site</button>`;
    }
    const url = `${apoio.siteUrl.replace(/\/$/, '')}/imovel/${im.slug || ''}`;
    return `<a class="btn" id="imVerSite" href="${esc(url)}" target="_blank" rel="noopener">
              Ver no site ↗</a>`;
  }

  function ligarVerNoSite() {
    const b = document.getElementById('imVerSite');
    if (!b || !b.dataset.motivo) return;
    b.addEventListener('click', () => avisar(b.dataset.motivo === 'sem-site'
      ? 'O endereço do site ainda não foi configurado. Configurações → Ajustes gerais.'
      : 'Este imóvel ainda não está publicado. Marque "Publicar no site" e salve.'));
  }

  // Cadastrar proprietário sem sair da ficha do imóvel. Antes era preciso
  // abandonar o cadastro, ir a outra tela que nem existe ainda, e voltar.
  function ligarProprietario() {
    const form = document.getElementById('propForm');
    const sel  = document.getElementById('fProprietario');
    const tel  = document.getElementById('fPropTelefone');
    const mail = document.getElementById('fPropEmail');

    // Contato do proprietário mora na tabela proprietario, não no imóvel.
    // A ficha só mostra e deixa corrigir; salvar o imóvel grava lá.
    const preencherContato = () => {
      const p = apoio.props.find(x => x.id === sel.value);
      tel.value = p?.telefone ?? '';
      mail.value = p?.email ?? '';
      tel.disabled = mail.disabled = !p;
      atualizarBotoesContato();
    };
    sel.addEventListener('change', preencherContato);
    ['fPropTelefone','fPropEmail','fEndereco','fNumero'].forEach(i =>
      document.getElementById(i).addEventListener('input', atualizarBotoesContato));
    document.getElementById('propWhats').addEventListener('click', e => {
      if (e.currentTarget.getAttribute('aria-disabled') === 'true') { e.preventDefault(); avisar('Informe o telefone do proprietário.'); }
    });
    document.getElementById('propEmailBtn').addEventListener('click', e => {
      if (e.currentTarget.getAttribute('aria-disabled') === 'true') { e.preventDefault(); avisar('Informe o e-mail do proprietário.'); }
    });
    preencherContato();

    document.getElementById('propNovo').addEventListener('click', () => {
      form.hidden = !form.hidden;
      if (!form.hidden) document.getElementById('propNome').focus();
    });
    document.getElementById('propCancelar').addEventListener('click', () => { form.hidden = true; });
    document.getElementById('propSalvar').addEventListener('click', async () => {
      const nome = document.getElementById('propNome').value.trim();
      if (!nome) { document.getElementById('propNome').focus(); return; }
      const r = await db(supabaseClient.from('proprietario').insert({
        nome,
        telefone: document.getElementById('propTelefone').value.trim() || null,
        email: document.getElementById('propEmail').value.trim() || null,
      }).select('id,nome,telefone,email'), 'cadastrar o proprietário');
      apoio.props.push(r[0]);
      apoio.props.sort((a, b) => a.nome.localeCompare(b.nome));
      sel.innerHTML = opcoes(apoio.props, r[0].id, 'Nenhum');
      preencherContato();
      form.hidden = true;
      ['propNome','propTelefone','propEmail'].forEach(i => document.getElementById(i).value = '');
      avisar(`Proprietário "${r[0].nome}" cadastrado e selecionado.`);
    });
  }

  // Os botões já levam a mensagem com o endereço do imóvel, para o
  // proprietário saber de qual imóvel se trata sem precisar perguntar.
  function atualizarBotoesContato() {
    const sel = document.getElementById('fProprietario');
    const p = apoio.props.find(x => x.id === sel.value);
    const nome = (p?.nome || '').split(' ')[0];
    const end = [document.getElementById('fEndereco').value.trim(), document.getElementById('fNumero').value.trim()]
      .filter(Boolean).join(', ');
    const sobre = end ? ` sobre o imóvel da ${end}` : ' sobre o seu imóvel';

    const w = document.getElementById('propWhats');
    const n = waNumero(document.getElementById('fPropTelefone').value);
    if (n.length >= 12) {
      const texto = `Olá${nome ? ' ' + nome : ''}, tudo bem? Aqui é da Maysonnave Imóveis,${sobre}.`;
      w.href = `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
      w.removeAttribute('aria-disabled');
    } else { w.removeAttribute('href'); w.setAttribute('aria-disabled', 'true'); }

    const m = document.getElementById('propEmailBtn');
    const email = document.getElementById('fPropEmail').value.trim();
    if (/^\S+@\S+\.\S+$/.test(email)) {
      const assunto = end ? `Imóvel ${end}` : 'Seu imóvel';
      const corpo = `Olá${nome ? ' ' + nome : ''},\n\nAqui é da Maysonnave Imóveis,${sobre}.\n\n`;
      m.href = `mailto:${email}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
      m.removeAttribute('aria-disabled');
    } else { m.removeAttribute('href'); m.setAttribute('aria-disabled', 'true'); }
  }

  // Mesmo formato do resto da plataforma: 55 + DDD + número, sem símbolo.
  function waNumero(tel) {
    let n = String(tel || '').replace(/\D/g, '');
    if (n.length > 11 && n.startsWith('55')) n = n.slice(2);
    return n ? '55' + n : '';
  }

  // Sair de um rascunho apaga ele: registro pela metade só polui a lista.
  // De um imóvel salvo, sair é só sair.
  async function voltar() {
    const im = (await db(supabaseClient.from('imovel').select('rascunho').eq('id', editando).limit(1), 'conferir'))[0];
    if (im && im.rascunho) {
      const fotos = await db(supabaseClient.from('imovel_foto').select('id').eq('imovel_id', editando), 'conferir fotos');
      if (!fotos.length || confirm('Este cadastro não foi salvo. Sair descarta o rascunho e as fotos enviadas. Continuar?')) {
        await supabaseClient.from('imovel').delete().eq('id', editando);
      } else { return; }
    }
    await montarLista(true);
  }

  async function excluir(ehRascunho) {
    if (!confirm(ehRascunho ? 'Descartar este rascunho?' : 'Excluir este imóvel? A ação não pode ser desfeita.')) return;
    await db(supabaseClient.from('imovel').delete().eq('id', editando), 'excluir o imóvel');
    avisar(ehRascunho ? 'Rascunho descartado.' : 'Imóvel excluído. Publicando no site…');
    // Rascunho nunca esteve no site, então apagar não muda nada lá.
    if (!ehRascunho) Publicacao.pedir();
    await montarLista(true);
  }

  async function salvar() {
    const v = id => document.getElementById(id).value;
    const c = id => document.getElementById(id).checked;

    const restrita = c('fRestrita'), site = c('fSite'), autoriz = c('fAutorizacao');
    // Única regra que continua travando, e por decisão de negócio: divulgação
    // restrita é vontade do proprietário, não preferência interna. Autorização
    // de venda virou registro, não obrigação.
    if (restrita && site) { avisar('Divulgação restrita impede publicar no site. Desmarque uma das duas.'); return; }

    const dados = {
      finalidade: v('fFinalidade'),
      tipo_imovel_id: v('fTipo') || null,
      subtipo_imovel_id: v('fSubtipo') || null,
      situacao: v('fSituacao') || null,
      endereco: v('fEndereco') || null, numero: v('fNumero') || null,
      complemento: v('fComplemento') || null, cep: v('fCep') || null,
      bairro_id: v('fBairro') || null, cidade_id: v('fCidade') || null, zona_id: v('fZona') || null,
      proprietario_id: v('fProprietario') || null,
      empreendimento_id: v('fEmpreendimento') || null,
      agenciador_id: v('fAgenciador') || null,
      valor: num(v('fValor')), valor_aluguel: num(v('fValorAluguel')),
      iptu: num(v('fIptu')), condominio: num(v('fCondominio')),
      aceita_financiamento: c('fFinanciamento'), aceita_permuta: c('fPermuta'),
      dormitorios: num(v('fDormitorios')), suites: num(v('fSuites')),
      banheiros: num(v('fBanheiros')), vagas: num(v('fVagas')),
      area_util: num(v('fAreaUtil')), area_total: num(v('fAreaTotal')),
      testada: num(v('fTestada')), profundidade: num(v('fProfundidade')),
      ano_construcao: num(v('fAno')), andar: num(v('fAndar')), total_andares: num(v('fTotalAndares')),
      titulo: v('fTitulo') || null, selo: v('fSelo') || null,
      descricao_publica: v('fDescricao') || null, obs_internas: v('fObs') || null,
      link_lp: v('fLinkLp') || null, link_video: v('fLinkVideo') || null,
      link_tour360: v('fLinkTour') || null, link_anuncio: v('fLinkAnuncio') || null,
      no_mural: c('fMural'), publicar_no_site: site,
      divulgacao_restrita: restrita, autorizacao_venda: autoriz, destaque: c('fDestaque'),
      alto_padrao: c('fAltoPadrao'),
      vitrine_condominio: c('fVitrineCondominio'), vitrine_apartamento: c('fVitrineApartamento'),
      vitrine_lancamento: c('fVitrineLancamento'), vitrine_sc: c('fVitrineSc'),
      status: v('fStatus'), origem_captacao_id: v('fOrigem') || null,
      captado_em: v('fCaptadoEm') || null,
      slug: v('fSlug').trim() || null,
      meta_titulo: v('fMetaTitulo').trim() || null,
      meta_descricao: document.getElementById('fMetaDescricao').value.trim() || null,
      rascunho: false,
    };

    // Só grava publicação e autorização se você mexeu nelas nesta tela.
    // Sem mexer, vale o que está no banco (pode ter vindo da aprovação do
    // proprietário enquanto a ficha estava aberta).
    if (pubAoAbrir && site === pubAoAbrir.site) delete dados.publicar_no_site;
    if (pubAoAbrir && autoriz === pubAoAbrir.autoriz) delete dados.autorizacao_venda;
    const idSalvo = editando;
    await db(supabaseClient.from('imovel').update(dados).eq('id', editando), 'salvar o imóvel');

    // Telefone ou e-mail corrigidos aqui valem para o cadastro do proprietário.
    const prop = apoio.props.find(x => x.id === dados.proprietario_id);
    if (prop) {
      const telefone = v('fPropTelefone').trim() || null, email = v('fPropEmail').trim() || null;
      if (telefone !== (prop.telefone || null) || email !== (prop.email || null)) {
        await db(supabaseClient.from('proprietario').update({ telefone, email }).eq('id', prop.id), 'salvar o contato do proprietário');
        Object.assign(prop, { telefone, email });
      }
    }
    avisar('Imóvel salvo. Publicando no site…');
    Publicacao.pedir();

    const marcadas = [...document.querySelectorAll('#fCaracteristicas input:checked')].map(i => i.value);
    await supabaseClient.from('imovel_caracteristica').delete().eq('imovel_id', idSalvo);
    if (marcadas.length) {
      await db(supabaseClient.from('imovel_caracteristica')
        .insert(marcadas.map(cid => ({ imovel_id: idSalvo, caracteristica_id: cid }))), 'salvar características');
    }
    await sincronizarSalaGuerra(idSalvo, c('fSalaGuerra'));
    await montarLista(true);
  }

  // Reaproveita a linha se ela já existiu e foi desativada, em vez de
  // empilhar histórico duplicado — mesma disciplina de "não apaga,
  // desativa" do resto da plataforma.
  async function sincronizarSalaGuerra(imovelId, querSala) {
    const [foco] = await db(supabaseClient.from('imovel_foco')
      .select('id,ativo').eq('imovel_id', imovelId)
      .order('created_at', { ascending: false }).limit(1), 'verificar sala de guerra');
    if (querSala && (!foco || !foco.ativo)) {
      if (foco) await db(supabaseClient.from('imovel_foco').update({ ativo: true }).eq('id', foco.id), 'ativar sala de guerra');
      else await db(supabaseClient.from('imovel_foco')
        .insert({ imovel_id: imovelId, adicionado_por: (Plataforma.perfil || {}).id || null }), 'adicionar à sala de guerra');
    } else if (!querSala && foco && foco.ativo) {
      await db(supabaseClient.from('imovel_foco').update({ ativo: false }).eq('id', foco.id), 'remover da sala de guerra');
    }
  }

  Plataforma.registrar('imoveis', {
    titulo: 'Imóveis',
    async montar(alvo, arg) {
      alvoEl = alvo;
      // Argumento é o id de um imóvel: vem de outro módulo. Site e portais
      // manda pra cá quando ele clica numa linha de "falta alguma coisa".
      if (arg) { await abrirFicha(arg); return; }
      await montarLista();
    },
  });
})();
