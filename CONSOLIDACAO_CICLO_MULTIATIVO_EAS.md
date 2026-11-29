# RoboFluxoB3 — Consolidação do Ciclo Multi-Ativo & Painel do EA

Este documento consolida todas as implementações realizadas no ciclo de automação multi-ativo, individualização de estratégias, reformulação do painel do Robô Mãe e integração das abas do gráfico Renko. Utilize este arquivo como ponto de partida e contexto direto para a próxima conversa.

---

## 1. Visão Geral da Arquitetura

O sistema opera na B3 (WIN / WDO / BIT) com arquitetura desacoplada:
1. **Backend / Motor Python (`bot_mt5_ciclo15.py`)**: Ponte WebSocket (`ws://localhost:8765`), motor quantitativo de fluxo com 47 regras estritas, suporte a múltiplos magics (`102030` Robô Principal, `100001` RoboCompra, `100002` RoboVenda, `999999` Boleta Manual).
2. **Interface React/Vite (`interface_github/`)**: Painel operacional institucional, gráfico Renko em tempo real com CVD e microestrutura, abas de ativos dedicadas e persistência no `localStorage`.

---

## 2. Principais Implementações Concluídas

### A. Individualização de Parâmetros por Ativo (WIN, WDO, BIT)
- **SL, TP, Breakeven e Trailing Stop Independentes**: Cada ativo agora possui seus próprios alvos, proteção e limiares de delta calibrados.
- **Filtros por Ativo**:
  - `WIN`: Box de 50 pts (10R), $\Delta \ge 300$, SL por virada ou fixo, TP de 50 pts na pirâmide.
  - `WDO`: Box de 2.5 pts (2.5R), $\Delta \ge 15$, SL 2.5 pts, TP 5.0 pts, Anti-Clímax 4..6.
  - `BIT`: Box de 100 pts (100R), $\Delta \ge 50$, SL 200 pts, TP 400 pts / 200 pts na pirâmide.
- **Persistência em Múltiplas Camadas**:
  - `EaConfigService.saveConfigForAsset(assetKey, config)`: Armazena em chaves isoladas (`fluxo_ea_config_WIN`, `fluxo_ea_config_WDO`, `fluxo_ea_config_BIT`).
  - `App.tsx`: `patchActiveStrategy` agora atualiza o estado `configsByAsset` e salva no storage do ativo ativo.

### B. Novo Painel de Parâmetros do Robô Mãe em 4 Abas Modernas (`AutomationPanel.tsx`)
1. **1. Estratégia & Gatilhos**: Ativo MT5, Tamanho do Renko (R e pts com input numérico), Modelos & Estratégias do Robô Mãe, Parâmetros da Pirâmide e Reteste.
2. **2. Filtros de Fluxo**: Delta Mínimo de Agressão ($\Delta$), Filtro de Tendência do Fluxo (CVD Lookback 20), Filtro Anti-Clímax (Score 4..6), Filtros de Exaustão e Consolidação (ER).
3. **3. Gestão de Risco & Alvos**: Stop Loss, Take Profit, Breakeven (Gatilho + Offset de garantia), Trailing Stop (Ativação + Distância), Saídas Parciais e Limites Diários de Perda/Ganho.
4. **4. Horários B3 & Execução**: Janela operacional B3 (08:55 às 17:30 com zeragem compulsória), Modo de Conta MT5 (Hedge/Netting), Controles do Simulador/Replay.

### C. Engrenagem de Configuração Rápida (⚙️) nos Modelos do Robô Mãe
- Cada linha da tabela de modelos possui o botão **`⚙️ Config`**.
- Abre modal completo para ajustar na hora:
  - Tamanho do Bloco Renko (pts e escala R calculada);
  - Contratos de Entrada (Lote);
  - Stop Loss e Take Profit em pontos;
  - Breakeven (Gatilho e Offset);
  - Trailing Stop (Ativação e Distância);
  - Delta Mínimo ($\Delta$);
  - Tipo de Entrada (A Mercado vs Reteste da Abertura);
  - Filtros Quantitativos de Fluxo (Tendência do Fluxo e Anti-Clímax).
