# Plano Diretor de Evolução Arquitetural — RoboFluxoB3

Este documento estabelece o plano diretor e as especificações de engenharia para as 4 frentes fundamentais solicitadas para o RoboFluxoB3, preservando estritamente todas as 47 regras do motor, travas de segurança (`ORDERS_BLOCKED=1`, demo XP `50534540`), isolamento de magics e paridade com a interface React/Vite.

---

## 1. Plataforma Centralizada de Eventos e Sinais (Rastreabilidade Ponta a Ponta)

### 1.1 O Desafio Atual
Hoje, existem dados gravados em arquivos de log (`ponte_mt5_live.log`), trilha de ordens (`ordens_*.csv`), diário de boxes (`diario_boxes_*.csv`), deals (`deals_*.csv`) e telemetria WebSocket. No entanto, não há um **identificador de correlação unificado** que permita rastrear o ciclo completo de uma decisão:
$$\text{Tick(s)} \longrightarrow \text{Box Renko} \longrightarrow \text{Sinal (Aceito ou Calado)} \longrightarrow \text{Ordem MT5} \longrightarrow \text{Deals / Fills} \longrightarrow \text{Posição e Saída (SL/TP/Flip)}$$

### 1.2 Especificação da Trilha Correlacionada
Implementação de um identificador canônico de intenção: `trace_id` ou `signal_id`.

```mermaid
flowchart LR
    A["Tick de Entrada\nid: mt5-WIN-ts"] --> B["Box Renko\nbox_id: WIN-index"]
    B --> C["Julgamento Quantitativo\nsignal_id: SYM-YYMMDD-SEQ"]
    C -->|Recusado / Calado| D["Journal de Recusas\n(motivo: Delta, ER, Exaustao)"]
    C -->|Aceito| E["Ordem MT5\ncl_ord_id = signal_id"]
    E --> F["MT5 Deal / Fill\nticket / position_id"]
    F --> G["Ciclo de Vida da Posição\n(BE, Trailing, SL, TP, Virada)"]
    G --> H["Auditoria de PnL Líquido\n(Custos, Slippage, Duração)"]
```

### 1.3 Schema do Evento Unificado (`SignalLifecycleEvent`)
Cada transição no sistema emite um evento com os seguintes atributos de correlação:
1. `trace_id` (UUIDv7 ou `<SYM>-<YYYYMMDD>-<TICK_MSC>-<HEX>`): Carimbado na geração do sinal e propagado por todo o fluxo.
2. `symbol` & `asset_key`: `WINZ26` (WIN), `WDOZ26` (WDO), `BITX26` (BIT).
3. `magic`: `102030` (Robô Principal/Mãe), `100001` (RoboCompra), `100002` (RoboVenda), `999999` (Boleta).
4. `trigger_ticks`: Array com `[tick_id_inicio, tick_id_fechamento]` e `ts_msc`.
5. `box_context`: `{ index, open, close, delta, er, flow_score, cvd_trend }`.
6. `decision`:
   - `DISPARADO`: Tipo (`BUY` / `SELL`), Preço Teórico, Estratégia (`PULLBACK_RETEST`, `PYRAMID_FLOW_CONFLUENCE`).
   - `CALADO`: Código do motivo (`CALADO_DELTA`, `CALADO_ER_CONSOLIDACAO`, `CALADO_EXAUSTAO`, `CALADO_FLUXO_TENDENCIA`, `CALADO_ANTI_CLIMAX`).
7. `execution`:
   - `order_ticket`, `entry_deal_ticket`, `requested_price`, `executed_price`, `slippage_points`, `latency_ms`.
8. `closure`:
   - `close_deal_ticket`, `exit_reason` (`TP_NORMAL`, `SL_PROTECAO`, `BREAKEVEN`, `TRAILING_STOP`, `INVERSAO_BOX`, `CLOSE_ALL_HORARIO`), `gross_pnl`, `net_pnl`, `holding_time_sec`.

---

## 2. Pipeline de Validação Contínua (Decisão Orientada por Evidências)

### 2.1 Princípio: "Sem Hipótese no Vazio"
A eficácia do robô não decorre de adicionar múltiplos filtros sobrepostos, mas sim de **medir o efeito marginal** de cada regra em dados reais arquivados antes de aplicá-la em produção.

