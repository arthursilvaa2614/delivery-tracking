/**
 * Dados iniciais (seed) usados na primeira execução do sistema.
 * Simula entregas na região da Av. Paulista (São Paulo).
 */

const ORDEM_STATUS = ['pendente', 'aceita', 'a_caminho', 'entregue'];

/** Data ISO há N minutos. */
function ha(minutos) {
  return new Date(Date.now() - minutos * 60000).toISOString();
}

/** Data ISO daqui a N minutos (nunca ultrapassa "agora"). */
function emAte(isoBase, minutos) {
  const base = new Date(isoBase).getTime() + minutos * 60000;
  return new Date(Math.min(base, Date.now())).toISOString();
}

/** Interpola um ponto ao longo da reta origem -> destino (0 a 1). */
function pontoNaRota(entrega, fracao) {
  return {
    lat: entrega.lat_origem + (entrega.lat_destino - entrega.lat_origem) * fracao,
    lng: entrega.lng_origem + (entrega.lng_destino - entrega.lng_origem) * fracao,
  };
}

function gerarEventos(entrega, nomeEntregador) {
  const eventos = [
    { entrega_id: entrega.id, tipo: 'criada', descricao: 'Pedido registrado no sistema', criado_em: entrega.criado_em },
  ];

  const indice = ORDEM_STATUS.indexOf(entrega.status === 'cancelada' ? 'pendente' : entrega.status);

  if (indice >= 1) {
    eventos.push({
      entrega_id: entrega.id,
      tipo: 'aceita',
      descricao: `Entrega aceita por ${nomeEntregador}`,
      criado_em: emAte(entrega.criado_em, 3),
    });
  }
  if (indice >= 2) {
    eventos.push({
      entrega_id: entrega.id,
      tipo: 'trajeto_iniciado',
      descricao: 'Entregador saiu para a entrega',
      criado_em: emAte(entrega.criado_em, 7),
    });
  }
  if (indice >= 3) {
    eventos.push({
      entrega_id: entrega.id,
      tipo: 'entregue',
      descricao: 'Entrega concluída com sucesso',
      criado_em: entrega.atualizado_em,
    });
  }
  return eventos;
}

function gerarSeed() {
  const entregadores = [
    { id: 1, nome: 'Carlos Silva', telefone: '(11) 98888-1001', veiculo: 'Moto Honda CG 160', chave_api: 'demo-key-carlos', status: 'disponivel', criado_em: ha(60 * 24 * 10) },
    { id: 2, nome: 'Ana Oliveira', telefone: '(11) 98888-1002', veiculo: 'Fiat Fiorino', chave_api: 'demo-key-ana', status: 'disponivel', criado_em: ha(60 * 24 * 8) },
    { id: 3, nome: 'João Pereira', telefone: '(11) 98888-1003', veiculo: 'Bike de entrega', chave_api: 'demo-key-joao', status: 'disponivel', criado_em: ha(60 * 24 * 5) },
  ];

  const clientes = [
    { id: 1, nome: 'Maria Souza', telefone: '(11) 97777-1001', email: 'maria@email.com' },
    { id: 2, nome: 'Pedro Lima', telefone: '(11) 97777-1002', email: 'pedro@email.com' },
    { id: 3, nome: 'Júlia Ramos', telefone: '(11) 97777-1003', email: 'julia@email.com' },
  ];

  const entregas = [
    {
      id: 1, codigo: 'BR10001', cliente_id: 1, entregador_id: 1,
      origem: 'Av. Paulista, 1000', destino: 'Rua Augusta, 500',
      lat_origem: -23.56149, lng_origem: -46.65606,
      lat_destino: -23.55030, lng_destino: -46.64520,
      status: 'a_caminho', criado_em: ha(45), atualizado_em: ha(5),
    },
    {
      id: 2, codigo: 'BR10002', cliente_id: 2, entregador_id: 2,
      origem: 'Shopping Ibirapuera', destino: 'Rua Olimpíadas, 200',
      lat_origem: -23.58810, lng_origem: -46.65720,
      lat_destino: -23.56310, lng_destino: -46.64100,
      status: 'entregue', criado_em: ha(150), atualizado_em: ha(60),
    },
    {
      id: 3, codigo: 'BR10003', cliente_id: 3, entregador_id: 3,
      origem: 'Estação da Luz', destino: 'Rua da Consolação, 900',
      lat_origem: -23.53650, lng_origem: -46.63430,
      lat_destino: -23.54890, lng_destino: -46.65870,
      status: 'a_caminho', criado_em: ha(30), atualizado_em: ha(2),
    },
    {
      id: 4, codigo: 'BR10004', cliente_id: 1, entregador_id: null,
      origem: 'Mercado Municipal', destino: 'Rua da Balsa, 45',
      lat_origem: -23.54180, lng_origem: -46.62880,
      lat_destino: -23.55340, lng_destino: -46.61770,
      status: 'pendente', criado_em: ha(8), atualizado_em: ha(8),
    },
    {
      id: 5, codigo: 'BR10005', cliente_id: 2, entregador_id: null,
      origem: 'Pinheiros', destino: 'Vila Madalena',
      lat_origem: -23.56310, lng_origem: -46.68210,
      lat_destino: -23.55460, lng_destino: -46.69030,
      status: 'pendente', criado_em: ha(3), atualizado_em: ha(3),
    },
  ];

  const eventos = [];
  for (const entrega of entregas) {
    const nome = entregadores.find((e) => e.id === entrega.entregador_id)?.nome ?? 'entregador';
    eventos.push(...gerarEventos(entrega, nome));
  }

  // Posições já enviadas pelas entregas em trânsito (histórico no mapa)
  const posicoes = [];
  let idPosicao = 1;
  for (const entrega of entregas.filter((e) => e.status === 'a_caminho')) {
    const fracoes = [0.35, 0.5, 0.65];
    fracoes.forEach((fracao, i) => {
      const p = pontoNaRota(entrega, fracao);
      posicoes.push({
        id: idPosicao++,
        entrega_id: entrega.id,
        entregador_id: entrega.entregador_id,
        lat: p.lat,
        lng: p.lng,
        velocidade: 24 + i * 3,
        rumo: 45,
        registrada_em: emAte(entrega.criado_em, 10 + i * 6),
      });
    });
  }

  return { entregadores, clientes, entregas, eventos, posicoes };
}

module.exports = { gerarSeed, ORDEM_STATUS };
