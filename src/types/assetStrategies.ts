import { AssetKey } from './trading';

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
      magic: 102030,
      description: 'Confluência institucional de delta e agressão com avanço piramidal.',
    },
    {
      id: 'strat-win-retest',
      name: '10R Pullback & Reteste',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 100001,
      description: 'Entrada no recuo de 25 pts sustentado por Score anti-clímax 4..6.',
    },
    {
      id: 'strat-win-scalper',
      name: 'Scalper 10R Rápido',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 100002,
      description: 'Disparos rápidos com alvo de 50 pts e stop curto na microestrutura.',
    },
    {
      id: 'strat-win-trend',
      name: 'Trend Follower 10R',
      scaleLabel: '10R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 999999,
      description: 'Filtro de tendência contínua do fluxo institucional (Lookback 20).',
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
      magic: 102030,
      description: 'Pirâmide com delta micro no Mini-Dólar (Box 2,5 pts).',
    },
    {
      id: 'strat-wdo-retest',
      name: '2.5R Reteste na Abertura',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 100001,
      description: 'Pullback calibrado na abertura do box (BOX_OPEN) com 2,5 pts de recuo.',
    },
    {
      id: 'strat-wdo-scalper',
      name: 'Scalper WDO Micro',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 100002,
      description: 'Scalper de 5,0 pts com stop cirúrgico de 2,5 pts.',
    },
    {
      id: 'strat-wdo-trend',
      name: 'Trend WDO Flow',
      scaleLabel: '2.5R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 999999,
      description: 'Acompanhamento de tendência com absorção passiva no book.',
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
      magic: 102030,
      description: 'Pioneiro em Bitcoin B3 com box de 100 pts e detecção de agressão.',
    },
    {
      id: 'strat-bit-retest',
      name: 'Reteste 100R Bitcoin',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 100001,
      description: 'Reteste em suporte/resistência com recuo de 50 pts.',
    },
    {
      id: 'strat-bit-scalper',
      name: 'Scalper BIT Momentum',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 100002,
      description: 'Exploração de explosões de momentum com alvo de 200 pts.',
    },
    {
      id: 'strat-bit-trend',
      name: 'Trend BIT Institucional',
      scaleLabel: '100R',
      isActive: false,
      isHedged: false,
      pnl: 0,
      trades: 0,
      magic: 999999,
      description: 'Condução de tendência ampla com trailing stop estendido.',
    },
  ],
};

const STORAGE_KEY = 'fluxo_asset_strategies_state_v1';

export function loadStoredAssetStrategies(): Record<AssetKey, AssetStrategyState[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STRATEGIES_BY_ASSET;
    const parsed = JSON.parse(raw);
    const result: Record<AssetKey, AssetStrategyState[]> = {
      WIN: [...DEFAULT_STRATEGIES_BY_ASSET.WIN],
      WDO: [...DEFAULT_STRATEGIES_BY_ASSET.WDO],
      BIT: [...DEFAULT_STRATEGIES_BY_ASSET.BIT],
    };

    (['WIN', 'WDO', 'BIT'] as AssetKey[]).forEach((assetId) => {
      if (Array.isArray(parsed[assetId]) && parsed[assetId].length > 0) {
        result[assetId] = parsed[assetId];
      }
    });
    return result;
  } catch {
    return DEFAULT_STRATEGIES_BY_ASSET;
  }
}

export function saveStoredAssetStrategies(state: Record<AssetKey, AssetStrategyState[]>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
}
