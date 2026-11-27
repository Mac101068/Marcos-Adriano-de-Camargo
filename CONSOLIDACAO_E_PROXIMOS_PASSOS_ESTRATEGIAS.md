# RoboFluxoB3 — Consolidação do Sistema e Próximos Passos (Estratégias por Ativo)

**Data:** 27/11/2026  
**Contexto:** Documento mestre para abertura da **próxima conversa**, consolidando as correções críticas de boleta e PnL realizadas hoje, a implementação do painel de autonomia por ativo (WIN, WDO e BIT) e o roteiro prioritário para **alteração e calibração das estratégias por ativo**.

---

## 1. O que foi Concluído nesta Sessão

### 1.1 Correção Crítica da Boleta Manual e Estabilidade do WebSocket
- **Eliminação do crash por `AttributeError` no Backend (`bot_mt5_ciclo15.py`):**
  - Ao disparar ordens a mercado na boleta com a corretora XP rejeitando stops na entrada (`RetCode 10016 - Invalid stops`), o fallback de envio a mercado limpo (`req_clean`) falhava se `mt5.order_send` retornasse `None`.
  - A tentativa de ler `res.retcode` sem checar se `res` era nulo causava `AttributeError: 'NoneType' object has no attribute 'retcode'`, derrubando a conexão WebSocket (`[WS ERROR] Queda detectada de 127.0.0.1...`).
  - Proteção robusta implementada em `execute_market_order`, `place_websocket_limit_order`, `place_pending_order` e `place_limit_order`.
- **Blindagem do Início de Sessão contra Reset de PnL (`App.tsx`):**
  - Toda vez que a ponte reconectava, a linha `sessionStartRef.current = Date.now()` resetava a estampa de tempo da sessão.
  - Como consequência, todas as ordens fechadas minutos antes eram descartadas pelo filtro `(o.exitTimestamp ?? 0) >= sessionStartRef.current`, fazendo o PnL da boleta voltar repetidamente a zero.
  - Agora, `sessionStartRef.current` só avança se a virada do dia de fato ocorrer (`isSameDayOrder`).
- **Persistência Contínua de Negócios e Contratos na Boleta (`hedgeBook`):**
  - O cálculo do PnL realizado diário não zera mais quando o extrato do MT5 ainda não sincronizou os deals: a tela agora utiliza prioritariamente os negócios consolidados do pregão (`hasMt5Deals`) e mantém o `localNetRealized` intacto como fallback.
  - O loop de agregação de `sideBook` contabiliza contratos ativos e ponderação de preço médio com integridade.
  - Busca de deals no MT5 (`fetch_mt5_day_stats`) expandida com margem de fuso horário (`now + timedelta(days=1)`).

### 1.2 Painel de Autonomia e Estratégias por Ativo
- **Novo Componente `AssetStrategyPanel.tsx` e Tipagem `assetStrategies.ts`:**
  - Suporte completo às 4 estratégias isoladas por família de ativo:
    1. **10R Pirâmide** (Magic WIN: `201001`, WDO: `201002`, BIT: `201003`)
    2. **Reteste** (Magic WIN: `204001`, WDO: `204002`, BIT: `204003`)
    3. **Scalper 10R** (Magic WIN: `205001`, WDO: `205002`, BIT: `205003`)
    4. **Trend 10R** (Magic WIN: `206001`, WDO: `206002`, BIT: `206003`)
  - Controles individuais de **Ligar/Pausar (Start/Stop)**, **Trava de Hedge Direcional** e exibição de **PnL e quantidade de trades por estratégia**.
  - Persistência isolada no navegador via `localStorage` (`fluxo_asset_strategy_state_v1`).
- **Navegação no Topo (`Header.tsx`):**
  - Abas visíveis **[WIN] [WDO] [BIT]** no cabeçalho para alternância instantânea entre as famílias de ativos sem contaminação de estado.

### 1.3 Verificações e Testes Oficiais
- `test_paridade_regras.py`: **48 ✅ / 0 ❌** (`EXIT=0`) — 100% verde.
- `test_diario_eventos.py`: **46 [OK] / 0 falhas** (`EXIT=0`) — 100% verde.
- `py_compile bot_mt5_ciclo15.py`: Compilado com sucesso (`EXIT=0`).
- `npx tsc --noEmit` (`interface_github`): **0 erros de tipagem** (`EXIT=0`).

---

## 2. Pauta e Plano Técnico para a Próxima Conversa: "Alteração nas Estratégias"

Na próxima sessão, o foco é aprofundar e refinar a **parametrização, regras de entrada/saída e execução das estratégias específicas de cada ativo**.

### 2.1 Backend Python (`bot_mt5_ciclo15.py`)
1. **Segregação de `EVAL_CONFIG` por Ativo:**
   - Atualmente, as variáveis de confluência (delta mínimo, limiar de agressão, piso anti-clímax, lookback de tendência) residem no dicionário global `EVAL_CONFIG`.
   - **Meta:** Transformar em dicionário segregado por ativo:
     ```python
     EVAL_CONFIGS = {
         "WIN": { "min_delta": 300, "box_pts": 50.0, "sl": 100.0, "tp": 50.0, ... },
         "WDO": { "min_delta": 30,  "box_pts": 2.5,  "sl": 2.5,   "tp": 5.0,  ... },
         "BIT": { "min_delta": 50,  "box_pts": 100.0,"sl": 200.0, "tp": 100.0,... },
     }
     ```
   - O payload `SYNC_EA_CONFIG` da tela deve carregar `assetKey` para atualizar somente o slot do ativo correspondente.
2. **Roteamento de Execução por Magic da Estratégia:**
   - Garantir que cada sinal gerado pelas estratégias (`201xxx`, `204xxx`, `205xxx`, `206xxx`) carregue seu magic estrito para a trilha (`ordens_*_<dia>.csv`).
   - Ajustar o trailing stop e breakeven do `MT5OrderManager` para aplicar regras personalizadas por magic (ex: Scalper sai rápido com 1 box; Trend busca surfe com trailing longo).

### 2.2 Frontend React (`interface_github`)
1. **Calibração e Parâmetros Específicos por Estratégia no Painel:**
   - Adicionar modal ou gaveta de parâmetros específicos ao lado de cada card do `AssetStrategyPanel`:
     - Ex: no **Reteste**, configurar tamanho do pullback em ticks/pontos.
     - No **Scalper**, configurar alvo de scalp (ex: 1 box fixo).
     - No **Trend**, configurar lookback da média de fluxo e trailing stop.
2. **Feedback em Tempo Real de PnL por Magic:**
   - Capturar os `deals` transmitidos pelo MT5 e atribuir o lucro/prejuízo diretamente à estratégia correspondente através do campo `magic` do deal, exibindo o resultado em tempo real no card da estratégia.

---

## 3. Guia Rápido para Iniciar a Próxima Sessão

### Lançadores e Comandos
1. **Subir a Ponte MT5 (Terminal 1):**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\_reiniciar_ponte.ps1
   ```
2. **Subir a Interface React (Terminal 2):**
   ```powershell
   cd interface_github
   npm run dev
   ```
3. **Verificar Paridade e Integridade a Qualquer Momento:**
   ```powershell
   venv\Scripts\python.exe test_paridade_regras.py
   venv\Scripts\python.exe test_diario_eventos.py
   cd interface_github; npx tsc --noEmit
   ```
