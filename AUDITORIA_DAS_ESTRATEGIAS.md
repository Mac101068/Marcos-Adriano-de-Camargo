# RoboFluxoB3 — Consolidação & Ponto de Partida: Auditoria das Estratégias

> **Data da consolidação:** `2026-12-08 10:15 (BRT)`  
> **Objetivo da próxima conversa:** Auditar profundamente a performance, o risco, a taxa de acerto, o payoff e o comportamento de execução de **todas as estratégias ativas** (Robô Principal/Pirâmide, Varais, Hedge Direcional `100001`/`100002`, E6 Absorção VWAP `207001`–`207003` e E7 Abertura → Busca ao Ajuste ±0,5% `208001`–`208003`) nos pregões reais em DEMO e na fita histórica (`data/pregoes/*.csv.gz`), identificando quais estratégias escalar, recalibrar ou pausar.

---

## 1. Estado Atual do Projeto & Repositórios Git

Duas árvores Git separadas apontando para `https://github.com/Mac101068/Marcos-Adriano-de-Camargo.git`:

| Árvore | Caminho | Branch local → Remoto | Entregas consolidadas neste ciclo |
|---|---|---|---|
| **Backend** | `C:\Users\Lucas\Documents\RoboFluxoB3` | `main` → `origin/backend-python` | Isolamento estrito em `close_partial_position`/`modify_position_stops`, Estratégia **E7** (`208001`–`208003`), otimização de baixa latência do stream MT5 e testes Seções J e K |
| **Frontend** | `C:\Users\Lucas\Documents\RoboFluxoB3\interface_github` | `main` → `origin/frontend-main` | Fim do duplo disparo ao vivo / `_BOX`, equalização SL/trailing de `100001`/`100002`, cartões e sync WebSocket da Estratégia **E7** (`208001`–`208003`) |

---

## 2. Estado Operacional (08/12/2026)

- **Conta alvo:** **DEMO** `50534540 (XPMT5-DEMO)` — nunca enviar ordem real.
- **Ponte WebSocket (`bot_mt5_ciclo15.py`):** rodando em modo daemon persistente na porta **`8765`** (`PID 20768`), lançada via `_reiniciar_ponte.ps1` com `ORDERS_BLOCKED=1` (trava ativa no boot; liberável pela tela somente em conta DEMO).
- **Contratos vigentes B3:** `WINZ26` (vence `2026-12-16`), `WDOF27` (vence `2026-12-30`), `BITZ26` (vence `2026-12-23`).
- **Verificação automatizada verde:**
  - `venv\Scripts\python.exe -m py_compile bot_mt5_ciclo15.py` → `OK` (`EXIT=0`)
  - `venv\Scripts\python.exe test_paridade_regras.py` → **47 ✅ / 0 ❌** (`EXIT=0`)
  - `venv\Scripts\python.exe test_diario_eventos.py` → **100% `[OK]` / 0 falhas** (inclui Seção J de isolamento e Seção K da E7) (`EXIT=0`)
  - `cd interface_github && npx tsc --noEmit` → **0 erros** (`EXIT=0`)

---

## 3. Entregas Consolidadas Neste Ciclo (03/12 → 08/12/2026)

1. **Auditoria forense RoboCompra (`100001`) × RoboVenda (`100002`) no pregão `2026-12-03`:**
   - Identificadas e provadas 4 causas-raiz da divergência (`+233,00` vs `-78,00`):
     1. Stop Loss assimétrico em `WINZ26` (`SL=200` no Compra vs `SL=80` no Venda — contraprova na fita mostrou que os 2 stops de `100002` teriam sido TP cheio com `SL=200`, impacto de `R$ 92,00`);
     2. Regime altista forte em `WDOF27` (`+53 pts`) somado a trailing apertado (`4/2 pts` num box de `2,5 pts`) cortando 2 vendas vencedoras a `0,5 pt` do TP;
     3. Bug de fallback em `close_partial_position` e `modify_position_stops` (`bot_mt5_ciclo15.py`): quando um ticket já havia fechado no MT5, a ponte caía em `positions[0]` de **outro robô** (`102030`), distorcendo o extrato bruto em `+175,00` (`100001`) e `-90,00` (`100002`);
     4. Duplo disparo ao vivo para `100001`/`100002` no `App.tsx`, causando 43 bloqueios `_BOX` e posições fantasmas locais.
2. **Correções de isolamento e simetria aplicadas (commits `9c3d581` backend e `abdb9f8` frontend):**
   - `close_partial_position` e `modify_position_stops` agora abortam sem fallback se o `ticket` já fechou, bloqueiam divergência entre `pos.magic` e `magic` solicitante, e preservam `pos.magic` no `request`.
   - Eliminado duplo disparo local de `100001`/`100002` ao vivo (`SIGNAL_GENERATED` como fonte única), removido `_BOX` de ordens `LIVE`, e equalizados os parâmetros (`WIN: SL 200 / TP 150`, `WDO: SL 4 / TP 8 / Trail 6→3`) com migração única de `localStorage`.
