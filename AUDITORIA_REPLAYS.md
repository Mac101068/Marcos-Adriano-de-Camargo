# Auditoria e Consolidação do Sistema de Replays — RoboFluxoB3

**Data de Consolidação:** 28/11/2026  
**Ambiente:** B3 (WIN / WDO / BIT) · MetaTrader 5 (DEMO 50534540)  
**Versão do Motor:** `bot_mt5_ciclo15.py` (WebSocket porta 8765, `ORDERS_BLOCKED=1`)  
**Interface:** React / Vite (`interface_github`)

---

## 1. Visão Geral da Arquitetura de Replay

O sistema de replay do **RoboFluxoB3** foi projetado para permitir testes de estratégias quantitativas e de fluxo (Tape Reading tick-a-tick + Renko atemporal) sem envio de ordens reais e sem novos downloads de ticks.

### 1.1. Fontes de Dados de Reprodução
1. **Fita Real B3 (`data/pregoes/*.csv.gz`)**:
   - 46 arquivos de pregões reais cobrindo Mini Índice (WIN), Mini Dólar (WDO) e Bitcoin Futuro (BIT), com histórico de ~22 dias úteis.
   - Leitura direta via ponte Python ou cache local da aplicação.
2. **Mercado Sintético Calibrado**:
   - Gerador estocástico calibrado com microestrutura e dinâmica de volatilidade por ativo, controlado por `seedForRun`.

### 1.2. Protocolo de Segurança e Isolamento
- **Trava de Ordens Reais**: `ORDERS_BLOCKED=1` ativada obrigatoriamente no inicializador `_reiniciar_ponte.ps1`.
- **Modo Paper Trading**: Quando o chip `OPERA (ON)` está ativo no replay, as ordens são geradas e executadas exclusivamente no motor simulador interno, com isolamento de tags (`session_type: 'REPLAY'`) e sem emissão de ordens à corretora.
- **Isolamento de Magics**:
  - `102030`: Robô Principal (Pirâmide / Reteste).
  - `100001` / `100002`: RoboCompra / RoboVenda (Hedge direcional).
  - `201001` até `206002`: EAs modulares por estratégia.
  - `999999`: Boleta manual.

---

## 2. Correções e Melhorias Consolidadas nesta Sessão

### 2.1. Persistência e Exibição de Sessões no Histórico Contínuo (`ReplayHistoryView`)
- **Causa Raiz Anterior**: O encerramento do replay (`finish`) tentava extrair as ordens executadas dentro do callback assíncrono de `setOrders(prev => ...)`. Como o React adiava a execução do callback, a gravação de sessão (`ReplayHistoryService.saveSession`) gravava arrays vazios (`orders: []`), resultando em cards com `TOTAL OPERAÇÕES: 0` e trilha de ordens vazia.
- **Solução Implementada**:
  - Implementada a referência síncrona `replaySessionOrdersRef.current`, que rastreia em tempo real toda criação, execução, modificação de SL/TP, breakeven e encerramento de ordem durante o replay.
  - No `finish()`, as ordens remanescentes são liquidadas no preço de fechamento da fita e repassadas diretamente ao `saveSession`, persistindo a trilha completa e as métricas de win rate, drawdown e PnL.
  - Adicionado listener de evento customizado `replay_history_updated` e `storage` em `ReplayHistoryView.tsx`, garantindo atualização visual imediata sem necessidade de recarregar a página.

### 2.2. Correção Crítica no Passo de Velocidade Reduzida (`0.25x` e `0.5x`)
- **Causa Raiz Anterior**: O laço `step()` descartava ticks em velocidades fracionárias (`divisor = 4`), pulando 3 de cada 4 ticks sem chamar `stepFor()`. Isso impedia a formação adequada dos blocos Renko e o cálculo do Delta/CVD.
- **Solução Implementada**:
  - Removido o descarte de ticks. Agora, 100% dos ticks da fita são processados sequencialmente. A desaceleração visual em `0.25x` e `0.5x` foi transferida para o temporizador (`stepMs: 120ms` e `60ms` por passo), mantendo a fidelidade total dos cálculos matemáticos.

### 2.3. Janela de Horário de Negociação
- Adicionado o parâmetro `isReplayingRef.current` nas chamadas a `isWithinTradingWindow()`, garantindo que ticks históricos de qualquer horário do pregão sejam processados sem bloqueios indevidos de fuso ou travas estáticas de horário local.

### 2.4. Calibração Multi-Ativos e Sanitização de Delta
- Sanitização de limites de Delta por ativo em `convergenceEvaluator.ts`:
  - Mini Índice (WIN): Piso base de 300 contratos.
  - Mini Dólar (WDO): Base limitada a 15 contratos (impedindo que o threshold de 300 do WIN congele sinais no dólar).
  - Bitcoin (BIT): Base calibrada em 50 contratos.
- Adicionado preset oficial para o Dólar: `preset-scalper-wdo` (Scalper Micro WDO) com box de 2.5 pts, SL de 2.5 pts e TP de 5.0 pts.

### 2.5. Nomenclatura das Estratégias e Desacoplamento do Tamanho do Bloco
- Removido o prefixo rígido `10R` de todas as estratégias em `directionalRobotService.ts` e `eaConfigService.ts` (`Pirâmide & Confluência`, `Padrão Institucional`, `Scalper Agressivo`, `Trend Follower`).
- Adicionado campo dinâmico de **Tamanho do Bloco** nas configurações (`AutomationPanel.tsx`), refletindo a escala real selecionada no gráfico (ex.: 8R, 10R, 12R).

---

## 3. Matriz de Testes e Validação de Integridade

| Componente | Teste Executado | Resultado |
|---|---|---|
| **Frontend TypeScript** | `cd interface_github && npx tsc --noEmit` | **0 erros (`EXIT=0`)** |
| **Paridade de Regras** | `venv/Scripts/python.exe test_paridade_regras.py` | **47 ✅ / 0 ❌ (`EXIT=0`)** |
| **Diário de Eventos MT5** | `venv/Scripts/python.exe test_diario_eventos.py` | **46 [OK] / 0 falhas (`EXIT=0`)** |
| **Sintaxe do Motor** | `venv/Scripts/python.exe -m py_compile bot_mt5_ciclo15.py` | **Sem erros (`EXIT=0`)** |

---

## 4. Pendências Mapeadas para Conversas Específicas

Para direcionar os próximos passos com foco e profundidade, foram listados os tópicos pendentes que merecem sessões dedicadas:

1. **Ajuste Fino de Entradas no Mini Dólar (WDO)**:
   - Calibrar o comportamento dos gatilhos de Reteste/Pullback em blocos pequenos (1.5R e 2.5R), avaliando o percentual de recuo ideal para evitar ordens limitadas órfãs.
2. **Isolamento de PnL por Magic / Robô no Replay**:
   - Separar o resultado acumulado dos robôs direcionais (RoboCompra / RoboVenda) do robô principal quando ambos estiverem operando simultaneamente em modo Paper Trading.
3. **Mecanismo de Backtest em Lote (Batch Replay)**:
   - Implementação de execução contínua de múltiplos pregões sequenciais em velocidade máxima (`10x` ou sem delay visual) com consolidação de curva de capital e drawdown máximo em PDF/CSV.
4. **Sincronização de Estado Multi-Abas (SaaS Multi-Tela)**:
   - Validação da propagação via `BroadcastChannel` para que o painel de histórico de replays e os gráficos em abas secundárias espelhem a sessão em execução em tempo real.
