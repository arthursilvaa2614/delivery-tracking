/**
 * BACKEND / SERVIÇO DE NEGÓCIO  (porta 3001)
 * ------------------------------------------------------------------
 * Responsável por: regras de negócio, autenticação por API key,
 * persistência no banco de dados e difusão de eventos em tempo real
 * via SSE (Server-Sent Events). Fica atrás do API Gateway.
 */
const http = require('node:http');
const banco = require('./banco');

const PORTA = Number(process.env.BACKEND_PORT || 3001);
const STATUS_VALIDOS = ['pendente', 'aceita', 'a_caminho', 'entregue', 'cancelada'];
const CLASSES_JSON = { 'Content-Type': 'application/json; charset=utf-8' };

/** Clientes SSE conectados (telas de rastreamento). */
const conexoes = new Set();

/* ---------------------------------------------------------------
 * Utilitários HTTP
 * ------------------------------------------------------------- */
function responder(res, status, dados, extras = {}) {
  const texto = JSON.stringify(dados);
  res.writeHead(status, {
    ...CLASSES_JSON,
    'Content-Length': Buffer.byteLength(texto),
    'Access-Control-Allow-Origin': '*',
    ...extras,
  });
  res.end(texto);
}

function lerCorpo(req) {
  return new Promise((resolver, rejeitar) => {
    const pedacos = [];
    let tamanho = 0;
    req.on('data', (pedaco) => {
      tamanho += pedaco.length;
      if (tamanho > 1_000_000) {
        rejeitar(new Error('corpo excede 1MB'));
        req.destroy();
        return;
      }
      pedacos.push(pedaco);
    });
    req.on('end', () => {
      const texto = Buffer.concat(pedacos).toString('utf8');
      if (!texto) return resolver({});
      try { resolver(JSON.parse(texto)); } catch { rejeitar(new Error('JSON inválido')); }
    });
    req.on('error', rejeitar);
  });
}