3. **Nova Estratégia Nativa E7 — Abertura → Busca ao Ajuste (±0,5%):**
   - Magics isolados: **`208001` (WIN)**, **`208002` (WDO)**, **`208003` (BIT)**.
   - Mecânica: lê o ajuste anterior oficial do MT5 (`price_settlement`/`session_close`/D1), marca máxima/mínima dos primeiros negócios reais pós-leilão (`09:01–09:15 BRT`, ignorando `09:00`), dispara compra no rompimento da máxima ou venda no rompimento da mínima **em direção ao ajuste** respeitando a banda `±0,5%`, com `TP = ajuste`, `SL` técnico com cap por ativo, Breakeven automático em `50%` do caminho e máximo de `1` trade/dia.
   - Calibração medida na fita real (`data/pregoes/*.csv.gz`, custos B3 inclusos):
     - **WIN (`#208001`):** `100% WR`, `+218,1 pts` (`+R$ 43,12`), MaxDD `R$ 0,00`;
     - **WDO (`#208002`):** `100% WR` (`3/3`), `+18,9 pts` (`+R$ 185,04`), MaxDD `R$ 0,00`;
     - **BIT (`#208003`):** `75% WR`, `+8.340 pts` (`+R$ 830,00`), PF `27,77`, MaxDD `-R$ 31,00`.
   - Integrada na ponte (`MT5AdjustmentBreakoutManager` + `UPDATE_STRATEGY_PARAMS`) e na tela (`assetStrategies.ts` + `App.tsx`), coberta por 10 testes na Seção K de `test_diario_eventos.py`.
4. **Correção de latência e defasagem de preço no stream ao vivo (`bot_mt5_ciclo15.py`):**
   - Diagnosticado com cronômetro no MT5 que `fetch_mt5_deals(limit=1000, days=30)` a cada `3 s` puxava `10.786` negócios (`762,8 ms` IPC + conversão Python) segurando `MT5_LOCK` por `~2–3 s`, disparando `STREAM gap detectado` (`4 s` a `45 s`) e descartando ticks (como o topo em `168.015` de `WINZ26` em `08/12`).
   - Aplicado: `MT5_LOCK` solto imediatamente após IPC em `fetch_mt5_deals`; broadcast periódico envia apenas deals de hoje (`days=1`, `82,8 ms`) a cada `4 s` (frontend faz merge incremental); `check_magic_hard_caps` com throttle de `0,5 s`; `extrato_mt5_loop` em `asyncio.to_thread`; limiar de salto ao vivo elevado para `15 s`.
   - Medido ao vivo às `09:59–10:00 BRT` (abertura do à vista): lag caiu de **`10–45 s`** para **sub-100 ms** e **`gaps = 0`**.

---

## 4. Mapa Completo das Estratégias e Magics

| Magic | Estratégia / Dono | Ativo(s) | Onde executa | Status |
|---:|---|---|---|---|
| `102030` | Robô Principal / Pirâmide & Confluência | WIN / WDO / BIT | Ponte + Tela | Ativo |
| `150101` | Robô Principal / Pirâmide WIN | `WINZ26` | Ponte | Ativo |
| `150201` | Robô Principal / Varal WDO | `WDOF27` | Ponte | Ativo |
| `150301` | Robô Principal / Pirâmide BIT | `BITZ26` | Ponte | Ativo |
| `100001` | RoboCompra Direcional (Hedge) | Ativo focado | Tela (`SIGNAL_GENERATED` → Ponte) | Ativo |
| `100002` | RoboVenda Direcional (Hedge) | Ativo focado | Tela (`SIGNAL_GENERATED` → Ponte) | Ativo |
| `207001` | **E6** Absorção VWAP 15R | `WINZ26` | Ponte (nativa) | Ativo |
| `207002` | **E6** Absorção VWAP 2.5R | `WDOF27` | Ponte (nativa) | Ativo |
| `207003` | **E6** Absorção VWAP 100R | `BITZ26` | Ponte (nativa) | Ativo |
| `208001` | **E7** Abertura → Busca ao Ajuste ±0,5% | `WINZ26` | Ponte (nativa) | Ativo (novo) |
| `208002` | **E7** Abertura → Busca ao Ajuste ±0,5% | `WDOF27` | Ponte (nativa) | Ativo (novo) |
| `208003` | **E7** Abertura → Busca ao Ajuste ±0,5% | `BITZ26` | Ponte (nativa) | Ativo (novo) |
| `999999` | Boleta Manual | Todos | Tela → Ponte | Manual |

---

## 5. Retrato Auditado dos Últimos 3 Pregões Reais (DEMO `50534540`)

Todos os 3 pregões fecharam com conciliação **`Δ saldo conta == Σ PnL deals (diferença 0,00)`** via `auditar_pregao.py`:

