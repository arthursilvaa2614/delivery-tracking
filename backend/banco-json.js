/**
 * Camada de acesso a dados - implementação de reserva em JSON.
 * Usada quando o runtime não possui o módulo nativo node:sqlite (Node < 22.5).
 * Persiste tudo em dados/banco.json.
 */
const fs = require('node:fs');
const path = require('node:path');
const { gerarSeed } = require('./dados-seed');

const DIR_DADOS = path.join(__dirname, '..', 'dados');
const ARQUIVO = path.join(DIR_DADOS, 'banco.json');

const agora = () => new Date().toISOString();

let dados = carregar();

function carregar() {
  try {
    const bruto = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8'));
    if (bruto && Array.isArray(bruto.entregas)) return bruto;
  } catch { /* arquivo inexistente ou inválido: recria com o seed */ }

  const seed = gerarSeed();
  const base = {
    seq: { entregas: seed.entregas.length, posicoes: seed.posicoes.length, eventos: seed.eventos.length },
    ...seed,
  };
  gravar(base);
  console.log('[banco] base vazia: dados de demonstração inseridos em dados/banco.json.');
  return base;
}

function gravar(base = dados) {
  fs.mkdirSync(DIR_DADOS, { recursive: true });
  fs.writeFileSync(ARQUIVO, JSON.stringify(base, null, 2), 'utf8');
}

function proximoId(tabela) {
  dados.seq[tabela] = (dados.seq[tabela] || 0) + 1;
  return dados.seq[tabela];
}

/* ---------------------------------------------------------------
 * Entregadores
 * ------------------------------------------------------------- */
function listarEntregadores() {
  return [...dados.entregadores].sort((a, b) => a.nome.localeCompare(b.nome));
}

function obterEntregador(id) {
  return dados.entregadores.find((e) => e.id === Number(id));
}

function obterEntregadorPorChave(chave) {
  if (!chave) return undefined;
  return dados.entregadores.find((e) => e.chave_api === chave);
}

function atualizarStatusEntregador(id, status) {
  const e = obterEntregador(id);
  if (e) { e.status = status; gravar(); }
}

/* ---------------------------------------------------------------
 * Clientes
 * ------------------------------------------------------------- */
function listarClientes() {
  return [...dados.clientes].sort((a, b) => a.nome.localeCompare(b.nome));
}

/* ---------------------------------------------------------------
 * Entregas
 * ------------------------------------------------------------- */
function anexarPosicaoAtual(entrega) {
  const historico = dados.posicoes.filter((p) => p.entrega_id === entrega.id);
  const ultima = historico[historico.length - 1] ?? null;
  const cliente = dados.clientes.find((c) => c.id === entrega.cliente_id);
  const entregador = dados.entregadores.find((f) => f.id === entrega.entregador_id);
  return {
    ...entrega,
    cliente_nome: cliente?.nome ?? null,
    entregador_nome: entregador?.nome ?? null,
    posicao_atual: ultima,
  };
}

function listarEntregas(filtro = {}) {
  let linhas = [...dados.entregas];
  if (filtro.status) linhas = linhas.filter((e) => e.status === filtro.status);
  if (filtro.entregador_id) linhas = linhas.filter((e) => e.entregador_id === Number(filtro.entregador_id));
  if (filtro.cliente_id) linhas = linhas.filter((e) => e.cliente_id === Number(filtro.cliente_id));
  linhas.sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  return linhas.map(anexarPosicaoAtual);
}

function obterEntrega(id) {
  const e = dados.entregas.find((x) => x.id === Number(id));
  return e ? anexarPosicaoAtual(e) : undefined;
}

function obterEntregaPorCodigo(codigo) {
  const e = dados.entregas.find((x) => x.codigo.toUpperCase() === String(codigo).toUpperCase());
  return e ? anexarPosicaoAtual(e) : undefined;
}