### 2.2 Estrutura do Pipeline de CI/Replay

```mermaid
flowchart TD
    subgraph Gatilho["Gatilho de Alteração"]
        M["Commit / Modificação em regras ou parâmetros"]
    end

    subgraph Nivel1["Nível 1: Verificação Estática e Paridade (Imediata)"]
        T1["test_paridade_regras.py (47 regras)"]
        T2["test_diario_eventos.py (46 asserts)"]
        T3["npx tsc --noEmit (TypeScript)"]
        T4["py_compile (Sintaxe Python)"]
    end

    subgraph Nivel2["Nível 2: Bateria de Replay Temporal (46 Pregões Reais)"]
        R1["Isolamento por Ativo (WIN vs WDO vs BIT)"]
        R2["Isolamento por Lado (Compra vs Venda)"]
        R3["Isolamento por Janela Horária (09h-12h vs 12h-15h vs 15h-17h30)"]
        R4["Isolamento por Regime de Mercado (Tendência vs Acumulação / ER)"]
    end

    subgraph Nivel3["Nível 3: Métrica de Impacto Marginal"]
        O1["Taxa de Acerto e Fator de Lucro"]
        O2["Slippage Médio e Custos de B3 (Emolumentos/Taxas)"]
        O3["Payoff (Média Ganho / Média Perda)"]
        O4["Drawdown Máximo em Reais e em Boxes"]
    end

    Gatilho --> Nivel1
    Nivel1 -->|Aprovado| Nivel2
    Nivel2 --> Nivel3
```

### 2.3 Parâmetros Avaliados em Isolamento (Matriz de Sensibilidade)
- **Filtro Anti-Clímax**: Score 4..6 vs Sem Teto $\Delta = 3200$.
- **Filtro de Tendência CVD**: Lookback 20 ligado vs desligado.
- **Piso Estático**: WIN $\Delta \ge 300$, WDO $\Delta \ge 15$, BIT $\Delta \ge 50$.
- **Alvos da Pirâmide**: Reteste de abertura vs entrada imediata no box.

---

## 3. Separação Arquitetural do Motor (`bot_mt5_ciclo15.py`)

### 3.1 Diagnóstico do Monólito Atual
`bot_mt5_ciclo15.py` conta atualmente com **6.101 linhas** acumulando:
- Ingestão de ticks MT5 e buffers de anti-lag;
- Cálculo do bloco Renko e cálculo de delta/agressão;
- Motor de decisão e 47 regras quantitativas;
- Gestão de posições, parciais, SL/TP e travas de risco;
- Servidor WebSocket, parsing de 35 actions e autenticação;
- Coletor de microestrutura e gravação de extratos MT5.

### 3.2 Nova Estrutura Modular Proposta (Pacote `engine/`)
A quebra modular ocorre sem alteração das interfaces públicas ou do protocolo WebSocket:

```text
c:\Users\Lucas\Documents\RoboFluxoB3\
├── engine/
│   ├── __init__.py
│   ├── ingestion/             # Ingestão de dados de mercado
│   │   ├── mt5_client.py       # Wrapper seguro com MT5_LOCK (RLock) e isolamento
│   │   ├── stream_feeder.py    # Loop de ticks, cotação rápida e anti-lag
│   │   └── disk_tape_feeder.py # Servidor de dados históricos e replay de fita
│   ├── renko/                 # Cálculo Renko e Microestrutura
│   │   ├── renko_engine.py     # Motor Renko puro (preço, volume, agressão)
│   │   └── flow_features.py    # CVD, Delta percentil, ER, exaustão, flow score
│   ├── strategy/              # Motor de Julgamento Quantitativo
│   │   ├── evaluator.py        # As 47 regras quantitativas (Paridade absoluta)
│   │   ├── models_registry.py  # Modelos Mãe (Janela Fluxo, Scalper, Reteste, Mac)
│   │   └── multi_asset_eval.py # Calibração isolada WIN / WDO / BIT
│   ├── risk/                  # Gestão de Risco e Segurança
│   │   ├── hard_caps.py        # Travas financeiras, limite diário, max contracts
│   │   ├── session_locks.py    # ORDERS_BLOCKED, armamento, horários B3
│   │   └── varal_manager.py    # Gestão de ordens limitadas e grids sombra
│   ├── execution/             # Execução de Ordens no MT5
│   │   ├── order_manager.py    # Envio de mercado, stops, parciais, breakeven
│   │   ├── magic_isolator.py   # Roteamento seguro por magic number
│   │   └── trail_tracker.py    # Trilha de ciclo de vida (trace_id -> deal)
│   ├── telemetry/             # Auditoria e Observabilidade
│   │   ├── event_journal.py    # Diário de eventos por box (append-only)
│   │   ├── order_audit.py      # Trilha de ordens e divergência com extrato
│   │   └── metrics_exporter.py # Métricas de latência e PnL por ativo
│   └── bridge/                # Camada WebSocket
│       ├── ws_server.py        # Servidor assíncrono (porta 8765)
│       ├── dispatcher.py       # Roteador de actions (AUTH, SELECT_ASSET, SYNC)
│       └── broadcast.py        # Broadcast seguro com controle de buffer
└── bot_mt5_ciclo15.py         # Entrypoint unificado e orquestrador (retrocompatível)
```

