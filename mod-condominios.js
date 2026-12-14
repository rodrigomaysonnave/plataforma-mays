// ══════════════════════════════════════════════════════════════════════
// MÓDULO: CONDOMÍNIOS / EMPREENDIMENTOS
//
// Mesmo feitio de Proprietários e Clientes (lista + ficha), então nasce como
// descritor do Crud, não tela escrita à mão. A galeria de fotos usa o mesmo
// Fotos.montar do imóvel — dono = { tabela, coluna, id }, como o comentário
// em fotos.js já previa.
//
// `favorito` decide o que entra na queda "Condomínios" do site público (até
// 6 por vez — a trava do número é no clique, aqui embaixo, não no banco).
// ══════════════════════════════════════════════════════════════════════

(() => {
  'use strict';

  const MAX_FAVORITOS = 6;

  async function validarFavorito(dados, editando) {
    if (!dados.favorito) return null;
    let q = supabaseClient.from('empreendimento').select('id', { count: 'exact', head: true })
      .eq('favorito', true).eq('ativo', true);
    if (editando !== 'novo') q = q.neq('id', editando);
    const { count } = await q;
    if ((count || 0) >= MAX_FAVORITOS)
      return `Já tem ${MAX_FAVORITOS} empreendimentos marcados pro menu do site. Desmarque um antes de adicionar outro.`;
    return null;
  }

  Crud.criar({
    nome: 'condominios', titulo: 'Condomínios / Empreendimentos',
    tabela: 'empreendimento', singular: 'empreendimento', plural: 'empreendimentos',
    rotuloNovo: 'Cadastrar empreendimento',
    placeholderBusca: 'Nome, endereço…',
    busca: ['nome', 'endereco'],
    ordem: { campo: 'nome', asc: true },
    obrigatorios: ['nome'],
    padrao: { ativo: true, favorito: false, na_planta: false },
    galeria: { tabela: 'empreendimento_foto', coluna: 'empreendimento_id', pasta: 'empreendimentos' },
    // Mesma lista de características do imóvel (piscina, portaria 24h...),
    // não uma paralela só pra condomínio — unidade que pertence a ele
    // herda essas na ficha pública (gerar.py).
    caracteristicas: { tabela: 'empreendimento_caracteristica', coluna: 'empreendimento_id' },
    publicaNoSite: true,
    validar: validarFavorito,
    colunas: [
      { campo: 'nome', rotulo: 'Nome' },
      { campo: 'tipo_id', rotulo: 'Tipo', tipo: 'ref', ref: 'tipo_empreendimento' },
      { campo: 'construtora_id', rotulo: 'Construtora', tipo: 'ref', ref: 'construtora' },
      { campo: 'bairro_id', rotulo: 'Bairro', tipo: 'ref', ref: 'bairro' },
      { campo: 'favorito', rotulo: 'No menu do site', tipo: 'bool' },
      { campo: 'ativo', rotulo: 'Ativo', tipo: 'bool' },
    ],
    campos: [
      { campo: 'nome', rotulo: 'Nome do empreendimento', largo: true },
      // Decide se pede pavimentos/unidades por andar logo abaixo. Tipo novo
      // (comercial, residencial, casas, lote) se cadastra em Configurações,
      // não aqui — lá é onde se marca se ele é vertical ou não.
      { campo: 'tipo_id', rotulo: 'Tipo de condomínio', tipo: 'ref', ref: 'tipo_empreendimento', vazio: 'Selecione' },
      { campo: 'pavimentos', rotulo: 'Pavimentos', tipo: 'numero',
        mostrarSe: { campo: 'tipo_id', refFlag: 'vertical' },
        dica: 'Quantos andares a torre tem.' },
      { campo: 'unidades_por_pavimento', rotulo: 'Unidades por pavimento', tipo: 'numero',
        mostrarSe: { campo: 'tipo_id', refFlag: 'vertical' },
        dica: 'Apartamentos ou salas em cada andar — o site usa isso pra escrever a ficha técnica.' },
      { campo: 'construtora_id', rotulo: 'Construtora', tipo: 'ref', ref: 'construtora', vazio: 'Nenhuma',
        criarRapido: { rotulo: 'construtora' } },
      { campo: 'endereco', rotulo: 'Endereço', secao: 'Localização' },
      { campo: 'numero', rotulo: 'Número', secao: 'Localização' },
      { campo: 'bairro_id', rotulo: 'Bairro', tipo: 'ref', ref: 'bairro', secao: 'Localização' },
      { campo: 'cidade_id', rotulo: 'Cidade', tipo: 'ref', ref: 'cidade', secao: 'Localização' },
      { campo: 'estado', rotulo: 'Estado', ph: 'RS', secao: 'Localização' },
      { campo: 'na_planta', rotulo: 'Na planta ou em obra (menu Empreendimentos do site)', tipo: 'bool' },
      { campo: 'favorito', rotulo: 'Mostrar no menu do site', tipo: 'bool',
        dica: `Até ${MAX_FAVORITOS} de cada vez — é o que aparece na queda "Condomínios" pro visitante. Os demais ficam achável só pela busca de lá.` },
      { campo: 'ordem_favorito', rotulo: 'Posição no menu', tipo: 'numero',
        dica: 'Menor número aparece primeiro. Empate ordena por nome.' },
      { campo: 'ativo', rotulo: 'Ativo', tipo: 'bool', dica: 'Desmarcado, some da ficha de imóvel e do site, mas continua no que já foi cadastrado.' },
      { campo: 'descricao', rotulo: 'Descrição', tipo: 'texto', largo: true, linhas: 5, secao: 'Sobre o empreendimento' },
      { campo: 'meta_titulo', rotulo: 'Título na busca (até 60 letras)', largo: true, secao: 'SEO: como aparece no Google',
        dica: 'Em branco, o site escreve sozinho com nome, tipo e bairro.' },
      { campo: 'meta_descricao', rotulo: 'Resumo na busca (até 155 letras)', tipo: 'texto', largo: true, linhas: 3, secao: 'SEO: como aparece no Google',
        dica: 'Em branco, o site escreve sozinho a partir da descrição.' },
      { campo: 'link_video', rotulo: 'Vídeo do YouTube', ph: 'https://', largo: true, secao: 'Sobre o empreendimento',
        dica: 'Toca embutido na ficha do condomínio no site, sem sair pro YouTube.' },
    ],
  });
})();
