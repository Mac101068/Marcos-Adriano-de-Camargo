import { AssetKey } from './trading';

export type StrategyExecutionMode = 'SIMULADO' | 'AO_VIVO';

export interface StrategyCustomParams {
  contracts?: number;
  boxSizeR?: number;
  boxPoints?: number;
  stopLossPoints?: number;
  takeProfitPoints?: number;
  breakevenTriggerPoints?: number;
  breakevenOffsetPoints?: number;
  trailingActivationPoints?: number;
  trailingDistancePoints?: number;
  pullbackPoints?: number;
  scalpTargetPoints?: number;
  scalpStopPoints?: number;
  trendLookback?: number;
  trailingStopPoints?: number;
  maxPyramids?: number;
  minDeltaThreshold?: number;
}

export interface AssetStrategyState {
  id: string;
  name: string;
  scaleLabel?: string;
  isActive: boolean;
  isHedged: boolean;
  pnl: number;
  trades: number;
  magic: number;
  description: string;
  customParams?: StrategyCustomParams;
}

export const DEFAULT_STRATEGIES_BY_ASSET: Record<AssetKey, AssetStrategyState[]> = {
  WIN: [
    {
      id: 'strat-win-mother',
      name: 'Robô Mãe Fluxo 15R (Principal)',
      scaleLabel: '15R',
      isActive: true,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 102030,
      description: 'Validada IS+OOS: Renko 15R (75 pts), entrada limitada 50% do box, SL 115 / TP 225, filtro de tendência de fluxo 20b e StoplossGuard (2 stops -> 20 min).',
      customParams: {
        contracts: 1,
        boxSizeR: 15,
        boxPoints: 75,
        stopLossPoints: 115,
        takeProfitPoints: 225,
        breakevenTriggerPoints: 0,
        breakevenOffsetPoints: 5,
        trailingActivationPoints: 0,
        trailingDistancePoints: 75,
        maxPyramids: 1,
      },
    },
    {
      id: 'strat-win-absorcao-vwap',
      name: 'Absorção VWAP 15R (E6)',
      scaleLabel: '15R',
      isActive: true,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 207001,
      description: 'Estratégia complementar (contra-tendência, validada IS+OOS): absorção nas bandas ±1,5σ da VWAP com entrada limitada 50%, SL 100 pts, alvo dinâmico na VWAP e StoplossGuard isolado.',
      customParams: {
        contracts: 1,
        boxSizeR: 15,
        boxPoints: 75,
        stopLossPoints: 100,
        takeProfitPoints: 150,
        minDeltaThreshold: 300,
      },
    },
    {
      id: 'strat-win-busca-ajuste',
      name: 'Abertura → Busca ao Ajuste ±0,5% (E7)',
      scaleLabel: 'ORB 15m',
      isActive: true,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 208001,
      description: 'Marca máxima/mínima dos primeiros movimentos reais (09:01–09:15 BRT). Rompe máxima → compra até o Ajuste; rompe mínima → vende até o Ajuste, respeitando variação ±0,5%, SL cap 150–200 pts, Breakeven em 50% e máx. 1 trade/dia.',
      customParams: {
        contracts: 1,
        stopLossPoints: 200,
        takeProfitPoints: 100,
        breakevenOffsetPoints: 5,
      },
    },
    {
      id: 'strat-win-directional-buy',
      name: 'RoboCompra Direcional',
      scaleLabel: '15R',
      isActive: false,
      isHedged: true,
      pnl: 0,
      trades: 0,
      magic: 100001,
      description: 'Especialista direcional em compras sustentadas por delta positivo e absorção.',
      customParams: {
        contracts: 1,
        boxSizeR: 15,
        stopLossPoints: 200,
        takeProfitPoints: 150,
        breakevenTriggerPoints: 80,
        breakevenOffsetPoints: 10,
        trailingActivationPoints: 100,
        trailingDistancePoints: 60,
      },
    },
    {
      id: 'strat-win-directional-sell',
      name: 'RoboVenda Direcional',
      scaleLabel: '15R',
      isActive: false,
      isHedged: true,
      pnl: 0,
      trades: 0,
      magic: 100002,
      description: 'Especialista direcional em vendas com agressão e pressão vendedora.',
      customParams: {
        contracts: 1,
        boxSizeR: 15,
        stopLossPoints: 200,
        takeProfitPoints: 150,
        breakevenTriggerPoints: 80,
        breakevenOffsetPoints: 10,
        trailingActivationPoints: 100,
        trailingDistancePoints: 60,
      },
    },
    {
      id: 'strat-win-10r-pyramid',
      name: 'Pirâmide de Fluxo',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 201001,
      description: 'Confluência institucional de delta e agressão com avanço piramidal.',
      customParams: {
        contracts: 1,
        boxSizeR: 10,
        maxPyramids: 3,
        scalpTargetPoints: 50,
        stopLossPoints: 100,
        takeProfitPoints: 200,
        breakevenTriggerPoints: 50,
        breakevenOffsetPoints: 10,
        trailingActivationPoints: 60,
        trailingDistancePoints: 50,
      },
    },
    {
      id: 'strat-win-retest',
      name: 'Pullback & Reteste',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 204001,
      description: 'Entrada no recuo técnico sustentado por Score anti-clímax 4..6.',
      customParams: {
        contracts: 1,
        boxSizeR: 10,
        pullbackPoints: 25,
        scalpStopPoints: 50,
        scalpTargetPoints: 100,
        stopLossPoints: 50,
        takeProfitPoints: 100,
        breakevenTriggerPoints: 40,
        breakevenOffsetPoints: 10,
      },
    },
    {
      id: 'strat-win-scalper',
      name: 'Scalper Rápido',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 205001,
      description: 'Disparos rápidos com alvo curto e stop cirúrgico na microestrutura.',
      customParams: {
        contracts: 1,
        boxSizeR: 10,
        scalpTargetPoints: 75,
        scalpStopPoints: 75,
        stopLossPoints: 75,
        takeProfitPoints: 75,
        breakevenTriggerPoints: 35,
        breakevenOffsetPoints: 5,
        trailingActivationPoints: 40,
        trailingDistancePoints: 20,
      },
    },
    {
      id: 'strat-win-trend',
      name: 'Trend Follower',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 206001,
      description: 'Filtro de tendência contínua do fluxo institucional (Lookback 20).',
      customParams: {
        contracts: 1,
        boxSizeR: 10,
        trendLookback: 20,
        trailingStopPoints: 50,
        stopLossPoints: 100,
        takeProfitPoints: 300,
        breakevenTriggerPoints: 80,
        breakevenOffsetPoints: 20,
        trailingActivationPoints: 80,
        trailingDistancePoints: 50,
      },
    },
  ],
  WDO: [
    {
      id: 'strat-wdo-mother',
      name: 'Robô Mãe Fluxo (Principal)',
      scaleLabel: '2.5R',
      isActive: true,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 150201,
      description: 'Motor Renko Principal no Mini-Dólar com avanço de fluxo contínuo.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        stopLossPoints: 5.0,
        takeProfitPoints: 10.0,
        breakevenTriggerPoints: 3.0,
        breakevenOffsetPoints: 1.0,
        trailingActivationPoints: 4.0,
        trailingDistancePoints: 2.5,
        maxPyramids: 3,
      },
    },
    {
      id: 'strat-wdo-absorcao-vwap',
      name: 'Absorção VWAP 2.5R (E6)',
      scaleLabel: '2.5R',
      isActive: true,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 207002,
      description: 'Estratégia complementar calibrada em fita real WDO: absorção nas bandas ±1,5σ da VWAP com entrada limitada 50%, SL 12 pts, alvo dinâmico na VWAP e StoplossGuard isolado.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        boxPoints: 2.5,
        stopLossPoints: 12.0,
        takeProfitPoints: 15.0,
        minDeltaThreshold: 300,
      },
    },
    {
      id: 'strat-wdo-busca-ajuste',
      name: 'Abertura → Busca ao Ajuste ±0,5% (E7)',
      scaleLabel: 'ORB 15m',
      isActive: true,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 208002,
      description: 'Marca máxima/mínima dos primeiros movimentos reais (09:01–09:15 BRT). Rompe máxima → compra até o Ajuste; rompe mínima → vende até o Ajuste, respeitando teto ±0,5%, SL cap 8–14 pts, Breakeven em 50% e máx. 1 trade/dia.',
      customParams: {
        contracts: 1,
        stopLossPoints: 14.0,
        takeProfitPoints: 4.0,
        breakevenOffsetPoints: 0.5,
      },
    },
    {
      id: 'strat-wdo-directional-buy',
      name: 'RoboCompra Direcional',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: true,
      pnl: 0,
      trades: 0,
      magic: 100001,
      description: 'Operações exclusivas de compra no Mini-Dólar.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        stopLossPoints: 4.0,
        takeProfitPoints: 8.0,
        breakevenTriggerPoints: 5.0,
        breakevenOffsetPoints: 1.0,
        trailingActivationPoints: 6.0,
        trailingDistancePoints: 3.0,
      },
    },
    {
      id: 'strat-wdo-directional-sell',
      name: 'RoboVenda Direcional',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: true,
      pnl: 0,
      trades: 0,
      magic: 100002,
      description: 'Operações exclusivas de venda no Mini-Dólar.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        stopLossPoints: 4.0,
        takeProfitPoints: 8.0,
        breakevenTriggerPoints: 5.0,
        breakevenOffsetPoints: 1.0,
        trailingActivationPoints: 6.0,
        trailingDistancePoints: 3.0,
      },
    },
    {
      id: 'strat-wdo-2.5r-pyramid',
      name: 'Pirâmide de Fluxo',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 201002,
      description: 'Pirâmide com delta micro no Mini-Dólar (Box 2,5 pts).',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        maxPyramids: 3,
        scalpTargetPoints: 2.5,
        stopLossPoints: 5.0,
        takeProfitPoints: 10.0,
        breakevenTriggerPoints: 3.0,
        breakevenOffsetPoints: 1.0,
        trailingActivationPoints: 4.0,
        trailingDistancePoints: 2.5,
      },
    },
    {
      id: 'strat-wdo-retest',
      name: 'Reteste na Abertura',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 204002,
      description: 'Pullback calibrado na abertura do box (BOX_OPEN) com 2,5 pts de recuo.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        pullbackPoints: 2.5,
        scalpStopPoints: 2.5,
        scalpTargetPoints: 5.0,
        stopLossPoints: 2.5,
        takeProfitPoints: 5.0,
        breakevenTriggerPoints: 2.0,
        breakevenOffsetPoints: 0.5,
      },
    },
    {
      id: 'strat-wdo-scalper',
      name: 'Scalper Micro',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 205002,
      description: 'Scalper de 5,0 pts com stop cirúrgico de 2,5 pts.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        scalpTargetPoints: 5.0,
        scalpStopPoints: 2.5,
        stopLossPoints: 2.5,
        takeProfitPoints: 5.0,
        breakevenTriggerPoints: 2.0,
        breakevenOffsetPoints: 0.5,
      },
    },
    {
      id: 'strat-wdo-trend',
      name: 'Trend Flow',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 206002,
      description: 'Acompanhamento de tendência com absorção passiva no book.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        trendLookback: 20,
        trailingStopPoints: 2.5,
        stopLossPoints: 5.0,
        takeProfitPoints: 15.0,
        breakevenTriggerPoints: 4.0,
        breakevenOffsetPoints: 1.0,
        trailingActivationPoints: 4.0,
        trailingDistancePoints: 2.5,
      },
    },
  ],
  BIT: [
    {
      id: 'strat-bit-mother',
      name: 'Robô Mãe Fluxo (Principal)',
      scaleLabel: '100R',
      isActive: true,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 102030,
      description: 'Motor Renko Principal no Bitcoin B3 com box de 100 pts.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        stopLossPoints: 200,
        takeProfitPoints: 500,
        breakevenTriggerPoints: 150,
        breakevenOffsetPoints: 50,
        trailingActivationPoints: 200,
        trailingDistancePoints: 100,
        maxPyramids: 3,
      },
    },
    {
      id: 'strat-bit-absorcao-vwap',
      name: 'Absorção VWAP 100R (E6)',
      scaleLabel: '100R',
      isActive: true,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 207003,
      description: 'Estratégia complementar calibrada em fita real BIT (BITX/BITZ): absorção nas bandas ±1,8σ da VWAP com entrada limitada 50%, SL 300 pts, alvo dinâmico na VWAP e StoplossGuard isolado.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        boxPoints: 100,
        stopLossPoints: 300,
        takeProfitPoints: 500,
        minDeltaThreshold: 35,
      },
    },
    {
      id: 'strat-bit-busca-ajuste',
      name: 'Abertura → Busca ao Ajuste ±0,5% (E7)',
      scaleLabel: 'ORB 15m',
      isActive: true,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 208003,
      description: 'Marca máxima/mínima dos primeiros movimentos reais (09:01–09:15 BRT). Rompe máxima → compra até o Ajuste; rompe mínima → vende até o Ajuste, respeitando teto ±0,5%, SL cap 250–300 pts, Breakeven em 50% e máx. 1 trade/dia.',
      customParams: {
        contracts: 1,
        stopLossPoints: 300,
        takeProfitPoints: 150,
        breakevenOffsetPoints: 20,
      },
    },
    {
      id: 'strat-bit-directional-buy',
      name: 'RoboCompra Direcional',
      scaleLabel: '100R',
      isActive: false,
      isHedged: true,
      pnl: 0,
      trades: 0,
      magic: 100001,
      description: 'Operações direcionais de compra no Bitcoin B3.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        stopLossPoints: 200,
        takeProfitPoints: 400,
        breakevenTriggerPoints: 150,
        breakevenOffsetPoints: 50,
        trailingActivationPoints: 200,
        trailingDistancePoints: 100,
      },
    },
    {
      id: 'strat-bit-directional-sell',
      name: 'RoboVenda Direcional',
      scaleLabel: '100R',
      isActive: false,
      isHedged: true,
      pnl: 0,
      trades: 0,
      magic: 100002,
      description: 'Operações direcionais de venda no Bitcoin B3.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        stopLossPoints: 200,
        takeProfitPoints: 400,
        breakevenTriggerPoints: 150,
        breakevenOffsetPoints: 50,
        trailingActivationPoints: 200,
        trailingDistancePoints: 100,
      },
    },
    {
      id: 'strat-bit-100r-pyramid',
      name: 'Fluxo & Volatilidade',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 201003,
      description: 'Pioneiro em Bitcoin B3 com box de 100 pts e detecção de agressão.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        maxPyramids: 3,
        scalpTargetPoints: 200,
        stopLossPoints: 200,
        takeProfitPoints: 400,
        breakevenTriggerPoints: 150,
        breakevenOffsetPoints: 50,
        trailingActivationPoints: 200,
        trailingDistancePoints: 100,
      },
    },
    {
      id: 'strat-bit-retest',
      name: 'Reteste Bitcoin',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 204003,
      description: 'Reteste em suporte/resistência com recuo de 50 pts.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        pullbackPoints: 50,
        scalpStopPoints: 200,
        scalpTargetPoints: 400,
        stopLossPoints: 200,
        takeProfitPoints: 400,
        breakevenTriggerPoints: 150,
        breakevenOffsetPoints: 50,
      },
    },
    {
      id: 'strat-bit-scalper',
      name: 'Scalper Momentum',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 205003,
      description: 'Exploração de explosões de momentum com alvo de 200 pts.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        scalpTargetPoints: 200,
        scalpStopPoints: 200,
        stopLossPoints: 200,
        takeProfitPoints: 200,
        breakevenTriggerPoints: 100,
        breakevenOffsetPoints: 25,
      },
    },
    {
      id: 'strat-bit-trend',
      name: 'Trend Institucional',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 206003,
      description: 'Condução de tendência ampla com trailing stop estendido.',
      customParams: {
        contracts: 1,
        boxSizeR: 5,
        trendLookback: 20,
        trailingStopPoints: 100,
        stopLossPoints: 200,
        takeProfitPoints: 600,
        breakevenTriggerPoints: 200,
        breakevenOffsetPoints: 50,
        trailingActivationPoints: 250,
        trailingDistancePoints: 100,
      },
    },
  ],
};

