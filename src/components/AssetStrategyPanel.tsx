import React, { useState } from 'react';
import { AssetKey } from '../types/trading';
import { AssetStrategyState, StrategyCustomParams } from '../types/assetStrategies';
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
} from 'lucide-react';

interface AssetStrategyPanelProps {
  assetId: AssetKey;
  assetLabel: string;
  strategies: AssetStrategyState[];
  onToggleActive: (strategyId: string) => void;
  onToggleHedge: (strategyId: string) => void;
  onResetPnl?: (strategyId: string) => void;
  onResetAllPnl?: () => void;
  onCloseStrategyPositions?: (strategyId: string, magic: number) => void;
  onCloseAllStrategiesPositions?: () => void;
  onUpdateParams?: (strategyId: string, params: StrategyCustomParams) => void;
}

export const AssetStrategyPanel: React.FC<AssetStrategyPanelProps> = ({
  assetId,
  assetLabel,
  strategies,
  onToggleActive,
  onToggleHedge,
  onResetPnl,
  onResetAllPnl,
  onCloseStrategyPositions,
  onCloseAllStrategiesPositions,
  onUpdateParams,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`fluxo_strat_panel_collapsed_${assetId}`) === '1';
    } catch {
      return false;
    }
  });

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

  return (
    <div className="w-full bg-slate-950/95 border-b border-slate-800 px-3 py-2 transition-all select-none">
      {/* Barra de Título e Resumo Consolidado do Ativo */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-950/60 border border-indigo-800/60 shadow-xs">
            <TrendingUp className="w-3.5 h-3.5 text-indigo-400" />
            <span className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
              {assetId} · Estratégias & Automações
            </span>
          </div>

          <span className="text-[10px] text-slate-400 hidden sm:inline">
            {activeCount > 0 ? (
              <span className="text-emerald-400 font-semibold">{activeCount} ativa(s)</span>
            ) : (
              <span className="text-slate-500">Nenhuma ativa</span>
            )}
            {hedgedCount > 0 && (
              <span className="text-purple-400 font-semibold ml-1.5">({hedgedCount} em hedge)</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {/* PnL Geral do Ativo */}
          <div className="flex items-center gap-1.5 text-[11px] bg-slate-900/80 px-2 py-0.5 rounded border border-slate-800">
            <span className="text-slate-400 font-medium">PnL Total:</span>
            <span
              className={`font-mono font-bold ${totalAssetPnl > 0
                  ? 'text-emerald-400'
                  : totalAssetPnl < 0
                    ? 'text-rose-400'
                    : 'text-slate-300'
                }`}
            >
              R$ {totalAssetPnl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          {/* Botão Global: ZERAR TODAS */}
          <button
            onClick={() => {
              if (onCloseAllStrategiesPositions) {
                onCloseAllStrategiesPositions();
              }
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-950/90 hover:bg-rose-900 text-rose-200 border border-rose-700/80 text-[10px] font-bold transition-all shadow-xs cursor-pointer active:scale-95"
            title="Zerar imediatamente posições de todas as estratégias e EAs deste ativo"
          >
            <Ban className="w-3 h-3 text-rose-400" />
            <span>Zerar Todas</span>
          </button>

          {/* Botão Reset PnL Geral */}
          {onResetAllPnl && (
            <button
              onClick={onResetAllPnl}
              className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
              title="Zerar histórico de PnL de todas as estratégias"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Recolher / Expandir */}
          <button
            onClick={handleToggleCollapse}
            className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 hover:text-slate-200 transition-colors p-1 rounded hover:bg-slate-800/60 cursor-pointer"
            title={collapsed ? 'Expandir estratégias' : 'Recolher estratégias'}
          >
            <span>{collapsed ? 'Expandir' : 'Recolher'}</span>
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Tabela / Lista em Linhas de Estratégias */}
      {!collapsed && (
        <div className="mt-2 pt-1 border-t border-slate-900 flex flex-col gap-1.5">
          {/* Cabeçalho da Tabela */}
          <div className="hidden md:grid grid-cols-12 gap-2 px-2.5 py-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wider bg-slate-900/40 rounded border border-slate-800/40">
            <div className="col-span-3 flex items-center gap-1.5">
              <span>Estratégia / EA</span>
            </div>
            <div className="col-span-2 text-center">Status / Modo</div>
            <div className="col-span-2 text-center">Ativo / Escala</div>
            <div className="col-span-3 text-right">Resultado do Dia (PnL)</div>
            <div className="col-span-2 text-center">Ações</div>
          </div>

          {/* Linhas de Cada Estratégia */}
          {strategies.map((strat) => {
            const isPos = strat.pnl > 0;
            const isNeg = strat.pnl < 0;

            return (
              <div
                key={strat.id}
                className={`flex flex-col md:grid md:grid-cols-12 items-start md:items-center gap-2 px-3 py-1.5 rounded-md border transition-all ${strat.isActive
                    ? 'bg-slate-900/95 border-slate-700/80 shadow-xs'
                    : 'bg-slate-950/70 border-slate-850 opacity-90 hover:opacity-100 hover:bg-slate-900/40'
                  }`}
              >
                {/* Coluna 1: Nome da Estratégia, Magic e Indicador de Pulso */}
                <div className="w-full md:col-span-3 flex items-center justify-between md:justify-start gap-2 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${strat.isActive ? 'bg-emerald-400 animate-pulse shadow-[0_0_6px_#34d399]' : 'bg-slate-600'
                        }`}
                    />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold text-slate-200 truncate flex items-center gap-1.5" title={strat.name}>
                        <span>{strat.name}</span>
                      </div>
                      <span className="text-[9px] font-mono text-slate-500" title={`Magic MT5: ${strat.magic}`}>
                        #{strat.magic}
                      </span>
                    </div>
                  </div>

                  {/* Badge de Escala no mobile */}
                  <span className="md:hidden px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-800 text-slate-300">
                    {strat.scaleLabel}
                  </span>
                </div>

                {/* Coluna 2: Status / Executando / Pausado + Botão Hedge */}
                <div className="w-full md:col-span-2 flex items-center justify-between md:justify-center gap-1.5">
                  <button
                    onClick={() => onToggleActive(strat.id)}
                    className={`flex items-center justify-center gap-1 px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${strat.isActive
                        ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-700/80 hover:bg-emerald-900/90'
                        : 'bg-slate-900 text-slate-400 border border-slate-800 hover:bg-slate-850 hover:text-slate-200'
                      }`}
                    title={strat.isActive ? 'Pausar execução da estratégia' : 'Ativar execução da estratégia'}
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

                {/* Coluna 3: Ativo e Escala */}
                <div className="hidden md:flex md:col-span-2 items-center justify-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-900 border border-slate-800 text-slate-300">
                    {assetId}
                  </span>
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-800 text-slate-300">
                    {strat.scaleLabel}
                  </span>
                </div>

                {/* Coluna 4: PnL e Quantidade de Trades */}
                <div className="w-full md:col-span-3 flex md:flex-col items-center md:items-end justify-between md:justify-center">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-slate-500 md:hidden font-medium">PnL:</span>
                    <span
                      className={`text-[12px] font-mono font-bold leading-none ${isPos ? 'text-emerald-400' : isNeg ? 'text-rose-400' : 'text-slate-400'
                        }`}
                    >
                      {isPos ? '+' : ''}
                      R$ {strat.pnl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <span className="text-[9.5px] text-slate-500 font-mono">
                    {strat.trades} trade(s)
                  </span>
                </div>

                {/* Coluna 5: Ações — Zerar individual, Engrenagem (Configuração) e Reset PnL */}
                <div className="w-full md:col-span-2 flex items-center justify-end md:justify-center gap-1.5 pt-1 md:pt-0 border-t md:border-t-0 border-slate-800/60">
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

                  {/* Engrenagem de Parâmetros de Configuração */}
                  <button
                    onClick={() => openSettings(strat)}
                    className="p-1.5 rounded text-slate-400 hover:text-indigo-300 hover:bg-slate-800/80 transition-colors cursor-pointer border border-transparent hover:border-slate-700"
                    title="Parâmetros de configuração desta estratégia"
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

      {/* Modal de Calibração de Parâmetros de Configuração */}
      {editingStrat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-lg shadow-2xl max-w-sm w-full p-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
                  <Settings className="w-4 h-4 text-indigo-400" />
                  <span>{editingStrat.name}</span>
                </h3>
                <span className="text-[10px] text-slate-400">
                  {assetId} · Parâmetros de Configuração · Magic {editingStrat.magic}
                </span>
              </div>
              <button
                onClick={closeSettings}
                className="text-slate-400 hover:text-slate-200 p-1 rounded hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {/* Contratos Base */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Lote / Contratos:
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
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                />
              </div>

              {/* Parâmetros Específicos por Tipo de Estratégia */}
              {editingStrat.id.includes('retest') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Recuo de Pullback (pontos):
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={tempParams.pullbackPoints ?? 25}
                    onChange={(e) =>
                      setTempParams((p) => ({ ...p, pullbackPoints: Number(e.target.value) || 0 }))
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                  />
                  <span className="text-[10px] text-slate-500 mt-0.5 block">
                    Distância de entrada no recuo técnico a partir do fechamento do box.
                  </span>
                </div>
              )}

              {(editingStrat.id.includes('scalper') || editingStrat.id.includes('retest')) && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Alvo (pontos):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempParams.scalpTargetPoints ?? 50}
                      onChange={(e) =>
                        setTempParams((p) => ({ ...p, scalpTargetPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Stop Loss (pts):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempParams.scalpStopPoints ?? 50}
                      onChange={(e) =>
                        setTempParams((p) => ({ ...p, scalpStopPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </div>
              )}

              {editingStrat.id.includes('trend') && (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Lookback Tendência Fluxo (boxes):
                    </label>
                    <input
                      type="number"
                      min="5"
                      max="100"
                      value={tempParams.trendLookback ?? 20}
                      onChange={(e) =>
                        setTempParams((p) => ({ ...p, trendLookback: Number(e.target.value) || 20 }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Trailing Stop (pontos):
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempParams.trailingStopPoints ?? 50}
                      onChange={(e) =>
                        setTempParams((p) => ({ ...p, trailingStopPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                  </div>
                </>
              )}

              {editingStrat.id.includes('pyramid') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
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
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1 text-slate-200 font-mono focus:border-indigo-500 focus:outline-hidden"
                  />
                </div>
              )}
            </div>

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
