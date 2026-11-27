import { AssetKey } from './trading';

export interface StrategyCustomParams {
  pullbackPoints?: number;
  scalpTargetPoints?: number;
  scalpStopPoints?: number;
  trendLookback?: number;
  trailingStopPoints?: number;
  maxPyramids?: number;
  contracts?: number;
}

export interface AssetStrategyState {
  id: string;
  name: string;
  scaleLabel: string;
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
      id: 'strat-win-10r-pyramid',
      name: '10R Pirâmide de Fluxo',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 201001,
      description: 'Confluência institucional de delta e agressão com avanço piramidal.',
      customParams: {
        contracts: 1,
        maxPyramids: 3,
        scalpTargetPoints: 50,
      },
    },
    {
      id: 'strat-win-retest',
      name: '10R Pullback & Reteste',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 204001,
      description: 'Entrada no recuo de 25 pts sustentado por Score anti-clímax 4..6.',
      customParams: {
        contracts: 1,
        pullbackPoints: 25,
        scalpStopPoints: 50,
        scalpTargetPoints: 100,
      },
    },
    {
      id: 'strat-win-scalper',
      name: 'Scalper 10R Rápido',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 205001,
      description: 'Disparos rápidos com alvo de 50 pts e stop curto na microestrutura.',
      customParams: {
        contracts: 1,
        scalpTargetPoints: 50,
        scalpStopPoints: 50,
      },
    },
    {
      id: 'strat-win-trend',
      name: 'Trend Follower 10R',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 206001,
      description: 'Filtro de tendência contínua do fluxo institucional (Lookback 20).',
      customParams: {
        contracts: 1,
        trendLookback: 20,
        trailingStopPoints: 50,
      },
    },
  ],
  WDO: [
    {
      id: 'strat-wdo-2.5r-pyramid',
      name: '2.5R Pirâmide de Fluxo',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 201002,
      description: 'Pirâmide com delta micro no Mini-Dólar (Box 2,5 pts).',
      customParams: {
        contracts: 1,
        maxPyramids: 3,
        scalpTargetPoints: 2.5,
      },
    },
    {
      id: 'strat-wdo-retest',
      name: '2.5R Reteste na Abertura',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 204002,
      description: 'Pullback calibrado na abertura do box (BOX_OPEN) com 2,5 pts de recuo.',
      customParams: {
        contracts: 1,
        pullbackPoints: 2.5,
        scalpStopPoints: 2.5,
        scalpTargetPoints: 5.0,
      },
    },
    {
      id: 'strat-wdo-scalper',
      name: 'Scalper WDO Micro',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 205002,
      description: 'Scalper de 5,0 pts com stop cirúrgico de 2,5 pts.',
      customParams: {
        contracts: 1,
        scalpTargetPoints: 5.0,
        scalpStopPoints: 2.5,
      },
    },
    {
      id: 'strat-wdo-trend',
      name: 'Trend WDO Flow',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 206002,
      description: 'Acompanhamento de tendência com absorção passiva no book.',
      customParams: {
        contracts: 1,
        trendLookback: 20,
        trailingStopPoints: 2.5,
      },
    },
  ],
  BIT: [
    {
      id: 'strat-bit-100r-pyramid',
      name: '100R Fluxo & Volatilidade',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 201003,
      description: 'Pioneiro em Bitcoin B3 com box de 100 pts e detecção de agressão.',
      customParams: {
        contracts: 1,
        maxPyramids: 3,
        scalpTargetPoints: 200,
      },
    },
    {
      id: 'strat-bit-retest',
      name: 'Reteste 100R Bitcoin',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 204003,
      description: 'Reteste em suporte/resistência com recuo de 50 pts.',
      customParams: {
        contracts: 1,
        pullbackPoints: 50,
        scalpStopPoints: 200,
        scalpTargetPoints: 400,
      },
    },
    {
      id: 'strat-bit-scalper',
      name: 'Scalper BIT Momentum',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 205003,
      description: 'Exploração de explosões de momentum com alvo de 200 pts.',
      customParams: {
        contracts: 1,
        scalpTargetPoints: 200,
        scalpStopPoints: 200,
      },
    },
    {
      id: 'strat-bit-trend',
      name: 'Trend BIT Institucional',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 206003,
      description: 'Condução de tendência ampla com trailing stop estendido.',
      customParams: {
        contracts: 1,
        trendLookback: 20,
        trailingStopPoints: 100,
      },
    },
  ],
};

const STORAGE_KEY_V2 = 'fluxo_asset_strategies_state_v2';
const STORAGE_KEY_V1 = 'fluxo_asset_strategies_state_v1';

export function loadStoredAssetStrategies(): Record<AssetKey, AssetStrategyState[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_V2) || localStorage.getItem(STORAGE_KEY_V1);
    if (!raw) return DEFAULT_STRATEGIES_BY_ASSET;
    const parsed = JSON.parse(raw);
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
          return {
            ...defStrat,
            isActive: stored.isActive === true,
            isHedged: stored.isHedged === true,
            pnl: typeof stored.pnl === 'number' ? stored.pnl : 0,
            trades: typeof stored.trades === 'number' ? stored.trades : 0,
            magic: defStrat.magic, // Garante os novos magics 201xxx..206xxx
            customParams: {
              ...defStrat.customParams,
              ...(stored.customParams || {}),
            },
          };
        });
      }
    });
    return result;
  } catch {
    return DEFAULT_STRATEGIES_BY_ASSET;
  }
}

export function saveStoredAssetStrategies(state: Record<AssetKey, AssetStrategyState[]>): void {
  try {
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(state));
  } catch {}
}