function numero(valor) {
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

/** Envia um evento para todas as telas conectadas. */
function broadcast(evento, dados) {
  const pacote = `event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`;
  for (const res of conexoes) res.write(pacote);
}

/** Monta a resposta completa de uma entrega (com eventos e posição atual). */
function entregaCompleta(id) {
  const entrega = banco.obterEntrega(id);
  if (!entrega) return null;
  return {
    ...entrega,
    eventos: banco.listarEventos(entrega.id),
    historico_posicoes: banco.ultimasPosicoes(entrega.id),
  };
}

function exigeEntregador(req, entrega) {
  const chave = req.headers['x-api-key'];
  const entregador = banco.obterEntregadorPorChave(chave);
  if (!entregador) return { erro: { status: 401, mensagem: 'API key ausente ou inválida.' } };
  if (entrega.entregador_id && entrega.entregador_id !== entregador.id) {
    return { erro: { status: 403, mensagem: 'Esta entrega pertence a outro entregador.' } };
  }
  return { entregador };
}

/* ---------------------------------------------------------------
 * Rotas do serviço
 * ------------------------------------------------------------- */
async function tratar(req, res, partes, consulta) {
  const [recurso, id, subrecurso] = partes;

  /* -------- saúde do serviço -------- */
  if (recurso === 'health') {
    return responder(res, 200, { status: 'ok', motor: banco.motor, em: new Date().toISOString() });
  }

  /* -------- eventos em tempo real (SSE) -------- */
  if (recurso === 'stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: conectado\ndata: ${JSON.stringify({ em: new Date().toISOString() })}\n\n`);
    conexoes.add(res);
    req.on('close', () => conexoes.delete(res));
    return undefined;
  }

  /* -------- entregadores -------- */
  if (recurso === 'entregadores') {
    if (!id) return responder(res, 200, banco.listarEntregadores());

    const entregador = banco.obterEntregador(numero(id));
    if (!entregador) return responder(res, 404, { erro: 'Entregador não encontrado.' });

    if (subrecurso === 'entregas') {
      return responder(res, 200, banco.listarEntregas({ entregador_id: entregador.id }));
    }
    return responder(res, 200, entregador);
  }

  /* -------- clientes -------- */
  if (recurso === 'clientes') {
    return responder(res, 200, banco.listarClientes());
  }

  /* -------- entregas -------- */
  if (recurso === 'entregas') {
    // GET /api/entregas  (filtros: ?status= &entregador_id= &cliente_id=)
    if (!id && req.method === 'GET') {
      const filtro = {};
      if (consulta.get('status')) filtro.status = consulta.get('status');
      if (consulta.get('entregador_id')) filtro.entregador_id = numero(consulta.get('entregador_id'));
      if (consulta.get('cliente_id')) filtro.cliente_id = numero(consulta.get('cliente_id'));
      return responder(res, 200, banco.listarEntregas(filtro));
    }

    // POST /api/entregas  -> criação pelo painel da operação
    if (!id && req.method === 'POST') {
      const corpo = await lerCorpo(req);
      const obrigatorios = ['cliente_id', 'origem', 'destino'];
      const faltando = obrigatorios.filter((campo) => !corpo[campo]);
      if (faltando.length) {
        return responder(res, 400, { erro: `Campos obrigatórios: ${faltando.join(', ')}` });
      }

      const cliente = banco.listarClientes().find((c) => c.id === Number(corpo.cliente_id));
      if (!cliente) return responder(res, 400, { erro: 'cliente_id inválido.' });

      // coordenadas opcionais: padrão na região da Av. Paulista, São Paulo
      const centro = { lat: -23.5615, lng: -46.6560 };
      const latDestino = numero(corpo.lat_destino) ?? centro.lat + (Math.random() - 0.5) * 0.03;
      const lngDestino = numero(corpo.lng_destino) ?? centro.lng + (Math.random() - 0.5) * 0.03;

      const entrega = banco.criarEntrega({
        codigo: corpo.codigo || gerarCodigo(),
        cliente_id: cliente.id,
        origem: String(corpo.origem),
        destino: String(corpo.destino),
        lat_origem: numero(corpo.lat_origem) ?? centro.lat,
        lng_origem: numero(corpo.lng_origem) ?? centro.lng,
        lat_destino: latDestino,
        lng_destino: lngDestino,
      });

      broadcast('nova_entrega', { entrega });
      return responder(res, 201, { entrega });
    }

    // GET /api/entregas/codigo/BR10001  -> rastreio público do cliente
    if (id === 'codigo' && subrecurso && req.method === 'GET') {
      const entrega = entregaCompletaPorCodigo(subrecurso);
      if (!entrega) return responder(res, 404, { erro: 'Código de rastreamento não encontrado.' });
      return responder(res, 200, entrega);
    }

    const entregaId = numero(id);
    const entrega = entregaId ? banco.obterEntrega(entregaId) : null;
    if (!entrega) return responder(res, 404, { erro: 'Entrega não encontrada.' });

    // GET /api/entregas/:id
    if (!subrecurso && req.method === 'GET') {
      return responder(res, 200, entregaCompleta(entrega.id));
    }

    // POST /api/entregas/:id/aceitar
    if (subrecurso === 'aceitar' && req.method === 'POST') {
      const { erro, entregador } = exigeEntregador(req, entrega);
      if (erro) return responder(res, erro.status, { erro: erro.mensagem });
      if (entrega.status !== 'pendente') {
        return responder(res, 409, { erro: `Entrega já está com status "${entrega.status}".` });
      }

      const atualizada = banco.atualizarEntrega(entrega.id, {
        entregador_id: entregador.id,
        status: 'aceita',
        atualizado_em: new Date().toISOString(),
      });
      banco.registrarEvento(entrega.id, 'aceita', `Entrega aceita por ${entregador.nome}`);
      banco.atualizarStatusEntregador(entregador.id, 'em_rota');

      broadcast('status', { entrega_id: entrega.id, status: 'aceita', entrega: atualizada });
      return responder(res, 200, { entrega: atualizada });
    }

    // POST /api/entregas/:id/posicao  -> fluxo do app do entregador
    if (subrecurso === 'posicao' && req.method === 'POST') {
      const { erro, entregador } = exigeEntregador(req, entrega);
      if (erro) return responder(res, erro.status, { erro: erro.mensagem });
      if (['entregue', 'cancelada'].includes(entrega.status)) {
        return responder(res, 409, { erro: 'Entrega já finalizada.' });
      }

      const corpo = await lerCorpo(req);
      const lat = numero(corpo.lat);
      const lng = numero(corpo.lng);
      if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        return responder(res, 400, { erro: 'Coordenadas lat/lng inválidas.' });
      }

      const resultado = banco.registrarPosicao(entrega.id, {
        entregador_id: entregador.id,
        lat,
        lng,
        velocidade: numero(corpo.velocidade),
        rumo: numero(corpo.rumo),
      });

      broadcast('posicao', {
        entrega_id: entrega.id,
        entregador_id: entregador.id,
        lat,
        lng,
        velocidade: numero(corpo.velocidade),
        rumo: numero(corpo.rumo),
        status: resultado.entrega.status,
        em: new Date().toISOString(),
      });

      if (resultado.status_mudou) {
        broadcast('status', { entrega_id: entrega.id, status: resultado.entrega.status, entrega: resultado.entrega });
      }
      return responder(res, 200, { ok: true, entrega: resultado.entrega });
    }

    // POST /api/entregas/:id/status  -> aceita | a_caminho | entregue | cancelada
    if (subrecurso === 'status' && req.method === 'POST') {
      const { erro, entregador } = exigeEntregador(req, entrega);
      if (erro) return responder(res, erro.status, { erro: erro.mensagem });

      const corpo = await lerCorpo(req);
      const status = corpo.status;
      if (!STATUS_VALIDOS.includes(status)) {
        return responder(res, 400, { erro: `Status inválido. Use: ${STATUS_VALIDOS.join(', ')}` });
      }

      const atualizada = banco.atualizarEntrega(entrega.id, {
        status,
        atualizado_em: new Date().toISOString(),
      });
      if (status !== entrega.status) {
        banco.registrarEvento(entrega.id, status, corpo.descricao || banco.statusLegivel(status));
      }
      if (['entregue', 'cancelada'].includes(status)) {
        banco.atualizarStatusEntregador(entregador.id, 'disponivel');
      }

      broadcast('status', { entrega_id: entrega.id, status, entrega: atualizada });
      return responder(res, 200, { entrega: atualizada });
    }

    return responder(res, 404, { erro: 'Rota não encontrada.' });
  }

  return responder(res, 404, { erro: 'Rota não encontrada.' });
}

