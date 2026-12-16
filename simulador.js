/**
 * SIMULADOR DE ROTAS (opcional)
 * ------------------------------------------------------------------
 * Faz o papel do app do entregador: envia posições GPS para o backend
 * a cada 2,5s, seguindo a reta origem -> destino de cada entrega em
 * trânsito. Útil para demonstrar o rastreamento sem GPS real.
 *
 *   npm run simulador
 */
const API = 'http://localhost:3000/api';
const INTERVALO_MS = 2500;

const CHAVES = {}; // entregador_id -> chave_api

async function api(caminho, { metodo = 'GET', corpo, chave } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (chave) headers['X-API-Key'] = chave;
  const resp = await fetch(API + caminho, {
    method: metodo,
    headers,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const dados = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(`${resp.status} ${dados?.erro ?? ''}`.trim());
  return dados;
}

function pontoNaRota(entrega, fracao) {
  return {
    lat: entrega.lat_origem + (entrega.lat_destino - entrega.lat_origem) * fracao,
    lng: entrega.lng_origem + (entrega.lng_destino - entrega.lng_origem) * fracao,
  };
}

const progresso = new Map(); // entrega_id -> fração percorrida

async function passo() {
  const entregas = await api('/entregas?status=a_caminho');

  for (const entrega of entregas) {
    const chave = CHAVES[entrega.entregador_id];
    if (!chave) continue;

    let fracao = progresso.get(entrega.id);
    if (fracao === undefined) {
      // retoma de onde parou usando a última posição conhecida
      fracao = entrega.posicao_atual
        ? (entrega.posicao_atual.lat - entrega.lat_origem) / (entrega.lat_destino - entrega.lat_origem || 1)
        : 0;
    }
    fracao = Math.min(1, fracao + 0.03);
    progresso.set(entrega.id, fracao);

    const p = pontoNaRota(entrega, fracao);
    await api(`/entregas/${entrega.id}/posicao`, {
      metodo: 'POST',
      chave,
      corpo: { lat: p.lat, lng: p.lng, velocidade: 22 + Math.random() * 14, rumo: 45 },
    });

    if (fracao >= 1) {
      await api(`/entregas/${entrega.id}/status`, { metodo: 'POST', chave, corpo: { status: 'entregue' } });
      console.log(`[simulador] entrega ${entrega.codigo} concluída.`);
      progresso.delete(entrega.id);
    } else {
      console.log(`[simulador] ${entrega.codigo} em ${Math.round(fracao * 100)}% da rota.`);
    }
  }
}

async function main() {
  const entregadores = await api('/entregadores');
  for (const e of entregadores) CHAVES[e.id] = e.chave_api;

  console.log(`[simulador] acompanhando ${entregadores.length} entregadores a cada ${INTERVALO_MS / 1000}s...`);
  console.log('[simulador] abra http://localhost:3000/cliente.html e rastreie BR10001 ou BR10003.\n');

  await passo();
  setInterval(() => passo().catch((e) => console.error('[simulador] erro:', e.message)), INTERVALO_MS);
}

main().catch((erro) => {
  console.error('[simulador] falha:', erro.message);
  console.error('[simulador] certifique-se de que a aplicação está rodando:  npm start');
  process.exit(1);
});
