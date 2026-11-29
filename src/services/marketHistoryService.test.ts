/**
 * Testes unitários e de integração do MarketHistoryService.
 * Valida o protocolo HISTORY_* da interface com a ponte MT5:
 *   - Envio de REQUEST_HISTORY formatado
 *   - Ingestão de chunks com deduplicação por id
 *   - Resolução de HISTORY_DONE com metadados e integridade
 *   - Rejeição observável em HISTORY_ERROR
 *   - Limpeza e rejeição de promessas pendentes em dispose()
 *   - Avaliação de suficiência de volume e fluxo
 *
 * Executar com:
 *   npx tsx src/services/marketHistoryService.test.ts
 */

import { MarketHistoryService } from './marketHistoryService';
import { ASSETS } from '../assets/assetRegistry';
import { Tick } from '../types/trading';

const mockAsset = ASSETS.WIN;

let fails = 0;

function assert(desc: string, cond: boolean, detail?: string) {
  if (cond) {
    console.log(`  [OK ] ${desc}${detail ? ` — ${detail}` : ''}`);
  } else {
    console.error(`  [FALHA] ${desc}${detail ? ` — ${detail}` : ''}`);
    fails++;
  }
}

async function testRequestAndDone() {
  console.log('\n1. Teste de REQUEST_HISTORY -> HISTORY_CHUNK -> HISTORY_DONE');
  const service = new MarketHistoryService();
  const sentPayloads: any[] = [];

  const send = (payloadStr: string) => {
    sentPayloads.push(JSON.parse(payloadStr));
  };

  const reqPromise = service.requestHistory({
    reqId: 'req-test-1',
    symbol: 'WINZ26',
    days: 1,
    date: '2026-11-04',
    asset: mockAsset,
    send,
  });

  // A. Valida mensagem de envio
  assert('Enviou exatamente 1 payload', sentPayloads.length === 1);
  const p = sentPayloads[0];
  assert('Action é REQUEST_HISTORY', p.action === 'REQUEST_HISTORY');
  assert('reqId bate', p.reqId === 'req-test-1');
  assert('symbol bate', p.symbol === 'WINZ26');
  assert('days bate', p.days === 1);
  assert('date bate', p.date === '2026-11-04');

  // B. Simula chegada de Chunk 1 com 2 ticks (1 tick duplicado)
  const chunk1 = {
    type: 'HISTORY_CHUNK',
    data: {
      reqId: 'req-test-1',
      index: 0,
      volumeSource: 'TICKS_REAIS',
      resolucaoMs: 1000,
      ticks: [
        { id: 't1', timestamp: 1000, timeStr: '10:00:01', price: 100000, volume: 10, aggressor: 'BUY' },
        { id: 't2', timestamp: 2000, timeStr: '10:00:02', price: 100005, volume: 5, aggressor: 'SELL' },
      ],
    },
  };
  const ingested1 = service.ingest(chunk1);
  assert('Chunk 1 foi ingerido com sucesso', ingested1 === true);

  // Chunk 2 repete t2 e adiciona t3
  const chunk2 = {
    type: 'HISTORY_CHUNK',
    data: {
      reqId: 'req-test-1',
      index: 1,
      volumeSource: 'TICKS_REAIS',
      resolucaoMs: 1000,
      ticks: [
        { id: 't2', timestamp: 2000, timeStr: '10:00:02', price: 100005, volume: 5, aggressor: 'SELL' },
        { id: 't3', timestamp: 3000, timeStr: '10:00:03', price: 100010, volume: 15, aggressor: 'BUY' },
      ],
    },
  };
  service.ingest(chunk2);

  // Simula evento HISTORY_DONE
  const doneMsg = {
    type: 'HISTORY_DONE',
    data: {
      reqId: 'req-test-1',
      count: 3,
      chunks: 2,
      days: 1,
      diasServidos: ['20261104'],
      arquivosServidos: ['winz26_ticks_20261104.csv.gz'],
      symbol: 'WINZ26',
      volumeSource: 'TICKS_REAIS',
      resolucaoMs: 1000,
      ticksReaisLidos: 3,
      validaEstrategia: true,
    },
  };
  service.ingest(doneMsg);

  const res = await reqPromise;
  assert('Promise resolveu com ticks deduplicados (t1, t2, t3)', res.ticks.length === 3, `${res.ticks.length} ticks`);
  assert('volumeSource é TICKS_REAIS', res.volumeSource === 'TICKS_REAIS');
  assert('Dias servidos bate', res.meta.diasServidos?.[0] === '20261104');
  assert('ValidaEstrategia preservada', res.meta.validaEstrategia === true);
}

