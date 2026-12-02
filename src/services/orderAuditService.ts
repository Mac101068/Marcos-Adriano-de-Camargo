import { TradeOrder, OrderAuditEvent, IntradayAuditSummary } from '../types/trading';
import { ASSETS, AssetSpec, DEFAULT_ASSET_ID, isStaleOrderPrice, isOrderForAsset, type AssetId } from '../assets/assetRegistry';

/**
 * Prefixo-base do livro de auditoria. Desde a Fase 2 cada ativo tem o SEU livro
 * (`..._v3_WIN`, `..._v3_WDO`): um livro único misturando WIN (R$ 0,20/pt) e WDO (R$ 0,10/pt)
 * daria PnL e curva de patrimônio sem sentido. A migração de seleção
 * (assets/assetSelectionMigration.ts) copia o conteúdo legado para `..._WIN` sem apagar nada.
 */
export const AUDIT_STORAGE_KEY = 'fluxo_renko_intraday_audit_v3';

/** Chave do livro de auditoria de um ativo. Exportada para as migrações lerem as mesmas chaves. */
export function auditKeyForAsset(assetId: AssetId): string {
  return `${AUDIT_STORAGE_KEY}_${assetId}`;
}

export class OrderAuditService {
  /**
   * Cria um registro de evento de auditoria com timestamp
   */
  static createEvent(
    action: OrderAuditEvent['action'],
    title: string,
    details: string,
    price?: number,
    contracts?: number,
    delta?: number
  ): OrderAuditEvent {
    const now = Date.now();
    return {
      id: `evt-${now}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: now,
      timeStr: new Date(now).toTimeString().split(' ')[0],
      action,
      title,
      details,
      price,
      contracts,
      delta,
    };
  }

  /**
   * Salva a lista de ordens do pregão atual no LocalStorage, no livro DO ATIVO informado.
   * Filtro rigoroso: salva exclusivamente ordens reais/DEMO do MT5, nunca ordens de replay.
   */
  static saveIntradayOrders(orders: TradeOrder[], assetId: AssetId = DEFAULT_ASSET_ID): void {
    try {
      const spec = ASSETS[assetId];
      // Isola 100% o livro real: ordens de replay nunca entram no histórico intraday do ativo
      const realOnly = orders.filter((o) => !o.is_replay && o.session_type !== 'REPLAY');
      const safeOrders = spec ? realOnly.filter((o) => isOrderForAsset(o, spec)) : realOnly;
      localStorage.setItem(auditKeyForAsset(assetId), JSON.stringify(safeOrders));
    } catch {
      // Ignora erro de quota em navegadores restritos
    }
  }

  /**
   * Recupera a lista de ordens do pregão salvas
   * @param asset ativo corrente — decide QUAL livro é lido e qual é a régua de "ordem velha",
   *              que é o preço de referência DELE, nunca um número soldado (com 128.500 fixo,
   *              qualquer ordem legítima de WDO sumia).
   */
  static loadIntradayOrders(asset: AssetSpec = ASSETS[DEFAULT_ASSET_ID]): TradeOrder[] | null {
    try {
      const key = auditKeyForAsset(asset.id);
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as TradeOrder[];
        if (Array.isArray(parsed)) {
          // Purga ordens mock hardcoded antigas de demonstração, ordens de replay e ordens de OUTROS ativos
          const clean = parsed.filter((o) => {
            const id = o.id || '';
            const isMock =
              id.startsWith('ord-mother-') ||
              id.startsWith('ord-pyramid-') ||
              id.startsWith('ord-pyr-') ||
              id.startsWith('init-ord-') ||
              id.startsWith('demo-');
            const isReplay = Boolean(o.is_replay || o.session_type === 'REPLAY');
            return !isMock && !isReplay && isOrderForAsset(o, asset);
          });
          // Sanitiza ordens abertas longe demais do preço de referência do ativo
          const sanitized = clean.map((o) => {
            if (o.status === 'OPEN' && isStaleOrderPrice(o.entryPrice, asset)) {
              return {
                ...o,
                status: 'CLOSED_MANUAL' as const,
                exitPrice: o.entryPrice,
                exitReason: 'MANUAL' as const,
              };
            }
            return o;
          });

          // Se a lista foi limpa ou higienizada, regrava no storage para não manter lixo em disco
          if (clean.length !== parsed.length) {
            localStorage.setItem(key, JSON.stringify(sanitized));
          }

          return sanitized;
        }
      }
    } catch {
      // Fallback
    }
    return null;
  }

  /**
   * Purgar ordens fantasmas e ordens abertas órfãs salvas em qualquer ativo do storage.
   * Chamado no boot do sistema para garantir que a tela comece 100% zerada de posições zumbis.
   */
  static purgeOrphanOpenOrders(): void {
    // Migração de chave legada ..._BTC para ..._BTCBR
    try {
      const btcKey = `${AUDIT_STORAGE_KEY}_BTC`;
      const btcbrKey = `${AUDIT_STORAGE_KEY}_BTCBR`;
      const btcRaw = localStorage.getItem(btcKey);
      if (btcRaw) {
        if (!localStorage.getItem(btcbrKey)) {
          localStorage.setItem(btcbrKey, btcRaw);
        }
        localStorage.removeItem(btcKey);
      }
    } catch {}
    const assets: AssetId[] = ['WIN', 'WDO', 'BTCBR'];
    for (const assetId of assets) {
      try {
        const key = auditKeyForAsset(assetId);
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as TradeOrder[];
          if (Array.isArray(parsed)) {
            // Remove completamente ordens mock, ordens de replay e posições que ficaram presas como OPEN / PENDING_LIMIT
            const clean = parsed.filter((o) => {
              const id = o.id || '';
              const isMock =
                id.startsWith('ord-mother-') ||
                id.startsWith('ord-pyramid-') ||
                id.startsWith('ord-pyr-') ||
                id.startsWith('init-ord-') ||
                id.startsWith('demo-');
              const isReplay = Boolean(o.is_replay || o.session_type === 'REPLAY');
              const isOrphanOpen = o.status === 'OPEN' || o.status === 'PENDING_LIMIT';
              return !isMock && !isReplay && !isOrphanOpen;
            });

            localStorage.setItem(key, JSON.stringify(clean));
          }
        }
      } catch {
        // Ignora falhas em navegadores restritos
      }
    }

    // Purgar chave legada global
    try {
      localStorage.removeItem(AUDIT_STORAGE_KEY);
    } catch {}
  }

  /**
   * Limpa o histórico de auditoria para iniciar um novo pregão (só o livro do ativo dado —
   * zerar o WIN nunca apaga a auditoria do WDO).
   */
  static clearIntradayAudit(assetId: AssetId = DEFAULT_ASSET_ID): void {
    try {
      localStorage.removeItem(auditKeyForAsset(assetId));
    } catch {
      // Fallback
    }
  }

  /**
   * Limpa o histórico de auditoria de TODOS os ativos (usado para reset geral de testes).
   */
  static clearAllIntradayAudits(): void {
    const assets: AssetId[] = ['WIN', 'WDO', 'BTCBR'];
    for (const assetId of assets) {
      this.clearIntradayAudit(assetId);
    }
    try {
      localStorage.removeItem(AUDIT_STORAGE_KEY);
    } catch {}
  }

  /**
   * Calcula as métricas consolidadas de auditoria intraday
   */
  static computeSummary(orders: TradeOrder[]): IntradayAuditSummary {
    const totalOrdersGenerated = orders.length;
    const ordersPending = orders.filter((o) => o.status === 'PENDING_LIMIT').length;
    const ordersCancelledExpired = orders.filter((o) => o.status === 'EXPIRED_PULLBACK').length;
    const ordersRejected = orders.filter((o) => o.status === 'REJECTED').length;
    const ordersExecuted = totalOrdersGenerated - ordersPending - ordersCancelledExpired - ordersRejected;

    const closed = orders.filter((o) =>
      ['CLOSED_PROFIT', 'CLOSED_LOSS', 'CLOSED_MANUAL'].includes(o.status)
    );

    let netFinancial = 0;
    let totalPoints = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let winningOrders = 0;
    let losingOrders = 0;
    let breakevenOrders = 0;
    let partialExitsExecuted = 0;
    let totalPartialProfit = 0;
    let maxWinningTrade = 0;
    let maxLosingTrade = 0;

    // Inclui ordens fechadas
    closed.forEach((o) => {
      const fin = o.financialResult || 0;
      const pts = o.pointsResult || 0;

      netFinancial += fin;
      totalPoints += pts;

      if (o.partialExecuted) {
        partialExitsExecuted++;
        totalPartialProfit += o.partialFinancial || 0;
      }

      if (fin > 0) {
        winningOrders++;
        grossProfit += fin;
        if (fin > maxWinningTrade) maxWinningTrade = fin;
      } else if (fin < 0) {
        losingOrders++;
        grossLoss += Math.abs(fin);
        if (Math.abs(fin) > maxLosingTrade) maxLosingTrade = Math.abs(fin);
      } else {
        breakevenOrders++;
      }
    });

    const executionRate =
      totalOrdersGenerated > 0 ? (ordersExecuted / totalOrdersGenerated) * 100 : 0;

    const totalDecided = winningOrders + losingOrders;
    const winRate = totalDecided > 0 ? (winningOrders / totalDecided) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;

    return {
      totalOrdersGenerated,
      ordersExecuted,
      ordersPending,
      ordersCancelledExpired,
      ordersRejected,
      ordersClosed: closed.length,
      winningOrders,
      losingOrders,
      breakevenOrders,
      executionRate,
      winRate,
      netFinancial,
      totalPoints,
      profitFactor,
      partialExitsExecuted,
      totalPartialProfit,
      maxWinningTrade,
      maxLosingTrade,
    };
  }

  /**
   * Exporta a auditoria completa para CSV com delimitador ';' e BOM UTF-8 (compatível 100% com Excel e Planilhas Google no Brasil)
   */
  static exportToCSV(orders: TradeOrder[], assetSymbol: string = 'WIN$N', boxLabel: string = '10R'): void {
    const todayStr = new Date().toISOString().split('T')[0];
    const headers = [
      'Ticket',
      'Data/Hora Disparo',
      'Data/Hora Execução',
      'Data/Hora Saída',
      'Direção (Lado)',
      'Origem da Ordem',
      'Status Atual',
      'Contratos Iniciais',
      'Contratos Restantes',
      'Preço de Envio (Pts)',
      'Preço Executado (Pts)',
      'Preço de Saída (Pts)',
      'Resultado Pontos',
      'Resultado Financeiro (R$)',
      'Stop Loss (Pts)',
      'Take Profit (Pts)',
      'Saída Parcial?',
      'Preço Parcial (Pts)',
      'Pontos Parcial',
      'Lucro Parcial (R$)',
      'Breakeven Ativado?',
      'Motivo da Saída',
      'Gatilho de Fluxo / Convergência',
      'Eventos de Auditoria',
    ];

    const rows = orders.map((o) => {
      const isBuy = o.type === 'BUY';
      const sideStr = isBuy ? 'COMPRA' : 'VENDA';
      const sourceStr =
        o.source === 'MT5_LIVE' || o.isRealMT5
          ? 'MT5 Real B3'
          : o.source === 'MANUAL'
          ? 'Manual Terminal'
          : `Robô EA ${boxLabel} Automático`;

      const statusMap: Record<string, string> = {
        OPEN: 'ABERTO',
        PENDING_LIMIT: 'AGUARDANDO RETESTE',
        EXPIRED_PULLBACK: 'CANCELADA / EXPIRADA',
        REJECTED: 'RECUSADA (PONTE/MT5)',
        CLOSED_PROFIT: 'TAKE PROFIT',
        CLOSED_LOSS: 'STOP LOSS',
        CLOSED_MANUAL: 'ENCERRAMENTO MANUAL',
      };

      const statusStr = statusMap[o.status] || o.status;

      // Formatação numérica brasileira com vírgula para não quebrar no Excel
      const formatPtBrNum = (val?: number) => {
        if (val === undefined || val === null || isNaN(val)) return '';
        return val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      };

      const formatPtBrPts = (val?: number) => {
        if (val === undefined || val === null || isNaN(val)) return '';
        return val.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
      };

      const cleanString = (val?: string) => {
        if (!val) return '';
        return `"${val.replace(/"/g, '""')}"`;
      };

      const auditEventCount = o.auditTrail ? o.auditTrail.length : 1;

      return [
        o.ticket ? `#${o.ticket}` : o.id,
        cleanString(o.timeStr),
        cleanString(o.fillTimeStr || (o.status !== 'PENDING_LIMIT' ? o.timeStr : '')),
        cleanString(o.exitTimeStr || (o.status.startsWith('CLOSED') ? o.timeStr : '')),
        sideStr,
        sourceStr,
        statusStr,
        o.contracts,
        o.remainingContracts !== undefined ? o.remainingContracts : o.contracts,
        formatPtBrPts(o.limitPrice || o.entryPrice),
        formatPtBrPts(o.entryPrice),
        formatPtBrPts(o.exitPrice),
        formatPtBrPts(o.pointsResult),
        formatPtBrNum(o.financialResult),
        formatPtBrPts(o.stopLoss),
        formatPtBrPts(o.takeProfit),
        o.partialExecuted ? 'SIM' : 'NÃO',
        formatPtBrPts(o.partialPrice),
        formatPtBrPts(o.partialPoints),
        formatPtBrNum(o.partialFinancial),
        o.isBreakevenActive ? 'SIM' : 'NÃO',
        cleanString(o.rejectReason || o.exitReason || (o.status === 'CLOSED_PROFIT' ? 'Take Profit' : o.status === 'CLOSED_LOSS' ? 'Stop Loss' : '')),
        cleanString(o.triggerReason),
        `${auditEventCount} eventos registrados`,
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `auditoria_ordens_${assetSymbol.replace('$', '')}_${todayStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  /**
   * Gera texto sumarizado para cópia rápida na área de transferência (Diário de Bordo de Auditoria)
   */
  static generateClipboardAuditReport(orders: TradeOrder[], assetSymbol: string = 'WIN$N', boxLabel: string = '10R'): string {
    const summary = this.computeSummary(orders);
    const now = new Date();
    const dateFormatted = now.toLocaleDateString('pt-BR');
    const timeFormatted = now.toLocaleTimeString('pt-BR');

    const lines: string[] = [
      `=======================================================`,
      `📊 RELATÓRIO DE AUDITORIA INTRADAY - ${assetSymbol}`,
      `Data: ${dateFormatted} às ${timeFormatted}`,
      `Motor: Robô Fluxo & Renko ${boxLabel} B3`,
      `=======================================================`,
      ``,
      `📋 RESUMO EXECUTIVO DO PREGÃO:`,
      `• Total de Ordens Geradas: ${summary.totalOrdersGenerated}`,
      `• Ordens Efetivamente Executadas: ${summary.ordersExecuted} (${summary.executionRate.toFixed(1)}% taxa de preenchimento)`,
      `• Ordens Recusadas (Ponte/MT5): ${summary.ordersRejected || 0}`,
      `• Ordens Canceladas/Expiradas no Reteste: ${summary.ordersCancelledExpired}`,
      `• Posições Encerradas: ${summary.ordersClosed}`,
      `• Taxa de Acerto (Win Rate): ${summary.winRate.toFixed(1)}% (${summary.winningOrders}W / ${summary.losingOrders}L / ${summary.breakevenOrders}BE)`,
      `• Pontuação Total Acumulada: ${summary.totalPoints > 0 ? '+' : ''}${summary.totalPoints} pts`,
      `• Resultado Financeiro Líquido: R$ ${summary.netFinancial.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
      `• Fator de Lucro (Profit Factor): ${summary.profitFactor.toFixed(2)}`,
      `• Saídas Parciais Concretizadas: ${summary.partialExitsExecuted} (Lucro Parcial: R$ ${summary.totalPartialProfit.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})`,
      `• Melhor Operação: R$ ${summary.maxWinningTrade.toFixed(2)}`,
      `• Pior Operação: -R$ ${summary.maxLosingTrade.toFixed(2)}`,
      ``,
      `=======================================================`,
      `DETALHAMENTO DAS ORDENS AUDITADAS:`,
      `=======================================================`,
    ];

    if (orders.length === 0) {
      lines.push(`(Nenhuma ordem registrada no pregão de hoje)`);
    } else {
      orders.forEach((o, i) => {
        const ticketStr = o.ticket ? `#${o.ticket}` : `ID ${o.id.substring(0, 8)}`;
        const ptsStr = o.pointsResult !== undefined ? `${o.pointsResult > 0 ? '+' : ''}${o.pointsResult} pts` : '-';
        const finStr = o.financialResult !== undefined ? `R$ ${o.financialResult > 0 ? '+' : ''}${o.financialResult.toFixed(2)}` : '-';
        const sideStr = o.type === 'BUY' ? 'COMPRA' : 'VENDA';

        lines.push(
          `[${o.timeStr}] ${ticketStr} | ${sideStr} (${o.contracts} ctros) | Ent: ${o.entryPrice} pts | Saída: ${o.exitPrice || 'Aberta'} | PnL: ${ptsStr} (${finStr}) | Status: ${o.status}`
        );
        lines.push(`   └ Gatilho: ${o.triggerReason}`);
        if (o.partialExecuted) {
          lines.push(`   └ Parcial: +${o.partialPoints} pts (R$ ${o.partialFinancial?.toFixed(2)}) com SL no Breakeven`);
        }
      });
    }

    lines.push(``);
    lines.push(`Auditado por: Fluxo & Renko EA Engine v2.4 · MetaTrader 5 Bridge`);
    lines.push(`=======================================================`);

    return lines.join('\n');
  }
}

// Execução imediata no carregamento do bundle (garante storage higienizado antes do React montar)
if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
  try {
    OrderAuditService.purgeOrphanOpenOrders();
  } catch {}
}
