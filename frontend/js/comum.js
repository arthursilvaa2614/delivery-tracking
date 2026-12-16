/**
 * Biblioteca compartilhada das telas HTML.
 * - cliente REST simples (fala com o API Gateway em /api)
 * - cliente SSE para atualizações em tempo real
 * - helpers de mapa (Leaflet), status e formatação
 */
const API = '/api';
const CENTRO_PADRAO = { lat: -23.5615, lng: -46.6560, zoom: 14 };

const ROTULO_STATUS = {
  pendente: 'Pendente',
  aceita: 'Aceita',
  a_caminho: 'A caminho',
  entregue: 'Entregue',
  cancelada: 'Cancelada',
};

const COR_STATUS = {
  pendente: '#94a3b8',
  aceita: '#f59e0b',
  a_caminho: '#3b82f6',
  entregue: '#22c55e',
  cancelada: '#ef4444',
};

/** Requisição JSON. Ex.: api('/entregas', { metodo: 'POST', corpo: {...}, chave: 'demo-key-carlos' }) */
async function api(caminho, { metodo = 'GET', corpo, chave } = {}) {
  const cabecalhos = {};
  if (corpo) cabecalhos['Content-Type'] = 'application/json';
  if (chave) cabecalhos['X-API-Key'] = chave;

  const resposta = await fetch(API + caminho, {
    method: metodo,
    headers: cabecalhos,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });

  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw new Error(dados?.erro || dados?.mensagem || `Falha na requisição (${resposta.status})`);
  }
  return dados;
}

/**
 * Abre o stream de eventos em tempo real.
 * onPosicao({entrega_id, lat, lng, ...}) | onStatus({entrega_id, status}) |
 * onNovaEntrega({entrega}) | onConexao() | onErro(msg)
 */
function abrirStream({ onPosicao, onStatus, onNovaEntrega, onConexao, onErro } = {}) {
  const es = new EventSource(API + '/stream');

  es.addEventListener('conectado', () => onConexao && onConexao());
  es.addEventListener('posicao', (ev) => onPosicao && onPosicao(JSON.parse(ev.data)));
  es.addEventListener('status', (ev) => onStatus && onStatus(JSON.parse(ev.data)));
  es.addEventListener('nova_entrega', (ev) => onNovaEntrega && onNovaEntrega(JSON.parse(ev.data)));
  es.onerror = () => onErro && onErro('Conexão com o servidor de tempo real perdida. Tentando reconectar...');

  return es;
}

/* ---------------- mapa ---------------- */
function criarMapa(elemento, central = CENTRO_PADRAO, zoom = CENTRO_PADRAO.zoom) {
  if (typeof L === 'undefined') {
    throw new Error('Biblioteca de mapa (Leaflet) não carregou — verifique a conexão com a internet (CDN).');
  }
  const mapa = L.map(elemento, { zoomControl: true }).setView([central.lat, central.lng], zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
  return mapa;
}

function marcadorEntrega(mapa, lat, lng, status, titulo = '') {
  return L.circleMarker([lat, lng], {
    radius: 11,
    color: '#0b1220',
    weight: 2,
    fillColor: COR_STATUS[status] || '#3b82f6',
    fillOpacity: .95,
  })
    .bindTooltip(titulo || ROTULO_STATUS[status] || status, { direction: 'top' })
    .addTo(mapa);
}

function iconeVeiculo(cor = '#3b82f6') {
  return L.divIcon({
    className: '',
    html: `<div style="
      width:30px;height:30px;border-radius:50%;
      background:${cor};border:3px solid #fff;
      box-shadow:0 3px 10px rgba(0,0,0,.5);
      display:flex;align-items:center;justify-content:center;
      font-size:15px;">🛵</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

/* ---------------- formatação ---------------- */
function badgeStatus(status) {
  const rotulo = ROTULO_STATUS[status] || status;
  return `<span class="badge badge-${status}">${rotulo}</span>`;
}

function formatarData(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

function formatarHora(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Distância em km entre dois pontos {lat,lng}. */
function distanciaKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Estimativa de chegada em minutos (média de 28 km/h urbana). */
function etaMinutos(distanciaKm_, velocidadeMedia = 28) {
  if (distanciaKm_ <= 0.02) return 0;
  return Math.max(1, Math.round((distanciaKm_ / velocidadeMedia) * 60));
}

function escapeHtml(texto) {
  return String(texto ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