const STORAGE_KEY_V2 = 'fluxo_asset_strategies_state_v2';
const STORAGE_KEY_V1 = 'fluxo_asset_strategies_state_v1';
const DIRECTIONAL_MIGRATION_KEY = 'fluxo_directional_symmetry_v1';

export function loadStoredAssetStrategies(): Record<AssetKey, AssetStrategyState[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_V2) || localStorage.getItem(STORAGE_KEY_V1);
    if (!raw) return DEFAULT_STRATEGIES_BY_ASSET;
    const parsed = JSON.parse(raw);
    const needsDirectionalMigration = !localStorage.getItem(DIRECTIONAL_MIGRATION_KEY);
    const result: Record<AssetKey, AssetStrategyState[]> = {
      WIN: [...DEFAULT_STRATEGIES_BY_ASSET.WIN],
      WDO: [...DEFAULT_STRATEGIES_BY_ASSET.WDO],
      BIT: [...DEFAULT_STRATEGIES_BY_ASSET.BIT],
    };

    (['WIN', 'WDO', 'BIT'] as AssetKey[]).forEach((assetId) => {
      if (Array.isArray(parsed[assetId]) && parsed[assetId].length > 0) {
        // Mapeia garantindo atualização dos magics corretos e mesclando customParams
        result[assetId] = DEFAULT_STRATEGIES_BY_ASSET[assetId].map((defStrat) => {
          const stored = parsed[assetId].find((s: any) => s.id === defStrat.id);
          if (!stored) return defStrat;
          const mergedParams: StrategyCustomParams = {
            ...defStrat.customParams,
            ...(stored.customParams || {}),
          };
          // Migração única dos defaults antigos: alinha SL=80→200 no WIN direcional e trailing 4/2→6/3 no WDO direcional
          if (needsDirectionalMigration) {
            if (
              assetId === 'WIN' &&
              (defStrat.id === 'strat-win-directional-buy' || defStrat.id === 'strat-win-directional-sell') &&
              mergedParams.stopLossPoints === 80
            ) {
              mergedParams.stopLossPoints = 200;
              if (mergedParams.trailingActivationPoints === 70) mergedParams.trailingActivationPoints = 100;
              if (mergedParams.trailingDistancePoints === 40) mergedParams.trailingDistancePoints = 60;
              if (mergedParams.breakevenTriggerPoints === 50) mergedParams.breakevenTriggerPoints = 80;
            }
            if (
              assetId === 'WDO' &&
              (defStrat.id === 'strat-wdo-directional-buy' || defStrat.id === 'strat-wdo-directional-sell') &&
              mergedParams.trailingActivationPoints === 4.0 &&
              mergedParams.trailingDistancePoints === 2.0
            ) {
              mergedParams.trailingActivationPoints = 6.0;
              mergedParams.trailingDistancePoints = 3.0;
              if (mergedParams.breakevenTriggerPoints === 3.0) mergedParams.breakevenTriggerPoints = 5.0;
            }
          }
          return {
            ...defStrat,
            isActive: stored.isActive === true,
            isHedged: stored.isHedged === true,
            pnl: typeof stored.pnl === 'number' ? stored.pnl : 0,
            trades: typeof stored.trades === 'number' ? stored.trades : 0,
            magic: defStrat.magic, // Garante os novos magics 201xxx..206xxx
            customParams: mergedParams,
          };
        });
      }
    });
    if (needsDirectionalMigration) {
      try {
        localStorage.setItem(DIRECTIONAL_MIGRATION_KEY, '1');
        localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(result));
      } catch { }
    }
    return result;
  } catch {
    return DEFAULT_STRATEGIES_BY_ASSET;
  }
}

export function saveStoredAssetStrategies(state: Record<AssetKey, AssetStrategyState[]>): void {
  try {
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(state));
  } catch { }
}

/**
 * Verifica se uma ordem ou posição pertence a uma estratégia específica.
 * Considera os magics equivalentes do Robô Mãe por ativo (ex: 150201 / 102030 para WDO).
 */
export function isOrderMatchingStrategy(
  magic: number | undefined | null,
  strategy: AssetStrategyState,
  assetKey: AssetKey
): boolean {
  if (!magic) return false;
  const m = Number(magic);
  if (m === strategy.magic) return true;
  // Equivalência do Robô Mãe
  if (strategy.magic === 102030 || strategy.id.includes('mother')) {
    if (m === 102030) return true;
    if (assetKey === 'WIN' && m === 150101) return true;
    if (assetKey === 'WDO' && m === 150201) return true;
    if (assetKey === 'BIT' && m === 150301) return true;
  }
  return false;
}
