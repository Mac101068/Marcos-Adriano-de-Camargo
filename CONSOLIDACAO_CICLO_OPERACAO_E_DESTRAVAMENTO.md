# RoboFluxoB3 — Consolidação do Ciclo de Operação, Destravamento & Auditoria de Replays

Este documento consolida o estado operacional, técnico e arquitetural do RoboFluxoB3 ao final deste ciclo. Utilize este documento como ponto de partida imediato e contexto direto para a próxima conversa.

---

## 1. Status Operacional Atual (Em Produção na Conta DEMO)

- **Conta Conectada**: XP MT5 DEMO `50534540 (XPMT5-DEMO)` no ativo `WINZ26` (com suporte a `WDOZ26` e `BITX26`).
- **Estado da Trava**: **DESTRAVADA (`ORDERS_BLOCKED=0`)**.
  - As ordens de entrada para robôs armados estão liberadas na ponta MT5.
  - O launcher de destravamento com `ORDERS_BLOCKED=0` foi criado em `_destravar_ponte.ps1`.
  - O launcher padrão de segurança com trava ativa permanece disponível em `_reiniciar_ponte.ps1`.
- **Porta WebSocket**: `ws://localhost:8765` ativa em `0.0.0.0` com handshake autenticado via `bridge_token.txt`.
- **Servidor Web**: `http://localhost:3000` (React/Vite).

---

## 2. Auditoria do Banco de Dados de Replays (`data/pregoes/`)

Uma auditoria completa da base de ticks reais compactados em disco (`.csv.gz`) confirmou a integridade e uniformidade do acervo:

- **Total de Arquivos Compactados**: **30 arquivos** (`.csv.gz`).
- **Volume Total em Disco**: **108,58 MB**.
- **Distribuição Estrita por Família de Ativo**:
  - `WINZ26` (Mini-Índice): **10 pregões** completos arquivados.
  - `WDOZ26` (Mini-Dólar): **10 pregões** completos arquivados.
  - `BITX26` (Bitcoin B3): **10 pregões** completos arquivados.
- **Janela Histórica Validada**: De `2026-10-21` até `2026-11-04` (rotina de janela rolante de 10 pregões úteis gerenciada por `organizar_replays_10dias.py`).
- **Compatibilidade do Protocolo**:
  - `servir_histico()` serve chunks de 1.500 ticks (`HISTORY_CHUNK_TICKS`).
  - Fallback automático para `TICKS_REAIS_DISK` caso o MT5 esteja sem conexão com a corretora (finais de semana ou feriados), garantindo desenho imediato dos boxes Renko na interface.

---

## 3. Correções Críticas Implementadas no Ciclo

1. **Eliminação do Deadlock Recursivo no MT5 (`MT5_LOCK`)**:
   - `bot_mt5_ciclo15.py:93`: `MT5_LOCK = threading.RLock()`.
   - Permite que funções que já possuem o lock (ex: `fetch_mt5_deals`) invoquem `get_session_type()` sem travar a thread de socket em deadlock.
2. **Robustez a Dicionários Vazios em Sessões Sem Negócios**:
   - Substituição de acessos diretos `day_stats_pack["current"]` por `.get("current", {})` em `send_mt5_equity_data`, `send_account_info` e no loop de equity broadcasting, eliminando crashes por `KeyError: 'current'`.
3. **Resolução de Exceções no WebSocket**:
   - Adição de `import websockets.exceptions` para garantir captura resiliente de quedas abruptas de conexão (códigos 1000/1006).
4. **Qualificação da Constante de Ticks**:
   - Qualificado `replay.MAX_TICKS_POR_PEDIDO` no roteador `REQUEST_HISTORY` em `bot_mt5_ciclo15.py:5429`.
5. **Feedback Visual de Conexão no Gráfico**:
   - `RenkoFlowChart.tsx`: Quando não conectado ao MT5, exibe mensagem clara orientando o operador a iniciar o lançador da ponte, em vez de manter mensagem ambígua "Aguardando ticks...".

---

## 4. O Plano Diretor de Evolução Arquitetural (`PLANO_DIRETOR_ARQUITETURA_E_SINAIS.md`)

O plano diretor estabelece as 4 frentes estruturantes para as próximas etapas:
1. **Plataforma Centralizada de Eventos & Sinais**: Geração de `trace_id` canônico unificando:
   $$\text{Tick(s)} \longrightarrow \text{Box Renko} \longrightarrow \text{Sinal} \longrightarrow \text{Ordem MT5} \longrightarrow \text{Fill/Deals} \longrightarrow \text{Posição Fechada}$$
2. **Pipeline de Validação Contínua**: Bateria de replay temporal nos 30 arquivos de pregões reais isolando ativo, lado, horário e regime (ER).
3. **Decomposição Modular do Motor**: Migração gradual do monólito `bot_mt5_ciclo15.py` (6.101 linhas) para o pacote `engine/` (`ingestion`, `renko`, `strategy`, `risk`, `execution`, `telemetry`, `bridge`).
4. **Modo Observação / Validação Permanente na UI**: Máquina de estados explícita com segregação de PnL líquido por magic (`102030` Mãe, `100001` RoboCompra, `100002` RoboVenda, `999999` Boleta).

---

## 5. Matriz de Comandos de Verificação & Operação

```bash
# 1. Testes de Paridade Quantitativa (deve fechar 47 ✅ / 0 ❌)
venv/Scripts/python.exe test_paridade_regras.py

# 2. Testes do Diário de Eventos & Auditoria (deve fechar 46 [OK] / 0 falhas)
venv/Scripts/python.exe test_diario_eventos.py

# 3. Compilação TypeScript da Interface (deve fechar com EXIT=0)
cd interface_github && npx tsc --noEmit && cd ..

# 4. Iniciar a ponte com ORDERS_BLOCKED=0 (destravada para operar)
powershell -File .\_destravar_ponte.ps1

# 5. Iniciar a ponte com ORDERS_BLOCKED=1 (modo seguro / replay travado)
powershell -File .\_reiniciar_ponte.ps1
```