| Magic | Estratégia | `2026-12-03` | `2026-12-04` | `2026-12-08` *(até 10:15)* | **Acumulado 3 dias** |
|---:|---|---:|---:|---:|---:|
| `102030` | Robô Principal | `+840,00` *(113)* | `+300,00` *(12)* | `-80,00` *(8)* | **`+1.060,00`** |
| `100001` | RoboCompra Hedge | `+233,00` *(34)* | `+33,00` *(4)* | `0,00` *(0)* | **`+266,00`** |
| `207002` | E6 Absorção VWAP WDO | `+50,00` *(2)* | `+45,00` *(5)* | `0,00` *(0)* | **`+95,00`** |
| `150101` | Principal WIN | `+50,00` *(34)* | `0,00` *(0)* | `-10,00` *(16)* | **`+40,00`** |
| `0` | Terminal manual | `0,00` *(0)* | `0,00` *(0)* | `+23,60` *(5)* | **`+23,60`** |
| `150301` | Principal BIT | `+26,00` *(342)* | `-11,20` *(120)* | `-4,00` *(17)* | **`+10,80`** |
| `207001` | E6 Absorção VWAP WIN | `0,00` *(0)* | `-20,00` *(2)* | `0,00` *(0)* | **`-20,00`** |
| `207003` | E6 Absorção VWAP BIT | `+15,60` *(8)* | `-42,00` *(28)* | `0,00` *(0)* | **`-26,40`** |
| `100002` | RoboVenda Hedge | `-78,00` *(22)* | `-75,00` *(4)* | **`+22,00`** *(20)* | **`-131,00`** |
| `150201` | Principal/Varal WDO | `-195,00` *(20)* | `-40,00` *(14)* | `+75,00` *(6)* | **`-160,00`** |
| **TOTAL** | **Conta DEMO 50534540** | **`+941,60`** | **`+189,80`** | **`+26,60`** | **`+1.158,00`** |

*(Nota: em `2026-12-08`, já após a equalização de `SL=200/TP=150`, o RoboVenda `100002` virou para positivo com `+22,00` em 20 negócios na queda de abertura do WIN.)*

---

## 6. Roteiro da Próxima Conversa — "Auditoria das Estratégias"

1. **Auditoria multi-pregão por Magic (extrato real `data/auditoria/deals_*.csv` + `ordens_*.csv`):**
   - Consolidar todos os pregões disponíveis (`nov/2026` e `dez/2026`) gerando ranking por estratégia/magic: nº de trades, Win Rate, ganho médio, perda média, Payoff, Profit Factor, Max Drawdown, slippage médio e taxa de recusa (`LIMIT_NIVEL_JA_ALCANCADO`, `BLOQUEADO_POR_HORARIO`, `STOPLOSS_GUARD`).
2. **Diagnóstico dos maiores detratores atuais:**
   - Investigar **`150201` (WDO)** (`-160,00` nos últimos 3 dias) e **`207003` (E6 BIT)** (`-42,00` em `04/12`, 28 negócios — excesso de frequência?) e **`150301` (BIT)** (`479` negócios em 3 dias para apenas `+10,80` — overtrading com custo/slippage!).
   - Verificar os **`57` bloqueios por horário** em `04/12` e **`95` `LIMIT_NIVEL_JA_ALCANCADO`** em `04/12` (`235` em `03/12`).
3. **Acompanhamento da nova E7 (`208001`/`208002`/`208003`):**
   - Conferir as primeiras execuções ao vivo na abertura (`09:01–09:15` → `09:15–12:00`), qualidade do `ajuste_ref` lido do MT5, ativação do breakeven em 50% e aderência entre o replay e o ao vivo.
4. **Decisão objetiva de portfólio (Manter / Recalibrar / Pausar):**
   - Classificar cada magic em **Aprovada (escalar)**, **Em ajuste (calibrar em replay)** ou **Pausar** com base em números medidos, nunca em intuição.
5. **Pendências técnicas conhecidas fora do escopo deste ciclo:**
   - Atualizar o assert da linha 108 em `interface_github/scripts/robotMagicAssert.ts` (`paperRobotService` espera entrada a mercado, mas `DEFAULT_EA_CONFIG` passou a `PULLBACK_ENTRY`/`BOX_50_LIMIT`).
   - Revisar pendência pré-existente nas seções G e H de `test_replay_e2e.py`.

---

## 7. Prompt Sugerido para Abrir a Nova Conversa

> Leia `AGENTS.md` e `AUDITORIA_DAS_ESTRATEGIAS.md` e faça uma auditoria completa de todas as estratégias ativas (`102030`, `150101`, `150201`, `150301`, `100001`, `100002`, `207001`–`207003` e `208001`–`208003`) usando todos os arquivos em `data/auditoria/deals_*.csv` e `ordens_*.csv`. Entregue um ranking por magic/estratégia com trades, Win Rate, payoff, Profit Factor, Max Drawdown, taxa de recusa e plano objetivo do que manter, recalibrar ou pausar.