async function testHistoryError() {
  console.log('\n2. Teste de HISTORY_ERROR com rejeição explicita');
  const service = new MarketHistoryService();
  let caughtError: Error | null = null;

  const reqPromise = service.requestHistory({
    reqId: 'req-test-err',
    symbol: 'INEXISTENTE',
    days: 1,
    asset: mockAsset,
    send: () => {},
  });

  service.ingest({
    type: 'HISTORY_ERROR',
    data: {
      reqId: 'req-test-err',
      reason: 'Zero barras de INEXISTENTE em disco.',
    },
  });

  try {
    await reqPromise;
  } catch (err: any) {
    caughtError = err;
  }

  assert('Promessa foi rejeitada com erro legível', caughtError !== null);
  assert(
    'Mensagem de erro contém o motivo reportado pela ponte',
    caughtError?.message.includes('Zero barras de INEXISTENTE') === true,
    caughtError?.message
  );
}

async function testDisposeOnDisconnect() {
  console.log('\n3. Teste de dispose() em desconexão do socket');
  const service = new MarketHistoryService();
  let error1: any = null;
  let error2: any = null;

  const p1 = service.requestHistory({
    reqId: 'req-pend-1',
    symbol: 'WINZ26',
    days: 1,
    asset: mockAsset,
    send: () => {},
  }).catch((e: any) => { error1 = e; });

  const p2 = service.requestHistory({
    reqId: 'req-pend-2',
    symbol: 'WDOZ26',
    days: 1,
    asset: mockAsset,
    send: () => {},
  }).catch((e: any) => { error2 = e; });

  // Simula queda de conexão WebSocket
  service.dispose();

  await Promise.all([p1, p2]);

  assert('Req 1 rejeitada pelo dispose', error1 !== null && String(error1?.message || '').includes('caiu antes do histórico'));
  assert('Req 2 rejeitada pelo dispose', error2 !== null && String(error2?.message || '').includes('caiu antes do histórico'));
}

function testSufficiencyAssessment() {
  console.log('\n4. Teste de assessSufficiency (qualidade dos dados de fluxo)');
  const goodTicks: Tick[] = [
    { id: '1', timestamp: 1000, timeStr: '10:00:01', price: 100, volume: 10, aggressor: 'BUY' },
    { id: '2', timestamp: 2000, timeStr: '10:00:02', price: 105, volume: 5, aggressor: 'SELL' },
  ];
  const okRep = MarketHistoryService.assessSufficiency(goodTicks);
  assert('Dados com volume e agressor retornam OK', okRep.verdict === 'OK');

  const zeroVolTicks: Tick[] = [
    { id: '1', timestamp: 1000, timeStr: '10:00:01', price: 100, volume: 0, aggressor: 'CROSS' },
    { id: '2', timestamp: 2000, timeStr: '10:00:02', price: 105, volume: 0, aggressor: 'CROSS' },
  ];
  const semVolRep = MarketHistoryService.assessSufficiency(zeroVolTicks);
  assert('Dados sem volume retornam SEM_VOLUME', semVolRep.verdict === 'SEM_VOLUME');
}

async function main() {
  console.log('='.repeat(70));
  console.log(' SUÍTE DE TESTES: FRONTEND MARKET HISTORY SERVICE');
  console.log('='.repeat(70));

  await testRequestAndDone();
  await testHistoryError();
  await testDisposeOnDisconnect();
  testSufficiencyAssessment();

  console.log('\n' + '='.repeat(70));
  if (fails === 0) {
    console.log('✅ TODOS OS TESTES DO FRONTEND PASSARAM COM SUCESSO! (0 falhas)');
    process.exit(0);
  } else {
    console.error(`❌ ${fails} TESTE(S) DO FRONTEND FALHARAM!`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('Erro inesperado na suíte:', e);
  process.exit(1);
});
