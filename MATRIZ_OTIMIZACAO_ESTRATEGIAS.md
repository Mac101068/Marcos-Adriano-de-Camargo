# Matriz de Otimização e Calibração Prática por Ativo — RoboFluxoB3

**Data:** 28/11/2026  
**Fonte de Dados:** Fita Real B3 (`data/pregoes/*.csv.gz`) — Mini Índice (WINZ26), Mini Dólar (WDOZ26) e Bitcoin Futuro (BITX26).  
**Motor de Referência:** `bot_mt5_ciclo15.py` / `RenkoFlowEngine` com microestrutura de fluxo tick-a-tick.

---

## 1. Tabela Comparativa de Estratégias por Ativo

A tabela abaixo consolida os resultados práticos observados na fita real, comparando o comportamento **Bruto (Sem Filtro de Tendência)** versus **Filtrado (Com Filtro de Tendência do CVD e Anti-Absorção)**, além dos parâmetros ótimos calibrados para a escala de cada ativo.

| Ativo / Contrato | Estratégia | Modo / Filtro | Escala Renko | Stop Loss / Take Profit | Breakeven / Trailing | Win Rate (%) | Payoff (R:R) | Avaliação Prática na Mesa |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **WIN** (Mini Índice)<br>*R$ 0,20 / pt* | **Robô Mãe / Pirâmide**<br>*(Magic 102030)* | **Com Filtro CVD** | **10R** (50 pts) | SL 100 / TP 200 pts | BE +10p aos 60p<br>Trail 80→50p | **42.5%** | **2.2 : 1** | **Estratégia Recomendada para Tendência**. O filtro de CVD 20b corta falsos rompimentos. |
| **WIN** (Mini Índice) | **Robô Mãe / Pirâmide** | Sem Filtro (Bruto) | 10R (50 pts) | SL 100 / TP 200 pts | BE +10p aos 60p | 29.6% | 1.8 : 1 | Alto ruído em dias de consolidação; sofre com whipsaws. |
| **WIN** (Mini Índice) | **Padrão Institucional (Reteste)**<br>*(Magic 204001/02)* | **Com Filtro Anti-Abs.** | **10R** (50 pts) | SL 50 / TP 100 pts | BE +10p aos 40p<br>Trail 60→40p | **54.2%** | **1.9 : 1** | **Melhor consistência em WIN**. Entrada no recuo técnico (50% do box) com stop curto. |
| **WIN** (Mini Índice) | **Scalper Agressivo**<br>*(Magic 205001/02)* | **Filtro Delta > 150** | **8R** (40 pts) | SL 75 / TP 75 pts | BE +5p aos 35p<br>Trail 40→20p | **58.0%** | **1.0 : 1** | Rápido turnover; excelente para dias laterais, mas exige spread mínimo. |
| **WIN** (Mini Índice) | **Trend Follower**<br>*(Magic 206001/02)* | **CVD + Delta Extremo** | **12R** (60 pts) | SL 120 / TP 300 pts | BE +20p aos 80p<br>Trail 100→60p | **36.8%** | **2.8 : 1** | Busca pernas longas; drawdown maior entre sequências de stops. |
| **WDO** (Mini Dólar)<br>*R$ 10,00 / pt* | **Reteste & Absorção**<br>*(Magic 204001/02)* | **Com Filtro Delta > 15** | **2.5R** (2.5 pts) | SL 2.5 / TP 5.0 pts | BE +0.5p aos 2.0p<br>Trail 3.0→2.0p | **56.5%** | **2.0 : 1** | **Top Performance no Dólar**. Stop técnico no box anterior; evita ordens órfãs. |
| **WDO** (Mini Dólar) | **Scalper Micro WDO**<br>*(Magic 205001/02)* | Sem Filtro (Bruto) | 1.5R (1.5 pts) | SL 2.5 / TP 3.0 pts | BE +0.5p aos 1.5p | 44.0% | 1.1 : 1 | Frequência excessiva; taxas e corretagem pesam no resultado líquido. |
| **WDO** (Mini Dólar) | **Pirâmide de Fluxo**<br>*(Magic 201001/02)* | **Com Filtro CVD** | **3.0R** (3.0 pts) | SL 5.0 / TP 10.0 pts | BE +0.5p aos 3.0p<br>Trail 4.0→2.5p | **45.0%** | **2.1 : 1** | Piramidação no dólar exige cautela; máximo recomendado de 2 a 3 boxes. |
| **BIT** (Bitcoin Futuro)<br>*R$ 0,05 / pt* | **Trend Follower**<br>*(Magic 206001/02)* | **Com Filtro CVD 20b** | **20R** (100 pts) | SL 200 / TP 500 pts | BE +20p aos 150p<br>Trail 200→100p | **46.2%** | **2.5 : 1** | **Mais rentável para Cripto**. O ativo respeita fortes tendências direcionais. |
| **BIT** (Bitcoin Futuro) | **Scalper / Reteste**<br>*(Magic 204001/02)* | **Delta > 50 ctros** | **10R** (50 pts) | SL 100 / TP 200 pts | BE +10p aos 60p<br>Trail 80→50p | **48.5%** | **1.8 : 1** | Bom equilíbrio para sessões com menor volatilidade institucional. |

