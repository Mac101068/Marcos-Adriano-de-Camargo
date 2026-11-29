import React, { useState, useEffect, useRef } from 'react';
import { AutomationConfig, ConfigPreset } from '../types/trading';
import type { DirectionalRobotSnapshot, DirectionalMagic } from '../services/directionalRobotService';
import {
  chartSymbolFor,
  pointsToBRL,
  renkoScaleLabel,
  renkoRFromBoxPoints,
  boxPointsForR,
  clampBoxPoints,
  clampRenkoR,
  RENKO_R_MAX,
  RENKO_R_MIN,
  resolveAsset,
  type AssetId,
} from '../assets/assetRegistry';
import { ASSETS } from '../assets/assetRegistry';
import { EaConfigService, toAssetKey } from '../services/eaConfigService';
import { ShadowRobotPanel } from './ShadowRobotPanel';
import { SHADOW_LABEL } from '../services/shadowRobotService';
import {
  Sliders,
  Shield,
  Zap,
  TrendingUp,
  SkipForward,
  RefreshCw,
  Layers,
  ArrowRightLeft,
  Target,
  Activity,
  Save,
  Download,
  Upload,
  RotateCcw,
  Clock,
  CheckCircle,
  Hash,
  BookmarkCheck,
  Plus,
  Trash2,
  SlidersHorizontal,
  DollarSign,
  Cpu,
  Play,
  Square,
  Settings,
  X,
} from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection';
import { baixarPacoteAuditoria } from '../utils/auditExport';

interface AutomationPanelProps {
  config: AutomationConfig;
  setConfig: React.Dispatch<React.SetStateAction<AutomationConfig>>;
  /**
   * FASE A (banco de dados único): editar um parâmetro de estratégia escreve de volta na
   * biblioteca e devolve o config como visão materializada. Quando presente, TODOS os edits de
   * campo passam por aqui; sem ela, o painel cai no setConfig antigo (compat).
   */
  onPatchStrategy?: (patch: Partial<AutomationConfig>) => void;
  /**
   * Fase A (banco único): perfil 1-clique, restaurar padrões e importar JSON carregam um conjunto
   * inteiro de números. Isso não é um patch de campo — é um pacote que vira estratégia na biblioteca
   * (atualiza a homônima ou cria uma nova) e é ativado por ela. Sem a prop, o painel cai no caminho
   * antigo de config apenas, ainda com o Robô pausado.
   */
  onApplyConfigBundle?: (cfg: AutomationConfig, name?: string) => void;
  /**
   * Fase A (regra 8/13): nome da estratégia ativa resolvido pelo id no App. Este painel é o
   * EDITOR da estratégia ativa, então o cabeçalho mostra o nome autoritativo (não o `profileName`
   * que pode estar defasado). Sem ele, cai no `config.profileName` (compat).
   */
  activeStrategyName?: string | null;
  simulationSpeed: number;
  setSimulationSpeed: (speed: number) => void;
  onStepTick: () => void;
  onInjectLargeAggression: (type: 'BUY' | 'SELL') => void;
  onResetData: () => void;
  /**
   * Atalho vindo de outra tela (o chip da escala no gráfico): ao receber 'renkoBox' a página
   * rola até o campo do box e ele pisca. É um token de uso único — o painel consome e avisa.
   */
  focusParam?: 'renkoBox' | null;
  onFocusParamConsumed?: () => void;
  /** Snapshots dos robôs direcionais (Passo 3): compra e venda. */
  directionalSnapshots?: { buy: DirectionalRobotSnapshot; sell: DirectionalRobotSnapshot };
  /** Ações para ativar/pausar cada robô direcional individualmente */
  onToggleDirectionalRobot?: (magic: DirectionalMagic) => void;
  /** Estado de estratégias por ativo (para múltiplos ativos rodarem juntos) */
  assetStrategies?: Record<'WIN' | 'WDO' | 'BIT', import('../types/assetStrategies').AssetStrategyState[]>;
  onToggleStrategyActive?: (strategyId: string, assetKey?: 'WIN' | 'WDO' | 'BIT') => void;
  /** Callback para sincronizar a seleção do ativo global da aplicação */
  onSelectAsset?: (id: AssetId) => void;
}

/** Quantos tijolos cabem em N pontos (com o box editável, a conta nunca é mais "÷ 50"). */
function formatBoxes(points: number, boxPoints: number): string {
  const box = boxPoints > 0 ? boxPoints : 50;
  return String(Math.round((points / box) * 100) / 100);
}

/**
 * Linha de perfil rápido: mesmo formato das linhas do acordeão (título + resumo dos números numa
 * linha só). O clique aplica o perfil em 1-clique, como antes; a descrição completa fica no
 * tooltip. Era um card de 4 colunas — virou lista para não lotar a tela.
 */
