/**
 * Fachada do banco de dados.
 * Escolhe automaticamente o motor disponível:
 *   1) SQLite nativo (node:sqlite)  -> dados/entregas.db
 *   2) JSON persistido              -> dados/banco.json
 */
let banco;
let motivo;

try {
  const sqlite = require('node:sqlite');
  if (typeof sqlite.DatabaseSync !== 'function') throw new Error('DatabaseSync indisponível');
  banco = require('./banco-sqlite');
  motivo = 'SQLite nativo (dados/entregas.db)';
} catch (erro) {
  banco = require('./banco-json');
  motivo = `JSON (dados/banco.json) — node:sqlite indisponível: ${erro.message}`;
}

console.log(`[banco] motor ativo: ${motivo}`);

module.exports = banco;