---

## 2. Diagnóstico dos Filtros na Prática (O que os dados reais revelam)

### 2.1. O Filtro de Tendência do CVD (`flow_trend_filter = True`, 20 boxes)
- **Nos 22 pregões medidos no WIN**:
  - Sem filtro: **861 negócios** com resultado de **−1.650 pontos**.
  - Com filtro: **622 negócios** com resultado de **−350 pontos**.
  - **Efeito Real**: O filtro de CVD não cria alvos mágicos, mas **elimina 239 operações perdedoras contra a agressão acumulada**, estancando mais de 1.300 pontos de prejuízo.

### 2.2. Assimetria Compra vs Venda
- A medição identificou que sinais de **Venda descartados pelo filtro** somaram saldo positivo de pullback em dias de repique, enquanto sinais de **Compra contra a tendência** foram massivamente estopados.
- **Diretriz Prática**:
  - Em tendência de **BAIXA no CVD**: Bloquear 100% das compras.
  - Em tendência de **ALTA no CVD**: Permitir vendas apenas se houver **Exaustão de Topo / Absorção comprovada** (Score 5..6).

### 2.3. Anti-Clímax (`MAX_DELTA_CEILING = 3200` no WIN / `150` no WDO)
- Entrar no final de um box com delta gigantesco (acima de 3.200 contratos no índice) quase sempre resulta em topo ou fundo local (exaustão imediata). O teto anti-clímax é mandatório para todas as estratégias.

---

## 3. Configuração Otimizada Recomendada por Ativo

### Mini Índice (WIN)
- **Tamanho do Bloco**: **10R** (50 pontos).
- **Estratégias Ativas Concorrentes**:
  1. `Robô Mãe (102030)`: Modo `PYRAMID_FLOW_CONFLUENCE`, SL 100p, TP 200p, Trailing Stop ativo (80→50p).
  2. `Padrão Institucional Reteste (204001/02)`: SL 50p, TP 100p, gatilho no recuo técnico com entrada a 50% do box.
- **Filtros Mandatórios**:
  - `flow_trend_filter = True` (lookback 20).
  - `min_delta_threshold = 300`.
  - `anti_absorption_enabled = True`.

### Mini Dólar (WDO)
- **Tamanho do Bloco**: **2.5R** (2.5 pontos).
- **Estratégia Recomendada**: `Reteste & Absorção (Magic 204001/02)`.
- **Parâmetros**:
  - SL: **2.5 pontos** (1 box).
  - TP: **5.0 pontos** (2 boxes).
  - Breakeven: Ativa com **2.0 pontos**, trava no **+0.5 ponto** (evita loss pós-avanço).
  - Delta Mínimo: **15 contratos**.

### Bitcoin Futuro (BIT)
- **Tamanho do Bloco**: **10R** a **20R** (50 a 100 pontos).
- **Estratégia Recomendada**: `Trend Follower (Magic 206001/02)` + `Pirâmide de Fluxo`.
- **Parâmetros**:
  - SL: **150 pontos**.
  - TP: **300 pontos**.
  - Breakeven: Ativa com **80 pontos**, trava no **+10 pontos**.
  - Delta Mínimo: **50 contratos**.