const PresetRow: React.FC<{
  preset: ConfigPreset;
  isCurrent: boolean;
  accent: 'emerald' | 'neutral';
  onApply: () => void;
  onDelete?: () => void;
}> = ({ preset, isCurrent, accent, onApply, onDelete }) => {
  const c = preset.config;
  const entrada = c.entryTriggerType === 'PULLBACK_ENTRY' ? 'pullback' : 'a mercado';
  const summary = `SL ${c.stopLossPoints}p · TP ${c.takeProfitPoints}p · ${entrada} · ${c.contracts} ctros · Δ ${c.minDeltaThreshold}`;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onApply}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onApply();
        }
      }}
      title={preset.description}
      className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
        isCurrent
          ? accent === 'emerald'
            ? 'bg-emerald-950/40 border-emerald-500/60 ring-1 ring-emerald-500/30'
            : 'bg-neutral-950/40 border-neutral-500/60 ring-1 ring-neutral-500/30'
          : 'bg-slate-900/50 border-slate-800 hover:border-slate-700 hover:bg-slate-900/80'
      }`}
    >
      <span
        className={`shrink-0 max-w-[92px] truncate text-[9px] font-mono px-1.5 py-0.5 rounded font-bold ${
          isCurrent
            ? accent === 'emerald'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-neutral-500/20 text-neutral-300'
            : 'bg-slate-800 text-slate-400'
        }`}
      >
        {preset.badge}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-xs font-semibold text-slate-200 truncate">{preset.name}</span>
        <span className="block text-[10px] font-mono text-slate-500 mt-0.5 truncate">{summary}</span>
      </span>
      {isCurrent && (
        <span
          className={`shrink-0 flex items-center gap-1 text-[10px] font-semibold ${
            accent === 'emerald' ? 'text-emerald-400' : 'text-neutral-400'
          }`}
        >
          <CheckCircle className="w-3 h-3" />
          ATIVO
        </span>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="shrink-0 text-slate-400 hover:text-rose-400 p-1 rounded hover:bg-rose-500/15 transition-colors cursor-pointer"
          title={`Excluir perfil "${preset.name}"`}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

interface ModelStrategyItem {
  id: string;
  name: string;
  targetAsset: 'WIN' | 'WDO' | 'BIT';
  mode: 'PYRAMID_FLOW_CONFLUENCE' | 'PULLBACK_RETEST' | 'SIGNAL_STACK';
  scaleR: string;
  contracts: number;
  slLabel: string;
  tpLabel: string;
  delta: number;
  entryTypeLabel: string;
  description: string;
  configPatch: Partial<AutomationConfig>;
  isCustom?: boolean;
}

const MODEL_STRATEGIES_BY_ASSET: Record<'WIN' | 'WDO' | 'BIT', ModelStrategyItem[]> = {
  WDO: [
    {
      id: 'wdo-pyramid',
      name: 'Pirâmide & Confluência (WDO)',
      targetAsset: 'WDO',
      mode: 'PYRAMID_FLOW_CONFLUENCE',
      scaleR: '2.5R (2.5p)',
      contracts: 1,
      slLabel: 'Virada',
      tpLabel: '5.0 pts',
      delta: 15,
      entryTypeLabel: 'A Mercado',
      description: 'Compra/vende nos blocos a favor do fluxo com TP de 5 pts na pirâmide e surfe até inversão.',
      configPatch: {
        strategyMode: 'PYRAMID_FLOW_CONFLUENCE',
        assetId: 'WDO',
        symbol: chartSymbolFor(ASSETS.WDO),
        boxPoints: 2.5,
        contracts: 1,
        pyramidContracts: 1,
        pyramidTpPoints: 5.0,
        pyramidSlPoints: 0,
        entryTriggerType: 'MARKET_ON_CLOSE',
        minDeltaThreshold: 15,
        stopLossPoints: 0,
        takeProfitPoints: 0,
        profileName: 'Pirâmide & Confluência — WDO',
      },
    },
    {
      id: 'wdo-pyramid-2box',
      name: 'Pirâmide 2+50 sem Virada Cega (WDO)',
      targetAsset: 'WDO',
      mode: 'PYRAMID_FLOW_CONFLUENCE',
      scaleR: '2.5R (2.5p)',
      contracts: 1,
      slLabel: 'Virada 2b',
      tpLabel: '5.0 pts',
      delta: 15,
      entryTypeLabel: 'A Mercado',
      description: 'Proteção contra ruído: só vira se o fluxo contrário confirmar em 2 boxes consecutivos.',
      configPatch: {
        strategyMode: 'PYRAMID_FLOW_CONFLUENCE',
        assetId: 'WDO',
        symbol: chartSymbolFor(ASSETS.WDO),
        boxPoints: 2.5,
        contracts: 1,
        pyramidContracts: 1,
        pyramidTpPoints: 5.0,
        flipConfirmBoxes: 2,
        adaptiveThresholdEnabled: false,
        minDeltaThreshold: 15,
        profileName: 'Pirâmide 2+50 — WDO',
      },
    },
    {
      id: 'wdo-reteste',
      name: 'Reteste na Abertura do Box (WDO)',
      targetAsset: 'WDO',
      mode: 'PULLBACK_RETEST',
      scaleR: '2.5R (2.5p)',
      contracts: 1,
      slLabel: '2.5 pts',
      tpLabel: '5.0 pts',
      delta: 15,
      entryTypeLabel: 'Limit Abertura',
      description: 'Ordem Limitada na abertura do tijolo. SL de 2.5 pts e TP de 5.0 pts com Anti-Clímax.',
      configPatch: {
        strategyMode: 'PULLBACK_RETEST',
        assetId: 'WDO',
        symbol: chartSymbolFor(ASSETS.WDO),
        boxPoints: 2.5,
        contracts: 1,
        entryTriggerType: 'PULLBACK_ENTRY',
        pullbackTarget: 'BOX_OPEN',
        pullbackCustomPoints: 2.5,
        stopLossPoints: 2.5,
        takeProfitPoints: 5.0,
        minDeltaThreshold: 15,
        profileName: 'Reteste Abertura — WDO',
      },
    },
    {
      id: 'wdo-scalper',
      name: 'Scalper Micro Dólar (WDO)',
      targetAsset: 'WDO',
      mode: 'PULLBACK_RETEST',
      scaleR: '2.5R (2.5p)',
      contracts: 1,
      slLabel: '2.5 pts',
      tpLabel: '3.5 pts',
      delta: 15,
      entryTypeLabel: 'A Mercado',
      description: 'Entrada rápida a mercado com alvo de 3.5 pts e Stop Loss de 2.5 pts.',
      configPatch: {
        strategyMode: 'PULLBACK_RETEST',
        assetId: 'WDO',
        symbol: chartSymbolFor(ASSETS.WDO),
        boxPoints: 2.5,
        contracts: 1,
        entryTriggerType: 'MARKET_ON_CLOSE',
        stopLossPoints: 2.5,
        takeProfitPoints: 3.5,
        minDeltaThreshold: 15,
        profileName: 'Scalper Micro — WDO',
      },
    },
    {
      id: 'wdo-cv',
      name: 'Acumulação por Sinal C/V (WDO)',
      targetAsset: 'WDO',
      mode: 'SIGNAL_STACK',
      scaleR: '2.5R (2.5p)',
      contracts: 1,
      slLabel: 'Virada',
      tpLabel: 'Virada',
      delta: 15,
      entryTypeLabel: 'A Mercado',
      description: 'Acumula a cada box fechado no sentido do fluxo. Sinal contrário encerra todas.',
      configPatch: {
        strategyMode: 'SIGNAL_STACK',
        assetId: 'WDO',
        symbol: chartSymbolFor(ASSETS.WDO),
        boxPoints: 2.5,
        contracts: 1,
        stopLossPoints: 0,
        takeProfitPoints: 0,
        minDeltaThreshold: 15,
        profileName: 'C/V Acumulação — WDO',
      },
    },
  ],
  WIN: [
    {
      id: 'win-pyramid',
      name: 'Pirâmide & Confluência (WIN)',
      targetAsset: 'WIN',
      mode: 'PYRAMID_FLOW_CONFLUENCE',
      scaleR: '10R (50p)',
      contracts: 1,
      slLabel: 'Virada',
      tpLabel: '50 pts',
      delta: 300,
      entryTypeLabel: 'A Mercado',
      description: 'Compra/vende nos blocos a favor com TP de 50 pts na pirâmide e breakeven na mãe.',
      configPatch: {
        strategyMode: 'PYRAMID_FLOW_CONFLUENCE',
        assetId: 'WIN',
        symbol: chartSymbolFor(ASSETS.WIN),
        boxPoints: 50,
        contracts: 1,
        pyramidContracts: 1,
        pyramidTpPoints: 50,
        pyramidSlPoints: 0,
        entryTriggerType: 'MARKET_ON_CLOSE',
        minDeltaThreshold: 300,
        stopLossPoints: 0,
        takeProfitPoints: 0,
        profileName: 'Pirâmide & Confluência',
      },
    },
    {
      id: 'win-pyramid-2box',
      name: 'Pirâmide 2+50 sem Virada Cega (WIN)',
      targetAsset: 'WIN',
      mode: 'PYRAMID_FLOW_CONFLUENCE',
      scaleR: '10R (50p)',
      contracts: 1,
      slLabel: 'Virada 2b',
      tpLabel: '50 pts',
      delta: 300,
      entryTypeLabel: 'A Mercado',
      description: 'Sinal isolado não vira a posição. Exige confirmação de 2 boxes de fluxo contrário.',
      configPatch: {
        strategyMode: 'PYRAMID_FLOW_CONFLUENCE',
        assetId: 'WIN',
        symbol: chartSymbolFor(ASSETS.WIN),
        boxPoints: 50,
        contracts: 1,
        pyramidContracts: 1,
        pyramidTpPoints: 50,
        flipConfirmBoxes: 2,
        adaptiveThresholdEnabled: false,
        minDeltaThreshold: 300,
        profileName: 'Pirâmide 2+50 — WIN',
      },
    },
    {
      id: 'win-reteste',
      name: 'Padrão Institucional Reteste (WIN)',
      targetAsset: 'WIN',
      mode: 'PULLBACK_RETEST',
      scaleR: '10R (50p)',
      contracts: 1,
      slLabel: '100 pts',
      tpLabel: '150 pts',
      delta: 250,
      entryTypeLabel: 'Limit Abertura',
      description: 'Limitada na abertura do box, Parcial +50 pts com Breakeven (+5 pts) e Trailing.',
      configPatch: {
        strategyMode: 'PULLBACK_RETEST',
        assetId: 'WIN',
        symbol: chartSymbolFor(ASSETS.WIN),
        boxPoints: 50,
        contracts: 1,
        entryTriggerType: 'PULLBACK_ENTRY',
        pullbackTarget: 'BOX_OPEN',
        stopLossPoints: 100,
        takeProfitPoints: 150,
        minDeltaThreshold: 250,
        enablePartialExit: true,
        partialPoints: 50,
        partialContracts: 1,
        moveStopToBreakevenOnPartial: true,
        profileName: 'Padrão Institucional',
      },
    },
    {
      id: 'win-scalper',
      name: 'Scalper Agressivo (WIN)',
      targetAsset: 'WIN',
      mode: 'PULLBACK_RETEST',
      scaleR: '10R (50p)',
      contracts: 1,
      slLabel: '75 pts',
      tpLabel: '75 pts',
      delta: 150,
      entryTypeLabel: 'A Mercado',
      description: 'Entrada a mercado com alvo de 75 pts, parcial em 35 pts e Delta ágil de 150 ctros.',
      configPatch: {
        strategyMode: 'PULLBACK_RETEST',
        assetId: 'WIN',
        symbol: chartSymbolFor(ASSETS.WIN),
        boxPoints: 50,
        contracts: 1,
        entryTriggerType: 'MARKET_ON_CLOSE',
        stopLossPoints: 75,
        takeProfitPoints: 75,
        minDeltaThreshold: 150,
        profileName: 'Scalper Agressivo',
      },
    },
    {
      id: 'win-cv',
      name: 'Acumulação por Sinal C/V (WIN)',
      targetAsset: 'WIN',
      mode: 'SIGNAL_STACK',
      scaleR: '10R (50p)',
      contracts: 1,
      slLabel: 'Virada',
      tpLabel: 'Virada',
      delta: 300,
      entryTypeLabel: 'A Mercado',
      description: 'Abre e acumula contratos por sinal C/V impresso na tela. Sinal oposto zera tudo.',
      configPatch: {
        strategyMode: 'SIGNAL_STACK',
        assetId: 'WIN',
        symbol: chartSymbolFor(ASSETS.WIN),
        boxPoints: 50,
        contracts: 1,
        stopLossPoints: 0,
        takeProfitPoints: 0,
        minDeltaThreshold: 300,
        profileName: 'C/V Acumulação — WIN',
      },
    },
  ],
  BIT: [
    {
      id: 'bit-pyramid',
      name: '100R Fluxo & Pirâmide (BIT)',
      targetAsset: 'BIT',
      mode: 'PYRAMID_FLOW_CONFLUENCE',
      scaleR: '100R (100p)',
      contracts: 1,
      slLabel: 'Virada',
      tpLabel: '200 pts',
      delta: 50,
      entryTypeLabel: 'A Mercado',
      description: 'Calibrado para Bitcoin Futuro (BIT): Box de 100 pts, TP de 200 pts na pirâmide e Delta 50.',
      configPatch: {
        strategyMode: 'PYRAMID_FLOW_CONFLUENCE',
        assetId: 'BTCBR',
        symbol: chartSymbolFor(ASSETS.BTCBR),
        boxPoints: 100,
        contracts: 1,
        pyramidContracts: 1,
        pyramidTpPoints: 200,
        pyramidSlPoints: 0,
        entryTriggerType: 'MARKET_ON_CLOSE',
        minDeltaThreshold: 50,
        stopLossPoints: 0,
        takeProfitPoints: 0,
        profileName: '100R Fluxo — Bitcoin B3',
      },
    },
    {
      id: 'bit-reteste',
      name: 'Reteste Pullback (BIT)',
      targetAsset: 'BIT',
      mode: 'PULLBACK_RETEST',
      scaleR: '100R (100p)',
      contracts: 1,
      slLabel: '200 pts',
      tpLabel: '400 pts',
      delta: 50,
      entryTypeLabel: 'Limit Abertura',
      description: 'Entrada limitada na abertura do box com SL de 200 pts e TP de 400 pts.',
      configPatch: {
        strategyMode: 'PULLBACK_RETEST',
        assetId: 'BTCBR',
        symbol: chartSymbolFor(ASSETS.BTCBR),
        boxPoints: 100,
        contracts: 1,
        entryTriggerType: 'PULLBACK_ENTRY',
        pullbackTarget: 'BOX_OPEN',
        stopLossPoints: 200,
        takeProfitPoints: 400,
        minDeltaThreshold: 50,
        profileName: 'Reteste Pullback — BIT',
      },
    },
    {
      id: 'bit-cv',
      name: 'Acumulação por Sinal C/V (BIT)',
      targetAsset: 'BIT',
      mode: 'SIGNAL_STACK',
      scaleR: '100R (100p)',
      contracts: 1,
      slLabel: 'Virada',
      tpLabel: 'Virada',
      delta: 50,
      entryTypeLabel: 'A Mercado',
      description: 'Acumulação contínua por sinal no Bitcoin Futuro com zeragem na virada.',
      configPatch: {
        strategyMode: 'SIGNAL_STACK',
        assetId: 'BTCBR',
        symbol: chartSymbolFor(ASSETS.BTCBR),
        boxPoints: 100,
        contracts: 1,
        stopLossPoints: 0,
        takeProfitPoints: 0,
        minDeltaThreshold: 50,
        profileName: 'C/V Acumulação — BIT',
      },
    },
  ],
};

export const AutomationPanel: React.FC<AutomationPanelProps> = ({
  config,
  setConfig,
  onPatchStrategy,
  onApplyConfigBundle,
  activeStrategyName,
  simulationSpeed,
  setSimulationSpeed,
  onStepTick,
  onInjectLargeAggression,
  onResetData,
  focusParam,
  onFocusParamConsumed,
  directionalSnapshots: _directionalSnapshots,
  onToggleDirectionalRobot: _onToggleDirectionalRobot,
  assetStrategies,
  onToggleStrategyActive,
  onSelectAsset,
}) => {
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [customProfiles, setCustomProfiles] = useState<ConfigPreset[]>(() =>
    EaConfigService.getCustomProfiles()
  );
  const [showSaveProfileModal, setShowSaveProfileModal] = useState<boolean>(false);
  const [newProfileName, setNewProfileName] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Navegação por Abas Lógicas (Organização Limpa do EA) ──
  type AutomationPanelTab = 'strategy' | 'filters' | 'risk' | 'schedule';
  const [activeTab, setActiveTab] = useState<AutomationPanelTab>('strategy');

  // Filtro de ativo nas linhas de modelos do Robô Mãe (sincronizado com a seleção)
  const detectedAssetKey = toAssetKey(config.assetId || config.symbol);
  const [modelAssetFilter, setModelAssetFilter] = useState<'WIN' | 'WDO' | 'BIT'>(detectedAssetKey);
  useEffect(() => {
    setModelAssetFilter(detectedAssetKey);
  }, [detectedAssetKey]);

  const handleSelectModelAsset = (key: 'WIN' | 'WDO' | 'BIT') => {
    setModelAssetFilter(key);
    if (onSelectAsset) {
      const targetId: AssetId = key === 'BIT' ? 'BTCBR' : (key as AssetId);
      onSelectAsset(targetId);
    }
  };

  // Rastreamento dos modelos ativos independentes por ativo (Permite os 3 ativos rodarem juntos)
  const [activeModelIds, setActiveModelIds] = useState<Record<'WIN' | 'WDO' | 'BIT', string>>(() => {
    try {
      const saved = localStorage.getItem('fluxo_active_model_by_asset');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      WIN: 'win-pyramid',
      WDO: 'wdo-pyramid',
      BIT: 'bit-pyramid',
    };
  });

  const handleToggleModelActive = (item: ModelStrategyItem) => {
    const isCurrentActive = activeModelIds[item.targetAsset] === item.id;
    const nextActive = !isCurrentActive;

    // 1. Atualiza o id do modelo ativo para aquele ativo
    setActiveModelIds((prev) => {
      const updated = { ...prev, [item.targetAsset]: nextActive ? item.id : '' };
      try {
        localStorage.setItem('fluxo_active_model_by_asset', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    // 2. Salva a configuração individualizada do ativo
    const assetSavedCfg = EaConfigService.loadSavedConfigForAsset(item.targetAsset);
    const updatedAssetCfg = {
      ...assetSavedCfg,
      ...item.configPatch,
      active: nextActive,
      lastSavedTimestamp: Date.now(),
    };
    EaConfigService.saveConfigForAsset(item.targetAsset, updatedAssetCfg);

    // 3. Se for o ativo atualmente em foco na tela, atualiza a visão materializada
    if (item.targetAsset === detectedAssetKey) {
      if (onApplyConfigBundle) {
        onApplyConfigBundle(updatedAssetCfg, item.name);
      } else {
        setConfig(updatedAssetCfg);
        EaConfigService.saveConfig(updatedAssetCfg);
      }
    }

    // 4. Sincroniza o Robô Mãe em assetStrategies para que o motor opere aquele ativo
    if (onToggleStrategyActive) {
      const motherStrat = assetStrategies?.[item.targetAsset]?.find(
        (s) => s.id.includes('mother') || s.magic === 102030 || s.magic === 150201
      );
      if (motherStrat && motherStrat.isActive !== nextActive) {
        onToggleStrategyActive(motherStrat.id, item.targetAsset);
      }
    }

    showNotification(
      nextActive
        ? `⚡ ${item.name} ATIVADO em ${item.targetAsset}!`
        : `⏸️ ${item.name} PAUSADO em ${item.targetAsset}.`
    );
  };

  // ── Escala do box: caixa editável (o slider de 25 em 25 pts não alcançava 8R/9R/29R) ──
  const [boxRDraft, setBoxRDraft] = useState<string | null>(null);
  const [boxPtsDraft, setBoxPtsDraft] = useState<string | null>(null);

  // ── Atalho do gráfico (focusParam === 'renkoBox') ──
  const renkoFieldRef = useRef<HTMLDivElement>(null);
  const [renkoFlash, setRenkoFlash] = useState<boolean>(false);
  useEffect(() => {
    if (focusParam !== 'renkoBox') return;
    setActiveTab('strategy');
    onFocusParamConsumed?.();
    const el = renkoFieldRef.current;
    if (!el) return;
    const raf = window.requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setRenkoFlash(true);
    });
    const timer = window.setTimeout(() => setRenkoFlash(false), 1800);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [focusParam, onFocusParamConsumed]);

  const builtInPresets = EaConfigService.getBuiltInPresets();

  // ── Sobrescrita de Parâmetros Customizados por Modelo (Engrenagem ⚙️) ──
  const [modelCustomOverrides, setModelCustomOverrides] = useState<Record<string, Partial<AutomationConfig>>>(() => {
    try {
      const saved = localStorage.getItem('fluxo_model_custom_overrides');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {};
  });

  const [editingModelItem, setEditingModelItem] = useState<ModelStrategyItem | null>(null);
  const [editingModelParams, setEditingModelParams] = useState<Partial<AutomationConfig>>({});

  const handleOpenModelConfig = (item: ModelStrategyItem) => {
    const existingOverride = modelCustomOverrides[item.id] || {};
    const basePatch = item.configPatch || {};
    setEditingModelItem(item);
    setEditingModelParams({
      boxPoints: existingOverride.boxPoints ?? basePatch.boxPoints ?? config.boxPoints,
      contracts: existingOverride.contracts ?? basePatch.contracts ?? config.contracts,
      stopLossPoints: existingOverride.stopLossPoints ?? basePatch.stopLossPoints ?? config.stopLossPoints,
      takeProfitPoints: existingOverride.takeProfitPoints ?? basePatch.takeProfitPoints ?? config.takeProfitPoints,
      breakevenTriggerPoints: existingOverride.breakevenTriggerPoints ?? basePatch.breakevenTriggerPoints ?? (config as any).breakevenTriggerPoints ?? 0,
      breakevenOffsetPoints: existingOverride.breakevenOffsetPoints ?? basePatch.breakevenOffsetPoints ?? config.breakevenOffsetPoints ?? 0,
      trailingStop: existingOverride.trailingStop ?? basePatch.trailingStop ?? config.trailingStop ?? false,
      trailingActivationPoints: existingOverride.trailingActivationPoints ?? basePatch.trailingActivationPoints ?? config.trailingActivationPoints ?? 0,
      trailingDistancePoints: existingOverride.trailingDistancePoints ?? basePatch.trailingDistancePoints ?? config.trailingDistancePoints ?? 0,
      minDeltaThreshold: existingOverride.minDeltaThreshold ?? basePatch.minDeltaThreshold ?? config.minDeltaThreshold,
      entryTriggerType: existingOverride.entryTriggerType ?? basePatch.entryTriggerType ?? config.entryTriggerType ?? 'MARKET_ON_CLOSE',
      pullbackTarget: existingOverride.pullbackTarget ?? basePatch.pullbackTarget ?? config.pullbackTarget ?? 'BOX_OPEN',
      flowTrendFilterEnabled: existingOverride.flowTrendFilterEnabled ?? basePatch.flowTrendFilterEnabled ?? config.flowTrendFilterEnabled ?? true,
      antiClimaxFilterEnabled: existingOverride.antiClimaxFilterEnabled ?? basePatch.antiClimaxFilterEnabled ?? config.antiClimaxFilterEnabled ?? true,
      exhaustionFilterEnabled: existingOverride.exhaustionFilterEnabled ?? basePatch.exhaustionFilterEnabled ?? config.exhaustionFilterEnabled ?? true,
      consolidationFilterEnabled: existingOverride.consolidationFilterEnabled ?? basePatch.consolidationFilterEnabled ?? config.consolidationFilterEnabled ?? true,
    });
  };

  const handleSaveModelConfig = () => {
    if (!editingModelItem) return;
    const modelId = editingModelItem.id;
    const updatedOverrides = {
      ...modelCustomOverrides,
      [modelId]: editingModelParams,
    };
    setModelCustomOverrides(updatedOverrides);
    try {
      localStorage.setItem('fluxo_model_custom_overrides', JSON.stringify(updatedOverrides));
    } catch {}

    // Se este modelo for o atualmente ativo no ativo, aplica na hora no config ativo!
    const isCurActive = activeModelIds[editingModelItem.targetAsset] === modelId;
    if (isCurActive) {
      const merged = { ...config, ...editingModelParams, lastSavedTimestamp: Date.now() };
      setConfig(merged);
      EaConfigService.saveConfig(merged);
      EaConfigService.saveConfigForAsset(editingModelItem.targetAsset, merged);
      if (onPatchStrategy) {
        onPatchStrategy(editingModelParams);
      }
    }

    // Se for um perfil customizado criado pelo operador (como Mac), atualiza o perfil salvo
    if (editingModelItem.isCustom) {
      const cleanName = editingModelItem.name.replace(' (Operador)', '');
      EaConfigService.saveCustomProfile(cleanName, {
        ...config,
        ...editingModelParams,
      });
      setCustomProfiles(EaConfigService.getCustomProfiles());
    }

    showNotification(`⚙️ Parâmetros de "${editingModelItem.name}" salvos com sucesso!`);
    setEditingModelItem(null);
  };

  // Função utilitária para aplicar alterações e persistir automaticamente em todas as camadas
  const handleConfigChange = <K extends keyof AutomationConfig>(
    key: K,
    value: AutomationConfig[K]
  ) => {
    // 1. Atualiza e persiste o estado local imediatamente
    setConfig((prev) => {
      const updated: AutomationConfig = {
        ...prev,
        [key]: value,
        lastSavedTimestamp: Date.now(),
      };
      EaConfigService.saveConfig(updated);
      const aKey = toAssetKey(updated.assetId || updated.symbol);
      EaConfigService.saveConfigForAsset(aKey, updated);
      return updated;
    });

    // 2. Repassa patch para sincronizar com a biblioteca de estratégias e o MT5
    if (onPatchStrategy) {
      onPatchStrategy({ [key]: value } as Partial<AutomationConfig>);
    }
  };

  const showNotification = (msg: string) => {
    setSaveToast(msg);
    setTimeout(() => {
      setSaveToast(null);
    }, 3500);
  };

  const handleManualSave = () => {
    const aKey = toAssetKey(config.assetId || config.symbol);
    const res = EaConfigService.saveConfig(config);
    EaConfigService.saveConfigForAsset(aKey, config);
    if (onPatchStrategy) {
      onPatchStrategy(config);
    }
    if (res.success) {
      showNotification(`✅ Configuração do EA [${aKey}] registrada e salva na memória local!`);
    }
  };

  const handleApplyPreset = (preset: ConfigPreset) => {
    const updated: AutomationConfig = {
      ...preset.config,
      profileName: preset.name,
      active: false,
      lastSavedTimestamp: Date.now(),
    };
    if (onApplyConfigBundle) {
      onApplyConfigBundle(updated, preset.name);
      showNotification(`⚡ Perfil "${preset.name}" virou estratégia ativa na biblioteca (Robô pausado).`);
      return;
    }
    setConfig(updated);
    EaConfigService.saveConfig(updated);
    const aKey = toAssetKey(updated.assetId || updated.symbol);
    EaConfigService.saveConfigForAsset(aKey, updated);
    showNotification(`⚡ Perfil "${preset.name}" carregado e registrado no EA!`);
  };

  const handleCreateCustomProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;

    const targetAssetId: AssetId = modelAssetFilter === 'BIT' ? 'BTCBR' : modelAssetFilter;
    const created = EaConfigService.saveCustomProfile(newProfileName.trim(), {
      ...config,
      assetId: targetAssetId,
    });
    setCustomProfiles(EaConfigService.getCustomProfiles());
    handleConfigChange('profileName', created.name);
    setNewProfileName('');
    setShowSaveProfileModal(false);
    showNotification(`⭐ Perfil "${created.name}" salvo e integrado aos Modelos do Robô Mãe!`);
  };

  const [profileToDelete, setProfileToDelete] = useState<{ id: string; name: string } | null>(null);
  const [showResetConfirmModal, setShowResetConfirmModal] = useState<boolean>(false);

  const confirmDeleteCustomProfile = () => {
    if (!profileToDelete) return;
    const { id, name } = profileToDelete;
    EaConfigService.deleteCustomProfile(id);
    const updated = EaConfigService.getCustomProfiles();
    setCustomProfiles(updated);
    if (config.profileName === name) {
      const fallbackPreset = builtInPresets[0];
      handleApplyPreset(fallbackPreset);
    }
    setProfileToDelete(null);
    showNotification(`🗑️ Perfil "${name}" excluído com sucesso!`);
  };

  const confirmResetToDefaults = () => {
    const def = EaConfigService.resetToDefault();
    const name = 'Padrão de Fábrica (Pirâmide 10R)';
    if (onApplyConfigBundle) {
      onApplyConfigBundle({ ...def, profileName: name, active: false }, name);
      setShowResetConfirmModal(false);
      showNotification(`🔄 Padrão de fábrica carregado como estratégia "${name}" (Robô pausado).`);
      return;
    }
    const paused = { ...def, profileName: name, active: false };
    setConfig(paused);
    EaConfigService.saveConfig(paused);
    setShowResetConfirmModal(false);
    showNotification('🔄 Configurações restauradas para o padrão de fábrica (Robô pausado).');
  };

  const handleExportJson = () => {
    const jsonStr = EaConfigService.exportConfigAsJson(config);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `config_ea_renko10r_${config.symbol}_${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showNotification('⬇️ Arquivo JSON de configuração exportado!');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        const imported = EaConfigService.importConfigFromJson(content);
        const name = imported.profileName || 'Configuração Importada';
        if (onApplyConfigBundle) {
          onApplyConfigBundle({ ...imported, active: false }, name);
          showNotification(`⬆️ "${name}" importada para a biblioteca e ativada (Robô pausado).`);
          return;
        }
        setConfig({ ...imported, active: false });
        EaConfigService.saveConfig({ ...imported, active: false });
        showNotification('⬆️ Configuração importada e registrada com sucesso!');
      } catch (_err) {
        showNotification('❌ Erro ao importar arquivo JSON: formato inválido.');
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const asset = resolveAsset(config.symbol, config.assetId);
  const isWdo = Boolean(
    asset?.id?.toUpperCase().includes('WDO') ||
    asset?.id?.toUpperCase().includes('DOL') ||
    asset?.prefixes?.some((p) => p.toUpperCase().includes('WDO') || p.toUpperCase().includes('DOL')) ||
    asset?.primarySymbol?.toUpperCase().includes('WDO') ||
    asset?.primarySymbol?.toUpperCase().includes('DOL') ||
    (asset?.decimals && asset.decimals > 0)
  );
  const slFinancial = pointsToBRL(config.stopLossPoints, config.contracts, asset).toFixed(2);
  const tpFinancial = pointsToBRL(config.takeProfitPoints, config.contracts, asset).toFixed(2);

  const currentRenkoR = renkoRFromBoxPoints(config.boxPoints, asset);
  const tick = asset.tickSize > 0 ? asset.tickSize : 1;
  const pendingR = (() => {
    if (boxRDraft === null || boxRDraft.trim() === '') return null;
    const n = Number(boxRDraft);
    if (!Number.isFinite(n) || n <= 0) return null;
    return clampRenkoR(n);
  })();
  const pendingPts = (() => {
    if (boxPtsDraft === null || boxPtsDraft.trim() === '') return null;
    const n = Number(boxPtsDraft);
    if (!Number.isFinite(n) || n <= 0) return null;
    return clampBoxPoints(n, asset);
  })();
  const targetPts = pendingPts ?? (pendingR !== null ? boxPointsForR(pendingR, asset) : null);
  const displayedR = boxRDraft ?? String(targetPts !== null ? renkoRFromBoxPoints(targetPts, asset) : currentRenkoR);
  const displayedPts = boxPtsDraft ?? String(targetPts !== null ? targetPts : config.boxPoints);
  const hasPendingBox = targetPts !== null && targetPts !== config.boxPoints;

  const applyRenkoBox = (fromR: boolean) => {
    if (fromR && pendingR !== null) handleConfigChange('boxPoints', boxPointsForR(pendingR, asset));
    if (!fromR && pendingPts !== null) handleConfigChange('boxPoints', pendingPts);
    setBoxRDraft(null);
    setBoxPtsDraft(null);
  };

  const formattedSavedDate = config.lastSavedTimestamp
    ? new Date(config.lastSavedTimestamp).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'Registrado Agora';

  return (
    <div className="flex flex-col h-full bg-slate-950 border border-slate-800/80 rounded-lg p-3 sm:p-5 overflow-y-auto space-y-4">
      {/* Toast de Confirmação de Registro */}
      {saveToast && (
        <div className="fixed top-16 right-4 z-50 flex items-center gap-2.5 bg-emerald-950/95 border border-emerald-500/60 text-emerald-200 px-4 py-2.5 rounded-lg shadow-xl text-xs font-semibold animate-in fade-in slide-in-from-top-2 duration-200">
          <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{saveToast}</span>
        </div>
      )}

      {/* CABEÇALHO DO PAINEL & STATUS DA MEMÓRIA DO EA */}
      <div className="bg-slate-900/90 border border-slate-800 p-4 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-400" />
              Painel de Configuração do EA & Memória Operacional
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-semibold flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              CONFIGURAÇÃO REGISTRADA
            </span>
          </div>
          <p className="text-xs text-slate-400 flex flex-wrap items-center gap-3">
            <span>
              Estratégia ativa:{' '}
              <strong className="text-emerald-300 font-mono">
                {activeStrategyName || config.profileName || 'Institucional'}
              </strong>
            </span>
            <span className="text-slate-600 hidden sm:inline">•</span>
            <span>
              Tamanho do Bloco:{' '}
              <strong className="text-amber-300 font-mono">
                {renkoScaleLabel(config.boxPoints, asset)} ({config.boxPoints} pts)
              </strong>
            </span>
            <span className="text-slate-600 hidden sm:inline">•</span>
            <span className="flex items-center gap-1 text-slate-400">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              Último Registro: <span className="font-mono text-slate-300">{formattedSavedDate}</span>
            </span>
          </p>
        </div>

        {/* Botões de Ação do Operador */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleManualSave}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 rounded-lg transition-colors cursor-pointer"
            title="Registrar e persistir parâmetros atuais"
          >
            <Save className="w-3.5 h-3.5" />
            Registrar Agora
          </button>

          <button
            onClick={() => setShowSaveProfileModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-300 bg-neutral-500/15 hover:bg-neutral-500/25 border border-neutral-500/40 rounded-lg transition-colors cursor-pointer"
            title="Salvar configuração atual como um novo perfil"
          >
            <Plus className="w-3.5 h-3.5" />
            Salvar Perfil
          </button>

          <button
            onClick={handleExportJson}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            title="Exportar configuração em JSON"
          >
            <Download className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">Exportar</span>
          </button>

          <button
            onClick={() => {
              const nome = baixarPacoteAuditoria();
              showNotification(`📦 Auditoria exportada: ${nome}`);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            title="Exportar auditoria completa (rodadas, ordens, fita real) em um JSON"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Auditoria</span>
          </button>

          <label
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            title="Importar configuração de arquivo JSON"
          >
            <Upload className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">Importar</span>
            <input
              type="file"
              ref={fileInputRef}
              accept=".json"
              onChange={handleImportJson}
              className="hidden"
            />
          </label>

          <button
            onClick={() => setShowResetConfirmModal(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors cursor-pointer"
            title="Restaurar parâmetros recomendados"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Padrões</span>
          </button>
        </div>
      </div>

      {/* MODAL / CARD DE NOVO PERFIL DO OPERADOR */}
      {showSaveProfileModal && (
        <form
          onSubmit={handleCreateCustomProfile}
          className="bg-slate-900 border border-neutral-500/40 p-4 rounded-xl space-y-3 animate-in fade-in slide-in-from-top-2"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-neutral-300 flex items-center gap-1.5">
              <BookmarkCheck className="w-4 h-4 text-neutral-400" />
              Salvar Configuração Atual como Perfil do Operador
            </h3>
            <button
              type="button"
              onClick={() => setShowSaveProfileModal(false)}
              className="text-slate-400 hover:text-slate-200 text-xs cursor-pointer"
            >
              Cancelar
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Ex: Setup 10R Marcos Scalper ou Trend Agressivo"
              value={newProfileName}
              onChange={(e) => setNewProfileName(e.target.value)}
              className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:border-neutral-500 focus:outline-hidden"
              autoFocus
            />
            <button
              type="submit"
              disabled={!newProfileName.trim()}
              className="px-4 py-1.5 bg-neutral-600 hover:bg-neutral-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Salvar Perfil
            </button>
          </div>
        </form>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE EXCLUSÃO DE PERFIL */}
      {profileToDelete && (
        <div className="bg-rose-950/40 border border-rose-500/50 p-4 rounded-xl space-y-3 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-rose-500/20 rounded-lg text-rose-400 shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div className="space-y-1 flex-1">
              <h3 className="text-xs font-bold text-rose-300">
                Confirmar Exclusão de Perfil Salvo
              </h3>
              <p className="text-xs text-slate-300">
                Tem certeza que deseja excluir o perfil{' '}
                <strong className="text-rose-200">"{profileToDelete.name}"</strong>? Esta ação removerá as definições da memória local do EA.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-rose-500/20">
            <button
              type="button"
              onClick={() => setProfileToDelete(null)}
              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs text-slate-300 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmDeleteCustomProfile}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Sim, Excluir Perfil
            </button>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE RESTAURAÇÃO PARA PADRÕES */}
      {showResetConfirmModal && (
        <div className="bg-amber-950/40 border border-amber-500/50 p-4 rounded-xl space-y-3 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-amber-500/20 rounded-lg text-amber-400 shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div className="space-y-1 flex-1">
              <h3 className="text-xs font-bold text-amber-300">
                Restaurar Padrões de Fábrica do EA?
              </h3>
              <p className="text-xs text-slate-300">
                Carrega a parametrização de fábrica (Pirâmide &amp; Confluência, entrada no fechamento do
                bloco, sem SL/TP fixos na mãe). Ela entra como a estratégia
                <b> "Padrão de Fábrica (Pirâmide 10R)"</b> na biblioteca e passa a ser a ativa — a
                estratégia que está em uso <b>não é apagada</b>: continua no Estúdio com os seus números.
                O Robô fica <b>pausado</b>.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-amber-500/20">
            <button
              type="button"
              onClick={() => setShowResetConfirmModal(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs text-slate-300 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmResetToDefaults}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-bold text-slate-950 transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar Padrões
            </button>
          </div>
        </div>
      )}

      {/* SELETOR DE ABAS PRINCIPAIS DO PAINEL — LINHA AMPLIADA E DESTACADA */}
      <div className="flex items-center gap-2.5 p-2 sm:p-2.5 bg-slate-900/95 border border-slate-800 rounded-xl overflow-x-auto shadow-md">
        <button
          type="button"
          onClick={() => setActiveTab('strategy')}
          className={`flex items-center gap-2.5 px-4 sm:px-5 py-3 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shadow-xs ${
            activeTab === 'strategy'
              ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/60 shadow-md ring-1 ring-emerald-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 border border-transparent'
          }`}
        >
          <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400 shrink-0" />
          <span>1. Estratégia & Gatilhos</span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-950 text-slate-200 border border-slate-700 font-bold ml-1">
            {config.strategyMode === 'SIGNAL_STACK'
              ? 'C/V'
              : config.strategyMode === 'PYRAMID_FLOW_CONFLUENCE'
              ? 'Pirâmide'
              : 'Reteste'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('filters')}
          className={`flex items-center gap-2.5 px-4 sm:px-5 py-3 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shadow-xs ${
            activeTab === 'filters'
              ? 'bg-sky-500/25 text-sky-300 border border-sky-500/60 shadow-md ring-1 ring-sky-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 border border-transparent'
          }`}
        >
          <Activity className="w-4 h-4 sm:w-5 sm:h-5 text-sky-400 shrink-0" />
          <span>2. Filtros de Fluxo</span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-950 text-slate-200 border border-slate-700 font-bold ml-1">
            Δ ±{config.minDeltaThreshold}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('risk')}
          className={`flex items-center gap-2.5 px-4 sm:px-5 py-3 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shadow-xs ${
            activeTab === 'risk'
              ? 'bg-amber-500/25 text-amber-300 border border-amber-500/60 shadow-md ring-1 ring-amber-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 border border-transparent'
          }`}
        >
          <Shield className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 shrink-0" />
          <span>3. Gestão de Risco & Alvos</span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-950 text-slate-200 border border-slate-700 font-bold ml-1">
            SL/TP & Trailing
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('schedule')}
          className={`flex items-center gap-2.5 px-4 sm:px-5 py-3 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shadow-xs ${
            activeTab === 'schedule'
              ? 'bg-purple-500/25 text-purple-300 border border-purple-500/60 shadow-md ring-1 ring-purple-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 border border-transparent'
          }`}
        >
          <Clock className="w-4 h-4 sm:w-5 sm:h-5 text-purple-400 shrink-0" />
          <span>4. Horários B3 & Execução</span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-950 text-slate-200 border border-slate-700 font-bold ml-1">
            {config.tradingHoursEnabled ? `${config.tradingStartTime}-${config.tradingStopEntriesTime}` : '24h'}
          </span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* ABA 1: ESTRATÉGIA, GATILHOS & ATIVO                                       */}
      {/* ========================================================================= */}
      {activeTab === 'strategy' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Identificação do EA & Ativo MT5 */}
          <CollapsibleSection
            title="Identificação do EA & Ativo MT5"
            icon={Layers}
            trailing={<span className="text-[10px] font-mono text-slate-500 shrink-0">B3 WIN$</span>}
            summary={`${config.symbol} · box ${config.boxPoints} pts · ${config.contracts} ctros · magic ${config.magicNumber}`}
            defaultOpen={true}
          >
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Código do Ativo (B3)</label>
                <input
                  type="text"
                  value={config.symbol}
                  onChange={(e) => handleConfigChange('symbol', e.target.value.toUpperCase())}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden"
                />
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  O gráfico opera o vigente ({chartSymbolFor(asset)}) — vire o vencimento aqui quando ele
                  rolar. A série contínua ({asset.primarySymbol}) é código de teste de histórico, não de operação.
                </span>
              </div>

              <div
                ref={renkoFieldRef}
                id="ea-param-renko-box"
                className={`rounded-lg transition-shadow duration-300 ${
                  renkoFlash ? 'ring-2 ring-emerald-400/70 bg-emerald-400/5 -mx-2 px-2 py-1' : ''
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-400">Tamanho do Renko (box)</label>
                  <span className="font-mono text-emerald-400 font-semibold">
                    {config.boxPoints} pts ({renkoScaleLabel(config.boxPoints, asset)})
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="relative">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={RENKO_R_MIN}
                      max={RENKO_R_MAX}
                      step={1}
                      value={displayedR}
                      onChange={(e) => {
                        setBoxRDraft(e.target.value);
                        setBoxPtsDraft(null);
                      }}
                      onBlur={() => applyRenkoBox(true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') applyRenkoBox(true);
                      }}
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 pr-8 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      title={`Box em R. 1R = ${tick} pts; faixa de ${RENKO_R_MIN}R a ${RENKO_R_MAX}R.`}
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-500 pointer-events-none">
                      R
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={tick}
                      max={RENKO_R_MAX * tick}
                      step={tick}
                      value={displayedPts}
                      onChange={(e) => {
                        setBoxPtsDraft(e.target.value);
                        setBoxRDraft(null);
                      }}
                      onBlur={() => applyRenkoBox(false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') applyRenkoBox(false);
                      }}
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 pr-11 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      title={`Box em pontos (o que o motor mede), encaixado em múltiplos de ${tick} pts.`}
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-500 pointer-events-none">
                      pts
                    </span>
                  </div>
                </div>
                <span
                  className={`text-[10px] mt-1 block ${hasPendingBox ? 'text-amber-400' : 'text-slate-500'}`}
                >
                  {hasPendingBox && targetPts !== null
                    ? `Pendente: ${renkoScaleLabel(targetPts, asset)} = ${targetPts} pts — Enter (ou sair do campo) aplica`
                    : `1R = ${tick} pts no ${asset.label} · faixa de ${RENKO_R_MIN}R a ${RENKO_R_MAX}R. Aplicar redesenha todo o histórico na escala nova.`}
                </span>
              </div>

              <div>
                <label className="block text-slate-400 mb-1 flex items-center gap-1">
                  <Hash className="w-3 h-3 text-emerald-400" />
                  Magic Number (Identificador de Ordens do Robô Mãe)
                </label>
                <input
                  type="number"
                  value={config.magicNumber || 102030}
                  onChange={(e) => handleConfigChange('magicNumber', Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden"
                />
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  Placa do Robô 1 no MT5: a ponte carimba cada entrada com este número e as saídas
                  automáticas (inversão, zeragem de horário) só fecham posições com a mesma placa —
                  ordens da Boleta manual (placa 999999) nunca são tocadas pelo robô.
                </span>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Comentário das Ordens (Tag MT5)</label>
                <input
                  type="text"
                  maxLength={30}
                  value={config.orderComment || 'Renko10R_Flow'}
                  onChange={(e) => handleConfigChange('orderComment', e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>
          </CollapsibleSection>

          {/* Perfis de Configuração Rápida */}
          <CollapsibleSection
            title="Perfis de Configuração Rápida (1-clique)"
            icon={SlidersHorizontal}
            trailing={
              <span className="text-[10px] font-mono text-slate-500 shrink-0">
                {builtInPresets.length + customProfiles.length} perfis
              </span>
            }
            summary={`em uso: ${config.profileName || '—'} · abrir e tocar num perfil aplica na hora`}
          >
            <div className="flex flex-col gap-1.5">
              {(() => {
                const currentAssetKey = toAssetKey(config.assetId || config.symbol);
                const homologadosPresets = builtInPresets.filter((p) => (p.targetAsset || 'WIN') === currentAssetKey);
                const outrosPresets = builtInPresets.filter((p) => (p.targetAsset || 'WIN') !== currentAssetKey);
                return (
                  <>
                    {homologadosPresets.length > 0 && (
                      <div className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider px-1 pt-1 pb-0.5 flex items-center gap-1.5">
                        <span>🎯 Homologados para {currentAssetKey}</span>
                      </div>
                    )}
                    {homologadosPresets.map((p) => (
                      <PresetRow
                        key={p.id}
                        preset={p}
                        accent="emerald"
                        isCurrent={config.profileName === p.name}
                        onApply={() => handleApplyPreset(p)}
                      />
                    ))}

                    {outrosPresets.length > 0 && (
                      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider px-1 pt-2 pb-0.5 flex items-center gap-1.5">
                        <span>🌐 Demais Ativos</span>
                      </div>
                    )}
                    {outrosPresets.map((p) => (
                      <PresetRow
                        key={p.id}
                        preset={p}
                        accent="neutral"
                        isCurrent={config.profileName === p.name}
                        onApply={() => handleApplyPreset(p)}
                      />
                    ))}
                  </>
                );
              })()}

              {customProfiles.map((cp) => (
                <PresetRow
                  key={cp.id}
                  preset={cp}
                  accent="neutral"
                  isCurrent={config.profileName === cp.name}
                  onApply={() => handleApplyPreset(cp)}
                  onDelete={() => setProfileToDelete({ id: cp.id, name: cp.name })}
                />
              ))}
            </div>
          </CollapsibleSection>

          {/* ========================================================================= */}
          {/* MODELOS & ESTRATÉGIAS DO ROBÔ MÃE EM LINHAS INDIVIDUALIZADAS POR ATIVO   */}
          {/* ========================================================================= */}
          <div className="bg-slate-900/90 border border-slate-800 p-4 rounded-xl space-y-3.5 shadow-lg">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-100 uppercase tracking-wider flex items-center gap-2">
                    <span>Modelos & Estratégias do Robô Mãe</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-950/80 text-indigo-300 border border-indigo-800 font-bold">
                      {modelAssetFilter}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Selecione a estratégia ativa do robô com parâmetros calibrados individualmente por ativo
                  </p>
                </div>
              </div>

              {/* Seletor Rápido de Ativo para Navegação */}
              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
                {(['WIN', 'WDO', 'BIT'] as const).map((key) => {
                  const isCur = modelAssetFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleSelectModelAsset(key)}
                      className={`px-2.5 py-1 text-[10px] font-bold font-mono rounded transition-all cursor-pointer ${
                        isCur
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-xs'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {key === 'WIN' ? 'WIN (Índice)' : key === 'WDO' ? 'WDO (Dólar)' : 'BIT (Bitcoin)'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cabeçalho da Tabela em Linhas */}
            <div className="hidden lg:grid grid-cols-12 gap-2 px-3 py-1.5 text-[10px] font-semibold text-slate-500 uppercase tracking-wider bg-slate-950/50 rounded-lg border border-slate-800/40">
              <div className="col-span-4 flex items-center gap-1.5">
                <span>Estratégia / Modelo</span>
              </div>
              <div className="col-span-2 text-center">Status / Ação</div>
              <div className="col-span-6 text-left">Parâmetros na Linha (Bloco · Lote · SL · TP · Δ · Gatilho)</div>
            </div>

            {/* Linhas de Cada Estratégia */}
            <div className="flex flex-col gap-2">
              {(() => {
                const baseModels = MODEL_STRATEGIES_BY_ASSET[modelAssetFilter] || [];
                // Converte perfis criados pelo operador (ex: "Mac") para a lista de modelos
                const customModelItems: ModelStrategyItem[] = customProfiles
                  .filter((cp) => !cp.targetAsset || cp.targetAsset === modelAssetFilter)
                  .map((cp) => {
                    const c = cp.config;
                    const rLabel = renkoScaleLabel(c.boxPoints, ASSETS[modelAssetFilter === 'BIT' ? 'BTCBR' : modelAssetFilter]);
                    const slTxt = c.stopLossPoints > 0 ? `${c.stopLossPoints} pts` : 'Virada';
                    const tpTxt = c.takeProfitPoints > 0 ? `${c.takeProfitPoints} pts` : 'Surfe';
                    const entryTxt = c.entryTriggerType === 'PULLBACK_ENTRY' ? 'Limit Reteste' : 'A Mercado';
                    return {
                      id: `custom-${cp.id}`,
                      name: cp.name,
                      targetAsset: modelAssetFilter,
                      mode: c.strategyMode || 'PYRAMID_FLOW_CONFLUENCE',
                      scaleR: `${rLabel} (${c.boxPoints}p)`,
                      contracts: c.contracts || 1,
                      slLabel: slTxt,
                      tpLabel: tpTxt,
                      delta: c.minDeltaThreshold || 300,
                      entryTypeLabel: entryTxt,
                      description: `Perfil do Operador salvo no sistema (${cp.name}).`,
                      configPatch: {
                        ...c,
                        profileName: cp.name,
                      },
                      isCustom: true,
                    };
                  });

                const allModels = [...customModelItems, ...baseModels];

                return allModels.map((item) => {
                  const override = modelCustomOverrides[item.id] || {};
                  const isCurrentlyActive = activeModelIds[item.targetAsset] === item.id;

                  // Valores dinâmicos (com override da engrenagem se houver)
                  const effBoxPts = override.boxPoints ?? item.configPatch.boxPoints ?? 50;
                  const effR = renkoScaleLabel(effBoxPts, ASSETS[item.targetAsset === 'BIT' ? 'BTCBR' : item.targetAsset]);
                  const effContracts = override.contracts ?? item.configPatch.contracts ?? item.contracts;
                  const effSlPts = override.stopLossPoints ?? item.configPatch.stopLossPoints ?? 0;
                  const effTpPts = override.takeProfitPoints ?? item.configPatch.takeProfitPoints ?? 0;
                  const effDelta = override.minDeltaThreshold ?? item.configPatch.minDeltaThreshold ?? item.delta;
                  const effEntryType = override.entryTriggerType ?? item.configPatch.entryTriggerType ?? 'MARKET_ON_CLOSE';

                  const slDisplay = effSlPts > 0 ? `${effSlPts} pts` : item.slLabel;
                  const tpDisplay = effTpPts > 0 ? `${effTpPts} pts` : item.tpLabel;
                  const entryDisplay = effEntryType === 'PULLBACK_ENTRY' ? 'Limit Reteste' : item.entryTypeLabel;
                  const scaleDisplay = `${effR} (${effBoxPts}p)`;

                  return (
                    <div
                      key={item.id}
                      className={`flex flex-col lg:grid lg:grid-cols-12 items-start lg:items-center gap-2 px-3 py-2.5 rounded-xl border transition-all ${
                        isCurrentlyActive
                          ? 'bg-slate-900/95 border-emerald-500/60 ring-1 ring-emerald-500/30 shadow-md'
                          : 'bg-slate-950/70 border-slate-800/80 hover:border-slate-700 hover:bg-slate-900/50'
                      }`}
                    >
                      {/* Coluna 1: Nome da Estratégia, Ativo e Descrição */}
                      <div className="w-full lg:col-span-4 flex items-center justify-between lg:justify-start gap-2 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              isCurrentlyActive
                                ? 'bg-emerald-400 animate-pulse shadow-[0_0_6px_#34d399]'
                                : 'bg-slate-600'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-100 truncate flex items-center gap-1.5" title={item.name}>
                              <span>{item.name}</span>
                              {item.isCustom && (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/50">
                                  ⭐ PERFIL
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-indigo-950 text-indigo-300 border border-indigo-800/60">
                                {item.targetAsset}
                              </span>
                              <span className="text-[10px] text-slate-400 truncate max-w-[200px]" title={item.description}>
                                {item.description}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Coluna 2: Botão Play/Pause */}
                      <div className="w-full lg:col-span-2 flex items-center justify-between lg:justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleModelActive(item)}
                          className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer shadow-xs ${
                            isCurrentlyActive
                              ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-700/80 hover:bg-emerald-900/90'
                              : 'bg-slate-900 text-slate-400 border border-slate-800 hover:bg-slate-800 hover:text-slate-200'
                          }`}
                          title={isCurrentlyActive ? `Pausar ${item.name} em ${item.targetAsset}` : `Ativar ${item.name} em ${item.targetAsset}`}
                        >
                          {isCurrentlyActive ? (
                            <>
                              <Play className="w-2.5 h-2.5 fill-emerald-400 text-emerald-400" />
                              <span>Executando</span>
                            </>
                          ) : (
                            <>
                              <Square className="w-2 h-2 fill-slate-400 text-slate-400" />
                              <span>Ativar</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Coluna 3: Parâmetros Operacionais na Linha + Botão Engrenagem ⚙️ */}
                      <div className="w-full lg:col-span-6 flex flex-wrap items-center justify-between gap-1.5 text-[9.5px] font-mono">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {/* Bloco Renko */}
                          <span className="px-1.5 py-0.5 rounded bg-sky-950/50 text-sky-300 border border-sky-800/60 font-bold" title="Tamanho do Bloco Renko">
                            <span className="text-sky-500 font-sans mr-0.5">R:</span>
                            <span>{scaleDisplay}</span>
                          </span>

                          {/* Lote */}
                          <span className="px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-300 border border-slate-700/60" title="Contratos Base">
                            <span className="text-slate-500 font-sans mr-0.5">L:</span>
                            <strong className="text-slate-200">{effContracts}ct</strong>
                          </span>

                          {/* Stop Loss */}
                          <span className="px-1.5 py-0.5 rounded bg-rose-950/40 text-rose-300 border border-rose-900/40" title="Stop Loss">
                            <span className="text-rose-500 font-sans mr-0.5">SL:</span>
                            <strong className="text-rose-200">{slDisplay}</strong>
                          </span>

                          {/* Take Profit */}
                          <span className="px-1.5 py-0.5 rounded bg-emerald-950/40 text-emerald-300 border border-emerald-900/40" title="Take Profit">
                            <span className="text-emerald-500 font-sans mr-0.5">TP:</span>
                            <strong className="text-emerald-200">{tpDisplay}</strong>
                          </span>

                          {/* Delta Mínimo */}
                          <span className="px-1.5 py-0.5 rounded bg-amber-950/40 text-amber-300 border border-amber-900/40" title="Delta Mínimo de Agressão">
                            <span className="text-amber-500 font-sans mr-0.5">Δ:</span>
                            <strong className="text-amber-200">±{effDelta}</strong>
                          </span>

                          {/* Gatilho */}
                          <span className="px-1.5 py-0.5 rounded bg-purple-950/40 text-purple-300 border border-purple-900/40 font-sans text-[9px]" title="Tipo de Disparo da Entrada">
                            {entryDisplay}
                          </span>
                        </div>

                        {/* Botão de Engrenagem (⚙️) */}
                        <button
                          type="button"
                          onClick={() => handleOpenModelConfig(item)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-950/80 hover:bg-indigo-900 text-indigo-300 hover:text-white border border-indigo-700/60 hover:border-indigo-500 transition-all text-[10px] font-bold cursor-pointer shadow-xs ml-auto"
                          title={`Configurar todos os parâmetros de ${item.name}`}
                        >
                          <Settings className="w-3 h-3 text-indigo-400" />
                          <span>⚙️ Config</span>
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {/* Parâmetros Específicos da Pirâmide / Acumulação */}
          {(config.strategyMode === 'PYRAMID_FLOW_CONFLUENCE' || config.strategyMode === 'SIGNAL_STACK') && (
            <CollapsibleSection
              title={config.strategyMode === 'SIGNAL_STACK' ? 'Parâmetros da Acumulação C/V' : 'Parâmetros da Pirâmide Ativa'}
              icon={Layers}
              iconClass="text-emerald-400"
              trailing={<span className="text-[10px] font-mono text-slate-500 shrink-0">PIRÂMIDE</span>}
              summary={`ENTRADA: ${config.pyramidEntryType === 'BOX_50_LIMIT'
                ? 'LIMIT A 50% DO BOX'
                : config.pyramidEntryType === 'BOX_OPEN_LIMIT'
                ? 'LIMIT NA ENTRADA DO BOX'
                : 'MERCADO NO FECHAMENTO DO BLOCO'} · MÁX 10 NÍVEIS${config.moveMainToBreakevenOnPyramidTp ? ' · MÃE NO BREAKEVEN' : ''}${config.trailingStop ? ' · MÃE NO TRAILING' : ''}`}
              defaultOpen={true}
            >
              <div className="flex flex-col gap-3 text-xs">
                {/* Card 1: ORDEM MÃE (SURFE) */}
                <div className="bg-slate-950/70 p-3.5 rounded-lg border border-slate-800 space-y-2.5">
                  <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider block">🏄 Ordem Mãe (Surfe)</span>
                  <div>
                    <label className="block text-slate-400 mb-1">Contratos da Ordem Mãe</label>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={config.contracts}
                      onChange={(e) => handleConfigChange('contracts', Math.max(1, Number(e.target.value)))}
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden"
                    />
                    <span className="text-[10px] text-slate-500 mt-0.5 block">
                      Aberta no 1º bloco do sinal e mantida até a virada do fluxo
                      {config.moveMainToBreakevenOnPyramidTp
                        ? ` (protegida no breakeven +${config.breakevenOffsetPoints ?? 5} pts quando uma pirâmide bate o TP).`
                        : config.trailingStop
                        ? ` (protegida pelo gatilho de +${config.trailingActivationPoints ?? 60} pts).`
                        : ' (sem TP/SL fixos).'}
                      {config.trailingStop
                        ? ` Depois do gatilho, o stop ainda acompanha a perna a ${config.trailingDistancePoints ?? 50} pts.`
                        : ''}
                    </span>
                  </div>
                  <label className="flex items-start gap-2 text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={config.holdMainUntilFlip !== false}
                      onChange={(e) => handleConfigChange('holdMainUntilFlip', e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer mt-0.5"
                    />
                    <span>Surfar até inversão do fluxo</span>
                  </label>
                </div>

                {/* Card 2: ORDENS DA PIRÂMIDE */}
                <div className="bg-slate-950/70 p-3.5 rounded-lg border border-emerald-500/30 space-y-2.5">
                  <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider block">🔺 Ordens da Pirâmide</span>
                  <div>
                    <label className="block text-slate-400 mb-1">Contratos por Pirâmide</label>
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={config.pyramidContracts || 1}
                      onChange={(e) => handleConfigChange('pyramidContracts', Math.max(1, Number(e.target.value)))}
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden"
                    />
                  </div>
                  {config.strategyMode === 'SIGNAL_STACK' && (
                    <div className="col-span-full p-2.5 rounded-md border border-amber-700/50 bg-amber-950/30 text-[11px] text-amber-200/90">
                      <strong className="text-amber-300">Acumulação C/V:</strong> os campos de TP e stop abaixo ficam
                      desligados nesta gestão. A saída é uma só — o <strong>sinal oposto</strong> fecha todas as posições
                      abertas. Para alvo por contrato, use a gestão Pirâmide.
                    </div>
                  )}
                  <div>
                    <label className="block text-slate-400 mb-1">Alvo TP da Pirâmide</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="25"
                        max="150"
                        step="25"
                        value={config.strategyMode === 'SIGNAL_STACK' ? 0 : config.pyramidTpPoints || 50}
                        disabled={config.strategyMode === 'SIGNAL_STACK'}
                        onChange={(e) => handleConfigChange('pyramidTpPoints', Math.max(25, Number(e.target.value) || 25))}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden disabled:opacity-40 disabled:cursor-not-allowed"
                      />
                      <span className="text-[11px] font-mono text-emerald-400 font-bold shrink-0">pts</span>
                    </div>
                    <span className="text-[10px] text-emerald-400/80 mt-0.5 block">
                      Obrigatório: zero não é válido — mínimo 25 pts (50 pts = 1 box a favor).
                    </span>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Stop da Pirâmide (opcional)</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="0"
                        max="150"
                        step="25"
                        value={config.strategyMode === 'SIGNAL_STACK' ? 0 : config.pyramidSlPoints ?? 0}
                        disabled={config.strategyMode === 'SIGNAL_STACK'}
                        onChange={(e) => {
                          const raw = Number(e.target.value) || 0;
                          handleConfigChange('pyramidSlPoints', raw <= 0 ? 0 : Math.max(25, raw));
                        }}
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-rose-500 focus:outline-hidden"
                      />
                      <span className="text-[11px] font-mono text-rose-400 font-bold shrink-0">pts</span>
                    </div>
                    <span className={`text-[10px] mt-0.5 block ${(config.pyramidSlPoints ?? 0) === 0 ? 'text-slate-500' : 'text-rose-300/90'}`}>
                      {(config.pyramidSlPoints ?? 0) === 0
                        ? '0 = sem stop fixo: saída só pela inversão do fluxo (regra clássica).'
                        : `Proteção extra: cada pirâmide será liquidada se perder ${config.pyramidSlPoints} pts.`}
                    </span>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Tipo de Entrada (Mãe e Pirâmide)</label>
                    <select
                      value={config.pyramidEntryType || 'MARKET_ON_CLOSE'}
                      onChange={(e) =>
                        handleConfigChange(
                          'pyramidEntryType',
                          e.target.value as 'MARKET_ON_CLOSE' | 'BOX_50_LIMIT' | 'BOX_OPEN_LIMIT'
                        )
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono text-[11px] focus:border-emerald-500 focus:outline-hidden font-semibold"
                    >
                      <option value="MARKET_ON_CLOSE">⚡ Fechamento a Mercado</option>
                      <option value="BOX_50_LIMIT">🎯 50% do Box (Limit)</option>
                      <option value="BOX_OPEN_LIMIT">🚪 Entrada do Box (Limit)</option>
                    </select>
                    <span className="block text-[10px] text-slate-500 mt-0.5">
                      {config.pyramidEntryType === 'BOX_50_LIMIT'
                        ? 'Limit na metade do box que fechou (renko, range ou pontos): só executa se o preço recuar.'
                        : config.pyramidEntryType === 'BOX_OPEN_LIMIT'
                        ? 'Limit na abertura do box que fechou (recuo de 100%): entrada mais barata, risco de não ser executada.'
                        : 'Executa a mercado no preço de fechamento do bloco.'}
                    </span>
                  </div>
                  {config.pyramidEntryType !== 'MARKET_ON_CLOSE' && (
                    <div>
                      <label className="block text-slate-400 mb-1">Validade da Limit (boxes)</label>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        value={config.pullbackMaxBoxesWait ?? 2}
                        onChange={(e) =>
                          handleConfigChange('pullbackMaxBoxesWait', Math.min(10, Math.max(1, Number(e.target.value) || 1)))
                        }
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden"
                      />
                      <span className="block text-[10px] text-slate-500 mt-0.5">
                        Se o preço não recuar até a Limit em {config.pullbackMaxBoxesWait ?? 2} box(es), a ordem é cancelada.
                      </span>
                    </div>
                  )}
                </div>

                {/* Card 3: REGRAS DE SAÍDA */}
                <div className="bg-slate-950/70 p-3.5 rounded-lg border border-slate-800 space-y-2.5">
                  <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider block">🔄 Regras de Saída</span>
                  <label className="flex items-start gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.closeAllOnFlowFlip !== false}
                      onChange={(e) => handleConfigChange('closeAllOnFlowFlip', e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer mt-0.5"
                    />
                    <span>Zerar TUDO na inversão do fluxo (mãe + pirâmides)</span>
                  </label>

                  <div className="space-y-2.5 pt-2 border-t border-slate-800">
                    <span className="text-[10px] font-bold text-emerald-400/90 uppercase tracking-wider block">
                      🛡️ Proteção da Ordem Mãe
                    </span>

                    <label className="flex items-start gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.moveMainToBreakevenOnPyramidTp === true}
                        onChange={(e) => handleConfigChange('moveMainToBreakevenOnPyramidTp', e.target.checked)}
                        className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer mt-0.5"
                      />
                      <span>Breakeven na mãe ao bater TP de pirâmide</span>
                    </label>

                    <label className="flex items-start gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.trailingStop === true}
                        onChange={(e) => handleConfigChange('trailingStop', e.target.checked)}
                        className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer mt-0.5"
                      />
                      <span>Proteção móvel da mãe (gatilho + acompanhamento)</span>
                    </label>

                    {(config.moveMainToBreakevenOnPyramidTp || config.trailingStop) && (
                      <div className="ml-5 space-y-2.5">
                        {config.trailingStop && (
                          <div>
                            <label className="block text-slate-400 mb-1">Gatilho de ativação</label>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min="25"
                                max="500"
                                step="25"
                                value={config.trailingActivationPoints ?? 60}
                                onChange={(e) =>
                                  handleConfigChange('trailingActivationPoints', Math.max(25, Number(e.target.value) || 25))
                                }
                                className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden"
                              />
                              <span className="text-[11px] font-mono text-emerald-400 font-bold shrink-0">pts a favor</span>
                            </div>
                            <span className="block text-[10px] text-slate-500 mt-0.5">
                              Nada de stop antes disso: a mãe surfa os primeiros {config.trailingActivationPoints ?? 60} pts livre.
                            </span>
                          </div>
                        )}

                        {config.trailingStop && (
                          <div>
                            <label className="block text-slate-400 mb-1">Distância do acompanhamento</label>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min="25"
                                max="300"
                                step="25"
                                value={config.trailingDistancePoints ?? 50}
                                onChange={(e) =>
                                  handleConfigChange('trailingDistancePoints', Math.max(25, Number(e.target.value) || 25))
                                }
                                className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden"
                              />
                              <span className="text-[11px] font-mono text-emerald-400 font-bold shrink-0">pts</span>
                            </div>
                            <span className="block text-[10px] text-slate-500 mt-0.5">
                              Depois do gatilho o stop segue a máxima (compra) ou a mínima (venda) sempre a{' '}
                              {config.trailingDistancePoints ?? 50} pts do extremo da perna.
                            </span>
                          </div>
                        )}

                        <div>
                          <label className="block text-slate-400 mb-1">Piso de proteção (taxas B3)</label>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-emerald-400 font-bold">{config.breakevenOffsetPoints ?? 5} pts</span>
                            <span className="text-[10px] text-slate-500">edite na Boleta do gráfico</span>
                          </div>
                          <span className="block text-[10px] text-slate-500 mt-0.5">
                            Mínimo que o stop garante: entrada + {config.breakevenOffsetPoints ?? 5} pts.
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </CollapsibleSection>
          )}

          {/* Parâmetros Específicos do Reteste / Pullback */}
          {config.strategyMode === 'PULLBACK_RETEST' && (
            <CollapsibleSection
              title="Parâmetros da Entrada Reteste / Pullback"
              icon={Target}
              iconClass="text-neutral-400"
              trailing={<span className="text-[10px] font-mono text-slate-500 shrink-0">RETESTE</span>}
              summary={`${config.entryTriggerType === 'PULLBACK_ENTRY' ? 'Ordem Limitada' : 'A Mercado'} · ${config.contracts} ctros`}
              defaultOpen={true}
            >
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Contratos da Entrada (Ordem Mãe)</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={config.contracts}
                    onChange={(e) =>
                      handleConfigChange('contracts', Math.min(100, Math.max(1, Number(e.target.value) || 1)))
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden font-semibold"
                  />
                  <span className="block text-[10px] text-slate-500 mt-0.5">
                    Lote inicial da estratégia Reteste.
                  </span>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Tipo de Entrada da Ordem</label>
                  <select
                    value={config.entryTriggerType}
                    onChange={(e) =>
                      handleConfigChange('entryTriggerType', e.target.value as 'MARKET_ON_CLOSE' | 'PULLBACK_ENTRY')
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden font-semibold"
                  >
                    <option value="PULLBACK_ENTRY">🎯 No Reteste / Pullback (Ordem Limitada)</option>
                    <option value="MARKET_ON_CLOSE">⚡ A Mercado no Fechamento do Box</option>
                  </select>
                  <span className="block text-[11px] text-slate-500 mt-1">
                    {config.entryTriggerType === 'PULLBACK_ENTRY'
                      ? 'Posiciona ordem limitada na abertura: só aciona se o preço recuar para testar o nível.'
                      : 'Executa imediatamente a mercado no preço de fechamento do tijolo.'}
                  </span>
                </div>

                {config.entryTriggerType === 'PULLBACK_ENTRY' && (
                  <div className="p-3 bg-emerald-500/5 rounded-lg border border-emerald-500/20 space-y-2.5">
                    <div>
                      <label className="block text-slate-300 text-[11px] mb-1 font-semibold">
                        Nível do Reteste / Recuo da Ordem
                      </label>
                      <select
                        value={config.pullbackTarget}
                        onChange={(e) =>
                          handleConfigChange(
                            'pullbackTarget',
                            e.target.value as 'BOX_OPEN' | 'BOX_50_PCT' | 'CUSTOM_POINTS'
                          )
                        }
                        className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-100 font-mono text-[11px]"
                      >
                        <option value="BOX_OPEN">Abertura do Box (100% de recuo)</option>
                        <option value="BOX_50_PCT">50% do Box (Metade do tijolo)</option>
                        <option value="CUSTOM_POINTS">Personalizado em Pontos</option>
                      </select>
                    </div>

                    {config.pullbackTarget === 'CUSTOM_POINTS' && (
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                          <span>Recuo em Pontos:</span>
                          <span className="font-mono text-emerald-300">{config.pullbackCustomPoints} pts</span>
                        </div>
                        <input
                          type="range"
                          min={isWdo ? "0.5" : "5"}
                          max={isWdo ? "10" : "50"}
                          step={isWdo ? "0.5" : "5"}
                          value={config.pullbackCustomPoints}
                          onChange={(e) => handleConfigChange('pullbackCustomPoints', Number(e.target.value))}
                          className="w-full accent-emerald-500"
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
                      <span>Cancelar se afastar sem voltar:</span>
                      <span className="font-mono text-slate-200">{config.pullbackMaxBoxesWait} boxes</span>
                    </div>
                  </div>
                )}
              </div>
            </CollapsibleSection>
          )}

          {/* Robô 2 (Sombra) */}
          <CollapsibleSection
            title={SHADOW_LABEL}
            icon={Cpu}
            trailing={<span className="text-[10px] font-mono text-slate-500 shrink-0">PAPEL · SEM ORDEM REAL</span>}
            summary={
              config.shadowRobot?.enabled
                ? `ligado · escala ${config.shadowRobot?.scaleR}R`
                : 'desligado'
            }
          >
            <ShadowRobotPanel onPatchConfig={(patch) => handleConfigChange('shadowRobot', patch.shadowRobot)} variant="page" />
          </CollapsibleSection>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ABA 2: FILTROS DE FLUXO & MICROESTRUTURA                                  */}
      {/* ========================================================================= */}
      {activeTab === 'filters' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Limiar de Agressão & Assimetria de Fluxo */}
          <CollapsibleSection
            title="Limiar de Agressão & Assimetria de Fluxo (Delta)"
            icon={Zap}
            trailing={<span className="text-[10px] font-mono text-emerald-400 shrink-0">MICROESTRUTURA</span>}
            summary={`Δ ±${config.minDeltaThreshold} ctros${config.adaptiveThresholdEnabled ? ' · auto-calibrado' : ' · fixo'}${config.flowDivergenceMin ? ` · diverg. ≥ ${Math.round(config.flowDivergenceMin * 100)}%` : ''}`}
            defaultOpen={true}
          >
            <div className="space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-400">Delta Mínimo de Agressão</label>
                  <span className="font-mono text-emerald-400 font-semibold">
                    ±{config.minDeltaThreshold} ctros
                  </span>
                </div>
                <input
                  type="range"
                  min="50"
                  max="600"
                  step="25"
                  value={config.minDeltaThreshold}
                  onChange={(e) => handleConfigChange('minDeltaThreshold', Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.requireCvdNewExtreme}
                    onChange={(e) => handleConfigChange('requireCvdNewExtreme', e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer"
                  />
                  <span>Exigir CVD em Nova Máxima/Mínima</span>
                </label>
              </div>

              {/* Limiar auto-calibrado do pregão */}
              <div className="pt-2 mt-1 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.adaptiveThresholdEnabled}
                      onChange={(e) => handleConfigChange('adaptiveThresholdEnabled', e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer"
                    />
                    <span className="font-semibold">Limiar Auto-Calibrado do Pregão</span>
                  </label>
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider">Assimetria Intradia</span>
                </div>
                {config.adaptiveThresholdEnabled && (
                  <div className="space-y-2">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-slate-400">Percentil do dia</label>
                        <span className="font-mono text-emerald-400 font-semibold">P{Math.round((config.adaptiveThresholdPercentile ?? 0.6) * 100)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.5"
                        max="0.9"
                        step="0.05"
                        value={config.adaptiveThresholdPercentile ?? 0.6}
                        onChange={(e) => handleConfigChange('adaptiveThresholdPercentile', Number(e.target.value))}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-slate-400">Piso × média do dia</label>
                        <span className="font-mono text-emerald-400 font-semibold">{(config.adaptiveFloorMultiple ?? 1.3).toFixed(1)}×</span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max="2.5"
                        step="0.1"
                        value={config.adaptiveFloorMultiple ?? 1.3}
                        onChange={(e) => handleConfigChange('adaptiveFloorMultiple', Number(e.target.value))}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-slate-400">Janela do Medidor</label>
                        <span className="font-mono text-emerald-400 font-semibold">{config.regimeLookbackBoxes} boxes</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="50"
                        step="5"
                        value={config.regimeLookbackBoxes}
                        onChange={(e) => handleConfigChange('regimeLookbackBoxes', Number(e.target.value))}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                  </div>
                )}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-400">Divergência de Fluxo mínima (escala-free)</label>
                    <span className="font-mono text-emerald-400 font-semibold">
                      {config.flowDivergenceMin ? `${Math.round(config.flowDivergenceMin * 100)}%` : 'desligada'}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="0.6"
                    step="0.05"
                    value={config.flowDivergenceMin ?? 0}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      handleConfigChange('flowDivergenceMin', v <= 0 ? undefined : v);
                    }}
                    className="w-full accent-emerald-500"
                  />
                </div>
                <p className="text-[10px] text-slate-500 leading-snug">
                  Ligado, o Delta Mínimo deixa de ser um número físico travado e vira uma régua que o próprio pregão
                  desenha: corte = MAIOR entre o percentil escolhido das agressões do dia e o piso multiplicador.
                </p>
              </div>
            </div>
          </CollapsibleSection>

          {/* Tendência do Fluxo & Direcionalidade */}
          <CollapsibleSection
            title="Tendência do Fluxo & Direcionalidade (Anti-Serra)"
            icon={Activity}
            trailing={<span className="text-[10px] font-mono text-slate-500 shrink-0">DIRECIONALIDADE</span>}
            summary={`${config.flowTrendFilterEnabled ? `CVD ${config.flowTrendLookback ?? 20}b` : 'tendência off'} · ${config.consolidationFilterEnabled ? 'ER anti-acumulação' : 'acumulação off'} · ${config.exhaustionFilterEnabled ? 'exaustão on' : 'exaustão off'}`}
            defaultOpen={true}
          >
            <div className="space-y-3 text-xs">
              {/* Filtro de Tendência do Fluxo */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.flowTrendFilterEnabled === true}
                      onChange={(e) => handleConfigChange('flowTrendFilterEnabled', e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer"
                    />
                    <span className="font-semibold">Filtro de Tendência do Fluxo (CVD)</span>
                  </label>
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider">Sentido Único</span>
                </div>
                <p className="text-[11px] text-slate-500 leading-snug">
                  Verde (CVD subindo) só compra; vermelho (CVD caindo) só venda. O sinal contra o fluxo é descartado.
                </p>
                {config.flowTrendFilterEnabled === true && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-slate-400">Janela da inclinação</label>
                      <span className="font-mono text-emerald-400 font-semibold">
                        {config.flowTrendLookback ?? 20} boxes
                      </span>
                    </div>
                    <input
                      type="range"
                      min="3"
                      max="40"
                      step="1"
                      value={config.flowTrendLookback ?? 20}
                      onChange={(e) => handleConfigChange('flowTrendLookback', Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                  </div>
                )}
              </div>

              {/* Filtro de Acumulação / Consolidação */}
              <div className="pt-2 mt-1 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.consolidationFilterEnabled}
                      onChange={(e) => handleConfigChange('consolidationFilterEnabled', e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer"
                    />
                    <span className="font-semibold">Filtro de Acumulação (range curto - anti-serra)</span>
                  </label>
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider">Anti-serra</span>
                </div>
                {config.consolidationFilterEnabled && (
                  <div className="space-y-2">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-slate-400">Janela da Direcionalidade</label>
                        <span className="font-mono text-emerald-400 font-semibold">{config.consolidationLookbackBoxes} boxes</span>
                      </div>
                      <input
                        type="range"
                        min="4"
                        max="30"
                        step="1"
                        value={config.consolidationLookbackBoxes}
                        onChange={(e) => handleConfigChange('consolidationLookbackBoxes', Number(e.target.value))}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-slate-400">Corte de Eficiência (ER)</label>
                        <span className="font-mono text-emerald-400 font-semibold">{config.consolidationErMax.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.05"
                        max="0.60"
                        step="0.05"
                        value={config.consolidationErMax}
                        onChange={(e) => handleConfigChange('consolidationErMax', Number(e.target.value))}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Filtro de Exaustão */}
              <div className="pt-2 mt-1 border-t border-slate-800 space-y-2">
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.exhaustionFilterEnabled}
                    onChange={(e) => handleConfigChange('exhaustionFilterEnabled', e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer"
                  />
                  <span className="font-semibold">Filtro de Exaustão de Fluxo</span>
                </label>
                {config.exhaustionFilterEnabled && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-slate-400">Força mínima vs box anterior</label>
                      <span className="font-mono text-emerald-400 font-semibold">{Math.round(config.exhaustionDeltaRatio * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0.3"
                      max="0.9"
                      step="0.05"
                      value={config.exhaustionDeltaRatio}
                      onChange={(e) => handleConfigChange('exhaustionDeltaRatio', Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                  </div>
                )}
              </div>
            </div>
          </CollapsibleSection>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ABA 3: GESTÃO DE RISCO, STOPS & LIMITES FINANCEIROS                       */}
      {/* ========================================================================= */}
      {activeTab === 'risk' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Stop Loss & Take Profit */}
          <CollapsibleSection
            title="Stop Loss, Take Profit & Alvos da Ordem Mãe"
            icon={Shield}
            trailing={<span className="text-[10px] font-mono text-slate-500 shrink-0">RISK / REWARD</span>}
            summary={`SL ${config.stopLossPoints}p · TP ${config.takeProfitPoints}p`}
            defaultOpen={true}
          >
            <div className="space-y-3 text-xs">
              {config.strategyMode === 'PULLBACK_RETEST' ? (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-slate-400">Stop Loss Base</label>
                      <span className="font-mono text-rose-400 font-semibold">
                        {config.stopLossPoints} pts (R$ {slFinancial})
                      </span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="300"
                      step="25"
                      value={config.stopLossPoints}
                      onChange={(e) => handleConfigChange('stopLossPoints', Number(e.target.value))}
                      className="w-full accent-rose-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-slate-400">Take Profit (Alvo Final)</label>
                      <span className="font-mono text-emerald-400 font-semibold">
                        {config.takeProfitPoints} pts (R$ {tpFinancial})
                      </span>
                    </div>
                    <span className="block text-[10px] text-slate-500">
                      edite na Boleta do gráfico (linha “Alvo”)
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-slate-950/70 rounded-lg border border-slate-800 text-[11px] text-slate-400 space-y-1">
                  <p>
                    🧱 Na{' '}
                    <strong className="text-emerald-300">
                      {config.strategyMode === 'SIGNAL_STACK' ? 'Acumulação C/V' : 'Pirâmide & Confluência'}
                    </strong>{' '}
                    não existem Stop Loss e Take Profit globais:
                  </p>
                  <p>
                    {config.strategyMode === 'SIGNAL_STACK' ? (
                      <>· A saída é o SINAL OPOSTO: C fecha tudo que é V e vice-versa. Sem alvo e sem stop por contrato.</>
                    ) : (
                      <>· TP de cada pirâmide (+{config.pyramidTpPoints || 50} pts) e stop opcional são gerenciados por nível.</>
                    )}
                    <br />
                    · Ordem mãe surfa a tendência até a inversão do fluxo (zeragem automática)
                    {config.strategyMode === 'SIGNAL_STACK' ? '.' : ' + breakeven opcional da mãe no TP da pirâmide.'}
                  </p>
                </div>
              )}
            </div>
          </CollapsibleSection>

          {/* Travas de Segurança da Sessão */}
          <CollapsibleSection
            title="Travas Financeiras da Sessão & Metas Diárias"
            icon={DollarSign}
            trailing={<span className="text-[10px] font-mono text-emerald-400 shrink-0">METAS B3</span>}
            summary={`Stop R$ ${config.maxDailyLoss} · Meta R$ ${config.maxDailyProfit} · Máx ${config.maxDailyTrades || 10} trades`}
            defaultOpen={true}
          >
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-400 mb-1">Perda Diária Máx. (Stop Diário)</label>
                  <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded px-2 py-1">
                    <span className="text-slate-500">R$</span>
                    <input
                      type="number"
                      value={config.maxDailyLoss}
                      onChange={(e) => handleConfigChange('maxDailyLoss', Number(e.target.value))}
                      className="w-full bg-transparent text-slate-100 font-mono text-xs focus:outline-hidden"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Meta Diária de Lucro</label>
                  <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded px-2 py-1">
                    <span className="text-slate-500">R$</span>
                    <input
                      type="number"
                      value={config.maxDailyProfit}
                      onChange={(e) => handleConfigChange('maxDailyProfit', Number(e.target.value))}
                      className="w-full bg-transparent text-slate-100 font-mono text-xs focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Trava de Quantidade de Trades no Dia</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={config.maxDailyTrades || 10}
                  onChange={(e) => handleConfigChange('maxDailyTrades', Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-emerald-500 focus:outline-hidden"
                />
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  O EA bloqueia novas ordens após atingir esse limite na sessão.
                </span>
              </div>
            </div>
          </CollapsibleSection>

          {/* Realização Parcial, Breakeven & Trailing Stop Móvel */}
          {config.strategyMode === 'PULLBACK_RETEST' && (
            <CollapsibleSection
              title="Realização Parcial, Breakeven Automático & Trailing Stop Móvel"
              icon={Target}
              iconClass="text-neutral-400"
              trailing={<span className="text-[10px] font-mono text-slate-500 shrink-0">EXECUÇÃO</span>}
              summary={`parcial ${config.enablePartialExit ? `${config.partialContracts} ctros @ ${config.partialPoints}p` : 'off'} · breakeven ${config.moveStopToBreakevenOnPartial ? `+${config.breakevenOffsetPoints ?? 5}p` : 'off'} · trailing ${config.trailingStop ? `+${config.trailingActivationPoints}p / ${config.trailingDistancePoints}p` : 'off'}`}
              defaultOpen={true}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {/* Realização Parcial & Breakeven */}
                <div className="space-y-3 bg-slate-950/70 p-4 rounded-lg border border-slate-800">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 font-semibold text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.enablePartialExit}
                        onChange={(e) => handleConfigChange('enablePartialExit', e.target.checked)}
                        className="w-4 h-4 rounded accent-neutral-500 cursor-pointer"
                      />
                      <span>Habilitar Realização Parcial</span>
                    </label>
                    <span
                      className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                        config.enablePartialExit ? 'text-neutral-300 bg-neutral-500/20' : 'text-slate-500 bg-slate-900'
                      }`}
                    >
                      {config.enablePartialExit ? 'ATIVADA' : 'DESATIVADA'}
                    </span>
                  </div>

                  {config.enablePartialExit && (
                    <div className="space-y-3 pt-1">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-slate-400">Alvo da Parcial:</span>
                          <span className="font-mono text-neutral-400 font-semibold">
                            +{config.partialPoints} pts (R${' '}
                            {pointsToBRL(config.partialPoints, config.partialContracts, asset).toFixed(2)})
                          </span>
                        </div>
                        <input
                          type="range"
                          min="25"
                          max="150"
                          step="25"
                          value={config.partialPoints}
                          onChange={(e) => handleConfigChange('partialPoints', Number(e.target.value))}
                          className="w-full accent-neutral-500"
                        />
                      </div>

                      <div>
                        <label className="block text-slate-400 mb-1">Lote Parcial (Contratos)</label>
                        <input
                          type="number"
                          min="1"
                          max={Math.max(1, config.contracts - 1)}
                          value={config.partialContracts}
                          onChange={(e) =>
                            handleConfigChange('partialContracts', Math.max(1, Number(e.target.value)))
                          }
                          className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono focus:border-neutral-500 focus:outline-hidden"
                        />
                      </div>

                      <div className="pt-1">
                        <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={config.moveStopToBreakevenOnPartial}
                            onChange={(e) => handleConfigChange('moveStopToBreakevenOnPartial', e.target.checked)}
                            className="w-3.5 h-3.5 rounded accent-neutral-500 cursor-pointer"
                          />
                          <span>
                            Mover Stop Loss para Breakeven (+{config.breakevenOffsetPoints} pts) ao bater parcial
                          </span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                {/* Trailing Stop Móvel */}
                <div className="space-y-3 bg-slate-950/70 p-4 rounded-lg border border-slate-800">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 font-semibold text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.trailingStop}
                        onChange={(e) => handleConfigChange('trailingStop', e.target.checked)}
                        className="w-4 h-4 rounded accent-amber-500 cursor-pointer"
                      />
                      <span className="flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-amber-400" />
                        Trailing Stop Dinâmico
                      </span>
                    </label>
                    <span
                      className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                        config.trailingStop ? 'text-amber-300 bg-amber-500/20' : 'text-slate-500 bg-slate-900'
                      }`}
                    >
                      {config.trailingStop ? 'ATIVO' : 'DESATIVADO'}
                    </span>
                  </div>

                  {config.trailingStop && (
                    <div className="space-y-3 pt-1">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-slate-400">Gatilho de Ativação do Trailing:</span>
                          <span className="font-mono text-amber-400 font-semibold">
                            +{config.trailingActivationPoints} pts a favor
                          </span>
                        </div>
                        <input
                          type="range"
                          min="50"
                          max="200"
                          step="10"
                          value={config.trailingActivationPoints}
                          onChange={(e) => handleConfigChange('trailingActivationPoints', Number(e.target.value))}
                          className="w-full accent-amber-500"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-slate-400">Distância de Proteção (Dist. da Máxima):</span>
                          <span className="font-mono text-amber-400 font-semibold">
                            {config.trailingDistancePoints} pts ({formatBoxes(config.trailingDistancePoints, config.boxPoints)} box {renkoScaleLabel(config.boxPoints, asset)})
                          </span>
                        </div>
                        <input
                          type="range"
                          min="25"
                          max="150"
                          step="25"
                          value={config.trailingDistancePoints}
                          onChange={(e) => handleConfigChange('trailingDistancePoints', Number(e.target.value))}
                          className="w-full accent-amber-500"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </CollapsibleSection>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* ABA 4: JANELA DE HORÁRIOS B3 & EXECUÇÃO MT5                               */}
      {/* ========================================================================= */}
      {activeTab === 'schedule' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Janela de Horários Day Trade */}
          <CollapsibleSection
            title="Janela de Horários de Negociação (Day Trade B3)"
            icon={Clock}
            trailing={
              <span className="text-[10px] font-mono text-slate-500 shrink-0">
                {config.tradingHoursEnabled ? 'ATIVA' : 'DESATIVADA'}
              </span>
            }
            summary={
              config.tradingHoursEnabled
                ? `${config.tradingStartTime || '09:05'}→${config.tradingStopEntriesTime || '17:00'} · zeragem ${config.tradingCloseAllTime || '17:45'}`
                : 'horário livre (filtro desativado)'
            }
            defaultOpen={true}
          >
            <div className="space-y-3 text-xs">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.tradingHoursEnabled}
                  onChange={(e) => handleConfigChange('tradingHoursEnabled', e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-emerald-500"
                />
                <span className="font-semibold">Habilitar filtro de horário</span>
              </label>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div>
                  <label className="block text-slate-400 text-[11px] mb-1">Início das Entradas</label>
                  <input
                    type="time"
                    disabled={!config.tradingHoursEnabled}
                    value={config.tradingStartTime || '09:05'}
                    onChange={(e) => handleConfigChange('tradingStartTime', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono text-xs focus:border-emerald-500 disabled:opacity-40"
                  />
                  <span className="text-[9px] text-slate-500 mt-0.5 block">Pós-Leilão</span>
                </div>

                <div>
                  <label className="block text-slate-400 text-[11px] mb-1">Fim Novas Entradas</label>
                  <input
                    type="time"
                    disabled={!config.tradingHoursEnabled}
                    value={config.tradingStopEntriesTime || '17:00'}
                    onChange={(e) => handleConfigChange('tradingStopEntriesTime', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono text-xs focus:border-emerald-500 disabled:opacity-40"
                  />
                  <span className="text-[9px] text-slate-500 mt-0.5 block">Bloqueia Sinais</span>
                </div>

                <div>
                  <label className="block text-slate-400 text-[11px] mb-1">Zeragem Compulsória</label>
                  <input
                    type="time"
                    disabled={!config.tradingHoursEnabled}
                    value={config.tradingCloseAllTime || '17:45'}
                    onChange={(e) => handleConfigChange('tradingCloseAllTime', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono text-xs focus:border-emerald-500 disabled:opacity-40"
                  />
                  <span className="text-[9px] text-slate-500 mt-0.5 block">Fecha Aberto</span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                {config.tradingHoursEnabled
                  ? `O robô só abre posições entre ${config.tradingStartTime} e ${config.tradingStopEntriesTime}. Às ${config.tradingCloseAllTime}, todas as ordens em aberto são encerradas a mercado.`
                  : 'Filtro desativado: O robô operará em qualquer horário que receber ticks do mercado.'}
              </p>
            </div>
          </CollapsibleSection>

          {/* Modo de Conta MT5 & Execução B3 */}
          <CollapsibleSection
            title="Modo de Conta MT5 & Execução B3"
            icon={ArrowRightLeft}
            trailing={<span className="text-[10px] font-mono text-slate-500 shrink-0">{config.accountMode}</span>}
            summary={`${config.accountMode} · ${config.maxSimultaneousPositions} posição(ões) · ${
              config.hedgeOppositeAction === 'ALLOW_SIMULTANEOUS'
                ? 'hedge simultâneo'
                : config.hedgeOppositeAction === 'CLOSE_OPPOSITE'
                  ? 'fecha a oposta'
                  : 'ignora o novo'
            }`}
            defaultOpen={true}
          >
            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-400 text-[11px] mb-1">Modo de Conta</label>
                  <select
                    value={config.accountMode}
                    onChange={(e) =>
                      handleConfigChange('accountMode', e.target.value as 'HEDGE' | 'NETTING')
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono text-xs focus:border-emerald-500"
                  >
                    <option value="HEDGE">Conta Hedge</option>
                    <option value="NETTING">Conta Netting</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-400 text-[11px] mb-1">Máx. Posições Simultâneas</label>
                  <input
                    type="number"
                    min="1"
                    max="8"
                    value={config.maxSimultaneousPositions}
                    onChange={(e) =>
                      handleConfigChange('maxSimultaneousPositions', Math.max(1, Number(e.target.value)))
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono text-xs focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-400 text-[11px] mb-1">Comportamento em Sinal Oposto</label>
                <select
                  value={config.hedgeOppositeAction}
                  onChange={(e) =>
                    handleConfigChange(
                      'hedgeOppositeAction',
                      e.target.value as 'ALLOW_SIMULTANEOUS' | 'CLOSE_OPPOSITE' | 'IGNORE_NEW'
                    )
                  }
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono text-xs focus:border-emerald-500"
                >
                  <option value="ALLOW_SIMULTANEOUS">Permitir Compra & Venda Simultâneas (Hedge)</option>
                  <option value="CLOSE_OPPOSITE">Fechar Posição Oposta antes de abrir nova</option>
                  <option value="IGNORE_NEW">Ignorar novo sinal se já houver posição oposta</option>
                </select>
              </div>
            </div>
          </CollapsibleSection>

          {/* Controles do Simulador de Mercado */}
          <CollapsibleSection
            title="Controles do Simulador de Mercado B3 & Teste Manual de Ordens"
            icon={TrendingUp}
            iconClass="text-neutral-400"
            trailing={<span className="text-[10px] font-mono text-slate-500 shrink-0">{simulationSpeed}x</span>}
            summary="velocidade do replay · 1 tick manual · agressão ±350 ctros · limpar fita & gráfico"
            defaultOpen={true}
          >
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-slate-400 mr-1">Velocidade:</span>
                {[1, 5, 15, 30].map((s) => (
                  <button
                    key={s}
                    onClick={() => setSimulationSpeed(s)}
                    className={`px-2.5 py-1 text-xs font-mono rounded transition-colors cursor-pointer ${
                      simulationSpeed === s
                        ? 'bg-neutral-500/20 text-neutral-300 font-bold border border-neutral-500/40'
                        : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <button
                  onClick={onStepTick}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 transition-colors cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  Avançar 1 Tick Manual
                </button>

                <button
                  onClick={() => onInjectLargeAggression('BUY')}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 rounded-lg border border-emerald-500/40 transition-colors cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Simular Convergência de COMPRA (+350 ctros)
                </button>

                <button
                  onClick={() => onInjectLargeAggression('SELL')}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 rounded-lg border border-rose-500/40 transition-colors cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Simular Convergência de VENDA (-350 ctros)
                </button>

                <button
                  onClick={onResetData}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors cursor-pointer ml-auto"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Limpar Fita & Gráfico
                </button>
              </div>
            </div>
          </CollapsibleSection>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL DE CONFIGURAÇÃO DE PARÂMETROS DO MODELO / ROBÔ MÃE (ENGRENAGEM ⚙️)  */}
      {/* ========================================================================= */}
      {editingModelItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            {/* Cabeçalho do Modal */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400">
                  <Settings className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2">
                    <span>Configurar Parâmetros Operacionais</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-950 text-indigo-300 border border-indigo-800">
                      {editingModelItem.targetAsset}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    {editingModelItem.name} — Parâmetros salvos e aplicados individualmente
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingModelItem(null)}
                className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Corpo com Grid de Parâmetros */}
            <div className="space-y-3.5 text-xs">
              {/* 1. Bloco Renko & Lote */}
              <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800/80 space-y-2">
                <div className="text-[11px] font-bold text-sky-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" />
                  <span>1. Bloco Renko & Lote de Contratos</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 text-[10px] mb-1">
                      Tamanho do Bloco (pontos):
                    </label>
                    <input
                      type="number"
                      step={editingModelItem.targetAsset === 'WDO' ? 0.5 : editingModelItem.targetAsset === 'WIN' ? 5 : 50}
                      value={editingModelParams.boxPoints ?? 50}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({ ...p, boxPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">
                      Escala:{' '}
                      {renkoScaleLabel(
                        editingModelParams.boxPoints ?? 50,
                        ASSETS[editingModelItem.targetAsset === 'BIT' ? 'BTCBR' : editingModelItem.targetAsset]
                      )}
                    </span>
                  </div>

                  <div>
                    <label className="block text-slate-400 text-[10px] mb-1">
                      Contratos de Entrada (Lote):
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={editingModelParams.contracts ?? 1}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({ ...p, contracts: Math.max(1, Number(e.target.value) || 1) }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">Volume enviado por ordem</span>
                  </div>
                </div>
              </div>

              {/* 2. Stop Loss & Take Profit */}
              <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800/80 space-y-2">
                <div className="text-[11px] font-bold text-rose-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5" />
                  <span>2. Alvos e Proteção (Pontos)</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 text-[10px] mb-1">
                      Stop Loss (pontos):
                    </label>
                    <input
                      type="number"
                      step={editingModelItem.targetAsset === 'WDO' ? 0.5 : 5}
                      value={editingModelParams.stopLossPoints ?? 0}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({ ...p, stopLossPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">0 = Saída por virada de fluxo</span>
                  </div>

                  <div>
                    <label className="block text-slate-400 text-[10px] mb-1">
                      Take Profit (pontos):
                    </label>
                    <input
                      type="number"
                      step={editingModelItem.targetAsset === 'WDO' ? 0.5 : 5}
                      value={editingModelParams.takeProfitPoints ?? 0}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({ ...p, takeProfitPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">0 = Surfe contínuo até reversão</span>
                  </div>
                </div>
              </div>

              {/* 3. Breakeven & Trailing Stop */}
              <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800/80 space-y-2">
                <div className="text-[11px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  <span>3. Gestão Dinâmica: Breakeven & Trailing Stop</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-400 text-[10px] mb-1">
                      Gatilho BE (pts):
                    </label>
                    <input
                      type="number"
                      step={editingModelItem.targetAsset === 'WDO' ? 0.5 : 5}
                      value={editingModelParams.breakevenTriggerPoints ?? 0}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({ ...p, breakevenTriggerPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">0 = BE desativado</span>
                  </div>

                  <div>
                    <label className="block text-slate-400 text-[10px] mb-1">
                      Offset / Trava BE (pts):
                    </label>
                    <input
                      type="number"
                      step={editingModelItem.targetAsset === 'WDO' ? 0.5 : 5}
                      value={editingModelParams.breakevenOffsetPoints ?? 0}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({ ...p, breakevenOffsetPoints: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">Garante lucro no 0 a 0</span>
                  </div>

                  <div>
                    <label className="block text-slate-400 text-[10px] mb-1">
                      Trailing Stop (Distância pts):
                    </label>
                    <input
                      type="number"
                      step={editingModelItem.targetAsset === 'WDO' ? 0.5 : 5}
                      value={editingModelParams.trailingDistancePoints ?? 0}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({
                          ...p,
                          trailingDistancePoints: Number(e.target.value) || 0,
                          trailingStop: Number(e.target.value) > 0,
                        }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">Rastreamento de stop</span>
                  </div>
                </div>
              </div>

              {/* 4. Gatilhos & Filtros Quantitativos de Fluxo */}
              <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800/80 space-y-2">
                <div className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" />
                  <span>4. Gatilho de Entrada & Filtros de Fluxo</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 text-[10px] mb-1">
                      Delta Mínimo de Agressão (Δ):
                    </label>
                    <input
                      type="number"
                      value={editingModelParams.minDeltaThreshold ?? 150}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({ ...p, minDeltaThreshold: Number(e.target.value) || 0 }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:border-indigo-500 focus:outline-hidden"
                    />
                    <span className="text-[9px] text-slate-500 mt-0.5 block">Exige saldo de agressão no box</span>
                  </div>

                  <div>
                    <label className="block text-slate-400 text-[10px] mb-1">
                      Tipo de Entrada / Disparo:
                    </label>
                    <select
                      value={editingModelParams.entryTriggerType || 'MARKET_ON_CLOSE'}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({
                          ...p,
                          entryTriggerType: e.target.value as 'MARKET_ON_CLOSE' | 'PULLBACK_ENTRY',
                        }))
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono focus:border-indigo-500 focus:outline-hidden"
                    >
                      <option value="MARKET_ON_CLOSE">A Mercado (Fechamento do Box)</option>
                      <option value="PULLBACK_ENTRY">Ordem Limitada (Reteste da Abertura)</option>
                    </select>
                    <span className="text-[9px] text-slate-500 mt-0.5 block">Momento exato da execução</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editingModelParams.flowTrendFilterEnabled ?? true}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({ ...p, flowTrendFilterEnabled: e.target.checked }))
                      }
                      className="rounded border-slate-700 text-indigo-600 focus:ring-0"
                    />
                    <span className="text-[11px] text-slate-300">Filtro de Tendência do Fluxo</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editingModelParams.antiClimaxFilterEnabled ?? true}
                      onChange={(e) =>
                        setEditingModelParams((p) => ({ ...p, antiClimaxFilterEnabled: e.target.checked }))
                      }
                      className="rounded border-slate-700 text-indigo-600 focus:ring-0"
                    />
                    <span className="text-[11px] text-slate-300">Filtro Anti-Clímax</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Rodapé com Botões de Ação */}
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingModelItem(null)}
                className="px-4 py-2 rounded-xl border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-slate-300 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveModelConfig}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white transition-all cursor-pointer shadow-lg active:scale-95"
              >
                <Save className="w-4 h-4" />
                <span>Salvar Configuração 💾</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
