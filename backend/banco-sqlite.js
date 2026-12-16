/**
 * Camada de acesso a dados - implementação SQLite (node:sqlite, nativo do Node 22+).
 * Espelha exatamente a API de ./banco-json.js para trocar de motor sem tocar no resto do código.
 */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { gerarSeed } = require('./dados-seed');

const DIR_DADOS = path.join(__dirname, '..', 'dados');
fs.mkdirSync(DIR_DADOS, { recursive: true });

const db = new DatabaseSync(path.join(DIR_DADOS, 'entregas.db'));
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

const agora = () => new Date().toISOString();
const um = (sql, ...params) => db.prepare(sql).get(...params);
const todos = (sql, ...params) => db.prepare(sql).all(...params);
const rodar = (sql, ...params) => db.prepare(sql).run(...params);

/* ---------------------------------------------------------------
 * Seed: popula as tabelas apenas na primeira execução
 * ------------------------------------------------------------- */
function semearSeVazio() {
  const { n } = um('SELECT COUNT(*) AS n FROM entregadores');
  if (n > 0) return;

  const seed = gerarSeed();

  const insEntregador = db.prepare(
    'INSERT INTO entregadores (id, nome, telefone, veiculo, chave_api, status, criado_em) VALUES (?,?,?,?,?,?,?)'
  );
  for (const e of seed.entregadores) {
    insEntregador.run(e.id, e.nome, e.telefone, e.veiculo, e.chave_api, e.status, e.criado_em);
  }

  const insCliente = db.prepare('INSERT INTO clientes (id, nome, telefone, email) VALUES (?,?,?,?)');
  for (const c of seed.clientes) insCliente.run(c.id, c.nome, c.telefone, c.email);

  const insEntrega = db.prepare(
    `INSERT INTO entregas (id, codigo, cliente_id, entregador_id, origem, destino,
       lat_origem, lng_origem, lat_destino, lng_destino, status, criado_em, atualizado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );
  for (const e of seed.entregas) {
    insEntrega.run(
      e.id, e.codigo, e.cliente_id, e.entregador_id, e.origem, e.destino,
      e.lat_origem, e.lng_origem, e.lat_destino, e.lng_destino,
      e.status, e.criado_em, e.atualizado_em
    );
  }

  const insEvento = db.prepare('INSERT INTO eventos (id, entrega_id, tipo, descricao, criado_em) VALUES (?,?,?,?,?)');
  seed.eventos.forEach((ev, i) => insEvento.run(i + 1, ev.entrega_id, ev.tipo, ev.descricao, ev.criado_em));

  const insPosicao = db.prepare(
    `INSERT INTO posicoes (id, entrega_id, entregador_id, lat, lng, velocidade, rumo, registrada_em)
     VALUES (?,?,?,?,?,?,?,?)`
  );
  for (const p of seed.posicoes) {
    insPosicao.run(p.id, p.entrega_id, p.entregador_id, p.lat, p.lng, p.velocidade, p.rumo, p.registrada_em);
  }

  console.log('[banco] base vazia: dados de demonstração inseridos.');
}
semearSeVazio();

/* ---------------------------------------------------------------
 * Entregadores
 * ------------------------------------------------------------- */
function listarEntregadores() {
  return todos('SELECT * FROM entregadores ORDER BY nome');
}

function obterEntregador(id) {
  return um('SELECT * FROM entregadores WHERE id = ?', id);
}

function obterEntregadorPorChave(chave) {
  if (!chave) return undefined;
  return um('SELECT * FROM entregadores WHERE chave_api = ?', chave);
}

function atualizarStatusEntregador(id, status) {
  rodar('UPDATE entregadores SET status = ? WHERE id = ?', status, id);
}

/* ---------------------------------------------------------------
 * Clientes
 * ------------------------------------------------------------- */
function listarClientes() {
  return todos('SELECT * FROM clientes ORDER BY nome');
}

/* ---------------------------------------------------------------
 * Entregas
 * ------------------------------------------------------------- */
function listarEntregas(filtro = {}) {
  const clausulas = [];
  const params = [];

  if (filtro.status) { clausulas.push('e.status = ?'); params.push(filtro.status); }
  if (filtro.entregador_id) { clausulas.push('e.entregador_id = ?'); params.push(filtro.entregador_id); }
  if (filtro.cliente_id) { clausulas.push('e.cliente_id = ?'); params.push(filtro.cliente_id); }

  const where = clausulas.length ? `WHERE ${clausulas.join(' AND ')}` : '';
  const linhas = todos(
    `SELECT e.*, c.nome AS cliente_nome, f.nome AS entregador_nome
       FROM entregas e
       LEFT JOIN clientes c ON c.id = e.cliente_id
       LEFT JOIN entregadores f ON f.id = e.entregador_id
       ${where}
      ORDER BY e.criado_em DESC`,
    ...params
  );
  return linhas.map(anexarPosicaoAtual);
}

function obterEntrega(id) {
  const linha = um(
    `SELECT e.*, c.nome AS cliente_nome, f.nome AS entregador_nome
       FROM entregas e
       LEFT JOIN clientes c ON c.id = e.cliente_id
       LEFT JOIN entregadores f ON f.id = e.entregador_id
      WHERE e.id = ?`,
    id
  );
  return linha ? anexarPosicaoAtual(linha) : undefined;
}

function obterEntregaPorCodigo(codigo) {
  const linha = um(
    `SELECT e.*, c.nome AS cliente_nome, f.nome AS entregador_nome
       FROM entregas e
       LEFT JOIN clientes c ON c.id = e.cliente_id
       LEFT JOIN entregadores f ON f.id = e.entregador_id
      WHERE e.codigo = ? COLLATE NOCASE`,
    codigo
  );
  return linha ? anexarPosicaoAtual(linha) : undefined;
}

function anexarPosicaoAtual(entrega) {
  const p = um(
    'SELECT lat, lng, velocidade, rumo, registrada_em FROM posicoes WHERE entrega_id = ? ORDER BY registrada_em DESC, id DESC LIMIT 1',
    entrega.id
  );
  return { ...entrega, posicao_atual: p ?? null };
}

function criarEntrega(dados) {
  const { codigo, cliente_id, entregador_id = null, origem, destino,
    lat_origem, lng_origem, lat_destino, lng_destino, status = 'pendente' } = dados;
  const em = agora();

  rodar(
    `INSERT INTO entregas (codigo, cliente_id, entregador_id, origem, destino,
       lat_origem, lng_origem, lat_destino, lng_destino, status, criado_em, atualizado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    codigo, cliente_id, entregador_id, origem, destino,
    lat_origem, lng_origem, lat_destino, lng_destino, status, em, em
  );
  const id = um('SELECT last_insert_rowid() AS id').id;

  registrarEvento(id, 'criada', 'Pedido registrado no sistema');
  return obterEntrega(id);
}

function atualizarEntrega(id, campos) {
  const permitidos = ['entregador_id', 'status', 'atualizado_em'];
  const chaves = Object.keys(campos).filter((c) => permitidos.includes(c));
  if (!chaves.length) return obterEntrega(id);

  const sets = chaves.map((c) => `${c} = ?`).join(', ');
  rodar(`UPDATE entregas SET ${sets} WHERE id = ?`, ...chaves.map((c) => campos[c]), id);
  return obterEntrega(id);
}

/* ---------------------------------------------------------------
 * Posições GPS
 * ------------------------------------------------------------- */
function registrarPosicao(entregaId, { entregador_id, lat, lng, velocidade = null, rumo = null }) {
  const em = agora();

  rodar(
    `INSERT INTO posicoes (entrega_id, entregador_id, lat, lng, velocidade, rumo, registrada_em)
     VALUES (?,?,?,?,?,?,?)`,
    entregaId, entregador_id, lat, lng, velocidade, rumo, em
  );

  // política de retenção: mantém apenas as 300 posições mais recentes por entrega
  rodar(
    `DELETE FROM posicoes
      WHERE entrega_id = ?
        AND id NOT IN (SELECT id FROM posicoes WHERE entrega_id = ? ORDER BY id DESC LIMIT 300)`,
    entregaId, entregaId
  );

  const entrega = obterEntrega(entregaId);
  const mudou = ['pendente', 'aceita'].includes(entrega.status);

  if (mudou) {
    atualizarEntrega(entregaId, { status: 'a_caminho', atualizado_em: em });
    registrarEvento(entregaId, 'trajeto_iniciado', 'Entregador saiu para a entrega');
    if (entregador_id) atualizarStatusEntregador(entregador_id, 'em_rota');
  } else {
    atualizarEntrega(entregaId, { atualizado_em: em });
  }

  return { entrega: obterEntrega(entregaId), status_mudou: mudou };
}

function ultimasPosicoes(entregaId, limite = 200) {
  return todos(
    'SELECT lat, lng, velocidade, rumo, registrada_em FROM posicoes WHERE entrega_id = ? ORDER BY registrada_em ASC, id ASC LIMIT ?',
    entregaId, limite
  );
}

/* ---------------------------------------------------------------
 * Eventos (linha do tempo)
 * ------------------------------------------------------------- */
function registrarEvento(entregaId, tipo, descricao) {
  rodar('INSERT INTO eventos (entrega_id, tipo, descricao, criado_em) VALUES (?,?,?,?)',
    entregaId, tipo, descricao, agora());
}

function listarEventos(entregaId) {
  return todos('SELECT * FROM eventos WHERE entrega_id = ? ORDER BY criado_em ASC, id ASC', entregaId);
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
  motor: 'sqlite',
  listarEntregadores, obterEntregador, obterEntregadorPorChave, atualizarStatusEntregador,
  listarClientes,
  listarEntregas, obterEntrega, obterEntregaPorCodigo, criarEntrega, atualizarEntrega,
  registrarPosicao, ultimasPosicoes,
  registrarEvento, listarEventos, statusLegivel,
};
