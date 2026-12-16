-- =============================================================
-- Esquema do banco de dados - Rastreamento de Entregas
-- Motor: SQLite (compatível com PostgreSQL/MySQL adaptando tipos)
-- =============================================================

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- Entregadores (motoristas) que utilizam o app
CREATE TABLE IF NOT EXISTS entregadores (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nome        TEXT    NOT NULL,
  telefone    TEXT,
  veiculo     TEXT,
  chave_api   TEXT    NOT NULL UNIQUE,   -- token usado pelo app no header X-API-Key
  status      TEXT    NOT NULL DEFAULT 'disponivel', -- disponivel | em_rota | offline
  criado_em   TEXT    NOT NULL
);

-- Clientes que recebem as entregas
CREATE TABLE IF NOT EXISTS clientes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nome        TEXT    NOT NULL,
  telefone    TEXT,
  email       TEXT
);

-- Entregas (pedidos em trânsito)
CREATE TABLE IF NOT EXISTS entregas (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo        TEXT    NOT NULL UNIQUE,   -- código rastreável ex.: BR10001
  cliente_id    INTEGER NOT NULL REFERENCES clientes(id),
  entregador_id INTEGER REFERENCES entregadores(id),
  origem        TEXT    NOT NULL,
  destino       TEXT    NOT NULL,
  lat_origem    REAL    NOT NULL,
  lng_origem    REAL    NOT NULL,
  lat_destino   REAL    NOT NULL,
  lng_destino   REAL    NOT NULL,
  status        TEXT    NOT NULL DEFAULT 'pendente',
  -- pendente | aceita | a_caminho | entregue | cancelada
  criado_em     TEXT    NOT NULL,
  atualizado_em TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entregas_status     ON entregas(status);
CREATE INDEX IF NOT EXISTS idx_entregas_entregador ON entregas(entregador_id);

-- Histórico de posições GPS enviadas pelo app do entregador
CREATE TABLE IF NOT EXISTS posicoes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  entrega_id    INTEGER NOT NULL REFERENCES entregas(id),
  entregador_id INTEGER NOT NULL REFERENCES entregadores(id),
  lat           REAL    NOT NULL,
  lng           REAL    NOT NULL,
  velocidade    REAL,                       -- km/h
  rumo          REAL,                       -- graus (0 = norte)
  registrada_em TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posicoes_entrega ON posicoes(entrega_id, registrada_em);

-- Linha do tempo / auditoria das entregas
CREATE TABLE IF NOT EXISTS eventos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entrega_id  INTEGER NOT NULL REFERENCES entregas(id),
  tipo        TEXT    NOT NULL,             -- criada | aceita | trajeto_iniciado | entregue | cancelada | posicao
  descricao   TEXT    NOT NULL,
  criado_em   TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eventos_entrega ON eventos(entrega_id, criado_em);
