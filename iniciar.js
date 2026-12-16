/**
 * Inicializador do projeto.
 * Sobe o backend (serviço) e o API gateway simultaneamente.
 *
 *   node iniciar.js      -> http://localhost:3000
 */
const { spawn } = require('node:child_process');
const path = require('node:path');

const SERVICOS = [
  { nome: 'backend', arquivo: path.join(__dirname, 'backend', 'server.js') },
  { nome: 'gateway', arquivo: path.join(__dirname, 'gateway', 'gateway.js') },
];

const filhos = [];

console.log('==========================================================');
console.log('  Rastreamento de Entregas em Tempo Real');
console.log('==========================================================');

for (const servico of SERVICOS) {
  const filho = spawn(process.execPath, [servico.arquivo], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: process.env,
  });

  filho.on('exit', (codigo, sinal) => {
    console.log(`[iniciar] serviço "${servico.nome}" encerrou (${sinal || codigo}).`);
    encerrarTodos(codigo ?? 0);
  });

  filhos.push({ ...servico, filho });
}

function encerrarTodos(codigo) {
  for (const { filho } of filhos) {
    if (filho.exitCode === null) filho.kill();
  }
  process.exit(codigo);
}

process.on('SIGINT', () => {
  console.log('\n[iniciar] encerrando serviços...');
  encerrarTodos(0);
});

setTimeout(() => {
  console.log('');
  console.log('  >>> Aplicação disponível em  http://localhost:3000');
  console.log('  >>> Painel do entregador      http://localhost:3000/entregador.html');
  console.log('  >>> Acompanhamento do cliente http://localhost:3000/cliente.html');
  console.log('  >>> Painel da operação       http://localhost:3000/painel.html');
  console.log('');
  console.log('  (opcional) rode o simulador de rotas:  npm run simulador');
  console.log('');
}, 600);