function entregaCompletaPorCodigo(codigo) {
  const resumo = banco.obterEntregaPorCodigo(codigo);
  if (!resumo) return null;
  return entregaCompleta(resumo.id);
}

function gerarCodigo() {
  return `BR${Math.floor(10000 + Math.random() * 90000)}`;
}

/* ---------------------------------------------------------------
 * Servidor HTTP
 * ------------------------------------------------------------- */
const servidor = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORTA}`);
    const partes = url.pathname.split('/').filter(Boolean); // ex.: ['api','entregas','1']

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-API-Key',
      });
      return res.end();
    }

    if (partes[0] !== 'api') {
      return responder(res, 404, { erro: 'Use o prefixo /api.' });
    }

    await tratar(req, res, partes.slice(1), url.searchParams);
  } catch (erro) {
    console.error('[backend] erro:', erro.message);
    if (!res.headersSent) responder(res, 500, { erro: 'Erro interno no servidor.' });
    else res.end();
  }
});

// heartbeat mantém as conexões SSE vivas através de proxies
const batimento = setInterval(() => {
  for (const res of conexoes) res.write(`: ping\n\n`);
}, 25000);
batimento.unref();

servidor.listen(PORTA, () => {
  console.log(`[backend] serviço rodando em http://localhost:${PORTA}/api  (banco: ${banco.motor})`);
});
