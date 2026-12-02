import React, { useState } from 'react';
import { AssetKey } from '../types/trading';
import { AssetStrategyState, StrategyCustomParams, StrategyExecutionMode } from '../types/assetStrategies';
import type { AssetId } from '../assets/assetRegistry';
import {
  Play,
  Square,
  Shield,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  TrendingUp,
  Settings,
  X,
  Check,
  Ban,
  Activity,
  Layers,
  Sliders,
  Crosshair,
  ArrowRightLeft,
  Maximize2,
  Cpu,
} from 'lucide-react';

interface AssetTabConfig {
  key: AssetKey;
  id: AssetId;
  label: string;
  defaultR: string;
}

const ASSET_TABS: AssetTabConfig[] = [
  { key: 'WIN', id: 'WIN', label: 'WIN (Índice)', defaultR: '15R' },
  { key: 'WDO', id: 'WDO', label: 'WDO (Dólar)', defaultR: '2.5R' },
  { key: 'BIT', id: 'BTCBR', label: 'BIT (Bitcoin)', defaultR: '100R' },
];

interface AssetStrategyPanelProps {
  assetId: AssetKey;
  assetLabel: string;
  strategies: AssetStrategyState[];
  currentScaleLabel?: string;
  currentBoxPoints?: number;
  executionMode?: StrategyExecutionMode;
  onToggleExecutionMode?: () => void;
  onBoxPointsChange?: (boxPoints: number) => void;
  onToggleActive: (strategyId: string) => void;
  onToggleHedge: (strategyId: string) => void;
  onResetPnl?: (strategyId: string) => void;
  onResetAllPnl?: () => void;
  onCloseStrategyPositions?: (strategyId: string, magic: number) => void;
  onCloseAllStrategiesPositions?: () => void;
  onUpdateParams?: (strategyId: string, params: StrategyCustomParams) => void;
  onOpenMasterSettings?: () => void;
  /** Estado de estratégias de todos os ativos para alimentar as abas do gráfico */
  allAssetStrategies?: Record<AssetKey, AssetStrategyState[]>;
  /** Callback para alternar o gráfico entre WIN, WDO e BIT diretamente */
  onSelectAsset?: (id: AssetId) => void;
  /** Quando true (ex: aba dedicada EAs), mantém o painel sempre expandido. */
  alwaysExpanded?: boolean;
  /** PnL real do dia por ativo (MT5 dayStatsBySymbol + flutuante) para alimentar as abas WIN/WDO/BIT sem lixo de localStorage */
  assetPnlByKey?: Partial<Record<AssetKey, number>>;
  /** Resultado do dia vindo de ordens manuais (boleta 999999 / terminal 0) no ativo atual para conciliar Robôs + Manual = Dia */
  manualDayPnl?: number;
}

