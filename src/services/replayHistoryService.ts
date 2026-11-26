import { TradeOrder } from '../types/trading';
import { AssetId, ASSETS } from '../assets/assetRegistry';

export interface ReplaySessionRecord {
  id: string;
  timestamp: number;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM:SS
  assetId: AssetId;
  symbol: string;
  strategyName: string;
  strategyMode: string;
  entryTriggerType: string;
  pullbackTarget?: string;
  pullbackCustomPoints?: number;
  antiClimaxFilterEnabled?: boolean;
  boxPoints: number;
  totalTicks: number;
  totalTrades: number;
  wins: number;
  losses: number;
  flips: number;
  winRate: number; // 0..100
  profitFactor: number;
  totalPoints: number;
  totalFinancial: number; // R$
  maxDrawdownPoints: number;
  maxDrawdownFinancial: number; // R$
  orders: TradeOrder[];
}

const STORAGE_KEY_REPLAY_HISTORY = 'fluxo_replay_sessions_history_v1';
const MAX_SESSIONS = 50;

export class ReplayHistoryService {
  /**
   * Obtém todas as sessões de replay gravadas (mais recentes primeiro).
   */
  public static getSessions(assetFilter?: AssetId): ReplaySessionRecord[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_REPLAY_HISTORY);
      if (raw) {
        const parsed: ReplaySessionRecord[] = JSON.parse(raw);
        if (assetFilter) {
          return parsed.filter((s) => s.assetId === assetFilter);
        }
        return parsed;
      }
    } catch (e) {
      console.warn('Erro ao carregar histórico de sessões de replay:', e);
    }
    return [];
  }

  /**
   * Registra uma sessão concluída de replay.
   */
  public static saveSession(session: Omit<ReplaySessionRecord, 'id' | 'timestamp' | 'dateStr' | 'timeStr'>): ReplaySessionRecord {
    const now = new Date();
    const id = `replay-session-${Date.now()}`;
    const dateStr = now.toISOString().split('T')[0];
    const timeStr = now.toTimeString().split(' ')[0];

    const record: ReplaySessionRecord = {
      ...session,
      id,
      timestamp: Date.now(),
      dateStr,
      timeStr,
    };

    try {
      const existing = this.getSessions();
      // Não duplica se o último foi gravado há menos de 3 segundos com o mesmo PnL e trades
      if (existing.length > 0) {
        const last = existing[0];
        if (
          last.assetId === record.assetId &&
          last.totalTrades === record.totalTrades &&
          Math.abs(last.totalFinancial - record.totalFinancial) < 0.01 &&
          Date.now() - last.timestamp < 3000
        ) {
          return last;
        }
      }

      existing.unshift(record);
      if (existing.length > MAX_SESSIONS) {
        existing.pop();
      }
      localStorage.setItem(STORAGE_KEY_REPLAY_HISTORY, JSON.stringify(existing));
    } catch (e) {
      console.error('Erro ao salvar sessão de replay no histórico:', e);
    }

    return record;
  }

  /**
   * Exclui uma sessão específica.
   */
  public static deleteSession(id: string): void {
    try {
      const existing = this.getSessions().filter((s) => s.id !== id);
      localStorage.setItem(STORAGE_KEY_REPLAY_HISTORY, JSON.stringify(existing));
    } catch (e) {
      console.error('Erro ao excluir sessão do histórico:', e);
    }
  }

  /**
   * Limpa todo o histórico de sessões.
   */
  public static clearAll(): void {
    try {
      localStorage.removeItem(STORAGE_KEY_REPLAY_HISTORY);
    } catch (e) {
      console.error('Erro ao limpar histórico de replay:', e);
    }
  }

  /**
   * Calcula métricas agregadas de uma lista de ordens fechadas de replay.
   */
  public static computeMetrics(orders: TradeOrder[], assetId: AssetId): {
    totalTrades: number;
    wins: number;
    losses: number;
    flips: number;
    winRate: number;
    profitFactor: number;
    totalPoints: number;
    totalFinancial: number;
    maxDrawdownPoints: number;
    maxDrawdownFinancial: number;
  } {
    const closed = orders.filter((o) => o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT');
    if (closed.length === 0) {
      return {
        totalTrades: 0,
        wins: 0,
        losses: 0,
        flips: 0,
        winRate: 0,
        profitFactor: 0,
        totalPoints: 0,
        totalFinancial: 0,
        maxDrawdownPoints: 0,
        maxDrawdownFinancial: 0,
      };
    }

    let wins = 0;
    let losses = 0;
    let flips = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let totalPts = 0;
    let totalFin = 0;

    let peakFin = 0;
    let maxDdFin = 0;
    let peakPts = 0;
    let maxDdPts = 0;

    let runningFin = 0;
    let runningPts = 0;

    for (const o of closed) {
      const fin = o.financialResult || 0;
      const pts = o.pointsResult || 0;

      totalFin += fin;
      totalPts += pts;

      runningFin += fin;
      runningPts += pts;

      if (runningFin > peakFin) peakFin = runningFin;
      const ddFin = peakFin - runningFin;
      if (ddFin > maxDdFin) maxDdFin = ddFin;

      if (runningPts > peakPts) peakPts = runningPts;
      const ddPts = peakPts - runningPts;
      if (ddPts > maxDdPts) maxDdPts = ddPts;

      if (fin > 0) {
        wins++;
        grossProfit += fin;
      } else if (fin < 0) {
        losses++;
        grossLoss += Math.abs(fin);
      } else {
        flips++;
      }
    }

    const pf = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? 99.9 : 0);
    const wr = closed.length > 0 ? (wins / closed.length) * 100 : 0;

    return {
      totalTrades: closed.length,
      wins,
      losses,
      flips,
      winRate: Math.round(wr * 10) / 10,
      profitFactor: Math.round(pf * 100) / 100,
      totalPoints: Math.round(totalPts * 10) / 10,
      totalFinancial: Math.round(totalFin * 100) / 100,
      maxDrawdownPoints: Math.round(maxDdPts * 10) / 10,
      maxDrawdownFinancial: Math.round(maxDdFin * 100) / 100,
    };
  }
}