function criarEntrega(dadosEntrega) {
  const em = agora();
  const nova = {
    id: proximoId('entregas'),
    entregador_id: null,
    status: 'pendente',
    ...dadosEntrega,
    criado_em: em,
    atualizado_em: em,
  };
  dados.entregas.push(nova);
  registrarEvento(nova.id, 'criada', 'Pedido registrado no sistema');
  gravar();
  return anexarPosicaoAtual(nova);
}

function atualizarEntrega(id, campos) {
  const e = dados.entregas.find((x) => x.id === Number(id));
  if (!e) return undefined;
  const permitidos = ['entregador_id', 'status', 'atualizado_em'];
  for (const chave of Object.keys(campos)) {
    if (permitidos.includes(chave)) e[chave] = campos[chave];
  }
  gravar();
  return anexarPosicaoAtual(e);
}

/* ---------------------------------------------------------------
 * Posições GPS
 * ------------------------------------------------------------- */
function registrarPosicao(entregaId, { entregador_id, lat, lng, velocidade = null, rumo = null }) {
  const entrega = dados.entregas.find((x) => x.id === Number(entregaId));
  if (!entrega) return null;

  dados.posicoes.push({
    id: proximoId('posicoes'),
    entrega_id: entrega.id,
    entregador_id,
    lat, lng, velocidade, rumo,
    registrada_em: agora(),
  });

  // política de retenção: apenas as 300 posições mais recentes por entrega
  const minhas = dados.posicoes.filter((p) => p.entrega_id === entrega.id);
  if (minhas.length > 300) {
    const descartar = new Set(minhas.slice(0, minhas.length - 300).map((p) => p.id));
    dados.posicoes = dados.posicoes.filter((p) => !descartar.has(p.id));
  }

  const em = agora();
  const mudou = ['pendente', 'aceita'].includes(entrega.status);

  if (mudou) {
    entrega.status = 'a_caminho';
    registrarEvento(entrega.id, 'trajeto_iniciado', 'Entregador saiu para a entrega');
    if (entregador_id) atualizarStatusEntregador(entregador_id, 'em_rota');
  }
  entrega.atualizado_em = em;
  gravar();

  return { entrega: anexarPosicaoAtual(entrega), status_mudou: mudou };
}

function ultimasPosicoes(entregaId, limite = 200) {
  return dados.posicoes
    .filter((p) => p.entrega_id === Number(entregaId))
    .sort((a, b) => a.registrada_em.localeCompare(b.registrada_em))
    .slice(-limite)
    .map(({ lat, lng, velocidade, rumo, registrada_em }) => ({ lat, lng, velocidade, rumo, registrada_em }));
}

/* ---------------------------------------------------------------
 * Eventos (linha do tempo)
 * ------------------------------------------------------------- */
function registrarEvento(entregaId, tipo, descricao) {
  dados.eventos.push({
    id: proximoId('eventos'),
    entrega_id: Number(entregaId),
    tipo,
    descricao,
    criado_em: agora(),
  });
  gravar();
}

function listarEventos(entregaId) {
  return dados.eventos
    .filter((e) => e.entrega_id === Number(entregaId))
    .sort((a, b) => a.criado_em.localeCompare(b.criado_em));
}

function statusLegivel(status) {
  return {
    pendente: 'Entrega registrada, aguardando entregador',
    aceita: 'Entrega aceita pelo entregador',
    a_caminho: 'Entregador a caminho do destino',
    entregue: 'Entrega concluída com sucesso',
    cancelada: 'Entrega cancelada',
  }[status] ?? `Status atualizado para "${status}"`;
}

module.exports = {
  motor: 'json',
  listarEntregadores, obterEntregador, obterEntregadorPorChave, atualizarStatusEntregador,
  listarClientes,
  listarEntregas, obterEntrega, obterEntregaPorCodigo, criarEntrega, atualizarEntrega,
  registrarPosicao, ultimasPosicoes,
  registrarEvento, listarEventos, statusLegivel,
};
