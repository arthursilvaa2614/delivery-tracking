/**
 * API GATEWAY  (porta 3000 - ponto único de entrada)
 * ------------------------------------------------------------------
 * - Serve as telas HTML/JS/CSS (frontend)
 * - Encaminha /api/* para o backend (serviço de negócio)
 * - Rate limiting por IP + cabeçalho X-Gateway
 * - Encaminha Server-Sent Events transparentemente (tempo real)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORTA = Number(process.env.GATEWAY_PORT || 3000);
const PORTA_BACKEND = Number(process.env.BACKEND_PORT || 3001);
const DIR_FRONTEND = path.resolve(path.join(__dirname, '..', 'frontend'));

const LIMITE_REQUISICOES = 600;      // por IP...
const JANELA_MS = 60_000;            // ...por minuto
const contadores = new Map();

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
};

function responder(res, status, dados) {
  const texto = JSON.stringify(dados);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(texto) });
  res.end(texto);
}

/* ---------------------------------------------------------------
 * Rate limiting (janela deslizante simples)
 * ------------------------------------------------------------- */
function estourouLimite(ip) {
  const agora = Date.now();
  const registro = contadores.get(ip);
  if (!registro || agora - registro.inicio > JANELA_MS) {
    contadores.set(ip, { inicio: agora, total: 1 });
    return false;
  }
  registro.total += 1;
  return registro.total > LIMITE_REQUISICOES;
}

setInterval(() => {
  const agora = Date.now();
  for (const [ip, r] of contadores) if (agora - r.inicio > JANELA_MS) contadores.delete(ip);
}, 60_000).unref();

/* ---------------------------------------------------------------
 * Encaminhamento para o backend (proxy reverso)
 * ------------------------------------------------------------- */
function encaminhar(req, res, caminhoApi, busca = '') {
  const inicio = Date.now();
  const pedido = http.request(
    {
      hostname: '127.0.0.1',
      port: PORTA_BACKEND,
      path: `/api${caminhoApi}${busca}`,
      method: req.method,
      headers: { ...req.headers, host: `127.0.0.1:${PORTA_BACKEND}` },
    },
    (resposta) => {
      const cabecalhos = { ...resposta.headers };
      // remove cabeçalhos de conexão: o gateway reenquadra a resposta
      delete cabecalhos.connection;
      delete cabecalhos['transfer-encoding'];
      delete cabecalhos['keep-alive'];

      res.setHeader('X-Gateway', 'rastreamento-gateway/1.0');
      res.writeHead(resposta.statusCode, cabecalhos);
      console.log(`[gateway] ${resposta.statusCode} ${req.method} /api${caminhoApi} (${Date.now() - inicio}ms)`);
      resposta.pipe(res); // SSE passa por aqui sem buffering
    }
  );

  pedido.on('error', (erro) => {
    console.error(`[gateway] backend indisponível: ${erro.message}`);
    if (!res.headersSent) responder(res, 502, { erro: 'Backend indisponível. Verifique se o serviço está rodando.' });
    else res.end();
  });

  req.pipe(pedido);
}

/* ---------------------------------------------------------------
 * Arquivos estáticos (frontend)
 * ------------------------------------------------------------- */
function servirArquivo(req, res, caminho) {
  let destino = decodeURIComponent(caminho);
  if (destino === '/' || destino === '') destino = '/index.html';

  const base = path.resolve(DIR_FRONTEND);
  const alvo = path.resolve(path.join(base, destino.replace(/^[/\\]+/, '')));

  // evita path traversal (../../etc/passwd)
  if (alvo !== base && !alvo.startsWith(base + path.sep)) {
    return responder(res, 403, { erro: 'Acesso negado.' });
  }

  fs.stat(alvo, (erro, stats) => {
    if (erro || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<h1>404 - Página não encontrada</h1><p><a href="/">Voltar ao início</a></p>');
    }
    const ext = path.extname(alvo).toLowerCase();
    res.writeHead(200, {
      'Content-Type': TIPOS[ext] || 'application/octet-stream',
      'Content-Length': stats.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    fs.createReadStream(alvo).pipe(res);
  });
}

/* ---------------------------------------------------------------
 * Servidor do gateway
 * ------------------------------------------------------------- */
const servidor = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORTA}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-API-Key',
    });
    return res.end();
  }

  const ip = req.socket.remoteAddress || 'desconhecido';

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    if (estourouLimite(ip)) {
      console.warn(`[gateway] 429 rate limit para ${ip}`);
      return responder(res, 429, { erro: 'Muitas requisições. Tente novamente em instantes.' });
    }
    return encaminhar(req, res, url.pathname.slice(4) || '/', url.search);
  }

  return servirArquivo(req, res, url.pathname);
});

servidor.listen(PORTA, () => {
  console.log('[gateway] API Gateway em http://localhost:' + PORTA);
  console.log(`[gateway] encaminhando /api/* -> http://localhost:${PORTA_BACKEND}/api`);
  console.log(`[gateway] frontend: ${DIR_FRONTEND}`);
});

servidor.on('error', (erro) => {
  console.error('[gateway] erro ao iniciar:', erro.message);
  process.exit(1);
});