> [!NOTE]
> O arquivo `bot_mt5_ciclo15.py` permanece como entrypoint principal chamado pelo lançador `_reiniciar_ponte.ps1`, mas delegará suas operações para os módulos especializados da pasta `engine/`, mantendo 100% de compatibilidade com os scripts de teste existentes.

---

## 4. Modo Observação / Validação Permanente na Interface

### 4.1 Máquina de Estados Explícita da Conexão
Para eliminar ambiguidades em fins de semana, pregões sem negócios ou falhas transitórias de rede, a interface e a ponte passam a transitar pelos seguintes 6 estados bem definidos:

```mermaid
stateDiagram-v2
    [*] --> DESCONECTADO
    DESCONECTADO --> CONECTANDO: socket.open()
    CONECTANDO --> CONECTADO_SEM_AUTH: WebSocket aberto
    CONECTADO_SEM_AUTH --> RECUSADO_AUTH: Token inválido (Code 4001)
    CONECTADO_SEM_AUTH --> AUTENTICADO: Token aceito
    
    state AUTENTICADO {
        [*] --> CARREGANDO_HISTORICO
        CARREGANDO_HISTORICO --> HISTORICO_DISCO: Sem M1 MT5 (Fim de semana)
        CARREGANDO_HISTORICO --> HISTORICO_MT5: M1 recebido
        HISTORICO_DISCO --> PRONTO_SEM_TICKS: Aguardando abertura do mercado
        HISTORICO_MT5 --> MERCADO_AO_VIVO: Ticks em tempo real fluindo
        MERCADO_AO_VIVO --> PRONTO_SEM_TICKS: Interrupção de ticks > 30s
    }
    
    AUTENTICADO --> DESCONECTADO: Socket fechado / Queda
```

### 4.2 Indicadores no Header da Interface (`Header.tsx` & HUD)
1. **Pílula de Status da Ponte**:
   - `🔴 PONTE DESCONECTADA` (Com botão de reinício ou comando `_reiniciar_ponte.ps1`);
   - `🟡 AUTENTICANDO COM TOKEN...`;
   - `🟢 MT5 CONECTADO [XPMT5-DEMO]` (Conta confirmada);
   - `🟠 MERCADO FECHADO (HISTÓRICO DISCO CARREGADO)` (Fim de semana ou fora do horário);
   - `🟢 FITA AO VIVO (BRT XX:XX:XX)` (Ticks fluindo normalmente).
2. **Pílula de Execução e Segurança**:
   - `🔒 ORDERS_BLOCKED=1 (MODO OBSERVADOR / REPLAY)`: Nenhuma ordem pode sair para a corretora;
   - `🛡️ TRAVA DE RISCO (R$ 0 / R$ MAX)`.
3. **Card de PnL Líquido por Estratégia / Magic**:
   - Tabela em tempo real com segregação de:
     - `Robô Principal (102030)`: PnL Bruto, Custos B3, PnL Líquido, Contratos e Winrate;
     - `RoboCompra (100001)`: PnL direcional de alta;
     - `RoboVenda (100002)`: PnL direcional de baixa;
     - `Boleta Manual (999999)`: Desempenho isolado das intervenções manuais.
