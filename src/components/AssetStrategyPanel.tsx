import React, { useState } from 'react';
import { AssetKey } from '../types/trading';
import { AssetStrategyState } from '../types/assetStrategies';
import { Play, Square, Shield, ChevronDown, ChevronUp, RotateCcw, TrendingUp } from 'lucide-react';

interface AssetStrategyPanelProps {
  assetId: AssetKey;
  assetLabel: string;
  strategies: AssetStrategyState[];
  onToggleActive: (strategyId: string) => void;
  onToggleHedge: (strategyId: string) => void;
  onResetPnl?: (strategyId: string) => void;
}

export const AssetStrategyPanel: React.FC<AssetStrategyPanelProps> = ({
  assetId,
  assetLabel,
  strategies,
  onToggleActive,
  onToggleHedge,
  onResetPnl,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`fluxo_strat_panel_collapsed_${assetId}`) === '1';
    } catch {
      return false;
    }
  });

  const handleToggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(`fluxo_strat_panel_collapsed_${assetId}`, next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const totalAssetPnl = strategies.reduce((acc, s) => acc + (s.pnl || 0), 0);
  const activeCount = strategies.filter((s) => s.isActive).length;
  const hedgedCount = strategies.filter((s) => s.isHedged).length;

  return (
    <div className="w-full bg-slate-950/90 border-b border-slate-800/80 px-3 py-1.5 transition-all select-none">
      {/* Barra de Título e Resumo Consolidado do Ativo */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-950/50 border border-indigo-800/50">
            <TrendingUp className="w-3.5 h-3.5 text-indigo-400" />
            <span className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
              {assetId} · Estratégias Autônomas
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

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-slate-400 font-medium">PnL {assetId}:</span>
            <span
              className={`font-mono font-bold ${
                totalAssetPnl > 0
                  ? 'text-emerald-400'
                  : totalAssetPnl < 0
                  ? 'text-rose-400'
                  : 'text-slate-300'
              }`}
            >
              R$ {totalAssetPnl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <button
            onClick={handleToggleCollapse}
            className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 hover:text-slate-200 transition-colors p-1 rounded hover:bg-slate-800/60 cursor-pointer"
            title={collapsed ? 'Expandir painel de estratégias' : 'Recolher painel de estratégias'}
          >
            <span>{collapsed ? 'Expandir' : 'Recolher'}</span>
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Grid com os 4 Cards de Estratégia do Ativo */}
      {!collapsed && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mt-2 pt-1 border-t border-slate-900">
          {strategies.map((strat) => {
            const isPos = strat.pnl > 0;
            const isNeg = strat.pnl < 0;

            return (
              <div
                key={strat.id}
                className={`relative rounded-md p-2 border transition-all ${
                  strat.isActive
                    ? 'bg-slate-900/90 border-slate-700 shadow-sm'
                    : 'bg-slate-950/60 border-slate-800/70 opacity-90'
                }`}
              >
                {/* Linha 1: Nome da Estratégia e Escala */}
                <div className="flex items-center justify-between gap-1 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        strat.isActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'
                      }`}
                    />
                    <span className="text-[11px] font-bold text-slate-200 truncate" title={strat.name}>
                      {strat.name}
                    </span>
                  </div>
                  <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-slate-800 text-slate-300 shrink-0">
                    {strat.scaleLabel}
                  </span>
                </div>

                {/* Linha 2: Descrição resumida */}
                <p className="text-[9.5px] text-slate-400 line-clamp-1 mb-2 leading-tight" title={strat.description}>
                  {strat.description}
                </p>

                {/* Linha 3: Controles e PnL */}
                <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-800/60">
                  <div className="flex items-center gap-1">
                    {/* Botão Start/Stop */}
                    <button
                      onClick={() => onToggleActive(strat.id)}
                      className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                        strat.isActive
                          ? 'bg-rose-950/80 text-rose-300 border border-rose-800/80 hover:bg-rose-900/80'
                          : 'bg-emerald-950/80 text-emerald-300 border border-emerald-800/80 hover:bg-emerald-900/80'
                      }`}
                      title={strat.isActive ? 'Pausar estratégia' : 'Ativar estratégia'}
                    >
                      {strat.isActive ? (
                        <>
                          <Square className="w-2.5 h-2.5 fill-rose-400 text-rose-400" />
                          <span>Parar</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-2.5 h-2.5 fill-emerald-400 text-emerald-400" />
                          <span>Ligar</span>
                        </>
                      )}
                    </button>

                    {/* Botão Hedge */}
                    <button
                      onClick={() => onToggleHedge(strat.id)}
                      className={`flex items-center gap-0.5 px-1.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                        strat.isHedged
                          ? 'bg-purple-950 text-purple-300 border border-purple-700 shadow-xs'
                          : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                      }`}
                      title={
                        strat.isHedged
                          ? 'Hedge LIGADO (opera direcionalmente em proteção cruzada)'
                          : 'Ligar modo Hedge para esta estratégia'
                      }
                    >
                      <Shield className={`w-2.5 h-2.5 ${strat.isHedged ? 'text-purple-400' : 'text-slate-500'}`} />
                      <span>H</span>
                    </button>
                  </div>

                  {/* PnL e Trades da Estratégia */}
                  <div className="flex items-center gap-1.5 text-right">
                    <div>
                      <div
                        className={`text-[11px] font-mono font-bold leading-none ${
                          isPos ? 'text-emerald-400' : isNeg ? 'text-rose-400' : 'text-slate-400'
                        }`}
                      >
                        {isPos ? '+' : ''}
                        R$ {strat.pnl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-[8.5px] text-slate-500 font-mono">
                        {strat.trades} trade(s)
                      </div>
                    </div>

                    {onResetPnl && (strat.pnl !== 0 || strat.trades > 0) && (
                      <button
                        onClick={() => onResetPnl(strat.id)}
                        className="p-1 rounded text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                        title="Zerar PnL desta estratégia"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