export const AssetStrategyPanel: React.FC<AssetStrategyPanelProps> = ({
  assetId,
  assetLabel,
  strategies,
  currentScaleLabel,
  currentBoxPoints,
  executionMode = 'SIMULADO',
  onToggleExecutionMode,
  onBoxPointsChange,
  onToggleActive,
  onToggleHedge,
  onResetPnl,
  onResetAllPnl,
  onCloseStrategyPositions,
  onCloseAllStrategiesPositions,
  onUpdateParams,
  onOpenMasterSettings,
  allAssetStrategies,
  onSelectAsset,
  alwaysExpanded = false,
  assetPnlByKey,
  manualDayPnl = 0,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (alwaysExpanded) return false;
    try {
      return localStorage.getItem(`fluxo_strat_panel_collapsed_${assetId}`) === '1';
    } catch {
      return false;
    }
  });
  const isCollapsed = alwaysExpanded ? false : collapsed;

  const [editingStrat, setEditingStrat] = useState<AssetStrategyState | null>(null);
  const [tempParams, setTempParams] = useState<StrategyCustomParams>({});

  const handleToggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(`fluxo_strat_panel_collapsed_${assetId}`, next ? '1' : '0');
      } catch { }
      return next;
    });
  };

  const openSettings = (strat: AssetStrategyState) => {
    setEditingStrat(strat);
    setTempParams({ ...(strat.customParams || {}) });
  };

  const closeSettings = () => {
    setEditingStrat(null);
  };

  const saveSettings = () => {
    if (editingStrat && onUpdateParams) {
      onUpdateParams(editingStrat.id, tempParams);
    }
    setEditingStrat(null);
  };

  const totalAssetPnl = strategies.reduce((acc, s) => acc + (s.pnl || 0), 0);
  const activeCount = strategies.filter((s) => s.isActive).length;
  const hedgedCount = strategies.filter((s) => s.isHedged).length;

  // Sugestões de R por ativo
  const rChoicesByAsset: Record<AssetKey, number[]> = {
    WIN: [8, 10, 12, 15, 20],
    WDO: [2, 3, 4, 5, 8],
    BIT: [50, 100, 150, 200],
  };

  const currentChoices = rChoicesByAsset[assetId] || [8, 10, 12, 15];

  return (
    <div className="w-full bg-slate-950/95 border-b border-slate-800 px-3 py-2 transition-all select-none">
      {/* ========================================================================= */}
      {/* ABAS RÁPIDAS DE ATIVOS DO GRÁFICO (WIN / WDO / BIT)                       */}
      {/* ========================================================================= */}
      <div className="flex items-center justify-between gap-2 mb-2 pb-2 border-b border-slate-800/80">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1 shrink-0 mr-1">
            <Layers className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">Abas do Gráfico:</span>
          </span>

          {ASSET_TABS.map((tab) => {
            const isCur = assetId === tab.key;
            const strats = isCur ? strategies : (allAssetStrategies?.[tab.key] || []);
            const tabActiveCount = strats.filter((s) => s.isActive).length;
            const liveTabPnl = assetPnlByKey?.[tab.key];
            const tabPnl = typeof liveTabPnl === 'number' && Number.isFinite(liveTabPnl)
              ? liveTabPnl
              : strats.reduce((acc, s) => acc + (s.pnl || 0), 0);
            const scale = isCur && currentScaleLabel ? currentScaleLabel : tab.defaultR;

            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSelectAsset?.(tab.id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shadow-xs ${
                  isCur
                    ? 'bg-indigo-600/35 text-white border border-indigo-500/80 shadow-md ring-1 ring-indigo-500/40'
                    : 'bg-slate-900/90 text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 border border-slate-800'
                }`}
                title={`Alternar para gráfico de ${tab.label} (${scale})`}
              >
                {/* Indicador de robô ativo */}
                <div className="flex items-center gap-1.5">
                  {tabActiveCount > 0 ? (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" title={`${tabActiveCount} EA(s) operando`} />
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-slate-600" title="Nenhum EA ativo" />
                  )}
                  <span className={isCur ? 'text-indigo-200 font-extrabold' : 'text-slate-300'}>{tab.label}</span>
                </div>

                {/* Escala */}
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-950/90 text-sky-300 border border-slate-800 font-bold">
                  {scale}
                </span>

                {/* PnL daquele ativo em tempo real */}
                <span
                  className={`text-[10px] font-mono font-bold ${
                    tabPnl > 0
                      ? 'text-emerald-400'
                      : tabPnl < 0
                      ? 'text-rose-400'
                      : 'text-slate-500'
                  }`}
                >
                  {tabPnl > 0 ? '+' : ''}R$ {tabPnl.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </span>
              </button>
            );
          })}
        </div>

        {/* Status multi-ativo */}
        <div className="hidden lg:flex items-center gap-2 text-[10px] text-slate-400 font-mono">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          <span>Multi-Ativo MT5 Pronto</span>
        </div>
      </div>

      {/* Barra de Título e Resumo Consolidado do Ativo */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-950/60 border border-indigo-800/60 shadow-xs">
            <TrendingUp className="w-3.5 h-3.5 text-indigo-400" />
            <span className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
              {assetId} · Modelos, EAs & Estratégias
            </span>
          </div>

          <span className="text-[10px] text-slate-400 hidden sm:inline">
            {activeCount > 0 ? (
              <span className="text-emerald-400 font-semibold">{activeCount} modelo(s) ativo(s)</span>
            ) : (
              <span className="text-slate-500">Nenhum ativo</span>
            )}
            {hedgedCount > 0 && (
              <span className="text-purple-400 font-semibold ml-1.5">({hedgedCount} em hedge)</span>
            )}
          </span>

          {currentScaleLabel && (
            <span className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded bg-sky-950/60 border border-sky-800/50 text-[10px] font-mono font-bold text-sky-300" title="Escala de Bloco Atual do Gráfico">
              Gráfico: {currentScaleLabel}
            </span>
          )}

          {/* Trava Visual de Envio MT5 vs Simulação */}
          <button
            type="button"
            onClick={onToggleExecutionMode}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold border transition-all cursor-pointer shadow-xs ${
              executionMode === 'AO_VIVO'
                ? 'bg-rose-950/90 text-rose-300 border-rose-700 animate-pulse'
                : 'bg-emerald-950/70 text-emerald-300 border-emerald-800 hover:bg-emerald-900/60'
            }`}
            title={
              executionMode === 'AO_VIVO'
                ? 'ATENÇÃO: Modo AO VIVO ATIVO! Ordens das estratégias são enviadas ao MT5. Clique para voltar à Simulação Segura.'
                : 'Modo SIMULADO / ESTUDO: 100% seguro! Executa sinais, trades e PnL na tela com ZERO envio de ordens ao MT5. Clique para operar ao vivo.'
            }
          >
            {executionMode === 'AO_VIVO' ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                <span>🔴 AO VIVO (MT5)</span>
              </>
            ) : (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>🧪 SIMULADO (Sem Ordens MT5)</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {/* PnL Geral do Ativo (Robôs + Manual = Dia na Boleta) */}
          <div className="flex items-center gap-1.5 text-[11px] bg-slate-900/80 px-2 py-0.5 rounded border border-slate-800">
            <span className="text-slate-400 font-medium">{Math.abs(manualDayPnl) >= 0.01 ? 'Robôs:' : 'PnL Total:'}</span>
            <span
              className={`font-mono font-bold ${totalAssetPnl > 0
                  ? 'text-emerald-400'
                  : totalAssetPnl < 0
                    ? 'text-rose-400'
                    : 'text-slate-300'
                }`}
            >
              {totalAssetPnl > 0 ? '+' : ''}R$ {totalAssetPnl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            {Math.abs(manualDayPnl) >= 0.01 && (
              <>
                <span className="text-slate-600">|</span>
                <span className="text-slate-400 font-medium">Manual:</span>
                <span className={`font-mono font-bold ${manualDayPnl > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {manualDayPnl > 0 ? '+' : ''}R$ {manualDayPnl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-slate-600">|</span>
                <span className="text-slate-400 font-medium">Dia:</span>
                <span className={`font-mono font-bold ${(totalAssetPnl + manualDayPnl) > 0 ? 'text-emerald-400' : (totalAssetPnl + manualDayPnl) < 0 ? 'text-rose-400' : 'text-slate-300'}`}>
                  {(totalAssetPnl + manualDayPnl) > 0 ? '+' : ''}R$ {(totalAssetPnl + manualDayPnl).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </>
            )}
          </div>

          {/* Botão Global: ZERAR TODAS */}
          <button
            onClick={() => {
              if (onCloseAllStrategiesPositions) {
                onCloseAllStrategiesPositions();
              }
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-950/90 hover:bg-rose-900 text-rose-200 border border-rose-700/80 text-[10px] font-bold transition-all shadow-xs cursor-pointer active:scale-95"
            title="Zerar imediatamente posições de todos os modelos e estratégias deste ativo"
          >
            <Ban className="w-3 h-3 text-rose-400" />
            <span>Zerar Todas</span>
          </button>

          {/* Botão Reset PnL Geral */}
          {onResetAllPnl && (
            <button
              onClick={onResetAllPnl}
              className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
              title="Zerar histórico de PnL de todos os modelos"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Recolher / Expandir */}
          {!alwaysExpanded && (
            <button
              onClick={handleToggleCollapse}
              className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 hover:text-slate-200 transition-colors p-1 rounded hover:bg-slate-800/60 cursor-pointer"
              title={isCollapsed ? 'Expandir estratégias' : 'Recolher estratégias'}
            >
              <span>{isCollapsed ? 'Expandir' : 'Recolher'}</span>
              {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Tabela / Lista em Linhas de Modelos & Estratégias */}
      {!isCollapsed && (
        <div className="mt-2 pt-1 border-t border-slate-900 flex flex-col gap-1.5">
          {/* Cabeçalho da Tabela com Coluna de Parâmetros Operacionais */}
          <div className="hidden lg:grid grid-cols-12 gap-2 px-2.5 py-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wider bg-slate-900/40 rounded border border-slate-800/40">
            <div className="col-span-3 flex items-center gap-1.5">
              <span>Modelo / Estratégia / EA</span>
            </div>
            <div className="col-span-2 text-center">Status / Modo</div>
            <div className="col-span-4 text-left">Parâmetros Operacionais (Bloco · Lote · SL · TP · BE · TS)</div>
            <div className="col-span-1 text-right">PnL (R$)</div>
            <div className="col-span-2 text-center">Ações</div>
          </div>

          {/* Linhas de Cada Modelo */}
          {strategies.map((strat) => {
            const isPos = strat.pnl > 0;
            const isNeg = strat.pnl < 0;
            const p = strat.customParams || {};

            const slVal = p.stopLossPoints ?? p.scalpStopPoints ?? 0;
            const tpVal = p.takeProfitPoints ?? p.scalpTargetPoints ?? 0;
            const beTrigger = p.breakevenTriggerPoints ?? 0;
            const beOffset = p.breakevenOffsetPoints ?? 0;
            const tsAct = p.trailingActivationPoints ?? p.trailingStopPoints ?? 0;
            const tsDist = p.trailingDistancePoints ?? p.trailingStopPoints ?? 0;
            const ctro = p.contracts ?? 1;

            // Escala dinâmica herdada do gráfico se não houver boxSizeR fixo
            const displayScale = p.boxSizeR
              ? `${p.boxSizeR}R`
              : (currentScaleLabel || strat.scaleLabel || '10R');

            return (
              <div
                key={strat.id}
                className={`flex flex-col lg:grid lg:grid-cols-12 items-start lg:items-center gap-2 px-3 py-1.5 rounded-md border transition-all ${strat.isActive
                    ? 'bg-slate-900/95 border-slate-700/80 shadow-xs'
                    : 'bg-slate-950/70 border-slate-850 opacity-90 hover:opacity-100 hover:bg-slate-900/40'
                  }`}
              >
                {/* Coluna 1: Nome da Estratégia, Magic e Indicador de Pulso */}
                <div className="w-full lg:col-span-3 flex items-center justify-between lg:justify-start gap-2 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${strat.isActive ? 'bg-emerald-400 animate-pulse shadow-[0_0_6px_#34d399]' : 'bg-slate-600'
                        }`}
                    />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold text-slate-200 truncate flex items-center gap-1.5" title={strat.name}>
                        <span>{strat.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-mono text-slate-500" title={`Magic MT5: ${strat.magic}`}>
                          #{strat.magic}
                        </span>
                        <span className="px-1 py-0.2 rounded text-[8.5px] font-mono font-bold bg-slate-800 text-slate-300">
                          {displayScale}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Coluna 2: Status / Executando / Pausado + Botão Hedge */}
                <div className="w-full lg:col-span-2 flex items-center justify-between lg:justify-center gap-1.5">
                  <button
                    onClick={() => onToggleActive(strat.id)}
                    className={`flex items-center justify-center gap-1 px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${strat.isActive
                        ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-700/80 hover:bg-emerald-900/90'
                        : 'bg-slate-900 text-slate-400 border border-slate-800 hover:bg-slate-850 hover:text-slate-200'
                      }`}
                    title={strat.isActive ? 'Pausar execução deste modelo' : 'Ativar execução deste modelo'}
                  >
                    {strat.isActive ? (
                      <>
                        <Play className="w-2.5 h-2.5 fill-emerald-400 text-emerald-400" />
                        <span>Executando</span>
                      </>
                    ) : (
                      <>
                        <Square className="w-2 h-2 fill-slate-400 text-slate-400" />
                        <span>Pausado</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => onToggleHedge(strat.id)}
                    className={`flex items-center gap-0.5 px-2 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${strat.isHedged
                        ? 'bg-purple-950 text-purple-300 border border-purple-700 shadow-xs'
                        : 'bg-slate-900 text-slate-500 border border-slate-800 hover:text-slate-300'
                      }`}
                    title={
                      strat.isHedged
                        ? 'Hedge Habilitado (Proteção Cruzada Ativa)'
                        : 'Habilitar modo Hedge'
                    }
                  >
                    <Shield className={`w-2.5 h-2.5 ${strat.isHedged ? 'text-purple-400' : 'text-slate-500'}`} />
                    <span>H</span>
                  </button>
                </div>

                {/* Coluna 3: Parâmetros Configurados Exibidos Diretamente na Linha */}
                <div className="w-full lg:col-span-4 flex flex-wrap items-center gap-1 text-[9.5px] font-mono">
                  {/* Tamanho do Bloco Renko */}
                  <span className="px-1.5 py-0.5 rounded bg-sky-950/50 text-sky-300 border border-sky-800/60 font-bold" title="Tamanho do Bloco Renko">
                    <span className="text-sky-500 font-sans mr-0.5">R:</span>
                    <span>{displayScale}</span>
                  </span>

                  {/* Lote */}
                  <span className="px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-300 border border-slate-700/60" title="Contratos Base">
                    <span className="text-slate-500 font-sans mr-0.5">L:</span>
                    <strong className="text-slate-200">{ctro}ct</strong>
                  </span>

                  {/* Stop Loss */}
                  <span className="px-1.5 py-0.5 rounded bg-rose-950/40 text-rose-300 border border-rose-900/40" title="Stop Loss em pontos">
                    <span className="text-rose-500 font-sans mr-0.5">SL:</span>
                    <strong className="text-rose-200">{slVal > 0 ? `${slVal}p` : 'Virada'}</strong>
                  </span>

                  {/* Take Profit */}
                  <span className="px-1.5 py-0.5 rounded bg-emerald-950/40 text-emerald-300 border border-emerald-900/40" title="Take Profit em pontos">
                    <span className="text-emerald-500 font-sans mr-0.5">TP:</span>
                    <strong className="text-emerald-200">{tpVal > 0 ? `${tpVal}p` : 'Surfe'}</strong>
                  </span>

                  {/* Breakeven */}
                  {beTrigger > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-950/40 text-sky-300 border border-sky-900/40" title={`Breakeven: Gatilho ${beTrigger}p / Trava ${beOffset}p`}>
                      <span className="text-sky-500 font-sans mr-0.5">BE:</span>
                      <strong className="text-sky-200">{beTrigger}/{beOffset}p</strong>
                    </span>
                  )}

                  {/* Trailing Stop */}
                  {tsAct > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-950/40 text-indigo-300 border border-indigo-900/40" title={`Trailing Stop: Ativação ${tsAct}p / Distância ${tsDist}p`}>
                      <span className="text-indigo-400 font-sans mr-0.5">TS:</span>
                      <strong className="text-indigo-200">{tsAct}/{tsDist}p</strong>
                    </span>
                  )}

                  {/* Parâmetros Específicos do Modelo */}
                  {p.pullbackPoints !== undefined && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-950/40 text-amber-300 border border-amber-900/40" title="Recuo de Pullback">
                      <span className="text-amber-500 font-sans mr-0.5">Recuo:</span>
                      <strong className="text-amber-200">{p.pullbackPoints}p</strong>
                    </span>
                  )}

                  {p.trendLookback !== undefined && (
                    <span className="px-1.5 py-0.5 rounded bg-purple-950/40 text-purple-300 border border-purple-900/40" title="Lookback de Tendência de Fluxo">
                      <span className="text-purple-400 font-sans mr-0.5">Lk:</span>
                      <strong className="text-purple-200">{p.trendLookback}b</strong>
                    </span>
                  )}

                  {p.maxPyramids !== undefined && (
                    <span className="px-1.5 py-0.5 rounded bg-teal-950/40 text-teal-300 border border-teal-900/40" title="Teto de Pirâmides">
                      <span className="text-teal-400 font-sans mr-0.5">Pyr:</span>
                      <strong className="text-teal-200">{p.maxPyramids}x</strong>
                    </span>
                  )}
                </div>

                {/* Coluna 4: PnL do Dia e Contagem de Trades */}
                <div className="w-full lg:col-span-1 flex lg:flex-col items-center lg:items-end justify-between lg:justify-center">
                  <span
                    className={`text-[11.5px] font-mono font-bold leading-none ${isPos ? 'text-emerald-400' : isNeg ? 'text-rose-400' : 'text-slate-400'
                      }`}
                  >
                    {isPos ? '+' : ''}
                    R$ {strat.pnl.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                  </span>
                  <span className="text-[9px] text-slate-500 font-mono">
                    {strat.trades} trd
                  </span>
                </div>

                {/* Coluna 5: Ações — Zerar individual, Engrenagem (Configuração Completa) e Reset PnL */}
                <div className="w-full lg:col-span-2 flex items-center justify-end lg:justify-center gap-1.5 pt-1 lg:pt-0 border-t lg:border-t-0 border-slate-800/60">
                  {/* Botão Zerar Posições desta Estratégia */}
                  <button
                    onClick={() => {
                      if (onCloseStrategyPositions) {
                        onCloseStrategyPositions(strat.id, strat.magic);
                      }
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-rose-950/70 hover:bg-rose-900/80 text-rose-300 border border-rose-800/70 text-[10px] font-bold transition-all cursor-pointer"
                    title={`Zerar posições e cancelar ordens da estratégia ${strat.name} (Magic ${strat.magic})`}
                  >
                    <Ban className="w-2.5 h-2.5 text-rose-400" />
                    <span>Zerar</span>
                  </button>

                  {/* Se for o Robô Mãe (#102030), botão de acesso direto ao Painel Completo do Motor EA */}
                  {strat.magic === 102030 && onOpenMasterSettings && (
                    <button
                      onClick={onOpenMasterSettings}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-indigo-950/80 hover:bg-indigo-900 text-indigo-300 border border-indigo-700/70 text-[10px] font-bold transition-all cursor-pointer shadow-xs"
                      title="Abrir Painel Completo de Configuração do Motor EA do Robô Mãe (Filtros, Gatilhos, Horários e Memória)"
                    >
                      <Sliders className="w-3 h-3 text-indigo-400" />
                      <span>Motor EA</span>
                    </button>
                  )}

                  {/* Engrenagem de Parâmetros de Configuração Completa */}
                  <button
                    onClick={() => openSettings(strat)}
                    className="p-1.5 rounded text-slate-400 hover:text-indigo-300 hover:bg-slate-800/80 transition-colors cursor-pointer border border-transparent hover:border-slate-700"
                    title="Parâmetros de configuração desta estratégia (Bloco, Lote, SL, TP, Breakeven, Trailing)"
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>

                  {/* Zerar PnL desta estratégia */}
                  {onResetPnl && (
                    <button
                      onClick={() => onResetPnl(strat.id)}
                      className="p-1 rounded text-slate-500 hover:text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Zerar PnL desta estratégia"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Completo de Calibração de Parâmetros de Configuração */}
      {editingStrat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-lg shadow-2xl max-w-md w-full p-4 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            {/* Cabeçalho do Modal */}
            <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
                  <Settings className="w-4 h-4 text-indigo-400" />
                  <span>{editingStrat.name}</span>
                </h3>
                <span className="text-[10px] text-slate-400">
                  {assetId} · Calibração Operacional · Magic {editingStrat.magic}
                </span>
              </div>
              <button
                onClick={closeSettings}
                className="text-slate-400 hover:text-slate-200 p-1 rounded hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Se for o Robô Mãe (#102030), atalho para os parâmetros do Motor e Filtros */}
              {editingStrat.magic === 102030 && onOpenMasterSettings && (
                <div className="bg-indigo-950/40 p-3 rounded-md border border-indigo-700/60 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold text-indigo-200 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Painel Master do Robô Mãe</span>
                    </div>
                    <p className="text-[9.5px] text-indigo-300/80 mt-0.5">
                      Filtros de fluxo (Delta, ER, Anti-clímax), janela de horários, metas e gestão da memória operacional.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      closeSettings();
                      onOpenMasterSettings();
                    }}
                    className="shrink-0 px-2.5 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[10px] transition-colors cursor-pointer shadow-xs"
                  >
                    Abrir Painel Completo
                  </button>
                </div>
              )}

              {/* 1. Tamanho do Bloco Renko (R) */}
              <div className="bg-slate-950/60 p-2.5 rounded border border-slate-800">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                    <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
                    <span>Tamanho do Bloco Renko (R):</span>
                  </label>
                  {currentScaleLabel && (
                    <button
                      type="button"
                      onClick={() => {
                        const parsedR = parseInt(currentScaleLabel);
                        if (parsedR > 0) {
                          setTempParams((p) => ({ ...p, boxSizeR: parsedR }));
                        }
                      }}
                      className="text-[9.5px] text-sky-400 hover:text-sky-300 underline cursor-pointer"
                      title="Usar o mesmo tamanho que está selecionado no gráfico agora"
                    >
                      Puxar do gráfico ({currentScaleLabel})
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    value={tempParams.boxSizeR ?? (currentScaleLabel ? parseInt(currentScaleLabel) : 10)}
                    onChange={(e) =>
                      setTempParams((p) => ({ ...p, boxSizeR: Number(e.target.value) || 10 }))
                    }
                    className="w-24 bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono font-bold focus:border-indigo-500 focus:outline-hidden"
                  />
                  <div className="flex items-center gap-1">
                    {currentChoices.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setTempParams((p) => ({ ...p, boxSizeR: r }))}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all cursor-pointer ${
                          (tempParams.boxSizeR ?? (currentScaleLabel ? parseInt(currentScaleLabel) : 10)) === r
                            ? 'bg-sky-600 text-white shadow-xs'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {r}R
                      </button>
                    ))}
                  </div>
                </div>
                <span className="text-[9.5px] text-slate-500 mt-1 block">
                  Define a granularidade e escala do tijolo Renko utilizado para os cálculos deste modelo.
                </span>
              </div>

              {/* 2. Lote / Contratos */}
              <div className="bg-slate-950/60 p-2.5 rounded border border-slate-800">
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Lote Operacional (Contratos):
                </label>
                <input
                  type="number"
                  min="1"
                  max="10"
                  step="1"
                  value={tempParams.contracts ?? 1}
                  onChange={(e) =>
                    setTempParams((p) => ({ ...p, contracts: Number(e.target.value) || 1 }))
                  }
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                />
              </div>

              {/* 3. Stop Loss & Take Profit */}
              <div className="bg-slate-950/60 p-2.5 rounded border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-300 mb-2 flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5 text-rose-400" />
                  <span>Alvos e Proteção (Pontos)</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">
                      Stop Loss (pts):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempParams.stopLossPoints ?? tempParams.scalpStopPoints ?? 0}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        setTempParams((p) => ({ ...p, stopLossPoints: val, scalpStopPoints: val }));
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">0 = saída na virada</span>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">
                      Take Profit (pts):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempParams.takeProfitPoints ?? tempParams.scalpTargetPoints ?? 0}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        setTempParams((p) => ({ ...p, takeProfitPoints: val, scalpTargetPoints: val }));
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">0 = surfe contínuo</span>
                  </div>
                </div>
              </div>

              {/* 4. Breakeven (Gatilho e Offset) */}
              <div className="bg-slate-950/60 p-2.5 rounded border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-300 mb-2 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-sky-400" />
                  <span>Breakeven (Trava no Ponto de Entrada)</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">
                      Gatilho de Ativação (pts):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempParams.breakevenTriggerPoints ?? 0}
                      onChange={(e) =>
                        setTempParams((p) => ({ ...p, breakevenTriggerPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">
                      Offset de Lucro (pts):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempParams.breakevenOffsetPoints ?? 0}
                      onChange={(e) =>
                        setTempParams((p) => ({ ...p, breakevenOffsetPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>
                <span className="text-[9px] text-slate-500 mt-1 block">
                  Ao atingir o gatilho, o Stop é puxado para a entrada + offset de pontos.
                </span>
              </div>

              {/* 5. Trailing Stop (Ativação e Distância) */}
              <div className="bg-slate-950/60 p-2.5 rounded border border-slate-800">
                <div className="text-[11px] font-semibold text-slate-300 mb-2 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Trailing Stop (Perseguição Móvel)</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">
                      Ativação do Trailing (pts):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempParams.trailingActivationPoints ?? tempParams.trailingStopPoints ?? 0}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        setTempParams((p) => ({ ...p, trailingActivationPoints: val, trailingStopPoints: val }));
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">
                      Distância do Preço (pts):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempParams.trailingDistancePoints ?? tempParams.trailingStopPoints ?? 0}
                      onChange={(e) =>
                        setTempParams((p) => ({ ...p, trailingDistancePoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>
                <span className="text-[9px] text-slate-500 mt-1 block">
                  Conduz o stop móvel atrás do avanço favorável do box no MT5.
                </span>
              </div>

              {/* 6. Parâmetros Específicos por Estratégia */}
              {(editingStrat.id.includes('retest') ||
                editingStrat.id.includes('trend') ||
                editingStrat.id.includes('pyramid') ||
                editingStrat.id.includes('mother')) && (
                  <div className="bg-slate-950/60 p-2.5 rounded border border-slate-800 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-amber-400" />
                      <span>Parâmetros Técnicos do Modelo</span>
                    </div>

                    {editingStrat.id.includes('retest') && (
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-0.5">
                          Recuo de Pullback Técnico (pts):
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          value={tempParams.pullbackPoints ?? 25}
                          onChange={(e) =>
                            setTempParams((p) => ({ ...p, pullbackPoints: Number(e.target.value) || 0 }))
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                        />
                      </div>
                    )}

                    {(editingStrat.id.includes('pyramid') || editingStrat.id.includes('mother')) && (
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-0.5">
                          Teto de Pirâmides Consecutivas:
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="10"
                          value={tempParams.maxPyramids ?? 3}
                          onChange={(e) =>
                            setTempParams((p) => ({ ...p, maxPyramids: Number(e.target.value) || 1 }))
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                        />
                      </div>
                    )}

                    {editingStrat.id.includes('trend') && (
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-0.5">
                          Lookback Tendência de Fluxo (boxes):
                        </label>
                        <input
                          type="number"
                          min="5"
                          max="100"
                          value={tempParams.trendLookback ?? 20}
                          onChange={(e) =>
                            setTempParams((p) => ({ ...p, trendLookback: Number(e.target.value) || 20 }))
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                        />
                      </div>
                    )}
                  </div>
                )}
            </div>

            {/* Rodapé de Ações do Modal */}
            <div className="flex items-center justify-end gap-2 mt-4 pt-3 border-t border-slate-800">
              <button
                onClick={closeSettings}
                className="px-3 py-1.5 rounded text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={saveSettings}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer shadow-xs"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Salvar Configuração</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
