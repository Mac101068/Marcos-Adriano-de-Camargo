import React, { useState, useEffect, useMemo } from 'react';
import { ReplayHistoryService, ReplaySessionRecord } from '../services/replayHistoryService';
import { AssetId, ASSETS, pointsToBRL } from '../assets/assetRegistry';
import { getRobotNameByMagic } from '../services/directionalRobotService';
import { History, TrendingUp, TrendingDown, Trash2, Award, Calendar, BarChart2, ShieldAlert, CheckCircle2, ChevronRight, ArrowUpRight, ArrowDownRight, Bot } from 'lucide-react';

function resolveRobotLabel(magic?: number): string {
  if (!magic || magic === 102030) return 'Robô Principal (#102030)';
  if (magic === 999999) return 'Manual (#999999)';
  if (magic === 100001) return 'RoboCompra (#100001)';
  if (magic === 100002) return 'RoboVenda (#100002)';
  return `${getRobotNameByMagic(magic)} (#${magic})`;
}

interface ReplayHistoryViewProps {
  currentAssetId: AssetId;
}

export const ReplayHistoryView: React.FC<ReplayHistoryViewProps> = ({ currentAssetId }) => {
  const [sessions, setSessions] = useState<ReplaySessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [filterAsset, setFilterAsset] = useState<AssetId | 'ALL'>('ALL');

  const loadData = () => {
    const list = ReplayHistoryService.getSessions(filterAsset === 'ALL' ? undefined : filterAsset);
    setSessions(list);
    if (list.length > 0) {
      setSelectedSessionId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0].id));
    } else {
      setSelectedSessionId(null);
    }
  };

  useEffect(() => {
    loadData();
    const handleUpdate = () => loadData();
    window.addEventListener('replay_history_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('replay_history_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [filterAsset]);

  const selectedSession = sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null;

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm('Deseja excluir este registro de replay?')) {
      ReplayHistoryService.deleteSession(id);
      loadData();
    }
  };

  const handleClearAll = () => {
    if (window.confirm('Tem certeza de que deseja limpar todo o histórico de replays gravados?')) {
      ReplayHistoryService.clearAll();
      setSessions([]);
      setSelectedSessionId(null);
    }
  };

  return (
    <div className="h-full w-full flex flex-col bg-slate-950 text-slate-100 overflow-hidden font-sans">
      {/* Top Header */}
      <div className="shrink-0 flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900/60">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-emerald-400" />
          <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
            Histórico Contínuo de Replays Executados
          </span>
          <span className="text-[10px] bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded font-mono">
            {sessions.length} gravado(s)
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Filtro de Ativo */}
          <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 p-0.5 rounded text-[11px]">
            <button
              onClick={() => setFilterAsset('ALL')}
              className={`px-2 py-0.5 rounded transition-colors ${filterAsset === 'ALL' ? 'bg-slate-800 text-white font-bold' : 'text-slate-400 hover:text-white'}`}
            >
              Todos
            </button>
            <button
              onClick={() => setFilterAsset('WIN')}
              className={`px-2 py-0.5 rounded transition-colors ${filterAsset === 'WIN' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-white'}`}
            >
              WIN
            </button>
            <button
              onClick={() => setFilterAsset('WDO')}
              className={`px-2 py-0.5 rounded transition-colors ${filterAsset === 'WDO' ? 'bg-amber-600 text-white font-bold' : 'text-slate-400 hover:text-white'}`}
            >
              WDO
            </button>
          </div>

          {sessions.length > 0 && (
            <button
              onClick={handleClearAll}
              className="flex items-center gap-1 text-[11px] text-red-400 hover:text-red-300 bg-red-950/20 hover:bg-red-950/40 border border-red-800/40 px-2 py-1 rounded transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              Limpar Tudo
            </button>
          )}
        </div>
      </div>

      {sessions.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center mb-3">
            <History className="w-6 h-6 text-slate-500" />
          </div>
          <h3 className="text-sm font-semibold text-slate-300 mb-1">Nenhum Replay Gravado Ainda</h3>
          <p className="text-xs text-slate-500 max-w-md">
            Ao executar qualquer replay no gráfico com o modo <b className="text-slate-400">OPERA</b> ligado,
            o fechamento final dos trades e o relatório quantitativo serão automaticamente registrados aqui sem zerar a boleta.
          </p>
        </div>
      ) : (
        <div className="flex-1 flex overflow-hidden">
          {/* Coluna Esquerda: Lista de Sessões */}
          <div className="w-72 shrink-0 border-r border-slate-800 overflow-y-auto p-2 space-y-1.5 bg-slate-950/50">
            {sessions.map((s) => {
              const isSelected = selectedSession?.id === s.id;
              const isPos = s.totalFinancial >= 0;
              return (
                <div
                  key={s.id}
                  onClick={() => setSelectedSessionId(s.id)}
                  className={`p-2.5 rounded-lg border cursor-pointer transition-all ${isSelected
                      ? 'bg-slate-900 border-indigo-500/60 shadow-lg'
                      : 'bg-slate-900/40 border-slate-800/80 hover:bg-slate-900/80 hover:border-slate-700'
                    }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-500" />
                      {s.dateStr} {s.timeStr}
                    </span>
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${s.assetId === 'WIN'
                          ? 'bg-indigo-950/60 text-indigo-300 border-indigo-700/50'
                          : 'bg-amber-950/60 text-amber-300 border-amber-700/50'
                        }`}
                    >
                      {s.assetId} · {s.boxPoints}p
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between mb-1">
                    <span className="text-xs font-semibold text-slate-200 truncate max-w-[140px]" title={s.strategyName}>
                      {s.strategyName}
                    </span>
                    <span className={`text-xs font-mono font-bold ${isPos ? 'text-emerald-400' : 'text-red-400'}`}>
                      {isPos ? '+' : ''}R$ {s.totalFinancial.toFixed(2)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                    <span>
                      {s.totalTrades} trds · {s.winRate}% wr
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span>PF {s.profitFactor.toFixed(2)}</span>
                      <button
                        onClick={(e) => handleDelete(s.id, e)}
                        className="text-slate-600 hover:text-red-400 p-0.5 rounded transition-colors"
                        title="Excluir sessão"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Coluna Direita: Detalhamento da Sessão Selecionada */}
          {selectedSession && (
            <div className="flex-1 flex flex-col overflow-y-auto p-4 space-y-4 bg-slate-900/20">
              {/* Header do Detalhe */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-900/70 border border-slate-800 rounded-lg">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <h2 className="text-base font-bold text-white">{selectedSession.strategyName}</h2>
                    <span className="text-xs font-mono px-2 py-0.5 bg-slate-800 text-slate-300 rounded border border-slate-700">
                      {selectedSession.symbol} ({selectedSession.boxPoints} pts)
                    </span>
                    {selectedSession.antiClimaxFilterEnabled && (
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-purple-950/60 text-purple-300 border border-purple-700/50 rounded flex items-center gap-1">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        Anti-Clímax Ativo
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400">
                    Sessão gravada em {selectedSession.dateStr} às {selectedSession.timeStr} · Gatilho:{' '}
                    <span className="text-slate-300 font-semibold">{selectedSession.entryTriggerType}</span>
                    {selectedSession.pullbackTarget && ` (${selectedSession.pullbackTarget})`}
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-[10px] uppercase font-bold text-slate-400">Resultado Líquido</div>
                  <div
                    className={`text-xl font-mono font-black ${selectedSession.totalFinancial >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                  >
                    {selectedSession.totalFinancial >= 0 ? '+' : ''}R$ {selectedSession.totalFinancial.toFixed(2)}
                    <span className="text-xs font-normal text-slate-400 ml-1.5">
                      ({selectedSession.totalPoints >= 0 ? '+' : ''}
                      {selectedSession.totalPoints} pts)
                    </span>
                  </div>
                </div>
              </div>

              {/* Cards de Métricas Principais */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-900/60 border border-slate-800 p-3 rounded-lg">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Profit Factor
                  </span>
                  <span
                    className={`text-lg font-mono font-bold ${selectedSession.profitFactor >= 1.0 ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                  >
                    {selectedSession.profitFactor.toFixed(2)}
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">
                    {selectedSession.profitFactor >= 1.0 ? 'Expectativa Positiva' : 'Sob pressão'}
                  </span>
                </div>

                <div className="bg-slate-900/60 border border-slate-800 p-3 rounded-lg">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Taxa de Acerto
                  </span>
                  <span className="text-lg font-mono font-bold text-slate-100">{selectedSession.winRate}%</span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">
                    {selectedSession.wins}V / {selectedSession.losses}D / {selectedSession.flips}E
                  </span>
                </div>

                <div className="bg-slate-900/60 border border-slate-800 p-3 rounded-lg">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Max Drawdown
                  </span>
                  <span className="text-lg font-mono font-bold text-red-400">
                    R$ {selectedSession.maxDrawdownFinancial.toFixed(2)}
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">
                    {selectedSession.maxDrawdownPoints} pts rebaixados
                  </span>
                </div>

                <div className="bg-slate-900/60 border border-slate-800 p-3 rounded-lg">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                    Total Operações
                  </span>
                  <span className="text-lg font-mono font-bold text-slate-100">{selectedSession.totalTrades}</span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">
                    {selectedSession.totalTicks.toLocaleString('pt-BR')} ticks lidos
                  </span>
                </div>
              </div>

              {/* Isolamento de PnL por Magic / Robô na Sessão de Replay */}
              {(() => {
                if (!selectedSession.orders || selectedSession.orders.length === 0) return null;
                const map = new Map<number, { magic: number; name: string; trades: number; wins: number; pnl: number; pts: number }>();
                for (const ord of selectedSession.orders) {
                  const m = ord.magicNumber || 102030;
                  const cur = map.get(m) || { magic: m, name: resolveRobotLabel(m), trades: 0, wins: 0, pnl: 0, pts: 0 };
                  cur.trades++;
                  const fin = ord.financialResult || 0;
                  const pts = ord.pointsResult || 0;
                  if (fin > 0) cur.wins++;
                  cur.pnl += fin;
                  cur.pts += pts;
                  map.set(m, cur);
                }
                const magicList = Array.from(map.values()).sort((a, b) => b.pnl - a.pnl);
                return (
                  <div className="bg-slate-900/40 border border-slate-800 p-2.5 rounded-lg">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5 flex items-center gap-1.5">
                      <Bot className="w-3.5 h-3.5 text-indigo-400" />
                      Resultado Contábil Isolado por Robô (Magic)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {magicList.map((item) => {
                        const isWin = item.pnl >= 0;
                        const wr = item.trades > 0 ? ((item.wins / item.trades) * 100).toFixed(0) : '0';
                        return (
                          <div key={item.magic} className="bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5 rounded flex items-center justify-between text-[11px] font-mono">
                            <div className="truncate max-w-[150px]">
                              <span className="font-semibold text-slate-200 block truncate" title={item.name}>{item.name}</span>
                              <span className="text-[9px] text-slate-500 font-sans">{item.trades} trade(s) · {wr}% win</span>
                            </div>
                            <div className="text-right shrink-0">
                              <span className={`font-bold block ${isWin ? 'text-emerald-400' : 'text-red-400'}`}>
                                {isWin ? '+' : ''}R$ {item.pnl.toFixed(2)}
                              </span>
                              <span className="text-[9px] text-slate-400 block">
                                {item.pts > 0 ? '+' : ''}{item.pts.toFixed(1)} pts
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Tabela de Ordens da Sessão */}
              <div className="flex-1 flex flex-col min-h-[220px] bg-slate-900/50 border border-slate-800 rounded-lg overflow-hidden">
                <div className="px-3 py-2 border-b border-slate-800 bg-slate-900/80 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <BarChart2 className="w-3.5 h-3.5 text-indigo-400" />
                    Trilha de Ordens Desta Sessão ({(selectedSession.orders || []).length})
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto">
                  {(!selectedSession.orders || selectedSession.orders.length === 0) ? (
                    <div className="p-8 text-center text-slate-500 text-xs">
                      Nenhuma operação executada nesta rodada de replay (ou executada com modo OPERA pausado).
                    </div>
                  ) : (
                    <table className="w-full text-left text-[11px] font-mono">
                      <thead className="bg-slate-950/80 text-slate-400 sticky top-0 border-b border-slate-800">
                        <tr>
                          <th className="px-3 py-1.5 font-semibold">Hora</th>
                          <th className="px-3 py-1.5 font-semibold">Robô (Magic)</th>
                          <th className="px-3 py-1.5 font-semibold">Lado</th>
                          <th className="px-3 py-1.5 font-semibold">Entrada</th>
                          <th className="px-3 py-1.5 font-semibold">Saída</th>
                          <th className="px-3 py-1.5 font-semibold">Motivo</th>
                          <th className="px-3 py-1.5 font-semibold text-right">Pontos</th>
                          <th className="px-3 py-1.5 font-semibold text-right">Resultado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/40">
                        {selectedSession.orders.map((ord, idx) => {
                          const isWin = (ord.financialResult || 0) > 0;
                          const isLoss = (ord.financialResult || 0) < 0;
                          return (
                            <tr key={ord.id || idx} className="hover:bg-slate-800/30 transition-colors">
                              <td className="px-3 py-1 text-slate-400">{ord.timeStr || '--:--:--'}</td>
                              <td className="px-3 py-1">
                                <span className="text-[10px] text-slate-300 font-mono bg-slate-800/80 px-1.5 py-0.5 rounded border border-slate-700/60 truncate max-w-[140px] inline-block" title={resolveRobotLabel(ord.magicNumber)}>
                                  {resolveRobotLabel(ord.magicNumber)}
                                </span>
                              </td>
                              <td className="px-3 py-1">
                                <span
                                  className={`px-1.5 py-0.2 rounded font-bold text-[10px] ${ord.type === 'BUY'
                                      ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-800/60'
                                      : 'bg-red-950/80 text-red-300 border border-red-800/60'
                                    }`}
                                >
                                  {ord.type}
                                </span>
                              </td>
                              <td className="px-3 py-1 text-slate-200">{ord.entryPrice}</td>
                              <td className="px-3 py-1 text-slate-200">{ord.exitPrice || '-'}</td>
                              <td className="px-3 py-1 text-slate-400">{ord.exitReason || ord.status}</td>
                              <td className={`px-3 py-1 text-right font-bold ${isWin ? 'text-emerald-400' : isLoss ? 'text-red-400' : 'text-slate-400'}`}>
                                {ord.pointsResult ? `${ord.pointsResult > 0 ? '+' : ''}${ord.pointsResult}` : '0'}
                              </td>
                              <td className={`px-3 py-1 text-right font-bold ${isWin ? 'text-emerald-400' : isLoss ? 'text-red-400' : 'text-slate-400'}`}>
                                {ord.financialResult !== undefined
                                  ? `R$ ${ord.financialResult > 0 ? '+' : ''}${ord.financialResult.toFixed(2)}`
                                  : '-'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
