# 📦 Rastreamento de Entregas em Tempo Real

Projeto completo com três camadas: **app do entregador (HTML)**, **API gateway/backend** e
**banco de dados** — atualizando o mapa em tempo real via **SSE (Server-Sent Events)**.

Feito em **HTML + JavaScript puro + Node.js**, sem dependências para instalar
(o mapa usa Leaflet via CDN).

---

## ▶️ Como executar

```bash
npm start            # sobe gateway (:3000) + backend (:3001)
npm run simulador    # opcional: anima as rotas como se fosse o app real
```

Abra **http://localhost:3000** e use:

| Tela | Endereço | O que faz |
|---|---|---|
| 🛵 App do Entregador | `/entregador.html` | aceita pedidos, envia a posição GPS (real ou simulada) e conclui |
| 📦 Rastrear Pedido | `/cliente.html` | o cliente digita o código (ex.: `BR10001`) e vê o mapa ao vivo |
| 🗂️ Painel da Operação | `/painel.html` | visão geral, criação de pedidos e monitoramento em tempo real |

> Requisito: **Node.js 18+** (recomendado 22+ para usar SQLite nativo).

---

## 🏗️ Arquitetura

```
┌──────────────────────────────────────────────────────────────────────────┐
│  FRONTEND (HTML + JS)     :3000                                        │
│  entregador.html · cliente.html · painel.html                          │
│  Leaflet/OpenStreetMap · EventSource (SSE)                             │
└────────────┬─────────────────────────────────────────────────────────────┘
             │  HTTPS  ·  REST (/api/*)  +  SSE (/api/stream)
             ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  API GATEWAY              gateway/gateway.js  ·  porta 3000            │
│  · serve os arquivos estáticos                                         │
│  · rate limiting por IP (600 req/min)                                  │
│  · encaminha /api/* → backend (proxy reverso, preserva SSE)            │
└────────────┬─────────────────────────────────────────────────────────────┘
             │  HTTP interno 127.0.0.1:3001
             ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  BACKEND / SERVIÇO        backend/server.js  ·  porta 3001             │
│  · regras de negócio (criar, aceitar, posicionar, concluir)            │
│  · autenticação por API key (header X-API-Key)                         │
│  · broadcast de eventos: posicao · status · nova_entrega               │
└────────────┬─────────────────────────────────────────────────────────────┘
             │  SQL
             ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  BANCO DE DADOS           backend/banco*.js                            │
│  SQLite nativo (dados/entregas.db)  ·  reserva JSON                    │
│  tabelas: entregadores · clientes · entregas · posicoes · eventos      │
└──────────────────────────────────────────────────────────────────────────┘
```

### Fluxo de uma entrega em tempo real

1. O **painel** cria a entrega → `POST /api/entregas` → evento `nova_entrega` no SSE.
2. O **entregador** aceita → `POST /api/entregas/:id/aceitar` (header `X-API-Key`).
3. O **app** envia a posição a cada ~2,5 s → `POST /api/entregas/:id/posicao`.
4. O **backend** grava em `posicoes`, promove o status para `a_caminho` e faz
   `broadcast('posicao', ...)` para todos os navegadores conectados.
5. O **cliente** recebe o evento via `EventSource` e move o marcador no mapa na hora.
6. Ao chegar: `POST /api/entregas/:id/status {status:"entregue"}` → evento `status`.

---

## 📡 Endpoints (todos via gateway `http://localhost:3000/api`)

| Método | Rota | Descrição | Auth |
|---|---|---|---|
| GET | `/health` | saúde do serviço + motor do banco | — |
| GET | `/entregadores` | lista entregadores | — |
| GET | `/clientes` | lista clientes | — |
| GET | `/entregas?status=&entregador_id=` | lista com filtros | — |
| POST | `/entregas` | cria entrega (painel) | — |
| GET | `/entregas/codigo/:codigo` | rastreio público (cliente) | — |
| GET | `/entregas/:id` | detalhe + eventos + histórico | — |
| POST | `/entregas/:id/aceitar` | entregador aceita | `X-API-Key` |
| POST | `/entregas/:id/posicao` | envia GPS `{lat,lng,velocidade,rumo}` | `X-API-Key` |
| POST | `/entregas/:id/status` | muda status | `X-API-Key` |
| GET | `/stream` | **SSE**: `conectado`, `posicao`, `status`, `nova_entrega` | — |

### Status da entrega

`pendente` → `aceita` → `a_caminho` → `entregue` (ou `cancelada`)

---

## 🔑 API keys de demonstração

| Entregador | `X-API-Key` |
|---|---|
| Carlos Silva | `demo-key-carlos` |
| Ana Oliveira | `demo-key-ana` |
| João Pereira | `demo-key-joao` |

Exemplo com `curl`:

```bash
curl -X POST http://localhost:3000/api/entregas/1/posicao \
  -H "Content-Type: application/json" \
  -H "X-API-Key: demo-key-carlos" \
  -d '{"lat":-23.5601,"lng":-46.6540,"velocidade":32,"rumo":45}'
```

---

## 🗄️ Banco de dados

Esquema completo em [`backend/schema.sql`](backend/schema.sql):

| Tabela | Conteúdo |
|---|---|
| `entregadores` | nome, veículo, `chave_api` (token), status |
| `clientes` | dados de quem recebe |
| `entregas` | código rastreável, rota (origem/destino + coordenadas), status |
| `posicoes` | histórico GPS (retidas as 300 mais recentes por entrega) |
| `eventos` | linha do tempo / auditoria da entrega |

**Motor escolhido automaticamente** em [`backend/banco.js`](backend/banco.js):

1. **SQLite nativo** (`node:sqlite`, Node 22.5+) → `dados/entregas.db`
2. **Reserva em JSON** → `dados/banco.json` (Node anteriores)

Os dados de demonstração são inseridos automaticamente na primeira execução
(entregas `BR10001`…`BR10005` na região da Av. Paulista, São Paulo).

---

## 📁 Estrutura

```
Rastreamento de Entregas em Tempo Real/
├── package.json            # scripts (npm start, simulador...) — zero dependências
├── iniciar.js              # sobe gateway + backend juntos
├── simulador.js            # simula o app do entregador (opcional)
├── backend/
│   ├── server.js           # serviço de negócio + SSE (porta 3001)
│   ├── banco.js            # fachada: escolhe SQLite ou JSON
│   ├── banco-sqlite.js     # implementação SQLite (node:sqlite)
│   ├── banco-json.js       # implementação de reserva (banco.json)
│   ├── schema.sql          # modelo relacional
│   └── dados-seed.js       # dados de demonstração
├── gateway/
│   └── gateway.js          # API gateway: estáticos + proxy + rate limit (:3000)
├── frontend/
│   ├── index.html          # página inicial / arquitetura
│   ├── entregador.html     # 🛵 app do entregador (GPS + mapa)
│   ├── cliente.html        # 📦 rastreio do cliente
│   ├── painel.html         # 🗂️ painel da operação
│   ├── css/estilo.css
│   └── js/comum.js         # helpers REST, SSE e mapa
└── dados/                  # criado em runtime (banco)
```

---

## 🔧 Extensões possíveis

- Trocar SSE por **WebSocket** (`ws`) para comunicação bidirecional.
- **JWT/OAuth2** no gateway em vez de API key estática.
- Cálculo de rota real com **OSRM/Google Directions** em vez de reta.
- **PostgreSQL** (o `schema.sql` já é compatível com pequenas adaptações de tipo).
- Notificações **push** ao cliente quando o entregador estiver a 500 m.
- Painel com **histórico de rota** desenhado a partir da tabela `posicoes`.