- **Salvar Configuração**: Grava as alterações em `fluxo_model_custom_overrides`, atualiza os chips da linha imediatamente e, se for o modelo ativo, aplica na hora no motor MT5.

### D. Integração Automática de Perfis do Operador (Ex: Perfil "Mac")
- Novos perfis criados pelo operador são integrados automaticamente na lista de **Modelos & Estratégias do Robô Mãe** do respectivo ativo.
- Recebem a badge `⭐ PERFIL OPERADOR`, botão de ativação com Play/Pause e a engrenagem `⚙️ Config` para customização.

### E. Abas Rápidas no Topo do Gráfico Renko (`AssetStrategyPanel.tsx`)
- Barra de abas localizada logo acima do gráfico:
  `[ 🟢 WIN (Índice) · 10R · +R$ ... ]` `[ 🟢 WDO (Dólar) · 2.5R · +R$ ... ]` `[ ⚪ BIT (Bitcoin) · 100R · R$ 0 ]`
- **Alternância Imediata**: 1 clique troca o gráfico, o livro e o ativo de toda a tela.
- **Bolinha de Status**: `🟢` indica robôs ativos operando naquele ativo; `⚪` indica robôs pausados.
- **PnL em Tempo Real**: Mostra o resultado financeiro acumulado por ativo.

### F. Multi-Ativo em Background & Isolamento de Magics
- Execução simultânea de WIN, WDO e BIT sem contaminação cruzada.
- Magics preservados:
  - `102030`: Robô Principal / Mãe
  - `100001`: RoboCompra (Hedge)
  - `100002`: RoboVenda (Hedge)
  - `999999`: Boleta Manual da Tela

---

## 3. Comandos de Validação e Integridade

Sempre execute a verificação mínima antes de qualquer nova alteração:

```bash
# 1. Validação de paridade de regras do motor Python (deve retornar 47 ✅ / 0 ❌)
venv/Scripts/python.exe test_paridade_regras.py

# 2. Validação do diário de eventos do motor (deve retornar 46 [OK] / 0 falhas)
venv/Scripts/python.exe test_diario_eventos.py

# 3. Compilação TypeScript da Interface (deve retornar 0 erros, EXIT=0)
cd interface_github
npx tsc --noEmit
cd ..
```

---

## 4. Comandos de Git para Atualizar o Repositório Remoto (GitHub)

O projeto possui **duas árvores git distintas** no mesmo disco, apontando para o mesmo repositório no GitHub:

### A. Repositório da Interface (`interface_github/` — branch `main`)
```bash
cd interface_github
git add src/App.tsx src/components/AssetStrategyPanel.tsx src/components/AutomationPanel.tsx src/components/Header.tsx src/components/ReplayHistoryView.tsx src/services/directionalRobotService.ts src/services/eaConfigService.ts src/services/orderAuditService.ts src/types/assetStrategies.ts
git commit -m "feat(ui): adicionar engrenagem nos modelos do robo mae, abas de ativos no grafico e persistencia de perfis

- Adiciona botao de engrenagem (Config) com modal completo de parametros para cada modelo e estrategia
- Integra perfis criados pelo operador (ex: Mac) diretamente na tabela de modelos com badge de destaque
- Garante persistencia imediata por ativo em todas as 4 abas do painel do EA
- Adiciona abas de navegacao multi-ativo no topo do grafico Renko com status e PnL por ativo
- Sincroniza selecao bidirecional entre topo e painel de configuracao

🤖 Generated with Codebuff
Co-Authored-By: Codebuff <noreply@codebuff.com>"
git push origin main
cd ..
```

### B. Repositório do Backend / Raiz (`RoboFluxoB3` — branch `backend-python`)
```bash
git add MATRIZ_OTIMIZACAO_ESTRATEGIAS.md CONSOLIDACAO_CICLO_MULTIATIVO_EAS.md
git commit -m "docs(estrategias): consolidacao do ciclo multi-ativo e matriz de parametros otimizados por ativo

- Registra matriz completa de otimizacao com alvos, stops e filtros para WIN, WDO e BIT
- Documenta arquitetura multi-ativo em background, integracao de perfis e abas de navegacao grafica

🤖 Generated with Codebuff
Co-Authored-By: Codebuff <noreply@codebuff.com>"
git push origin backend-python
```
