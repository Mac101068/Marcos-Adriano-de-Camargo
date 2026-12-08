import React, { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';

import { Tick, RenkoBox, TradeOrder, AutomationConfig, TerminalStats, MT5ConnectionState, LocalPregao, MANUAL_ORDER_MAGIC, mainRobotMagic, SessionGap, AssetKey } from './types/trading';

import { RenkoFlowEngine } from './utils/renkoCalculator';

import { RangeBarEngine, TimeBarEngine, ChartSeries } from './utils/barEngines';

import { evaluateBoxConvergence, ConvergenceResult } from './utils/convergenceEvaluator';

import { isWithinTradingWindow, sessionFinancialLock, FinancialLock } from './utils/tradingGates';

import { listarPregoesLocais, mesclarPregoes } from './services/pregoesCatalogService';

import { isSessionCloseLock, sessionCloseLockLabel, parseHHMM, setEnforceTimeGates } from './utils/sessionRules';

import { migrateLegacyTradingWindow } from './utils/tradingWindowMigration';

import { migrateMainBreakevenOnPyramidTp } from './utils/mainBreakevenMigration';

import { migrateConsolidationFilterOff } from './utils/consolidationFilterMigration';

import { migrateAdaptiveThresholdOff } from './utils/adaptiveThresholdMigration';

import { migrateDeltaThresholdTo100 } from './utils/deltaThresholdMigration';

import { migrateDeltaThresholdTo50 } from './utils/deltaThreshold50Migration';

import { migrateAutoCalibratedFunnel } from './utils/autoCalibrationMigration';

import { migrateFunnelSelA } from './utils/funnelSelAMigration';
import { migrateAntiBurstCycle } from './utils/antiBurstMigration';
import { usePanelWindows } from './hooks/usePanelWindows';
import { useSession } from './hooks/useSession';
import { useMultiRobots } from './hooks/useMultiRobots';
import { useSimulation } from './hooks/useSimulation';
import { useTerminalFeed } from './hooks/useTerminalFeed';
import { useEngines } from './hooks/useEngines';
import { useShadowRobot } from './hooks/useShadowRobot';

import {

  ASSETS,

  resolveAsset,

  pointsToBRL,

  formatPrice,

  renkoScaleLabel,

  boxPointsForR,
  clampBoxPoints,

  isStaleOrderPrice,

  referencePrice,

  rememberLastPrice,

  assetSymbols,

  chartSymbolFor,
  applyBridgeActiveContracts,
  isOrderForAsset,
  isSymbolForAsset,
  isPriceSaneForAsset,

  type AssetId,

  type AssetSpec,

  type AssetTradeDefaults,

} from './assets/assetRegistry';

export const getAssetTradeParams = (assetId: AssetId): AssetTradeDefaults => {
  const def = ASSETS[assetId]?.tradeDefaults ?? ASSETS.WIN.tradeDefaults;
  try {
    const raw = localStorage.getItem(`fluxo_asset_trade_params_${assetId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...def,
        ...parsed,
        boxPoints: typeof parsed.boxPoints === 'number' && Number.isFinite(parsed.boxPoints) ? parsed.boxPoints : def.boxPoints,
        stopLossPoints: typeof parsed.stopLossPoints === 'number' && Number.isFinite(parsed.stopLossPoints) ? parsed.stopLossPoints : def.stopLossPoints,
        takeProfitPoints: typeof parsed.takeProfitPoints === 'number' && Number.isFinite(parsed.takeProfitPoints) ? parsed.takeProfitPoints : def.takeProfitPoints,
        partialPoints: typeof parsed.partialPoints === 'number' && Number.isFinite(parsed.partialPoints) ? parsed.partialPoints : def.partialPoints,
        breakevenOffsetPoints: typeof parsed.breakevenOffsetPoints === 'number' && Number.isFinite(parsed.breakevenOffsetPoints) ? parsed.breakevenOffsetPoints : def.breakevenOffsetPoints,
        trailingDistancePoints: typeof parsed.trailingDistancePoints === 'number' && Number.isFinite(parsed.trailingDistancePoints) ? parsed.trailingDistancePoints : def.trailingDistancePoints,
        breakevenTriggerPoints: typeof parsed.breakevenTriggerPoints === 'number' && Number.isFinite(parsed.breakevenTriggerPoints) ? parsed.breakevenTriggerPoints : 0,
        breakevenLockPoints: typeof parsed.breakevenLockPoints === 'number' && Number.isFinite(parsed.breakevenLockPoints) ? parsed.breakevenLockPoints : 0,
        minDeltaThreshold: typeof parsed.minDeltaThreshold === 'number' && Number.isFinite(parsed.minDeltaThreshold) ? parsed.minDeltaThreshold : def.minDeltaThreshold,
        contracts: typeof parsed.contracts === 'number' && Number.isFinite(parsed.contracts) && parsed.contracts > 0 ? parsed.contracts : def.contracts,
        rangePoints: typeof parsed.rangePoints === 'number' && Number.isFinite(parsed.rangePoints) ? parsed.rangePoints : def.rangePoints,
      };
    }
  } catch {
    // ignora
  }
  return { ...def, breakevenTriggerPoints: 0, breakevenLockPoints: 0 } as any;
};

export const saveAssetTradeParams = (assetId: AssetId, patch: Partial<AssetTradeDefaults & { breakevenTriggerPoints?: number; breakevenLockPoints?: number }>) => {
  try {
    const current = getAssetTradeParams(assetId);
    const updated = { ...current, ...patch };
    localStorage.setItem(`fluxo_asset_trade_params_${assetId}`, JSON.stringify(updated));
  } catch {
    // ignora
  }
};

import { migrateAssetBaseline, AssetBaselineMigration } from './assets/assetMigration';

import { migrateAssetSelection, AssetSelectionMigration } from './assets/assetSelectionMigration';

import { migrateChartVigenteContract, ChartContractMigration } from './assets/chartContractMigration';

import {

  MarketHistoryService,

  marketHistoryService,

  type VolumeSource,

  type HistoryMeta,

} from './services/marketHistoryService';

import { realTapeService } from './services/realTapeService';

import { formatTickTimeStr } from './utils/timeFormat';

import { computeSessionLevels, computeRunningVwap, PriceLevel, VwapCurve } from './utils/priceLevels';

import type { HedgeBook, HedgeSideBook } from './components/BoletaTicket';

import { getBridgeToken, setBridgeToken, clearBridgeToken, syncBridgeTokenWithServer } from './utils/bridgeSecurity';

import { seriesCollectorService } from './services/seriesCollectorService';

import { shadowRobotService } from './services/shadowRobotService';

import { roundAuditService, buildRound } from './services/roundAuditService';
import { ReplayHistoryService } from './services/replayHistoryService';
import { ReplayHistoryView } from './components/ReplayHistoryView';

import type { SeriesKey } from './utils/paperStrategyBot';

import type { SessionRegimeMeter } from './utils/sessionRegime';
import { computeFunnelMetrics } from './utils/funnelMetrics';
import { MultiRobotId, MULTI_ROBOTS, updateMultiRobotsSymbols, AssetSignalState, RobotRuntimeState } from './types/multiRobots';
import { migrateExpiredB3Symbol } from './utils/b3Contracts';
import { PositionSummary } from './components/MultiAssetRobotsBar';

import { SimulatorView } from './components/SimulatorView';

import { B3MarketSimulator, generateHistoricalTicks, randomReplaySeed } from './utils/marketSimulator';

import { Header } from './components/Header';
import { RiskStatusPanel } from './components/RiskStatusPanel';

import { RenkoFlowChart } from './components/RenkoFlowChart';

import { MiniSelect } from './components/MiniSelect';

import { TimesAndTrades } from './components/TimesAndTrades';

import { AutomationPanel } from './components/AutomationPanel';

import { OrdersAndStats } from './components/OrdersAndStats';

import { PythonScriptView } from './components/PythonScriptView';

import { DocumentationView } from './components/DocumentationView';

import { SubscriptionPaywall } from './components/SubscriptionPaywall';

import { AdminPanel } from './components/AdminPanel';

import { EquityCurveView } from './components/EquityCurveView';
import { ConnectionLogModal, ConnectionLogEntry } from './components/ConnectionLogModal';

import { UserProfile } from './types/auth';

import { AuthService } from './services/authService';

import { EaConfigService, toAssetKey } from './services/eaConfigService';

import { OrderAuditService } from './services/orderAuditService';

import {
  createDirectionalRobot,
  DirectionalRobot,
  DirectionalRobotSnapshot,
  DirectionalMagic,
  STRATEGY_EA_CATALOG,
  ALL_DIRECTIONAL_MAGICS,
  getRobotNameByMagic,
} from './services/directionalRobotService';
import { DEFAULT_ASSET_ID } from './assets/assetRegistry';

// Purga imediata no carregamento do módulo: garante que o storage local esteja higienizado
if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
  try {
    OrderAuditService.purgeOrphanOpenOrders();
  } catch { }
}

import { IntradayOrderAudit } from './components/IntradayOrderAudit';

import { ProjectDossierPdfModal } from './components/ProjectDossierPdfModal';

import { SeriesComparisonView } from './components/SeriesComparisonView';

import { TechnicalEvaluationView } from './components/TechnicalEvaluationView';

import { AlertChip } from './components/AlertChip';
import { ActiveEAsChartHud } from './components/ActiveEAsChartHud';
import { AssetStrategyPanel } from './components/AssetStrategyPanel';
import { loadStoredAssetStrategies, saveStoredAssetStrategies, AssetStrategyState, StrategyCustomParams, StrategyExecutionMode, isOrderMatchingStrategy, DEFAULT_STRATEGIES_BY_ASSET } from './types/assetStrategies';

import { StrategyLibraryService, mergeConfig, splitStrategyPatch } from './services/strategyLibraryService';

import { SavedStrategy } from './types/strategy';

import { ArrowUpRight, ArrowDownRight, Wifi, AlertTriangle, ShieldAlert, TrendingUp, Activity, Layers, Sliders, ShieldCheck, Terminal, LineChart, Cpu, BarChart3, AppWindow, MoreHorizontal, FileText, Box, Play, Pause, Zap, Square, Clock, Sparkles, RefreshCw, ChevronDown, History as HistoryIcon } from 'lucide-react';



type ActiveTickResult = {

  newBoxClosed: boolean;

  closedBox?: RenkoBox;

  signal?: 'BUY' | 'SELL';

  signalReason?: string;

};



/** Anota uma barra fechada (Range/Tempo) com a convergência da MESMA estratégia do Renko. */

function annotateActiveBar(

  box: RenkoBox,

  previousBoxes: RenkoBox[],

  config: AutomationConfig,

  priceLabel: string,

  meter?: SessionRegimeMeter

): ConvergenceResult {

  const rawSpan = (box.high ?? 0) - (box.low ?? 0);
  const pts = Math.max(1, Math.round(rawSpan > 0 ? rawSpan : Math.abs(box.close - box.open)));

  const conv = evaluateBoxConvergence(box, config, previousBoxes, {

    priceLabel,

    gainLabelUp: `+${pts} pts`,

    gainLabelDown: `-${pts} pts`,

  }, meter);

  box.isConvergence = conv.isConvergence;

  box.convergenceType = conv.type;

  return conv;

}



// Escalas Renko paralelas (1R = 5 pts no Mini-Índice): medidas APENAS pelo coletor

// de eficiência. Elas nunca disparam ordens reais — quem opera é a série ativa.

const ALT_RENKO_SCALES: { key: 'renko15r' | 'renko20r' | 'renko25r'; pts: number; label: string }[] = [

  { key: 'renko15r', pts: 75, label: '15R (75 pts)' },

  { key: 'renko20r', pts: 100, label: '20R (100 pts)' },

  { key: 'renko25r', pts: 125, label: '25R (125 pts)' },

];



/** Dias oferecidos na caixa de replay. O teto de 10 dias é do handleReplayHistory, não daqui. */

const REPLAY_DAY_CHOICES = [1, 3, 5];

/** Identifica se o símbolo recebido pela rede corresponde ao ativo alvo usando a resolução oficial. */
function isSameAssetSymbol(incomingSym: string, targetAsset: AssetSpec): boolean {
  if (!incomingSym) return true;
  return resolveAsset(incomingSym).id === targetAsset.id;
}


/**
 * Chave de data do pregão em horário local (YYYY-MM-DD). Usada para detectar a
 * virada do dia enquanto o terminal fica aberto, sem exigir recarregar a página.
 */
function hojeLocalKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}



/**

 * Resumo de uma corrida de replay, congelado NA LINHA DE CHEGADA. Existe porque o feed ao

 * vivo continua somando ticks depois que a reprodução termina — sem isto, comparar o PnL do

 * canto da tela entre 1x e 10x compararia mercados de tamanhos diferentes.

 */

type ReplayRunSummary = {

  pnl: number;

  trades: number;

  openCount: number;

  days: number;

  speed: number;

  seed: number;

  operated: boolean;

  aborted: boolean;

  /** De onde vieram os ticks desta corrida: MT5 real ou o gerador sintético (Fase 2). */

  source: 'REAL' | 'SYNTHETIC';

  /** Volume usado nos ticks reais ('TICKS_REAIS' da fita comprimida, 'M1_RATE' sintetizado) — undefined no sintético. */

  volumeSource?: VolumeSource;

  /** Quando REAL: 'LIVE' veio da ponte agora; 'BANK' veio do banco local de fita capturada. */

  origin?: 'LIVE' | 'BANK';

  /** Procedência completa da série servida pela ponte (resolução do bucket, dias, arquivos). */

  fonte?: HistoryMeta;

  tickCount: number;

  pregaoLabel?: string;

};




/**
 * Sintetiza ticks a partir de boxes formados (ex: do SESSION_BACKFILL ou do motor Renko),
 * garantindo que séries derivadas como Range e Tempo possam ser reconstruídas imediatamente.
 */
function synthesizeTicksFromBoxes(bxList: RenkoBox[]): Tick[] {
  const result: Tick[] = [];
  const len = bxList.length;
  for (let i = 0; i < len; i++) {
    const b = bxList[i];
    if (!b || !(b.close > 0) || !(b.open > 0)) continue;
    const tsStart = b.timeStart || Date.now() - (len - i) * 3000;
    const tsEnd = b.timeEnd && b.timeEnd >= tsStart ? b.timeEnd : tsStart + 1500;
    const vol = Math.max(1, Math.round((b.totalVolume || 8) / 2));

    const mk = (p: number, t: number, agg: 'BUY' | 'SELL', sub: number): Tick => ({
      id: 'synth-' + i + '-' + sub,
      price: p,
      volume: vol,
      timestamp: t,
      timeStr: new Date(t).toLocaleTimeString('pt-BR'),
      aggressor: agg,
    });

    // Emissão suave da trajetória direcional sem micro-oscilações artificiais
    if (b.direction === 'UP') {
      const pStart = Number.isFinite(b.low) && b.low < b.open ? b.low : b.open;
      const pEnd = Number.isFinite(b.high) && b.high > b.close ? b.high : b.close;
      result.push(mk(pStart, tsStart, 'BUY', 1));
      result.push(mk(pEnd, tsEnd, 'BUY', 2));
    } else {
      const pStart = Number.isFinite(b.high) && b.high > b.open ? b.high : b.open;
      const pEnd = Number.isFinite(b.low) && b.low < b.close ? b.low : b.close;
      result.push(mk(pStart, tsStart, 'SELL', 1));
      result.push(mk(pEnd, tsEnd, 'SELL', 2));
    }
  }
  return result;
}

export default function App() {

  const {
    activeTab, setActiveTab, paramFocus, setParamFocus,
    dadosPanelOpen, setDadosPanelOpen,
    boxWindowOpen, setBoxWindowOpen,
    shadowWindowOpen, setShadowWindowOpen,
    moreNavOpen, setMoreNavOpen,
    handleToggleDadosPanel, handleToggleBoxWindow, handleToggleShadowWindow,
  } = usePanelWindows();

  const goToRenkoParam = () => {

    setActiveTab('settings');

    setParamFocus('renkoBox');

  };

  const [currentUser, setCurrentUser] = useState<UserProfile>(() => AuthService.getCurrentUser());

  // Resultado da migração da trava de horário. É ref porque o useState do `config` logo abaixo

  // roda antes de qualquer efeito; o aviso ao operador sai no efeito de montagem.

  const windowMigrationRef = useRef<{ config: boolean; strategies: number } | null>(null);

  // Alavanca A: aviso de que mães desprotegidas foram postas no breakeven (config + biblioteca).
  const mainBreakevenRef = useRef<{ config: boolean; strategies: number } | null>(null);

  // Alavanca B: aviso de que o Filtro de Acumulação (ER) foi desligado por sobre-filtrar (config + biblioteca).
  const consolidationOffRef = useRef<{ config: boolean; strategies: number } | null>(null);

  // Limiar adaptativo (P60): aviso de que ele foi desligado — sufocava sinais ao vivo e piorava o DD.
  const adaptiveOffRef = useRef<{ config: boolean; strategies: number } | null>(null);

  // Δ físico do funil (150 → 100): aviso de que ele baixou — com o adaptativo OFF, foi o melhor nas 3 seeds.
  const delta100Ref = useRef<{ config: boolean; strategies: number } | null>(null);

  // Δ físico do funil (100 → 50): aviso de que ele baixou — no bench de 10 réplicas, 50 dominou 100.
  const delta50Ref = useRef<{ config: boolean; strategies: number } | null>(null);

  // Funil auto-calibrado (P60 do dia + piso 1,3× + divergência 40%): aviso de que o pacote chegou.
  const autoCalRef = useRef<{ config: boolean; strategies: number } | null>(null);

  // Funil SEL-A (P70 + piso 1,6× + divergência 50%): aviso de que o pacote chegou ao padrão novo.
  const funnelSelARef = useRef<{ config: boolean; strategies: number } | null>(null);

  // Idem para a migração do preço de referência do ativo (128.500 → ajuste atual do contrato).

  const assetMigrationRef = useRef<AssetBaselineMigration | null>(null);

  // E idem para a migração da SELEÇÃO de ativo (Fase 2): `assetId` no config, nas estratégias

  // salvas e o livro de auditoria, que deixa de ser uma chave única.

  const assetSelectionRef = useRef<AssetSelectionMigration | null>(null);

  // E idem para a migração do CONTRATO do gráfico: quem tinha a série contínua gravada passa a

  // abrir o vigente (a contínua ficou só para os testes de histórico).

  const chartContractRef = useRef<ChartContractMigration | null>(null);

  // Última vez que o preço real do MT5 foi gravado como régua do ativo (amortecido: 30s).

  const lastPriceWriteRef = useRef<number>(0);

  const [showRenewModal, setShowRenewModal] = useState<boolean>(false);

  const [showPdfModal, setShowPdfModal] = useState<boolean>(false);

  const [config, setConfig] = useState<AutomationConfig>(() => {

    // A trava de horário de trabalho (liberado das 08:55, zeragem compulsória às 17:30) é o

    // padrão novo. Config e estratégias salvas com janela antiga INTACTA são convertidas aqui,

    // uma única vez, antes de a primeira leitura do storage.

    windowMigrationRef.current = migrateLegacyTradingWindow();

    // Alavanca A (bench A/B): mães de Pirâmide 100% desprotegidas vão ao breakeven a cada TP.
    // Antes da primeira leitura do storage, pela mesma razão da trava de horário: gravado vence default.

    mainBreakevenRef.current = migrateMainBreakevenOnPyramidTp();

    // Alavanca B (bench A/B 3 seeds): o Filtro de Acumulação ER estava sobre-filtrando e derrubando
    // a expectativa da pirâmide. Pilamos no mesmo motivo da A: gravado vence default, então a
    // migração roda antes da primeira leitura do storage.
    consolidationOffRef.current = migrateConsolidationFilterOff();

    // Limiar adaptativo OFF (bench A/B 3 seeds): o corte P60 sufocava sinais ("SINAL FRACO") e
    // inflava o DD. Mesma razão da A e da B: gravado vence default, então migra antes da 1ª leitura.
    adaptiveOffRef.current = migrateAdaptiveThresholdOff();

    // Δ físico 150 → 100 (mesmo bench 3 seeds): com o adaptativo OFF, 100 deu mais ordens e maior fator.
    // Roda depois da migração do adaptativo (que não mexe no Δ), então o Δ ainda está em 150 aqui.
    delta100Ref.current = migrateDeltaThresholdTo100();

    // Δ físico 100 → 50 (bench 10 réplicas × 10d): Δ50 domina Δ100 em PnL/PF/DD, 10/10 réplicas. Roda
    // depois da de 100, então quem estava em 150 já chegou a 100 e agora cai a 50.
    delta50Ref.current = migrateDeltaThresholdTo50();

    // Pacote auto-calibrado do funil (adaptativo ON + divergência 40%): roda DEPOIS da migração do
    // Δ50 — o guard "Δ nunca tocado" aqui é exatamente 50, e quem calibrou por conta própria fica quieto.
    autoCalRef.current = migrateAutoCalibratedFunnel();

    // Pacote SEL-A do funil (P70 + piso 1,6 + divergência 50%): roda DEPOIS da do auto-calibrado —
    // promove exatamente o pacote Cycle 17 intocado (ON + Δ50 + div 0,4), e quem calibrou por conta
    // própria fica quieto. Bench WINZ26: PF 3,71→4,17, R$/trade 15,9→21,4, 11/11 pregões positivos.
    funnelSelARef.current = migrateFunnelSelA();

    // A seleção de ativo precisa estar gravada ANTES do loadSavedConfig lá embaixo: o storage

    // vence o default, então um config antigo sem `assetId` só resolve certo depois da migração.

    assetSelectionRef.current = migrateAssetSelection();

    // Depois das duas acima: esta reescreve só o `symbol`, e precisa ver o `assetId` já preenchido.

    chartContractRef.current = migrateChartVigenteContract();

    // Migração anti-estouro/anti-ruído: restaura piso de 300 contratos no WIN, reativa filtros de
    // consolidação e exaustão e purga ordens antigas com lucro espúrio > R$ 10.000 gravadas no cache.
    migrateAntiBurstCycle();

    // Fase A (banco de dados único): garante que TODO config ativo tenha uma estratégia por trás,

    // ANTES da primeira leitura. Id válido reusa; `profileName` que casa com uma estratégia é

    // vinculado pelo id (não duplica); sem nada, semeia "Estratégia ativa" a partir do config.

    const loaded = EaConfigService.loadSavedConfig();
    const resolvedAssetId = (loaded.assetId || 'WIN') as AssetId;
    const initialAssetParams = getAssetTradeParams(resolvedAssetId);
    // Fonte única de verdade: os parâmetros configurados na linha do Robô Mãe (AssetStrategyPanel)
    // prevalecem sobre o cache legado de outras páginas.
    const storedStrats = loadStoredAssetStrategies();
    const motherStrat = (storedStrats[toAssetKey(resolvedAssetId)] || []).find(
      (s) => s.magic === 102030 || s.id.includes('mother')
    );
    const mp = motherStrat?.customParams;
    const mergedWithAsset: AutomationConfig = {
      ...loaded,
      boxPoints: mp?.boxPoints ?? initialAssetParams.boxPoints,
      stopLossPoints: mp?.stopLossPoints ?? initialAssetParams.stopLossPoints,
      takeProfitPoints: mp?.takeProfitPoints ?? initialAssetParams.takeProfitPoints,
      partialPoints: initialAssetParams.partialPoints,
      breakevenOffsetPoints: mp?.breakevenOffsetPoints ?? initialAssetParams.breakevenOffsetPoints,
      trailingDistancePoints: mp?.trailingDistancePoints ?? initialAssetParams.trailingDistancePoints,
      breakevenTriggerPoints: mp?.breakevenTriggerPoints ?? (initialAssetParams as any).breakevenTriggerPoints ?? 0,
      breakevenLockPoints: (initialAssetParams as any).breakevenLockPoints ?? 0,
      minDeltaThreshold: mp?.minDeltaThreshold ?? initialAssetParams.minDeltaThreshold,
      contracts: mp?.contracts ?? initialAssetParams.contracts,
      ...(mp?.maxPyramids !== undefined ? { maxPyramids: mp.maxPyramids } : {}),
    };

    const { strategy } = StrategyLibraryService.ensureActiveStrategy(mergedWithAsset);
    const resolved = StrategyLibraryService.resolveOperational(strategy, mergedWithAsset);
    // Garante que SL/TP/Lote/BE/TS/Pirâmides configurados no Robô Mãe (AssetStrategyPanel)
    // nunca sejam sobrescritos de volta pelo snapshot antigo da biblioteca no boot.
    if (mp) {
      return {
        ...resolved,
        ...(mp.boxPoints !== undefined ? { boxPoints: mp.boxPoints } : {}),
        ...(mp.stopLossPoints !== undefined ? { stopLossPoints: mp.stopLossPoints } : {}),
        ...(mp.takeProfitPoints !== undefined ? { takeProfitPoints: mp.takeProfitPoints } : {}),
        ...(mp.breakevenOffsetPoints !== undefined ? { breakevenOffsetPoints: mp.breakevenOffsetPoints } : {}),
        ...(mp.breakevenTriggerPoints !== undefined ? { breakevenTriggerPoints: mp.breakevenTriggerPoints } : {}),
        ...(mp.trailingActivationPoints !== undefined ? { trailingActivationPoints: mp.trailingActivationPoints } : {}),
        ...(mp.trailingDistancePoints !== undefined ? { trailingDistancePoints: mp.trailingDistancePoints } : {}),
        ...(mp.minDeltaThreshold !== undefined ? { minDeltaThreshold: mp.minDeltaThreshold } : {}),
        ...(mp.contracts !== undefined ? { contracts: mp.contracts } : {}),
        ...(mp.maxPyramids !== undefined ? { maxPyramids: mp.maxPyramids } : {}),
      };
    }
    return resolved;

  });

  const [configsByAsset, setConfigsByAsset] = useState<Record<AssetKey, AutomationConfig>>(() => {
    const loadedAll = EaConfigService.loadAllConfigsByAsset();
    const currKey = toAssetKey(config.assetId || config.symbol);
    return {
      ...loadedAll,
      [currKey]: config,
    };
  });

  /**

   * Números do ativo em operação (R$/ponto, tick, casas decimais, preço de referência, horário

   * de pregão). Desde a Fase 2 a origem é `config.assetId` (o seletor do Header); o símbolo é o

   * plano B para config e estratégia salvos antes disso. É a ÚNICA fonte desses números: nada mais

   * no app escreve `* 0.2` ou `128500`.

   */

  const asset = React.useMemo(() => resolveAsset(config.symbol, config.assetId), [config.symbol, config.assetId]);

  // Todos os pares de EAs por estratégia (Compra + Venda independentes):
  // 100001/100002 (Hedge Direcional), 201001/201002 (Pirâmide 10R), 202001/202002 (Janela de Fluxo),
  // 203001/203002 (Acumulação C/V), 204001/204002 (Reteste 10R), 205001/205002 (Scalper 10R), 206001/206002 (Trend 10R).
  const allDirectionalRobotsRef = useRef<Record<number, DirectionalRobot> | null>(null);
  if (!allDirectionalRobotsRef.current) {
    const map: Record<number, DirectionalRobot> = {};
    for (const item of STRATEGY_EA_CATALOG) {
      map[item.buyMagic] = createDirectionalRobot({
        direction: 'BUY',
        magic: item.buyMagic,
        strategyFamily: item.id,
        strategyName: item.name,
        commentPrefix: item.buyCommentPrefix,
        asset,
        baseConfig: {
          contracts: item.defaults.contracts || config.contracts || 1,
          stopLossPoints: item.defaults.stopLossPoints,
          takeProfitPoints: item.defaults.takeProfitPoints,
          trailingStop: item.defaults.trailingStop,
          trailingActivationPoints: item.defaults.trailingActivationPoints,
          trailingDistancePoints: item.defaults.trailingDistancePoints,
          breakevenOffsetPoints: item.defaults.breakevenOffsetPoints,
          onCloseOpposite: item.defaults.onCloseOpposite,
          directionLock: 'BUY_ONLY',
        } as Partial<AutomationConfig>,
      });
      map[item.sellMagic] = createDirectionalRobot({
        direction: 'SELL',
        magic: item.sellMagic,
        strategyFamily: item.id,
        strategyName: item.name,
        commentPrefix: item.sellCommentPrefix,
        asset,
        baseConfig: {
          contracts: item.defaults.contracts || config.contracts || 1,
          stopLossPoints: item.defaults.stopLossPoints,
          takeProfitPoints: item.defaults.takeProfitPoints,
          trailingStop: item.defaults.trailingStop,
          trailingActivationPoints: item.defaults.trailingActivationPoints,
          trailingDistancePoints: item.defaults.trailingDistancePoints,
          breakevenOffsetPoints: item.defaults.breakevenOffsetPoints,
          onCloseOpposite: item.defaults.onCloseOpposite,
          directionLock: 'SELL_ONLY',
        } as Partial<AutomationConfig>,
      });
    }
    allDirectionalRobotsRef.current = map;
  }

  const directionalRobotsRef = useRef<{ buy: DirectionalRobot; sell: DirectionalRobot } | null>(null);
  if (!directionalRobotsRef.current && allDirectionalRobotsRef.current) {
    directionalRobotsRef.current = {
      buy: allDirectionalRobotsRef.current[100001],
      sell: allDirectionalRobotsRef.current[100002],
    };
  }
  const directionalRobots = directionalRobotsRef.current!;

  const [allStrategySnapshots, setAllStrategySnapshots] = useState<Record<number, DirectionalRobotSnapshot>>(() => {
    const snaps: Record<number, DirectionalRobotSnapshot> = {};
    if (allDirectionalRobotsRef.current) {
      for (const m of Object.keys(allDirectionalRobotsRef.current)) {
        const num = Number(m);
        snaps[num] = allDirectionalRobotsRef.current[num].getSnapshot();
      }
    }
    return snaps;
  });

  const [directionalSnapshots, setDirectionalSnapshots] = useState<{
    buy: DirectionalRobotSnapshot;
    sell: DirectionalRobotSnapshot;
  }>(() => ({
    buy: directionalRobots.buy.getSnapshot(),
    sell: directionalRobots.sell.getSnapshot(),
  }));

  // Atualiza snapshots de todos os robôs para re-renderizar painel e boleta
  const syncDirectionalSnapshots = useCallback(() => {
    if (allDirectionalRobotsRef.current) {
      const snaps: Record<number, DirectionalRobotSnapshot> = {};
      for (const m of Object.keys(allDirectionalRobotsRef.current)) {
        const num = Number(m);
        snaps[num] = allDirectionalRobotsRef.current[num].getSnapshot();
      }
      setAllStrategySnapshots(snaps);
    }
    if (directionalRobotsRef.current) {
      setDirectionalSnapshots({
        buy: directionalRobotsRef.current.buy.getSnapshot(),
        sell: directionalRobotsRef.current.sell.getSnapshot(),
      });
    }
  }, []);

  const handleToggleDirectionalRobot = useCallback((magic: DirectionalMagic) => {
    const target = allDirectionalRobotsRef.current?.[magic];
    if (!target) return;
    if (target.paused) {
      target.activate();
    } else {
      target.pause();
    }
    syncDirectionalSnapshots();
    try {
      saasChannelRef.current?.postMessage({
        type: 'DIRECTIONAL_ROBOT_SYNC',
        magic,
        paused: target.paused,
      });
    } catch { }
  }, [syncDirectionalSnapshots]);

  /**

   * O código que a ponte subscreve de verdade e o papel dele. O gráfico abre sempre o VIGENTE

   * (`chartSymbolFor`); os outros campos deste memo só servem para a tela não mentir quando o

   * config estiver apontando para outro vencimento — um teste longo na contínua, por exemplo.

   */

  const assetSyms = React.useMemo(() => assetSymbols(asset, config.symbol), [asset, config.symbol]);

  // REGRA DO OPERADOR (Ciclo 12): o terminal SEMPRE acorda PARADO. Nada de feed automático na

  // inicialização — o mercado só anda por comando manual: o ▶ SIM do cabeçalho (feed ao vivo

  // simulado), a setinha de replay (história rodando em corrida) ou o botão On do Robô. Motivo:

  // o "auto" e o "manual" rodavam de jeitos diferentes e a tela do boot mentia história.

  const {
    isSimulating, setIsSimulating,
    simulationSpeed, setSimulationSpeed, simulationSpeedRef,
    replayDays, setReplayDays,
    isReplaying, setIsReplaying, isReplayingRef,
    replayOperates, setReplayOperates,
    replaySeed, setReplaySeed,
  } = useSimulation();
  // Identificador exclusivo da aba para evitar loops de eco em broadcasts (SaaS / WebSocket)
  const tabSessionIdRef = useRef<string>(`tab-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);

  // Backtest com Ticks Reais (MT5 XP)

  const [isBacktestingReal, setIsBacktestingReal] = useState<boolean>(false);

  const [realBacktestResult, setRealBacktestResult] = useState<any>(null);

  const {
    localPregoes, setLocalPregoes,
    currentAssetPregoes,
    selectedPregaoDate, setSelectedPregaoDate,
    selectedPregaoValue, setSelectedPregaoValue,
    getPregaoCompactCode,
    sessionGaps, setSessionGaps,
  } = useSession(asset);

  const configRef = useRef(config);
  configRef.current = config;




  // "Replay opera": durante a reprodução cada tick passa pelo MESMO caminho do feed ao vivo

  // (estratégia → MAE/pirâmides → auditoria → PnL na tela). Ligado por padrão; nunca é usado

  // com o MT5 conectado, porque aí as ordens seriam reais.



  // Seed do pregão sintético. null = AUTO (um mercado novo a cada corrida — o número sorteado

  // aparece no chip de resultado, para você fixar depois). Com um seed fixo, o MESMO pregão é

  // reproduzido todas as vezes: é assim que se testa velocidade sem testar mercados diferentes.


  // A mesma velocidade vale para o replay E para o feed ao vivo — e sobrevive ao F5




  const {
    ticks, setTicks,
    bfDiag, setBfDiag,
    allTicksRef,
    pendingUiUpdateRef,
  } = useTerminalFeed();

  const [boxes, setBoxes] = useState<RenkoBox[]>([]);
  // Última resposta da ponte sobre o backfill do gráfico (diagnóstico visível na tela)


  const [currentBox, setCurrentBox] = useState<Partial<RenkoBox> | null>(null);

  // Estado inicial na RÉGUA DO ATIVO: o último preço real visto (< 7 dias) ou o basePrice do

  // registro. Ligar sempre no basePrice faria o eixo Y "pular" a cada F5 depois de um pregão real.

  const [currentPrice, setCurrentPrice] = useState<number>(() => referencePrice(asset));

  const [cvd, setCvd] = useState<number>(0);



  // =========================================================================

  // SÉRIES: Pontos (Renko) x Range — escolha na barra do gráfico. Tempo saiu do

  // gráfico (coisa do passado); o motor de tempo continua rodando escondido só

  // para alimentar o Coletor de Eficiência com o que já foi registrado.

  // =========================================================================

  const [chartSeries, setChartSeries] = useState<ChartSeries>(() => {
    try {
      const initKey = toAssetKey(config.assetId || config.symbol);
      const saved = localStorage.getItem(`fluxo_chart_series_${initKey}`) || localStorage.getItem('fluxo_chart_series_v1');
      if (saved === 'renko' || saved === 'range') return saved;
    } catch (e) {
      // Ignora
    }
    return 'renko';
  });

  const [rangePoints, setRangePoints] = useState<number>(() => {
    const initKey = toAssetKey(config.assetId || config.symbol);
    return Number(localStorage.getItem(`fluxo_chart_range_pts_${initKey}`)) || Number(localStorage.getItem('fluxo_chart_range_pts_v1')) || 100;
  });

  const [timeframeSec, setTimeframeSec] = useState<number>(() => {
    const initKey = toAssetKey(config.assetId || config.symbol);
    return Number(localStorage.getItem(`fluxo_chart_time_sec_${initKey}`)) || Number(localStorage.getItem('fluxo_chart_time_sec_v1')) || 30;
  });

  const [rangeBoxes, setRangeBoxes] = useState<RenkoBox[]>([]);

  const [rangeCurrentBox, setRangeCurrentBox] = useState<Partial<RenkoBox> | null>(null);

  const [timeBoxes, setTimeBoxes] = useState<RenkoBox[]>([]);

  const [timeCurrentBox, setTimeCurrentBox] = useState<Partial<RenkoBox> | null>(null);

  const { engineRef, rangeEngineRef, timeEngineRef, altEnginesRef } = useEngines(asset);



  // Buffer de atualização visual via requestAnimationFrame (desacopla ingestão de ticks da renderização 60 FPS)

  // =========================================================================================

  // ROBÔ 2 (SOMBRA) na interface: janela flutuante no gráfico + chip na 3ª linha.

  // O App só LÊ o service (nada daqui escreve em ordens/auditoria/socket) e repassa o patch

  // de escolha para o config, que é a fonte persistida.

  // =========================================================================================


  // =========================================================================
  // GESTÃO MULTI-ROBÔS / COPILOTO (WIN, WDO, BIT)
  // =========================================================================
  const {
    multiRobotSignals, setMultiRobotSignals,
    focusedRobotAsset, setFocusedRobotAsset,
    multiRobotStates, setMultiRobotStates,
  } = useMultiRobots();

  // Estratégias por Ativo com Autonomia e Persistência individual (WIN, WDO, BIT)
  const [assetStrategies, setAssetStrategies] = useState<Record<AssetKey, AssetStrategyState[]>>(() => loadStoredAssetStrategies());

  // Trava explícita: MODO SIMULADO (PAPER / ESTUDO) vs AO VIVO (MT5)
  // Padrão seguro = SIMULADO (zero ordens enviadas ao MT5 ao habilitar estratégias)
  const [strategyExecutionMode, setStrategyExecutionMode] = useState<StrategyExecutionMode>(() => {
    try {
      return (localStorage.getItem('fluxo_strategy_exec_mode_v1') as StrategyExecutionMode) || 'SIMULADO';
    } catch {
      return 'SIMULADO';
    }
  });

  const handleToggleStrategyExecutionMode = useCallback(() => {
    setStrategyExecutionMode((prev) => {
      const next: StrategyExecutionMode = prev === 'SIMULADO' ? 'AO_VIVO' : 'SIMULADO';
      try {
        localStorage.setItem('fluxo_strategy_exec_mode_v1', next);
      } catch { }
      return next;
    });
  }, []);

  useEffect(() => {
    saveStoredAssetStrategies(assetStrategies);
    if (!allDirectionalRobotsRef.current) return;
    // Multi-ativos: estratégias ativas em QUALQUER um dos três ativos mantêm seus robôs autorizados
    const allActiveStrats = Object.values(assetStrategies).flat();
    for (const r of Object.values(allDirectionalRobotsRef.current)) {
      const isAuth = allActiveStrats.some((s) => {
        if (!s.isActive) return false;
        if (s.magic === r.magic) return true;
        const pairItem = STRATEGY_EA_CATALOG.find((cat) => cat.buyMagic === s.magic || cat.sellMagic === s.magic);
        return Boolean(pairItem && (pairItem.buyMagic === r.magic || pairItem.sellMagic === r.magic));
      });
      if (isAuth) {
        r.activate();
      } else {
        r.pause();
      }
    }
    syncDirectionalSnapshots();
  }, [assetStrategies, syncDirectionalSnapshots]);

  const handleToggleStrategyActive = useCallback((strategyId: string, explicitAssetKey?: AssetKey) => {
    setAssetStrategies((prev) => {
      // Localiza o ativo correto da estratégia para suportar múltiplos ativos rodando juntos
      const k = explicitAssetKey || (Object.keys(prev) as AssetKey[]).find((key) =>
        prev[key]?.some((s) => s.id === strategyId)
      ) || toAssetKey(asset.id);

      const list = prev[k] || [];
      const nextList = list.map((s) => {
        if (s.id !== strategyId) return s;
        const nextActive = !s.isActive;
        // Robô Principal (102030 ou mãe): se for o ativo atualmente focado, sincroniza com config.active
        if (s.magic === 102030 || s.id.includes('mother')) {
          if (k === toAssetKey(asset.id)) {
            setConfig((c) => {
              const updated = { ...c, active: nextActive, lastSavedTimestamp: Date.now() };
              EaConfigService.saveConfig(updated);
              return updated;
            });
          }
          // Persiste também no slot do ativo específico
          const assetCfg = EaConfigService.loadSavedConfigForAsset(k);
          EaConfigService.saveConfigForAsset(k, { ...assetCfg, active: nextActive });
        } else if (ALL_DIRECTIONAL_MAGICS.has(s.magic)) {
          // Ativa ou pausa os robôs direcionais do par (Compra e Venda) no catálogo
          const pairItem = STRATEGY_EA_CATALOG.find((cat) => cat.buyMagic === s.magic || cat.sellMagic === s.magic);
          const magicsToToggle = pairItem ? [pairItem.buyMagic, pairItem.sellMagic] : [s.magic];

          for (const m of magicsToToggle) {
            const target = allDirectionalRobotsRef.current?.[m];
            if (target) {
              if (nextActive) {
                target.activate();
              } else {
                target.pause();
              }
              if (strategyExecutionMode === 'AO_VIVO') {
                target.setExecutionMode('LIVE');
              } else {
                target.setExecutionMode('PAPER');
              }
              // Atualiza os parâmetros operacionais se houver customParams
              if (s.customParams) {
                target.updateConfig({
                  contracts: s.customParams.contracts || config.contracts || 1,
                  stopLossPoints: s.customParams.stopLossPoints || (target.direction === 'BUY' ? 100 : 100),
                  takeProfitPoints: s.customParams.takeProfitPoints || (target.direction === 'BUY' ? 50 : 50),
                  trailingStop: Boolean((s.customParams.trailingActivationPoints || 0) > 0 || (s.customParams.trailingStopPoints || 0) > 0),
                  trailingActivationPoints: s.customParams.trailingActivationPoints,
                  trailingDistancePoints: s.customParams.trailingDistancePoints || s.customParams.trailingStopPoints,
                  breakevenOffsetPoints: s.customParams.breakevenOffsetPoints,
                });
              }
            }
          }
          syncDirectionalSnapshots();
        } else if (
          s.magic === 207001 || s.magic === 207002 || s.magic === 207003 ||
          s.magic === 208001 || s.magic === 208002 || s.magic === 208003
        ) {
          // Estratégias nativas na ponte Python (E6 Absorção VWAP e E7 Busca ao Ajuste ±0,5%): sincroniza liga/desliga via WebSocket
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            try {
              wsRef.current.send(JSON.stringify({
                action: 'TOGGLE_STRATEGY_MAGIC',
                magic: s.magic,
                enabled: nextActive,
              }));
            } catch { /* ignora erro de socket */ }
          }
        }
        return { ...s, isActive: nextActive };
      });
      return { ...prev, [k]: nextList };
    });
  }, [asset.id, config.contracts, strategyExecutionMode, syncDirectionalSnapshots]);

  const handleToggleStrategyHedge = useCallback((strategyId: string, explicitAssetKey?: AssetKey) => {
    setAssetStrategies((prev) => {
      const k = explicitAssetKey || (Object.keys(prev) as AssetKey[]).find((key) =>
        prev[key]?.some((s) => s.id === strategyId)
      ) || toAssetKey(asset.id);
      const list = prev[k] || [];
      const nextList = list.map((s) => (s.id === strategyId ? { ...s, isHedged: !s.isHedged } : s));
      return { ...prev, [k]: nextList };
    });
  }, [asset.id]);

  const handleResetStrategyPnl = useCallback((strategyId: string) => {
    setAssetStrategies((prev) => {
      const k = toAssetKey(asset.id);
      const list = prev[k] || [];
      const nextList = list.map((s) => (s.id === strategyId ? { ...s, pnl: 0, trades: 0 } : s));
      return { ...prev, [k]: nextList };
    });
  }, [asset.id]);

  const handleResetAllStrategiesPnl = useCallback(() => {
    setAssetStrategies((prev) => {
      const k = toAssetKey(asset.id);
      const list = prev[k] || [];
      const nextList = list.map((s) => ({ ...s, pnl: 0, trades: 0 }));
      return { ...prev, [k]: nextList };
    });
  }, [asset.id]);

  const handleUpdateStrategyParams = useCallback((strategyId: string, params: StrategyCustomParams) => {
    let motherPatch: Partial<AutomationConfig> | null = null;
    let updatedDirMagic: number | null = null;
    let updatedDirParams: StrategyCustomParams | null = null;

    setAssetStrategies((prev) => {
      const k = toAssetKey(asset.id);
      const list = prev[k] || [];
      const nextList = list.map((s) => {
        if (s.id !== strategyId) return s;
        const updatedParams = { ...(s.customParams || {}), ...params };
        if (s.magic === 102030 || s.id.includes('mother')) {
          motherPatch = {
            ...(updatedParams.contracts !== undefined ? { contracts: updatedParams.contracts } : {}),
            ...(updatedParams.boxPoints !== undefined ? { boxPoints: updatedParams.boxPoints } : {}),
            ...(updatedParams.stopLossPoints !== undefined ? { stopLossPoints: updatedParams.stopLossPoints } : {}),
            ...(updatedParams.takeProfitPoints !== undefined ? { takeProfitPoints: updatedParams.takeProfitPoints } : {}),
            ...(updatedParams.breakevenTriggerPoints !== undefined ? { breakevenTriggerPoints: updatedParams.breakevenTriggerPoints } : {}),
            ...(updatedParams.breakevenOffsetPoints !== undefined ? { breakevenOffsetPoints: updatedParams.breakevenOffsetPoints } : {}),
            ...(updatedParams.trailingActivationPoints !== undefined ? { trailingActivationPoints: updatedParams.trailingActivationPoints } : {}),
            ...(updatedParams.trailingDistancePoints !== undefined ? { trailingDistancePoints: updatedParams.trailingDistancePoints } : {}),
            ...(updatedParams.minDeltaThreshold !== undefined ? { minDeltaThreshold: updatedParams.minDeltaThreshold } : {}),
            ...(updatedParams.maxPyramids !== undefined ? { maxPyramids: updatedParams.maxPyramids } as Partial<AutomationConfig> : {}),
          };
        } else {
          updatedDirMagic = s.magic;
          updatedDirParams = updatedParams;
        }
        return { ...s, customParams: updatedParams };
      });
      return { ...prev, [k]: nextList };
    });

    // Propaga imediatamente os parâmetros do Robô Mãe para config, storage do ativo, Boleta e ponte MT5 (SYNC_EA_CONFIG)
    if (motherPatch) {
      handleBoletaConfigPatchRef.current?.(motherPatch);
    }

    // Propaga também para estratégias nativas da ponte (E6 207xxx / E7 208xxx)
    if (
      updatedDirMagic &&
      updatedDirParams &&
      (updatedDirMagic === 208001 || updatedDirMagic === 208002 || updatedDirMagic === 208003) &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN
    ) {
      try {
        wsRef.current.send(JSON.stringify({
          action: 'UPDATE_STRATEGY_PARAMS',
          magic: updatedDirMagic,
          params: updatedDirParams,
        }));
      } catch { /* ignora erro de socket */ }
    }

    // Propaga também para robôs direcionais (100001/100002/201xxx..206xxx)
    if (updatedDirMagic && updatedDirParams && allDirectionalRobotsRef.current?.[updatedDirMagic]) {
      const dp = updatedDirParams as StrategyCustomParams;
      allDirectionalRobotsRef.current[updatedDirMagic].updateConfig({
        ...(dp.contracts !== undefined ? { contracts: dp.contracts } : {}),
        ...(dp.stopLossPoints !== undefined ? { stopLossPoints: dp.stopLossPoints } : {}),
        ...(dp.takeProfitPoints !== undefined ? { takeProfitPoints: dp.takeProfitPoints } : {}),
        ...(dp.breakevenOffsetPoints !== undefined ? { breakevenOffsetPoints: dp.breakevenOffsetPoints } : {}),
        ...(dp.trailingActivationPoints !== undefined ? { trailingActivationPoints: dp.trailingActivationPoints } : {}),
        ...(dp.trailingDistancePoints !== undefined ? { trailingDistancePoints: dp.trailingDistancePoints } : {}),
        ...(dp.minDeltaThreshold !== undefined ? { minDeltaThreshold: dp.minDeltaThreshold } : {}),
      });
      syncDirectionalSnapshots();
    }
  }, [asset.id]);

  const mobileMoreTabsActive = ['simulador', 'comparativo', 'avaliacao', 'audit', 'settings', 'studio', 'docs', 'admin', 'python'].includes(activeTab);

  // Biblioteca de estratégias (Estúdio). A caixinha da tira de status lê esta lista;

  // ativar uma estratégia aplica o snapshot e força o Robô PAUSADO por segurança.

  const [strategyLibrary, setStrategyLibrary] = useState<SavedStrategy[]>(() => StrategyLibraryService.list());

  // Fase A (regra 8/13 — fonte única): o NOME da estratégia ativa é resolvido pelo id, não pelo

  // `profileName` (que agora é só rótulo retrocompatível). Header, caixinha da tira e o modal de

  // exclusão bebem deste memo. Sem `strategyId` (config manual/órfão), cai no `profileName`.

  const activeStrategy = React.useMemo(

    () => (config.strategyId ? StrategyLibraryService.list().find((s) => s.id === config.strategyId) ?? null : null),

    [config.strategyId, strategyLibrary],

  );

  const activeStrategyName = activeStrategy?.name ?? config.profileName ?? null;
  const activeStrategyNameRef = useRef<string | null>(activeStrategyName);

  useEffect(() => {
    activeStrategyNameRef.current = activeStrategyName;
  }, [activeStrategyName]);

  // Referências para controle remoto do replay e conexão
  const handleReplayHistoryRef = useRef<((days: number, seedOverride?: number, dayKeyOverride?: string, isRemoteSync?: boolean) => void) | null>(null);
  const handleStopReplayRef = useRef<((isRemoteSync?: boolean) => void) | null>(null);
  const toggleMT5ConnectRef = useRef<((manualAction?: 'CONNECT' | 'DISCONNECT', isRemoteSync?: boolean) => void) | null>(null);
  const handleBoletaConfigPatchRef = useRef<((patch: Partial<AutomationConfig>, isRemoteSync?: boolean) => void) | null>(null);

  // Canal de sincronização entre abas e dispositivos (SaaS Multi-Tela em tempo real)
  const saasChannelRef = useRef<BroadcastChannel | null>(null);
  const strategyConnectAtRef = useRef<number>(0);
  const isRemoteArmSyncRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('fluxo_saas_sync');
      saasChannelRef.current = channel;

      channel.onmessage = (event) => {
        const data = event.data;
        if (!data) return;

        if (data.type === 'ROBOT_ARMED_SYNC') {
          const armed = Boolean(data.armed);
          setMt5State((prev) => ({ ...prev, bridgeArmed: armed }));
          setConfig((prev) => {
            if (prev.active === armed) return prev;
            isRemoteArmSyncRef.current = true;
            return { ...prev, active: armed, lastSavedTimestamp: Date.now() };
          });
          setReplayOperates(armed);
        } else if (data.type === 'STRATEGY_SYNC') {
          const profileName = data.profileName;
          if (profileName && profileName !== activeStrategyNameRef.current) {
            const library = StrategyLibraryService.list();
            const existing = library.find((s) => s.name.toLowerCase() === profileName.toLowerCase());
            if (existing) {
              handleActivateStrategy(existing, true);
            } else if (data.config) {
              handleApplyConfigBundle(data.config, profileName, true);
            }
          }
        } else if (data.type === 'MT5_CONNECT_SYNC') {
          if (data.action === 'CONNECT') {
            toggleMT5ConnectRef.current?.('CONNECT', true);
          } else if (data.action === 'DISCONNECT') {
            toggleMT5ConnectRef.current?.('DISCONNECT', true);
          }
        } else if (data.type === 'MT5_DAY_STATS_SYNC') {
          if (data.dayStats) {
            setMt5State((prev) => ({
              ...prev,
              dayStats: data.dayStats,
              dayStatsBySymbol: data.dayStatsBySymbol ?? (prev as any).dayStatsBySymbol,
              balance: data.balance ?? prev.balance,
              equity: data.equity ?? prev.equity,
              floatingProfit: data.floatingProfit ?? prev.floatingProfit,
            }));
          }
        } else if (data.type === 'BOX_POINTS_SYNC') {
          const bPts = Number(data.boxPoints);
          const targetAssetId = (data.assetId || (data.symbol ? resolveAsset(data.symbol).id : null)) as AssetId | null;
          if (bPts > 0 && targetAssetId) {
            // Salva de forma estritamente isolada no storage do ativo específico
            saveAssetTradeParams(targetAssetId, { boxPoints: bPts });
            if (assetStateRef.current[targetAssetId]) {
              assetStateRef.current[targetAssetId].engine.setBoxPoints(bPts);
            }
            // SÓ atualiza a tela se a sincronização for para o ativo em exibição
            if (targetAssetId === activeAssetIdRef.current) {
              const clamped = clampBoxPoints(bPts, asset);
              handleBoletaConfigPatchRef.current?.({ boxPoints: clamped }, true);
            }
          }
        } else if (data.type === 'REPLAY_START_SYNC') {
          // Descarte de eco da própria aba e bloqueio se já estiver em replay
          if (data.senderId && data.senderId === tabSessionIdRef.current) return;
          if (isReplayingRef.current) return;

          const rDays = data.days ?? 1;
          const rSpd = data.speed;
          const rSeed = data.seed;
          const rDayKey = data.dayKey;
          const rBoxPoints = Number(data.boxPoints);
          const rTargetAssetId = (data.assetId || (data.symbol ? resolveAsset(data.symbol).id : null)) as AssetId | null;
          if (rBoxPoints > 0 && rTargetAssetId) {
            saveAssetTradeParams(rTargetAssetId, { boxPoints: rBoxPoints });
            if (assetStateRef.current[rTargetAssetId]) {
              assetStateRef.current[rTargetAssetId].engine.setBoxPoints(rBoxPoints);
            }
          }
          if (rSpd) setSimulationSpeed(rSpd);
          setReplayDays(rDays);
          if (rBoxPoints > 0 && (!rTargetAssetId || rTargetAssetId === activeAssetIdRef.current)) {
            const clamped = clampBoxPoints(rBoxPoints, asset);
            handleBoletaConfigPatchRef.current?.({ boxPoints: clamped }, true);
          }
          handleReplayHistoryRef.current?.(rDays, rSeed, rDayKey, true);
        } else if (data.type === 'REPLAY_STOP_SYNC') {
          if (data.senderId && data.senderId === tabSessionIdRef.current) return;
          if (isReplayingRef.current) {
            handleStopReplayRef.current?.(true);
          }
        } else if (data.type === 'REPLAY_SPEED_SYNC') {
          if (data.speed) setSimulationSpeed(data.speed);
        } else if (data.type === 'REPLAY_DAYS_SYNC') {
          if (data.days) setReplayDays(data.days);
        } else if (data.type === 'DIRECTIONAL_ROBOT_SYNC') {
          if (allDirectionalRobotsRef.current) {
            for (const r of Object.values(allDirectionalRobotsRef.current)) {
              r.loadState();
            }
            syncDirectionalSnapshots();
          }
        }
      };

      const handleStorageEvent = (e: StorageEvent) => {
        if (e.key && e.key.startsWith('fluxo_quant_b3_directional_robot_v1_') && allDirectionalRobotsRef.current) {
          for (const r of Object.values(allDirectionalRobotsRef.current)) {
            r.loadState();
          }
          syncDirectionalSnapshots();
        }
      };
      window.addEventListener('storage', handleStorageEvent);

      const handleBeforeUnload = (e: BeforeUnloadEvent) => {
        if (!allDirectionalRobotsRef.current) return;
        const robots = Object.values(allDirectionalRobotsRef.current);
        for (const r of robots) {
          r.saveState();
        }
        const hasActiveWithOpenPositions = robots.some(
          (r) => !r.paused && r.positions.some((p) => p.status === 'OPEN')
        );
        if (hasActiveWithOpenPositions) {
          e.preventDefault();
          e.returnValue = 'Robô EA ativo com posições abertas! O estado será restaurado, mas confirme se deseja recarregar a tela.';
        }
      };
      window.addEventListener('beforeunload', handleBeforeUnload);

      return () => {
        window.removeEventListener('beforeunload', handleBeforeUnload);
        window.removeEventListener('storage', handleStorageEvent);
        channel.close();
      };
    }
  }, []);

  const builtInPresets = React.useMemo(() => EaConfigService.getBuiltInPresets(), []);

  const currentStratSelectValue = React.useMemo(() => {
    if (config.strategyId && strategyLibrary.some((s) => s.id === config.strategyId)) {
      return `strat:${config.strategyId}`;
    }
    const matchedPreset = builtInPresets.find(
      (p) => p.name === config.profileName || p.id === config.profileName || p.config.profileName === config.profileName
    );
    if (matchedPreset) {
      return `preset:${matchedPreset.id}`;
    }
    return '__CUSTOM__';
  }, [config.strategyId, config.profileName, strategyLibrary, builtInPresets]);

  const refreshStrategyLibrary = () => {

    const list = StrategyLibraryService.list();

    setStrategyLibrary(list);

    // Varredura de conflito (Ciclo 12): apagar/renamear uma estratégia em uso não pode deixar

    // referência órfã pelo terminal — era assim que o "Reteste apagado" ficava fixado no Robô 2

    // e o Robô 1 apontava para um perfil fantasma. Toda mudança de biblioteca passa por aqui.

    const shadowSel = config.shadowRobot?.strategyId ?? null;

    const shadowStale = !!shadowSel && !list.some((s) => s.id === shadowSel);

    // Fase A: o Robô 1 é detectado por strategyId (não mais por nome). Estratégia ativa apagada →

    // limpa só o vínculo; o último config materializado continua valendo, agora solto da biblioteca.

    const mainSel = config.strategyId ?? null;

    const mainStale = !!mainSel && !list.some((s) => s.id === mainSel);

    if (!shadowStale && !mainStale) return;

    const updated: AutomationConfig = {

      ...config,

      ...(shadowStale && config.shadowRobot

        ? { shadowRobot: { ...config.shadowRobot, strategyId: null, enabled: false } }

        : {}),

      ...(mainStale ? { strategyId: null } : {}),

      lastSavedTimestamp: Date.now(),

    };

    EaConfigService.saveConfig(updated);

    setConfig(updated);

    setLatestToast({

      id: `toast-${Date.now()}`,

      type: 'INFO',

      title: 'Estratégia em uso saiu da biblioteca — referências limpas',

      description: [

        mainStale ? 'Robô 1: a estratégia ativa foi apagada da biblioteca; o config atual continua valendo, solto da biblioteca.' : null,

        shadowStale ? 'Robô 2: ficou sem estratégia e foi desligado — reescolha na janela dele.' : null,

      ]

        .filter(Boolean)

        .join(' '),

      timestamp: Date.now(),

    });

  };

  const handleActivateStrategy = (strategy: SavedStrategy, isRemoteSync?: boolean) => {

    // Fase A: ativar NÃO copia mais o snapshot inteiro por cima do config — ele vira uma visão
    // materializada da estratégia (campos de estratégia do snapshot, runtime/conexão preservados
    // do config atual) e passa a apontar para a biblioteca pelo id.

    const updated: AutomationConfig = {
      ...StrategyLibraryService.resolveOperational(strategy, config),
      active: false,
      profileName: strategy.name,
      lastSavedTimestamp: Date.now(),
    };

    EaConfigService.saveConfig(updated);
    setConfig(updated);
    setReplayOperates(false);

    if (!isRemoteSync) {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({
            action: 'SET_ACTIVE_STRATEGY',
            profileName: strategy.name,
            config: updated
          }));
        } catch { }
      }
      try {
        saasChannelRef.current?.postMessage({
          type: 'STRATEGY_SYNC',
          profileName: strategy.name,
          config: updated
        });
      } catch { }
    }

    // Trocar de estratégia com posições no livro é mudança de regras no meio do jogo: as
    // abertas continuam gerenciadas só por TP/stop/zeragem manual (a virada de fluxo é da
    // Pirâmide; o Reteste novo não liquida herança de ninguém). O operador precisa saber.

    const openNow = orders.filter((o) => o.status === 'OPEN' || o.status === 'PENDING_LIMIT').length;

    setLatestToast({
      id: `toast-${Date.now()}`,
      type: 'INFO',
      title: isRemoteSync ? `🔄 Estratégia Sincronizada: "${strategy.name}"` : `Estratégia "${strategy.name}" ativada`,
      description:
        'Robô mantido PAUSADO por segurança — ligue no On quando quiser operar.' +
        (openNow > 0
          ? ` Atenção: ${openNow} ordem(ns) do ajuste anterior seguem no livro — saem por TP/stop ou no ZERAR da boleta.`
          : ''),
      timestamp: Date.now(),
    });
  };

  /**
   * Fase A (banco único): "aplicar perfil 1-clique", "restaurar padrões" e "importar JSON" carregam
   * um conjunto INTEIRO de números. Antes eles escreviam só no config (a biblioteca ficava defasada e
   * o Estúdio mostrava outra coisa). Agora o pacote vira estratégia no banco: atualiza a homônima se
   * já existir, senão cria uma nova — e o config ativo passa a ser a visão materializada dela, ativada
   * pelo mesmo funil de sempre. Nada sobrescreve em silêncio a estratégia que estava ativa: a anterior
   * continua inteira no Estúdio. Robô PAUSADO, como na ativação e no sync.
   */

  const handleApplyConfigBundle = (cfg: AutomationConfig, name?: string, isRemoteSync?: boolean) => {
    const bundleName = (name || cfg.profileName || 'Estratégia ativa').trim();
    let saneCfg = { ...cfg };
    if (asset.id === 'WDO') {
      if (saneCfg.boxPoints && saneCfg.boxPoints > 5) saneCfg.boxPoints = 2.5;
      if (saneCfg.minDeltaThreshold && saneCfg.minDeltaThreshold > 50) saneCfg.minDeltaThreshold = 15;
      if (saneCfg.stopLossPoints && saneCfg.stopLossPoints > 20) saneCfg.stopLossPoints = 2.5;
      if (saneCfg.takeProfitPoints && saneCfg.takeProfitPoints > 30) saneCfg.takeProfitPoints = 5.0;
    }
    const merged: AutomationConfig = {
      ...mergeConfig(saneCfg),
      profileName: bundleName,
      // Desempara do id anterior: o vínculo abaixo é por nome (reusa) ou por criação.
      strategyId: null,
      active: false,
      lastSavedTimestamp: Date.now(),
    };

    const existing = StrategyLibraryService.list().find((s) => s.name === bundleName);
    const strategy = existing
      ? StrategyLibraryService.updateStrategyConfig(existing.id, merged) ?? existing
      : StrategyLibraryService.save(StrategyLibraryService.newFromConfig(merged, bundleName));

    handleActivateStrategy(strategy, isRemoteSync);
    refreshStrategyLibrary();
  };

  // Sincronização de terminal (Ciclo 12): o "Importar tudo" do Estúdio devolve o config ativo

  // que veio do OUTRO navegador (interno e externo têm localStorage próprio). Ele entra pelo

  // mesmo funil de segurança da ativação de estratégia: saneado pelo mergeConfig, persistido

  // e com o Robô PAUSADO — sincronizar dados nunca liga mercado nem ordem sozinho.

  const handleApplySyncedConfig = (cfg: AutomationConfig) => {

    const merged: AutomationConfig = { ...mergeConfig(cfg), active: false, lastSavedTimestamp: Date.now() };

    // Fase A (banco único): o pacote de sync chega com o config ativo apontando para um strategyId.

    // A biblioteca do pacote já foi vertida antes daqui (applySyncPayload dá upsert por id), então o

    // id normalmente já existe no cofre local; se não existir, ensureActiveStrategy a semeia a partir

    // do config recebido e o config ativo passa a ser a visão materializada dessa estratégia.

    const { strategy } = StrategyLibraryService.ensureActiveStrategy(merged);

    const updated: AutomationConfig = StrategyLibraryService.resolveOperational(strategy, merged);

    EaConfigService.saveConfig(updated);

    setConfig(updated);
    setReplayOperates(false);

    refreshStrategyLibrary();

    const openNow = orders.filter((o) => o.status === 'OPEN' || o.status === 'PENDING_LIMIT').length;

    setLatestToast({

      id: `toast-${Date.now()}`,

      type: 'INFO',

      title: 'Terminal sincronizado',

      description:

        `Config ativo restaurado do pacote (Robô PAUSADO por segurança — ligue no On quando quiser operar).` +

        (openNow > 0

          ? ` Atenção: ${openNow} ordem(ns) deste navegador seguem no livro — saem por TP/stop ou no ZERAR da boleta.`

          : ''),

      timestamp: Date.now(),

    });

  };

  // Anuncia a trava financeira UMA vez por pregão (o chip da tira de status continua

  // no ar enquanto ela estiver batida, então o operador sempre vê o motivo).

  const financialLockAnnouncedRef = useRef<string | null>(null);

  const announceFinancialLock = (lock: FinancialLock) => {

    if (financialLockAnnouncedRef.current === lock.short) return;

    financialLockAnnouncedRef.current = lock.short;

    setLatestToast({

      id: `finlock-${Date.now()}`,

      type: 'INFO',

      title: `🔒 TRAVA FINANCEIRA: ${lock.short}`,

      description: lock.reason,

      timestamp: Date.now(),

    });

  };



  /**

   * Liquidação da trava financeira (closeAllOnFinancialLock): zera a mercado o que está

   * aberto e cancela as limitadas pendentes, com rastro de auditoria em cada ordem.

   */

  const liquidateForFinancialLock = (list: TradeOrder[], price: number, lock: FinancialLock): TradeOrder[] =>

    list.map((o) => {

      if (o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT') return o;
      if (!isOrderForAsset(o, asset)) return o;

      const isPending = o.status === 'PENDING_LIMIT';

      const activeCtros = o.remainingContracts || o.contracts;

      const sanePrice = isPriceSaneForAsset(price, asset) && isPriceSaneForAsset(o.entryPrice, asset);
      const pts = isPending || !sanePrice ? 0 : o.type === 'BUY' ? price - o.entryPrice : o.entryPrice - price;

      const fin = pointsToBRL(pts, activeCtros, asset) + (o.partialFinancial || 0);

      const evt = OrderAuditService.createEvent(

        isPending ? 'ORDER_EXPIRED' : 'MANUAL_CLOSED',

        isPending ? 'Limitada cancelada pela trava financeira' : `Liquidação pela trava financeira (${pts >= 0 ? '+' : ''}${pts} pts)`,

        `${lock.reason} ${isPending

          ? `Entrada limitada em ${o.limitPrice} pts foi cancelada sem executar.`

          : `Posição ${o.role === 'MAIN' ? 'principal (surfe)' : `pirâmide #${o.pyramidLevel || 1}`} liquidada a mercado a ${price} pts. Resultado: R$ ${fin.toFixed(2)}.`

        }`,

        price,

        activeCtros

      );

      const closed = {

        exitPrice: price,

        exitTimestamp: Date.now(),

        exitTimeStr: new Date().toTimeString().split(' ')[0],

        exitReason: 'FINANCIAL_LOCK' as const,

        pointsResult: pts,

        financialResult: fin,

        auditTrail: o.auditTrail ? [...o.auditTrail, evt] : [evt],

      };

      return isPending

        ? { ...o, status: 'EXPIRED_PULLBACK' as const, ...closed }

        : { ...o, status: fin >= 0 ? ('CLOSED_PROFIT' as const) : ('CLOSED_LOSS' as const), ...closed };

    });
  const { shadowEngineRef, ensureShadowEngine, shadowSnap } = useShadowRobot();



  /**

   * Um tick alimenta o motor da sombra. O config passado é o da ESTRATÉGIA da sombra (limiares,

   * regime, janela e mode dela) — nunca o config ativo: por isso ela é independente do robô 1.

   */

  const feedShadowEngine = useCallback((tick: Tick) => {

    const eff = shadowRobotService.getEffectiveConfig();

    if (!eff) return;

    const eng = ensureShadowEngine();

    if (!eng) return;

    eng.getRegimeMeter().setLookbackBoxes(eff.regimeLookbackBoxes ?? 20);

    const res = eng.processTick(tick, eff);

    // Um tick pode fechar vários boxes (preenchimento Renko): cada um alimenta a sombra
    // com o histórico ANTERIOR a ele — nunca com a lista inteira já empurrada.

    for (const box of res.closedBoxes) {

      shadowRobotService.processClosedBox(box, eng.getBoxes().slice(0, box.index), eff, eng.getRegimeMeter());

    }

  }, [ensureShadowEngine]);



  const [orders, setOrders] = useState<TradeOrder[]>(() => {
    // Purga ordens fantasmas e ordens abertas órfãs de TODOS os ativos no storage
    OrderAuditService.purgeOrphanOpenOrders();

    // Troca do preço de referência do ativo: o pregão salvo no preço antigo é saneado UMA vez,
    // antes de qualquer leitura. O aviso ao operador sai no efeito de montagem.
    assetMigrationRef.current = migrateAssetBaseline(asset);

    const saved = OrderAuditService.loadIntradayOrders(asset);
    let baseOrders: TradeOrder[] = [];
    if (saved && saved.length > 0) {
      // No boot do app (sem MT5 conectado), NUNCA restauramos ordens com status OPEN ou PENDING_LIMIT da estratégia geral
      baseOrders = saved.filter((o) => o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT');
    }

    // Restaura no livro visual as posições abertas ou fechadas de todos os Robôs EAs que resistiram ao F5
    const dirPos = allDirectionalRobotsRef.current
      ? Object.values(allDirectionalRobotsRef.current).flatMap((r) => r.positions)
      : [...directionalRobots.buy.positions, ...directionalRobots.sell.positions];
    for (const p of dirPos) {
      const existingIdx = baseOrders.findIndex((o) => o.id === p.id);
      const mappedOrder: TradeOrder = {
        id: p.id,
        symbol: p.symbol,
        timestamp: p.openedAt,
        timeStr: new Date(p.openedAt).toTimeString().split(' ')[0],
        fillTimestamp: p.openedAt,
        fillTimeStr: new Date(p.openedAt).toTimeString().split(' ')[0],
        type: p.type,
        role: 'MAIN',
        entryPrice: p.entryPrice,
        contracts: p.contracts,
        remainingContracts: p.contracts,
        stopLoss: p.stopLoss && p.stopLoss > 0 ? p.stopLoss : (p.type === 'BUY' ? p.entryPrice - 100 : p.entryPrice + 100),
        takeProfit: p.takeProfit && p.takeProfit > 0 ? p.takeProfit : (p.type === 'BUY' ? p.entryPrice + 50 : p.entryPrice - 50),
        isBreakevenActive: p.isBreakevenActive,
        highestPriceSinceEntry: p.highestPriceSinceEntry,
        lowestPriceSinceEntry: p.lowestPriceSinceEntry,
        status: p.status === 'OPEN' ? 'OPEN' : (p.status === 'CLOSED_PROFIT' ? 'CLOSED_PROFIT' : 'CLOSED_LOSS'),
        exitPrice: p.exitPrice,
        exitTimestamp: p.exitTimestamp,
        exitTimeStr: p.exitTimestamp ? new Date(p.exitTimestamp).toTimeString().split(' ')[0] : undefined,
        pointsResult: p.pointsResult,
        financialResult: p.financialResult,
        source: 'ROBOT_EA',
        magicNumber: p.magic,
        triggerReason: `Robô ${getRobotNameByMagic(p.magic)} (magic ${p.magic})`,
      };
      if (existingIdx >= 0) {
        baseOrders[existingIdx] = mappedOrder;
      } else {
        baseOrders.unshift(mappedOrder);
      }
    }

    return baseOrders;
  });

  // Espelho síncrono do livro de ordens: o handler de tick precisa do ticket MT5 das ordens dos EAs
  // direcionais para mandar o stop protegido / a saída à corretora sem esperar o próximo render.
  const ordersRef = useRef<TradeOrder[]>(orders);
  ordersRef.current = orders;
  // Livro de ordens local e síncrono dedicado à sessão de Replay em andamento
  const replaySessionOrdersRef = useRef<TradeOrder[]>([]);
  // Último SL enviado à ponte por ticket: evita reenviar o mesmo ORDER_MODIFY_SL a cada tick.
  const lastSentDirSlRef = useRef<Map<number, number>>(new Map());
  // Tickets cuja saída (SL/TP/BE) já foi enviada à ponte: nunca mandar o fechamento duas vezes.
  const sentDirCloseRef = useRef<Set<number>>(new Set());

  const [latestToast, setLatestToast] = useState<{

    id: string;

    type: 'BUY' | 'SELL' | 'INFO';

    title: string;

    description: string;

    timestamp: number;

    // Notificações de ordens (execução/envio) só aparecem na aba Gráfico; avisos operacionais

    // críticos (ponte, segurança, travas) seguem visíveis em qualquer aba.

    chartOnly?: boolean;

  } | null>(null);

  // Trava das notificações de ordens (silencia toasts de compra/venda na tela)
  const [orderNotifsMuted, setOrderNotifsMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fluxo_order_notifs_muted_v1') === '1';
    } catch {
      return false;
    }
  });

  const handleToggleOrderNotifs = useCallback(() => {
    setOrderNotifsMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('fluxo_order_notifs_muted_v1', next ? '1' : '0');
      } catch { }
      return next;
    });
  }, []);

  // Estado da Conexão MT5 Live Bridge

  const [mt5State, setMt5State] = useState<MT5ConnectionState>({

    status: 'DISCONNECTED',

  });
  const mt5StateRef = useRef(mt5State);
  mt5StateRef.current = mt5State;

  const wsRef = useRef<WebSocket | null>(null);

  // Começa em `true`: sem pedido do operador, a ponte NÃO é tocada (regra do Ciclo 12 — o
  // Por padrão nasce falso para auto-conectar à ponte se ela estiver ativa na rede/local.
  // Só vira `true` se o usuário clicar explicitamente em Desconectar.
  const userDisconnectedRef = useRef(false);

  const multiRobotPositions: PositionSummary[] = useMemo(() => {
    const posArray = Array.isArray(mt5State.positions) ? mt5State.positions : [];
    return posArray.map((p: any) => ({
      symbol: String(p.symbol || ''),
      magic: Number(p.magic) || 0,
      type: (p.type === 0 || p.type === 'BUY' || String(p.type).toUpperCase() === 'BUY') ? 'BUY' : 'SELL',
      volume: Number(p.volume) || 1,
      profit: Number(p.profit) || 0,
      openPrice: Number(p.price_open) || 0,
    }));
  }, [mt5State.positions]);

  const handleOpenMultiRobotWindow = (assetId: MultiRobotId) => {
    setFocusedRobotAsset(assetId);
    setShadowWindowOpen(true);
    setActiveTab('chart');
  };

  const handleChangeRobotState = (assetId: MultiRobotId, patch: Partial<RobotRuntimeState>) => {
    setMultiRobotStates((prev) => {
      const next = {
        ...prev,
        [assetId]: {
          ...prev[assetId],
          ...patch,
        },
      };
      if (patch.mode && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            action: 'SET_ROBOT_MODE',
            assetKey: assetId,
            mode: patch.mode,
          })
        );
      }
      return next;
    });
  };

  const handleExecuteMultiRobotSignal = (assetId: MultiRobotId, signal: 'BUY' | 'SELL') => {
    const spec = MULTI_ROBOTS[assetId];
    const rState = multiRobotStates[assetId] || { contracts: spec.defaultContracts, slPoints: spec.defaultSlPoints, tpPoints: spec.defaultTpPoints };

    console.log(`[COPILOTO] Disparando ordem: ${assetId} (${spec.symbol}) ${signal} ${rState.contracts}ct | Magic=${spec.magic}`);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'ORDER_SEND',
          symbol: spec.symbol,
          type: signal,
          contracts: rState.contracts,
          sl: rState.slPoints,
          tp: rState.tpPoints,
          magic: spec.magic,
          comment: `COPILOT_${assetId}`,
        })
      );
      setLatestToast({
        id: `copilot-${Date.now()}`,
        type: signal,
        title: `⚡ COPILOTO: ${signal} EM ${spec.label}`,
        description: `Ordem enviada ao MT5 com Magic ${spec.magic} (${rState.contracts} ctro, SL ${rState.slPoints}p, TP ${rState.tpPoints}p).`,
        timestamp: Date.now(),
      });
    } else {
      console.warn('[COPILOTO] Falha ao enviar ordem: WebSocket desconectado ou não pronto.', wsRef.current?.readyState);
      setLatestToast({
        id: `err-${Date.now()}`,
        type: 'SELL',
        title: 'FALHA DE ENVIO',
        description: 'Ponte MT5 desconectada ou reconectando. Aguarde a reconexão.',
        timestamp: Date.now(),
      });
    }
  };

  const handleManualMultiRobotOrder = (assetId: MultiRobotId, type: 'BUY' | 'SELL') => {
    handleExecuteMultiRobotSignal(assetId, type);
  };

  const handleCloseMultiRobotPosition = (assetId: MultiRobotId) => {
    const spec = MULTI_ROBOTS[assetId];
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'CLOSE_POSITIONS',
          symbol: spec.symbol,
          robotMagic: spec.magic,
        })
      );
      setLatestToast({
        id: `close-${Date.now()}`,
        type: 'INFO',
        title: `ZERAGEM: ${spec.label}`,
        description: `Solicitada a zeragem das posições com Magic ${spec.magic} no MT5.`,
        timestamp: Date.now(),
      });
    }
  };

  const handleUpdateVaralConfig = (assetId: MultiRobotId, patch: any) => {
    const spec = MULTI_ROBOTS[assetId];
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'SET_VARAL_CONFIG',
          symbol: spec.symbol,
          config: patch,
        })
      );
    }
    setMt5State((prev) => ({
      ...prev,
      varalConfig: {
        ...(prev.varalConfig || {}),
        [assetId]: {
          ...((prev.varalConfig && prev.varalConfig[assetId]) || {}),
          ...patch,
        },
      },
    }));
  };

  const handleClearVaral = (assetId: MultiRobotId) => {
    const spec = MULTI_ROBOTS[assetId];
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'CLEAR_VARAL',
          symbol: spec.symbol,
        })
      );
      setLatestToast({
        id: `clear-varal-${Date.now()}`,
        type: 'INFO',
        title: `VARAL LIMPO: ${spec.label}`,
        description: `Ordens pendentes canceladas e posições do Varal zeradas no MT5.`,
        timestamp: Date.now(),
      });
    }
  };

  const handleResetRiskLock = (targetAssetId?: MultiRobotId) => {
    const assetKey = targetAssetId || focusedRobotAsset || 'WIN';
    const spec = MULTI_ROBOTS[assetKey];
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          action: 'RESET_RISK_LOCK',
          symbol: spec?.symbol || chartSymbolFor(asset),
        })
      );
      setLatestToast({
        id: `reset-risk-${Date.now()}`,
        type: 'INFO',
        title: '🔓 TRAVA DE RISCO REARMADA',
        description: `Limites diários de perda resetados para ${spec?.label || asset.label}. Robô liberado para novas operações.`,
        timestamp: Date.now(),
      });
    }
  };



  // Instâncias dos motores de cálculo

  // Repositório de feeds, motores e Times & Trades INDEPENDENTES por ativo
  const assetStateRef = useRef<Record<AssetId, {
    ticks: Tick[];
    boxes: RenkoBox[];
    sessionGaps: SessionGap[];
    currentBox: Partial<RenkoBox> | null;
    currentPrice: number;
    cvd: number;
    rangeBoxes: RenkoBox[];
    rangeCurrentBox: Partial<RenkoBox> | null;
    timeBoxes: RenkoBox[];
    timeCurrentBox: Partial<RenkoBox> | null;
    engine: RenkoFlowEngine;
    rangeEngine: RangeBarEngine;
    timeEngine: TimeBarEngine;
    allTicks: Tick[];
  }>>({
    WIN: {
      ticks: [],
      boxes: [],
      sessionGaps: [],
      currentBox: null,
      currentPrice: referencePrice(ASSETS.WIN),
      cvd: 0,
      rangeBoxes: [],
      rangeCurrentBox: null,
      timeBoxes: [],
      timeCurrentBox: null,
      engine: new RenkoFlowEngine(50, ASSETS.WIN),
      rangeEngine: new RangeBarEngine(100),
      timeEngine: new TimeBarEngine(30000),
      allTicks: [],
    },
    WDO: {
      ticks: [],
      boxes: [],
      sessionGaps: [],
      currentBox: null,
      currentPrice: referencePrice(ASSETS.WDO),
      cvd: 0,
      rangeBoxes: [],
      rangeCurrentBox: null,
      timeBoxes: [],
      timeCurrentBox: null,
      engine: new RenkoFlowEngine(2.5, ASSETS.WDO),
      rangeEngine: new RangeBarEngine(5),
      timeEngine: new TimeBarEngine(30000),
      allTicks: [],
    },
    BTCBR: {
      ticks: [],
      boxes: [],
      sessionGaps: [],
      currentBox: null,
      currentPrice: referencePrice(ASSETS.BTCBR),
      cvd: 0,
      rangeBoxes: [],
      rangeCurrentBox: null,
      timeBoxes: [],
      timeCurrentBox: null,
      engine: new RenkoFlowEngine(200, ASSETS.BTCBR),
      rangeEngine: new RangeBarEngine(400),
      timeEngine: new TimeBarEngine(30000),
      allTicks: [],
    },

  });

  const activeAssetIdRef = useRef<AssetId>(asset.id);
  useEffect(() => {
    activeAssetIdRef.current = asset.id;
  }, [asset.id]);

  const activeAssetRef = useRef<AssetSpec>(asset);
  useEffect(() => {
    activeAssetRef.current = asset;
  }, [asset]);

  const currentPriceRef = useRef<number>(currentPrice);
  useEffect(() => {
    currentPriceRef.current = currentPrice;
  }, [currentPrice]);

  const simulatorRef = useRef<B3MarketSimulator>(new B3MarketSimulator(referencePrice(asset), asset));



  // Inicialização: âncora de preço nos motores, TELA PARADA e VAZIA (Ciclo 12).

  // Antes este efeito sintetizava 350 ticks de boot para "popular" o gráfico — história falsa,

  // sorteada de novo a cada F5, que se passava pelo pregão de ontem. O histórico de ontem NÃO

  // mora no navegador (o que persiste são ordens/auditoria/estatísticas do coletor): para ver

  // a série de ontem ou mais, o operador dá o comando — ▶ SIM (feed vivo), setinha (replay) ou

  // histórico real pela ponte MT5. O gráfico acorda com "Aguardando ticks…".

  useEffect(() => {

    const reference = referencePrice(asset);
    const initState = assetStateRef.current[asset.id];
    if (initState) {
      engineRef.current = initState.engine;
      rangeEngineRef.current = initState.rangeEngine;
      timeEngineRef.current = initState.timeEngine;
    }

    engineRef.current.initialize(reference);

    rangeEngineRef.current.setRangePoints(rangePoints);

    rangeEngineRef.current.initialize(reference);

    timeEngineRef.current.setIntervalMs(timeframeSec * 1000);

    timeEngineRef.current.initialize(reference);

    // Restaura cache imediato da sessão atual (evita sumir o histórico no F5 ou HMR do Vite)
    try {
      const rawCache = sessionStorage.getItem(`fluxo_chart_cache_v1_${asset.id}`);
      if (rawCache) {
        const parsed = JSON.parse(rawCache);
        if (Array.isArray(parsed?.boxes) && parsed.boxes.length > 0) {
          const cachedBoxes: RenkoBox[] = parsed.boxes;
          const lastCached = cachedBoxes[cachedBoxes.length - 1];
          const cachedPrice = Number(parsed.currentPrice) || lastCached.close || reference;
          const cachedCvd = Number(parsed.cvd) || lastCached.cvdAtClose || 0;
          engineRef.current.setBoxPoints(Number(parsed.boxPoints) || config.boxPoints);
          engineRef.current.loadBackfillBoxes(cachedBoxes, cachedPrice, cachedCvd);
          setBoxes(cachedBoxes);
          setSessionGaps([...engineRef.current.getSessionGaps()]);
          setCurrentPrice(cachedPrice);
          setCurrentBox(engineRef.current.getCurrentBox());
          setCvd(cachedCvd);
          const synth = synthesizeTicksFromBoxes(cachedBoxes);
          if (synth.length > 0) {
            allTicksRef.current = synth;
            const curState = assetStateRef.current[asset.id];
            if (curState) {
              curState.boxes = cachedBoxes;
              curState.currentPrice = cachedPrice;
              curState.cvd = cachedCvd;
              curState.allTicks = [...synth];
              curState.engine.setBoxPoints(Number(parsed.boxPoints) || config.boxPoints);
              curState.engine.loadBackfillBoxes(cachedBoxes, cachedPrice, cachedCvd);
              curState.sessionGaps = [...curState.engine.getSessionGaps()];
            }
            rangeEngineRef.current.setRangePoints(rangePoints);
            rangeEngineRef.current.initialize(synth[0].price, synth[0].timestamp);
            for (const st of synth) {
              const rr = rangeEngineRef.current.processTick(st);
              if (rr.newBarClosed && rr.closedBoxes.length > 0) {
                const allR = rangeEngineRef.current.getBoxes();
                for (const cb of rr.closedBoxes) {
                  annotateActiveBar(cb, allR.slice(0, cb.index), config, `Range ${rangePoints} pts`, rangeEngineRef.current.getRegimeMeter());
                }
              }
            }
            const rBxs = [...rangeEngineRef.current.getBoxes()];
            if (curState) {
              curState.rangeBoxes = rBxs;
              curState.rangeCurrentBox = rangeEngineRef.current.getCurrentBox();
            }
            setRangeBoxes(rBxs);
            setRangeCurrentBox(rangeEngineRef.current.getCurrentBox());
          }
        }
      }
    } catch {
      // ignora falha de sessionStorage
    }

    // Escalas paralelas 15R/20R/25R começam sincronizadas com o mercado (só o coletor usa)

    ALT_RENKO_SCALES.forEach((alt) => altEnginesRef.current[alt.key].initialize(reference));

    // Robô 2 (sombra) na mesma régua — se estiver ligado com estratégia válida

    if (shadowRobotService.getEffectiveConfig()) {

      const sEng = ensureShadowEngine();

      if (sEng) sEng.initialize(reference);

    }

    // A SOMBRA ACORDA ZERADA como a boleta: o livro do dia anterior (replays + simulação) não
    // reabre no F5 — quem persiste entre sessões são só as ESCOLHAS (ligada, estratégia, escala,
    // ativo). Sem isto o Robô 2 acordava somando os trades de todas as corridas de hoje enquanto
    // a boleta e o gráfico acordavam vazios (regra do operador, Ciclo 12).
    shadowRobotService.resetBook();

    // Se o MT5 não está conectado, força a boleta e o livro a acordarem 100% zerados de posições abertas
    OrderAuditService.purgeOrphanOpenOrders();
    setOrders([]);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Higienização de ordens ativas: garante que ordens de outros ativos NUNCA permaneçam em memória
  useEffect(() => {
    setOrders((currentOrders) => {
      const saneOrders = currentOrders.filter((o) => isOrderForAsset(o, asset));
      if (saneOrders.length !== currentOrders.length) {
        OrderAuditService.saveIntradayOrders(saneOrders, asset.id);
        return saneOrders;
      }
      return currentOrders;
    });
  }, [asset]);

  // Salva o histórico visível na sessão do navegador para nunca sumir em edições, HMR ou F5
  useEffect(() => {
    if (boxes.length === 0) return;
    try {
      sessionStorage.setItem(
        `fluxo_chart_cache_v1_${asset.id}`,
        JSON.stringify({
          boxes: boxes.slice(-4000),
          currentPrice,
          cvd,
          boxPoints: config.boxPoints,
          updatedAt: Date.now(),
        })
      );
    } catch {
      // ignora quota
    }
  }, [boxes, currentPrice, cvd, asset.id, config.boxPoints]);



  // Escala do box (R) editável no gráfico: além de informar o motor, recalcula TODA a história

  // nos ticks guardados — trocar 10R por 8R/9R/15R/25R/29R redesenha o pregão inteiro na escala

  // nova na hora, que é o que permite testar. O `initialize()` reseta o medidor de regime, mas

  // mantém a MESMA referência de objeto, então o registro no coletor continua valendo.

  const prevBoxPointsRef = useRef<number>(config.boxPoints);
  useEffect(() => {
    const boxPointsChanged = prevBoxPointsRef.current !== config.boxPoints;
    prevBoxPointsRef.current = config.boxPoints;

    const eng = engineRef.current;
    // Se a escala não mudou e já temos boxes carregados na tela, não reinicializa nem apaga nada
    if (!boxPointsChanged && eng.getBoxes().length > 0) {
      return;
    }

    eng.setBoxPoints(config.boxPoints);
    let hist = allTicksRef.current;
    if (hist.length < boxes.length * 2 && boxes.length > 0) {
      hist = synthesizeTicksFromBoxes(boxes);
      allTicksRef.current = hist;
      const curState = assetStateRef.current[asset.id];
      if (curState) curState.allTicks = [...hist];
    }

    if (hist.length > 0) {
      const isHistSane = hist[0] && hist[0].price > 0 && Math.abs(hist[0].price - asset.basePrice) / asset.basePrice < 0.4;
      if (isHistSane) {
        eng.initialize(hist[0].price, hist[0].timestamp);
        for (const t of hist) eng.processTick(t, config);
        const rebuilt = eng.getBoxes();
        if (rebuilt.length > 0) {
          setBoxes([...rebuilt]);
          setSessionGaps([...eng.getSessionGaps()]);
          setCurrentBox(eng.getCurrentBox());
          setCvd(eng.getCvd());

          // Sincroniza o repositório do ativo em memória
          const curState = assetStateRef.current[asset.id];
          if (curState) {
            curState.boxes = [...rebuilt];
            curState.sessionGaps = [...eng.getSessionGaps()];
            curState.currentBox = eng.getCurrentBox();
            curState.cvd = eng.getCvd();
          }
        }
      }
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action: 'SET_BOX_POINTS', boxPoints: config.boxPoints, symbol: chartSymbolFor(asset) }));
      if (boxPointsChanged || boxes.length === 0) {
        wsRef.current.send(JSON.stringify({ action: 'GET_BACKFILL', symbol: chartSymbolFor(asset), days: 5, boxPoints: config.boxPoints }));
      }
    }
  }, [config.boxPoints]);



  // Paridade de regras: o que está ligado na tela é o que a ponte usa para julgar o box.
  // Antes deste sync, mexer em limiar adaptativo, filtro de acumulação ou de exaustão no app não
  // alterava nada no robô — a tela mostrava sinal filtrado e a ponte operava outro critério.
  useEffect(() => {

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(EaConfigService.buildBridgeSyncMessage(config));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, [

    config.strategyMode,

    config.minDeltaThreshold,

    config.adaptiveThresholdEnabled,

    config.regimeLookbackBoxes,

    config.consolidationFilterEnabled,

    config.consolidationLookbackBoxes,

    config.consolidationErMax,

    config.exhaustionFilterEnabled,

    config.exhaustionDeltaRatio,

    config.flowTrendFilterEnabled,

    config.flowTrendLookback,

    config.requireCvdNewExtreme,

    config.symbol,

  ]);



  // Persiste a escolha de série e as escalas experimentais no navegador

  useEffect(() => {
    try {
      const k = toAssetKey(config.assetId || config.symbol);
      localStorage.setItem(`fluxo_chart_series_${k}`, chartSeries);
      localStorage.setItem(`fluxo_chart_range_pts_${k}`, String(rangePoints));
      localStorage.setItem(`fluxo_chart_time_sec_${k}`, String(timeframeSec));
      localStorage.setItem('fluxo_chart_series_v1', chartSeries);
      localStorage.setItem('fluxo_chart_range_pts_v1', String(rangePoints));
      localStorage.setItem('fluxo_chart_time_sec_v1', String(timeframeSec));
    } catch (e) {
      // Ignora
    }
  }, [chartSeries, rangePoints, timeframeSec, config.assetId, config.symbol]);



  // Recalcula toda a história em Range quando a escala mudar ou quando alternar para Range
  const rebuildRangeSeries = useCallback((targetPoints?: number) => {
    const pts = targetPoints ?? rangePoints;
    const curState = assetStateRef.current[asset.id];
    if (curState) {
      rangeEngineRef.current = curState.rangeEngine;
    }
    const eng = rangeEngineRef.current;
    eng.setRangePoints(pts);
    saveAssetTradeParams(asset.id, { rangePoints: pts });

    let hist = allTicksRef.current;
    if (hist.length === 0 && boxes.length > 0) {
      hist = synthesizeTicksFromBoxes(boxes);
      allTicksRef.current = hist;
    }

    if (hist.length > 0) {
      eng.initialize(hist[0].price, hist[0].timestamp);
      for (const t of hist) {
        const rr = eng.processTick(t);
        if (rr.newBarClosed && rr.closedBoxes.length > 0) {
          const allR = eng.getBoxes();
          for (const cb of rr.closedBoxes) {
            annotateActiveBar(cb, allR.slice(0, cb.index), config, `Range ${pts} pts`, eng.getRegimeMeter());
          }
        }
      }
    }
    const bxs = [...eng.getBoxes()];
    if (curState) {
      curState.rangeBoxes = bxs;
      curState.rangeCurrentBox = eng.getCurrentBox();
    }
    setRangeBoxes(bxs);
    setRangeCurrentBox(eng.getCurrentBox());
    return bxs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangePoints, asset.id]);

  useEffect(() => {
    rebuildRangeSeries(rangePoints);
  }, [rangePoints, chartSeries, rebuildRangeSeries]);



  // Recalcula toda a história temporal quando o intervalo mudar

  useEffect(() => {

    const eng = timeEngineRef.current;

    eng.setIntervalMs(timeframeSec * 1000);

    const hist = allTicksRef.current;

    if (hist.length > 0) {

      eng.initialize(hist[0].price, hist[0].timestamp);

      for (const t of hist) eng.processTick(t);

    }

    setTimeBoxes([...eng.getBoxes()]);

    setTimeCurrentBox(eng.getCurrentBox());

  }, [timeframeSec]);



  // Registra os medidores de regime dos 6 motores no coletor (leitura da Avaliação Técnica;

  // os medidores são alimentados pelos próprios motores, aqui só se expõe a leitura)

  useEffect(() => {

    seriesCollectorService.registerRegimeMeter('renko', engineRef.current.getRegimeMeter());

    seriesCollectorService.registerRegimeMeter('range', rangeEngineRef.current.getRegimeMeter());

    seriesCollectorService.registerRegimeMeter('tempo', timeEngineRef.current.getRegimeMeter());

    for (const alt of ALT_RENKO_SCALES) {

      seriesCollectorService.registerRegimeMeter(alt.key, altEnginesRef.current[alt.key].getRegimeMeter());

    }

  }, []);



  // =========================================================================================

  // ROBÔ 2 (SOMBRA) — corrida.

  // O config efetivo é o snapshot da estratégia escolhida com `boxPoints` rederivado do R

  // pedido no tick do ativo atual. Nada aqui toca `setOrders`, a auditoria de ordens ou o

  // websocket da ponte: a blindagem da sombra é exatamente não existir esse wiring.

  //

  // Ligar/desligar é um `setState` do config → o efeito reconfigura e, ao desligar, derruba o

  // motor (o livro fica no storage para o F5 não apagar a corrida). Ao TROCAR estratégia,

  // escala ou ativo o service reinicia o livro — a curva de capital passa a ser de outra

  // corrida e misturar as duas seria leitura errada — e o motor vai junto: o 1º tick seguinte

  // recria o motor já no preço vivo (sem inventar boxes).

  // =========================================================================================

  useEffect(() => {

    const eff = shadowRobotService.configure(config.shadowRobot, asset, config);

    if (!eff) {

      shadowEngineRef.current = null;

      return;

    }

    const eng = ensureShadowEngine();

    if (!eng) return;

    if (eng.getBoxes().length > 0 && eng.getBoxPoints() !== eff.boxPoints) {

      // Escala trocada no meio da corrida: os tijolos velhos são de outra régua, o motor vai fora

      shadowEngineRef.current = null;

      ensureShadowEngine();

      return;

    }

    // LIGADA NO MEIO DO PREGÃO (fora do replay, que já realinha o motor na abertura da corrida):

    // um motor recém-criado está ancorado no preço de referência do boot ou num ontem parado.

    // Realinha no preço vivo para o 1º tijolo da sombra nascer de hoje.

    const anchor = eng.getCurrentBox()?.timeEnd ?? 0;

    if (!isReplaying && Math.abs(Date.now() - anchor) > 90_000 && currentPrice > 0) {

      eng.initialize(currentPrice);

    }

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, [

    config.shadowRobot?.enabled,

    config.shadowRobot?.strategyId,

    config.shadowRobot?.scaleR,

    asset.id,

    // a estratégia da biblioteca pode ter sido salva/editada/apagada com a sombra já ligada

    StrategyLibraryService.list().map((s) => `${s.id}:${s.updatedAt}`).join('|'),

  ]);



  // Função para processar a execução de um tick

  // CARGA DO PREGÃO (SESSION_BACKFILL da ponte): ticks ESTIMADOS a partir das barras de 1 min do

  // MT5 (abertura/mínima/máxima/fechamento — preço real, volume/agressão/delta aproximados). Serve

  // SÓ para desenhar o gráfico do dia ao conectar: não passa pela fita de Times & Trades, não

  // alimenta coletor, Robô Sombra, robô principal, ordens, PnL nem a Boleta. Dado estimado nunca

  // vira operação nem é rotulado como real.

  const handleBackfillTicks = useCallback(

    (backfill: Tick[]) => {

      if (!Array.isArray(backfill) || backfill.length === 0) return;

      const engine = engineRef.current;

      const rangeEng = rangeEngineRef.current;

      const timeEng = timeEngineRef.current;



      // Ancoragem na abertura do dia recebido:

      const firstTick = backfill[0];

      if (firstTick && firstTick.price > 0) {

        engine.initialize(firstTick.price, firstTick.timestamp);

        rangeEng.initialize(firstTick.price);

        timeEng.initialize(firstTick.price);

      }



      // Popula buffer de histórico para não sumir o gráfico ao alternar escalas ou parâmetros

      allTicksRef.current = [...backfill];



      for (const raw of backfill) {

        if (!raw || !(raw.price > 0)) continue;

        engine.processTick(raw, config);

        rangeEng.processTick(raw);

        timeEng.processTick(raw);

      }

      setBoxes([...engine.getBoxes()]);

      setSessionGaps([...engine.getSessionGaps()]);

      setCurrentBox(engine.getCurrentBox());

      setCvd(engine.getCvd());

      setRangeBoxes([...rangeEng.getBoxes()]);

      setRangeCurrentBox(rangeEng.getCurrentBox());

      setTimeBoxes([...timeEng.getBoxes()]);

      setTimeCurrentBox(timeEng.getCurrentBox());

      setCurrentPrice(backfill[backfill.length - 1].price);

    },

    [config]

  );



  const handleIncomingTick = useCallback(
    (tick: Tick) => {
      const currentActiveId = activeAssetIdRef.current;
      const currentAssetSpec = ASSETS[currentActiveId] || asset;
      // Guarda de sanidade: rejeita ticks de ativos diferentes para não contaminar o motor da tela
      if (
        !tick ||
        !Number.isFinite(tick.price) ||
        tick.price <= 0 ||
        Math.abs(tick.price - currentAssetSpec.basePrice) / currentAssetSpec.basePrice >= 0.4
      ) {
        return;
      }

      // Tick vindo do MT5 (corretora): marca o coletor como "dia real." Assim um replay

      // manual rodado depois jamais apaga uma coleta verdadeira já registrada hoje

      if (mt5State.status === 'CONNECTED') seriesCollectorService.markRealData();

      // Régua do ativo (Fase 2): o basePrice fixo do registro envelhece, então o último preço REAL

      // visto é persistido (escrita amortecida a cada ~30s por aba) para eixo Y, partida do

      // sintético e tolerância do sanitizador sobreviverem ao F5 sem depender da corretora.

      if (mt5State.status === 'CONNECTED' && tick.price > 0) {

        const now = Date.now();

        if (now - lastPriceWriteRef.current > 30_000) {
          lastPriceWriteRef.current = now;
          const tickSym = String((tick as any).symbol || config.symbol || '').toUpperCase();
          const tickAssetId = resolveAsset(tickSym).id;
          rememberLastPrice(tickAssetId, tick.price);
        }

      }

      // Trava de fim de pregão (hora `tradingCloseAllTime` da estratégia, padrão 17:30):
      // No Replay ou simulador, fecha obrigatoriamente às 17:30 no preço das 17:30 para proteger o lucro do dia.
      const closeLockLabel = sessionCloseLockLabel(config.tradingCloseAllTime);
      const isReplayMode = isReplayingRef.current;
      const sessionLock = (isReplayMode || mt5State.status !== 'CONNECTED') && isSessionCloseLock(tick.timestamp, config.tradingCloseAllTime, isReplayMode);
      const engine = engineRef.current;

      // Processa no motor de Renko (escala do box da config) e Fluxo
      const renkoRes = engine.processTick(tick, config);

      // Passo 3: mark-to-market de todos os robôs direcionais (Trailing Stop, Breakeven, SL/TP + PnL flutuante)
      const allRobotsList = allDirectionalRobotsRef.current
        ? Object.values(allDirectionalRobotsRef.current)
        : [directionalRobots.buy, directionalRobots.sell];
      for (const r of allRobotsList) {
        const closedNow = r.onTick(tick.price);

        // Execução REAL (EA em modo LIVE, MT5 conectado, fora do replay): o stop protegido e a saída
        // calculados pelo EA precisam chegar à corretora — sem isso o preço passa pelo BE na tela e a
        // posição real continua aberta. Só age com ticket conhecido (a ponte cai em positions[0] sem ele).
        const liveBridge =
          !isReplayMode &&
          mt5State.status === 'CONNECTED' &&
          r.executionMode === 'LIVE' &&
          wsRef.current &&
          wsRef.current.readyState === WebSocket.OPEN;
        if (!liveBridge) continue;

        const bookById = new Map(ordersRef.current.map((o) => [o.id, o]));

        // a) Saídas por SL / TP / Trailing-BE: fecha só o ticket daquela posição
        for (const c of closedNow) {
          const ord = bookById.get(c.id);
          const ticket = ord?.ticket;
          if (!ticket || sentDirCloseRef.current.has(ticket)) continue;
          sentDirCloseRef.current.add(ticket);
          wsRef.current!.send(JSON.stringify({
            action: 'ORDER_PARTIAL_CLOSE',
            ticket,
            symbol: ord?.symbol || asset.activeContract || asset.primarySymbol,
            partialVolume: ord?.remainingContracts || ord?.contracts || c.contracts,
            robotMagic: r.magic,
          }));
        }

        // b) Stop protegido (BE / trailing) movido: espelha o novo SL na posição real
        for (const p of r.positions) {
          if (p.status !== 'OPEN' || !(p.stopLoss > 0)) continue;
          const ticket = bookById.get(p.id)?.ticket;
          if (!ticket) continue;
          if (lastSentDirSlRef.current.get(ticket) === p.stopLoss) continue;
          lastSentDirSlRef.current.set(ticket, p.stopLoss);
          wsRef.current!.send(JSON.stringify({
            action: 'ORDER_MODIFY_SL',
            ticket,
            symbol: bookById.get(p.id)?.symbol || asset.activeContract || asset.primarySymbol,
            newSL: p.stopLoss,
            robotMagic: r.magic,
          }));
        }
      }

      // Sincroniza estado (SL/TP, Trailing Stop/Breakeven e fechamentos) dos robôs direcionais com a tabela global de ordens e gráfico em TODOS os modos
      setOrders((prev) => {
        let changed = false;
        let updated = prev.map((o) => {
          if (!o.magicNumber || !ALL_DIRECTIONAL_MAGICS.has(o.magicNumber)) return o;
          const targetRobot = allDirectionalRobotsRef.current?.[o.magicNumber];
          if (!targetRobot) return o;
          const pos = targetRobot.positions.find((p) => p.id === o.id);
          if (!pos) return o;

          const saneSL = pos.stopLoss && pos.stopLoss > 0 ? pos.stopLoss : (pos.type === 'BUY' ? pos.entryPrice - 100 : pos.entryPrice + 100);
          const saneTP = pos.takeProfit && pos.takeProfit > 0 ? pos.takeProfit : (pos.type === 'BUY' ? pos.entryPrice + 50 : pos.entryPrice - 50);

          if (pos.status !== 'OPEN' && o.status === 'OPEN') {
            changed = true;
            return {
              ...o,
              stopLoss: saneSL,
              takeProfit: saneTP,
              isBreakevenActive: Boolean(pos.isBreakevenActive),
              status: pos.status === 'CLOSED_PROFIT' ? ('CLOSED_PROFIT' as const) : ('CLOSED_LOSS' as const),
              exitPrice: pos.exitPrice,
              exitTimestamp: pos.exitTimestamp,
              exitTimeStr: pos.exitTimestamp ? new Date(pos.exitTimestamp).toTimeString().split(' ')[0] : undefined,
              pointsResult: pos.pointsResult,
              financialResult: pos.financialResult,
              exitReason: pos.status === 'CLOSED_PROFIT' ? ('TAKE_PROFIT' as const) : ('STOP_LOSS' as const),
            };
          }

          if (o.status === 'CLOSED_MANUAL' && pos.status === 'OPEN') {
            pos.status = 'CLOSED_LOSS';
            pos.exitTimestamp = Date.now();
            pos.exitPrice = o.exitPrice || tick.price;
            targetRobot.saveState();
            return o;
          }

          if (
            pos.status === 'OPEN' &&
            o.status !== 'CLOSED_MANUAL' &&
            (o.status !== 'OPEN' ||
              o.stopLoss !== saneSL ||
              o.takeProfit !== saneTP ||
              Boolean(o.isBreakevenActive) !== Boolean(pos.isBreakevenActive))
          ) {
            changed = true;
            return {
              ...o,
              status: 'OPEN' as const,
              stopLoss: saneSL,
              takeProfit: saneTP,
              isBreakevenActive: Boolean(pos.isBreakevenActive),
              highestPriceSinceEntry: pos.highestPriceSinceEntry,
              lowestPriceSinceEntry: pos.lowestPriceSinceEntry,
            };
          }

          return o;
        });

        // Garante que qualquer posição aberta nos robôs direcionais também exista em `orders` para exibir SL e TP no gráfico
        const openDirPositions = allRobotsList.flatMap((r) => r.positions.filter((p) => p.status === 'OPEN'));
        for (const p of openDirPositions) {
          if (!updated.some((o) => o.id === p.id)) {
            changed = true;
            const saneSL = p.stopLoss && p.stopLoss > 0 ? p.stopLoss : (p.type === 'BUY' ? p.entryPrice - 100 : p.entryPrice + 100);
            const saneTP = p.takeProfit && p.takeProfit > 0 ? p.takeProfit : (p.type === 'BUY' ? p.entryPrice + 50 : p.entryPrice - 50);
            updated = [
              {
                id: p.id,
                symbol: p.symbol,
                timestamp: p.openedAt,
                timeStr: new Date(p.openedAt).toTimeString().split(' ')[0],
                fillTimestamp: p.openedAt,
                fillTimeStr: new Date(p.openedAt).toTimeString().split(' ')[0],
                type: p.type,
                role: 'MAIN',
                entryPrice: p.entryPrice,
                contracts: p.contracts,
                remainingContracts: p.contracts,
                stopLoss: saneSL,
                takeProfit: saneTP,
                isBreakevenActive: Boolean(p.isBreakevenActive),
                highestPriceSinceEntry: p.highestPriceSinceEntry,
                lowestPriceSinceEntry: p.lowestPriceSinceEntry,
                status: 'OPEN',
                source: 'ROBOT_EA',
                magicNumber: p.magic,
                triggerReason: `Robô ${getRobotNameByMagic(p.magic)} (magic ${p.magic})`,
              },
              ...updated,
            ];
          }
        }

        return changed ? updated : prev;
      });

      // Alimenta as séries experimentais (Range e Tempo) com o mesmo fluxo de ticks
      if (allTicksRef.current.length < 50000) allTicksRef.current.push(tick);
      const rangeEng = rangeEngineRef.current;
      const timeEng = timeEngineRef.current;
      // A janela do medidor segue a config (Range/Tempo; Renko sincroniza dentro do próprio motor)
      rangeEng.getRegimeMeter().setLookbackBoxes(config.regimeLookbackBoxes ?? 20);
      timeEng.getRegimeMeter().setLookbackBoxes(config.regimeLookbackBoxes ?? 20);
      const rangeRes = rangeEng.processTick(tick);
      const timeRes = timeEng.processTick(tick);

      // =========================================================================
      // BUFFER DE ATUALIZAÇÃO VISUAL (60 FPS via requestAnimationFrame)
      // Desacopla a ingestão de alta frequência dos re-renders do React
      // =========================================================================
      const buf = pendingUiUpdateRef.current;
      buf.latestPrice = tick.price;
      buf.pendingTicks.push(tick);
      if (renkoRes.newBoxClosed) buf.boxesChanged = true;
      if (rangeRes.newBarClosed) buf.rangeBoxesChanged = true;
      if (timeRes.newBarClosed) buf.timeBoxesChanged = true;

      if (!buf.scheduled) {
        buf.scheduled = true;
        requestAnimationFrame(() => {
          buf.scheduled = false;
          if (buf.latestPrice > 0) setCurrentPrice(buf.latestPrice);
          if (buf.pendingTicks.length > 0) {
            const batch = buf.pendingTicks;
            buf.pendingTicks = [];
            // Novos ticks entram na frente (mais recentes primeiro) sem descartar negócios intermediários
            setTicks((prev) => [...batch.reverse(), ...prev].slice(0, 150));
          }
          const eng = engineRef.current;
          setCvd(eng.getCvd());
          setCurrentBox(eng.getCurrentBox());
          if (buf.boxesChanged) {
            setBoxes([...eng.getBoxes()]);
            setSessionGaps([...eng.getSessionGaps()]);
            buf.boxesChanged = false;
          }
          const rEng = rangeEngineRef.current;
          setRangeCurrentBox(rEng.getCurrentBox());
          if (buf.rangeBoxesChanged || (chartSeries === 'range' && rEng.getBoxes().length !== rangeBoxes.length)) {
            setRangeBoxes([...rEng.getBoxes()]);
            buf.rangeBoxesChanged = false;
          }
          const tEng = timeEngineRef.current;
          setTimeCurrentBox(tEng.getCurrentBox());
          if (buf.timeBoxesChanged) {
            setTimeBoxes([...tEng.getBoxes()]);
            buf.timeBoxesChanged = false;
          }
          syncDirectionalSnapshots();
        });
      }

      // =========================================================================
      // COLETOR INTERNO: toda barra fechada (das 3 séries, não importa a ativa)
      // alimenta os robôs sombra com a MESMA config do EA.
      // =========================================================================
      seriesCollectorService.markToMarket(tick.price, tick.timestamp);
      const tfShortLabel =
        timeframeSec < 60
          ? `${timeframeSec}s`
          : timeframeSec < 3600
            ? `${Math.round(timeframeSec / 60)}min`
            : `${Math.round(timeframeSec / 3600)}h`;
      if (renkoRes.newBoxClosed) {
        // Preenchimento Renko: um tick pode fechar vários boxes — o coletor recebe TODOS,
        // cada um com o histórico anterior ao próprio box.
        for (const box of renkoRes.closedBoxes) {
          seriesCollectorService.ingest(
            'renko',
            box,
            engine.getBoxes().slice(0, box.index),
            config,
            renkoScaleLabel(config.boxPoints, asset),
            engine.getRegimeMeter()
          );
        }
      }

      let rangeConv: ConvergenceResult | null = null;

      if (rangeRes.newBarClosed && rangeRes.closedBoxes.length > 0) {
        const allRangeBxs = rangeEng.getBoxes();
        for (const rBox of rangeRes.closedBoxes) {
          rangeConv = annotateActiveBar(rBox, allRangeBxs.slice(0, rBox.index), config, `Range ${rangePoints} pts`, rangeEng.getRegimeMeter());
          seriesCollectorService.ingest('range', rBox, allRangeBxs.slice(0, rBox.index), config, `${rangePoints} pts`, rangeEng.getRegimeMeter());
        }
      }

      let timeConv: ConvergenceResult | null = null;

      if (timeRes.newBarClosed && timeRes.closedBox) {

        timeConv = annotateActiveBar(timeRes.closedBox, timeEng.getBoxes().slice(0, -1), config, `Tempo ${tfShortLabel}`, timeEng.getRegimeMeter());

        seriesCollectorService.ingest('tempo', timeRes.closedBox, timeEng.getBoxes().slice(0, -1), config, tfShortLabel, timeEng.getRegimeMeter());

      }



      // Escalas Renko paralelas (15R/20R/25R): processam os mesmos ticks e alimentam o coletor

      for (const alt of ALT_RENKO_SCALES) {

        const altEng = altEnginesRef.current[alt.key];

        const altRes = altEng.processTick(tick, config);

        for (const box of altRes.closedBoxes) {

          seriesCollectorService.ingest(alt.key, box, altEng.getBoxes().slice(0, box.index), config, `${alt.pts} pts`, altEng.getRegimeMeter());

        }

      }



      // ROBÔ 2 (sombra): motor e livro próprios, na escala e estratégia escolhidas. Roda com o

      // robô principal desligado e não obedece a `config.active` nem às travas dele.

      shadowRobotService.markToMarket(tick.price, tick.timestamp, mt5State.status === 'CONNECTED');

      feedShadowEngine(tick);



      // =========================================================================

      // ROBÔ NA SÉRIE ATIVA (Opção A): as ordens são disparadas pela série

      // escolhida na barra do gráfico. Séries inativas só alimentam o coletor.

      // =========================================================================

      // A etiqueta do robô segue a escala definida no gráfico: o auditor lê aqui o box que

      // realmente formou o sinal (8R, 9R, 15R...), nunca um "10R" de quando a escala era fixa.

      const renkoTagShort = renkoScaleLabel(config.boxPoints, asset);

      const mt5TagShort = chartSeries === 'renko' ? renkoTagShort : `RNG${rangePoints}`;

      const robotTag = chartSeries === 'renko' ? `Renko ${renkoTagShort}` : `Range ${rangePoints}pts`;

      let result: ActiveTickResult = { newBoxClosed: false };

      if (chartSeries === 'renko') {

        result = renkoRes;

      } else if (chartSeries === 'range' && rangeRes.newBarClosed && rangeRes.closedBox && rangeConv) {

        result = { newBoxClosed: true, closedBox: rangeRes.closedBox, signal: rangeConv.signal, signalReason: rangeConv.reason };

      }



      // Se uma barra da série ativa fechou

      if (result.newBoxClosed && result.closedBox) {



        // Se gerou sinal de fechamento de box (na trava de pregão nenhum sinal novo é operado)

        if (result.signal && result.closedBox && !sessionLock) {

          const signalType = result.signal; // 'BUY' (bloco verde) ou 'SELL' (bloco vermelho)

          const oppositeType = signalType === 'BUY' ? 'SELL' : 'BUY';

          // Passo 3 e 4: despacha sinal para todos os pares de EAs por estratégia (Compra e Venda independentes)
          const allRobotsForSignal = allDirectionalRobotsRef.current
            ? Object.values(allDirectionalRobotsRef.current)
            : [directionalRobots.buy, directionalRobots.sell];

          const newDirOrdersToAdd: TradeOrder[] = [];
          const allClosed: typeof directionalRobots.buy.positions = [];

          const closedSymbol = (result.closedBox as any)?.symbol || config.symbol;
          const boxAssetKey = toAssetKey(closedSymbol || asset.id);
          const activeStratsForAsset = assetStrategies[boxAssetKey] || [];

          for (const robot of allRobotsForSignal) {
            // VERIFICAÇÃO ESTRITA: O robô SÓ pode processar sinais se sua estratégia estiver ATIVA no ativo selecionado
            const isAuthorized = activeStratsForAsset.some((s) => {
              if (!s.isActive) return false;
              if (s.magic === robot.magic) return true;
              const pairItem = STRATEGY_EA_CATALOG.find((cat) => cat.buyMagic === s.magic || cat.sellMagic === s.magic);
              return Boolean(pairItem && (pairItem.buyMagic === robot.magic || pairItem.sellMagic === robot.magic));
            });

            if (!isAuthorized) {
              if (!robot.paused) robot.pause();
              continue;
            }

            // No replay, robôs direcionais só abrem ordem se OPERA (ON) estiver ativo
            if (isReplayingRef.current && !replayOperates) {
              continue;
            }

            // Ao vivo conectado à ponte MT5, o par Hedge 100001/100002 é disparado exclusivamente
            // por SIGNAL_GENERATED da ponte (evita duplo disparo local, bloqueio por _BOX e posições fantasmas).
            if (
              !isReplayingRef.current &&
              mt5State.status === 'CONNECTED' &&
              (robot.magic === 100001 || robot.magic === 100002)
            ) {
              continue;
            }

            const sigRes = robot.onSignal(signalType, result.closedBox.index, tick.price);
            if (sigRes.closed.length > 0) {
              allClosed.push(...sigRes.closed);
            }
            if (!robot.paused && sigRes.intent) {
              const int = sigRes.intent;
              const isLiveExec = !isReplaying && mt5State.status === 'CONNECTED' && robot.executionMode === 'LIVE' && strategyExecutionMode === 'AO_VIVO';
              newDirOrdersToAdd.push({
                id: int.id,
                symbol: int.symbol,
                timestamp: int.createdAt,
                timeStr: tick.timeStr || new Date(int.createdAt).toTimeString().split(' ')[0],
                fillTimestamp: int.createdAt,
                fillTimeStr: tick.timeStr || new Date(int.createdAt).toTimeString().split(' ')[0],
                type: int.direction,
                role: 'MAIN',
                entryPrice: int.entryPrice,
                contracts: int.contracts,
                remainingContracts: int.contracts,
                stopLoss: int.stopLoss,
                takeProfit: int.takeProfit,
                status: 'OPEN',
                source: isLiveExec ? 'MT5_LIVE' : 'ROBOT_EA',
                magicNumber: int.magic,
                triggerReason: `Robô ${getRobotNameByMagic(int.magic)} (magic ${int.magic})`,
                isRealMT5: isLiveExec,
              });

              if (!isReplaying && !isReplayingRef.current && isLiveExec && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                const sym = config.symbol || (asset.activeContract || asset.primarySymbol);
                // Ordens AO VIVO nunca carregam _BOX no comentário (reservado pela ponte para barrar simulação/replay)
                const liveComment = `${robot.commentPrefix}${sym}`.substring(0, 24);
                wsRef.current.send(JSON.stringify({
                  action: 'ORDER_SEND',
                  symbol: sym,
                  type: robot.direction,
                  contracts: int.contracts || config.contracts || 1,
                  sl: robot.config.stopLossPoints || 100,
                  tp: robot.config.takeProfitPoints || 50,
                  magic: robot.magic,
                  comment: liveComment,
                }));
              }
            }

            if (sigRes.closed.length > 0 && !isReplaying && !isReplayingRef.current && mt5State.status === 'CONNECTED' && robot.executionMode === 'LIVE' && strategyExecutionMode === 'AO_VIVO' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
              // A ponte lê `robotMagic` (não `magic`): sem ele o filtro some e ela zeraria TODAS as
              // posições do ativo, inclusive as dos outros EAs e a venda aberta em hedge.
              wsRef.current.send(JSON.stringify({
                action: 'CLOSE_POSITIONS',
                symbol: config.symbol || (asset.activeContract || asset.primarySymbol),
                type: robot.direction,
                robotMagic: robot.magic,
              }));
            }
          }

          if (newDirOrdersToAdd.length > 0) {
            if (isReplayingRef.current) {
              replaySessionOrdersRef.current = [...newDirOrdersToAdd, ...replaySessionOrdersRef.current];
            }
            setOrders((prev) => [...newDirOrdersToAdd, ...prev]);
          }

          // Se houve fechamentos por sinal contrário (onCloseOpposite) nos robôs direcionais:
          if (allClosed.length > 0) {
            if (isReplayingRef.current) {
              replaySessionOrdersRef.current = replaySessionOrdersRef.current.map((o) => {
                const cMatch = allClosed.find((c) => c.id === o.id);
                if (cMatch) {
                  return {
                    ...o,
                    status: (cMatch.financialResult || 0) >= 0 ? ('CLOSED_PROFIT' as const) : ('CLOSED_LOSS' as const),
                    exitPrice: cMatch.exitPrice,
                    exitTimestamp: cMatch.exitTimestamp,
                    exitTimeStr: cMatch.exitTimestamp ? new Date(cMatch.exitTimestamp).toTimeString().split(' ')[0] : undefined,
                    pointsResult: cMatch.pointsResult,
                    financialResult: cMatch.financialResult,
                    exitReason: 'OPPOSITE_ROBOT_SIGNAL' as const,
                  };
                }
                return o;
              });
            }
            setOrders((prev) =>
              prev.map((o) => {
                const cMatch = allClosed.find((c) => c.id === o.id);
                if (cMatch) {
                  return {
                    ...o,
                    status: (cMatch.financialResult || 0) >= 0 ? ('CLOSED_PROFIT' as const) : ('CLOSED_LOSS' as const),
                    exitPrice: cMatch.exitPrice,
                    exitTimestamp: cMatch.exitTimestamp,
                    exitTimeStr: cMatch.exitTimestamp ? new Date(cMatch.exitTimestamp).toTimeString().split(' ')[0] : undefined,
                    pointsResult: cMatch.pointsResult,
                    financialResult: cMatch.financialResult,
                    exitReason: 'OPPOSITE_ROBOT_SIGNAL' as const,
                  };
                }
                return o;
              })
            );
          }



          // =========================================================================

          // ESTRATÉGIA 1: PIRÂMIDE COM CONFLUÊNCIA DE FLUXO & RENKO (escala do box da config)

          // (Compre no fechamento de cada bloco verde com TP de 50p, mantendo a principal

          // aberta até a virada de fluxo. Zeragem total por inversão sem SL fixo).

          // =========================================================================

          if (config.strategyMode === 'PYRAMID_FLOW_CONFLUENCE' || config.strategyMode === 'SIGNAL_STACK') {

            setOrders((prev) => {

              let updatedPrev = [...prev];



              // 1. SAÍDA COMPULSÓRIA POR INVERSÃO DE MERCADO:

              // Se o fluxo virou de VENDA para COMPRA (ou vice-versa),

              // encerra a entrada principal oposta e qualquer ordem da pirâmide oposta ainda aberta.

              // Isso ocorre incondicionalmente para proteger o capital (APENAS ordens do robô principal / pirâmide, isolando o hedge direcional).
              const isMainRobotOrder = (o: TradeOrder) => o.magicNumber === mainRobotMagic(config);

              const hasOppositeOpen = updatedPrev.some(

                (o) => (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') && o.type === oppositeType && isMainRobotOrder(o)

              );



              if (hasOppositeOpen) {

                let totalClosedPnL = 0;

                updatedPrev = updatedPrev.map((o) => {

                  if ((o.status === 'OPEN' || o.status === 'PENDING_LIMIT') && o.type === oppositeType && isOrderForAsset(o, asset) && isMainRobotOrder(o)) {
                    if (!isPriceSaneForAsset(tick.price, asset) || !isPriceSaneForAsset(o.entryPrice, asset)) return o;

                    const pts = o.type === 'BUY' ? tick.price - o.entryPrice : o.entryPrice - tick.price;

                    const activeCtros = o.remainingContracts || o.contracts;

                    const fin = pointsToBRL(pts, activeCtros, asset) + (o.partialFinancial || 0);

                    totalClosedPnL += fin;



                    const flipEvt = OrderAuditService.createEvent(

                      'FLIP_REVERSAL_CLOSED',

                      `Zeragem por Inversão de Mercado (${oppositeType} ➔ ${signalType})`,

                      `Virada do fluxo para ${signalType === 'BUY' ? 'ALTA (Bloco Verde)' : 'BAIXA (Bloco Vermelho)'}. Posição ${o.role === 'MAIN' ? 'Principal (Surfe)' : `Pirâmide #${o.pyramidLevel || 1}`

                      } liquidada a mercado a ${tick.price} pts. Resultado: ${pts >= 0 ? '+' : ''}${pts} pts (R$ ${fin.toFixed(2)}).`,

                      tick.price,

                      activeCtros

                    );



                    return {

                      ...o,

                      status: fin >= 0 ? ('CLOSED_PROFIT' as const) : ('CLOSED_LOSS' as const),

                      exitPrice: tick.price,

                      exitTimestamp: Date.now(),

                      exitTimeStr: new Date().toTimeString().split(' ')[0],

                      exitReason: 'FLIP_REVERSAL' as const,

                      pointsResult: pts,

                      financialResult: fin,

                      auditTrail: o.auditTrail ? [...o.auditTrail, flipEvt] : [flipEvt],

                    };

                  }

                  return o;

                });



                setLatestToast({

                  id: `flip-toast-${Date.now()}`,

                  type: signalType,

                  title: `🔄 INVERSÃO DE MERCADO [${robotTag}]: POSIÇÕES ANTERIORES ZERADAS!`,

                  description: `Virada do fluxo para ${signalType === 'BUY' ? 'ALTA' : 'BAIXA'}. Entrada mãe e ordens da pirâmide encerradas (R$ ${totalClosedPnL.toFixed(2)}).`,

                  chartOnly: true,

                  timestamp: Date.now(),

                });



                if (!isReplaying && !isReplayingRef.current && mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {

                  wsRef.current.send(JSON.stringify({
                    action: 'CLOSE_POSITIONS',
                    symbol: config.symbol || (asset.activeContract || asset.primarySymbol),
                    robotMagic: mainRobotMagic(config),
                  }));

                }

              }



              // 2. DISPARO NA DIREÇÃO ATUAL:
              // O Robô Principal (102030) SÓ abre ordens se estiver EXPLICITAMENTE ATIVO (config.active === true)
              // E no replay, se OPERA (ON) estiver ativado (replayOperates === true).
              const isMainRobotArmed = Boolean(config.active);
              const canOperateInReplay = isReplayingRef.current ? Boolean(replayOperates) : true;
              if (!isMainRobotArmed || !canOperateInReplay) {
                return updatedPrev;
              }



              // Janela do day trade: comparada na hora do TICK (não o relógio de parede) —

              // no replay/feed sintético o robô obedece a barra simulada, ex.: 08:55–17:30.

              if (!isWithinTradingWindow(tick.timestamp, config, isReplayingRef.current)) {

                return updatedPrev;

              }



              // 3. TRAVA FINANCEIRA DA SESSÃO: bateu meta de ganho, perda máxima ou limite

              // de trades → o Robô para de abrir. As SAÍDAS seguem funcionando (TP, trailing,

              // inversão, trava de pregão): a trava protege o resultado, não prende ninguém.

              const finLock = sessionFinancialLock(updatedPrev, config, sessionStartRef.current);

              if (finLock) {

                if (config.closeAllOnFinancialLock) {

                  const hadOpen = updatedPrev.some((o) => o.status === 'OPEN' || o.status === 'PENDING_LIMIT');

                  updatedPrev = liquidateForFinancialLock(updatedPrev, tick.price, finLock);

                  if (hadOpen && mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {

                    wsRef.current.send(JSON.stringify({
                      action: 'CLOSE_POSITIONS',
                      symbol: config.symbol || (asset.activeContract || asset.primarySymbol),
                      robotMagic: mainRobotMagic(config),
                    }));

                  }

                }

                announceFinancialLock(finLock);

                return updatedPrev;

              }



              // Se não há ordem MAIN aberta nesta direção: cria a Entrada Principal (Surfe sem TP/SL fixo)

              // Se já há ordem MAIN aberta nesta direção: cria uma nova Ordem da Pirâmide com TP de 50 pts!

              const openSameSide = updatedPrev.filter(

                (o) => (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') && o.type === signalType

              );

              const hasMainOrder = openSameSide.some((o) => o.role === 'MAIN');



              // TIPO DE ENTRADA DA PIRÂMIDE (vale para mãe e pirâmides): a mercado no fechamento,

              // Limit a 50% do box ou Limit na entrada (abertura) do box — renko, range ou pontos.

              const pyrEntryType = config.pyramidEntryType || 'MARKET_ON_CLOSE';

              const useLimitEntry = pyrEntryType !== 'MARKET_ON_CLOSE';

              const pyrLimitPrice = useLimitEntry

                ? pyrEntryType === 'BOX_50_LIMIT'

                  ? (result.closedBox!.open + result.closedBox!.close) / 2

                  : result.closedBox!.open

                : 0;



              let newOrder: TradeOrder;



              if (!hasMainOrder) {

                const mainEvt = OrderAuditService.createEvent(

                  'ORDER_DISPATCHED',

                  `Ordem Principal ${signalType === 'BUY' ? 'COMPRA' : 'VENDA'} (Surfe de Tendência) [Robô ${robotTag}]`,

                  `Entrada Matriz no fechamento do 1º bloco ${signalType === 'BUY' ? 'verde' : 'vermelho'} a ${tick.price} pts (${config.contracts} ctro(s)). Mantida aberta até a virada do fluxo!` +

                  (useLimitEntry ? ` Ordem LIMITADA posicionada em ${pyrLimitPrice} pts (${pyrEntryType === 'BOX_OPEN_LIMIT' ? 'entrada do box' : '50% do box'}).` : ''),

                  tick.price,

                  config.contracts,

                  result.closedBox!.delta

                );



                const mainEntryAnchor = useLimitEntry ? pyrLimitPrice : tick.price;
                const mainSlPts = config.strategyMode === 'SIGNAL_STACK' ? 0 : (config.stopLossPoints && config.stopLossPoints > 0 ? config.stopLossPoints : 0);
                const mainSlPrice = mainSlPts > 0
                  ? (signalType === 'BUY' ? mainEntryAnchor - mainSlPts : mainEntryAnchor + mainSlPts)
                  : 0;

                newOrder = {

                  id: `ord-main-${Date.now()}`,

                  ticket: Math.floor(100000 + Math.random() * 900000),

                  timestamp: Date.now(),

                  timeStr: new Date().toTimeString().split(' ')[0],

                  type: signalType,

                  role: 'MAIN',

                  entryPrice: mainEntryAnchor,

                  limitPrice: useLimitEntry ? pyrLimitPrice : undefined,

                  pendingBoxIndex: useLimitEntry ? result.closedBox!.index : undefined,

                  contracts: config.contracts,

                  stopLoss: mainSlPrice,

                  takeProfit: 0,

                  status: useLimitEntry ? 'PENDING_LIMIT' : 'OPEN',

                  source: mt5State.status === 'CONNECTED' ? 'MT5_LIVE' : 'ROBOT_EA',

                  magicNumber: mainRobotMagic(config),

                  session_type: (isReplaying || isReplayingRef.current || isSimulating) ? 'REPLAY' : 'DEMO',

                  is_replay: Boolean(isReplaying || isReplayingRef.current || isSimulating),

                  triggerReason: `Entrada Principal ${signalType === 'BUY' ? 'Compra' : 'Venda'} (${robotTag} — Surfe até Virada do Fluxo)`,

                  isRealMT5: mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current,

                  auditTrail: [mainEvt],

                };



                setLatestToast({

                  id: `main-toast-${Date.now()}`,

                  type: signalType,

                  chartOnly: true,

                  title: useLimitEntry

                    ? `🎯 ORDEM LIMITADA DA MÃE POSICIONADA! [${robotTag}]`

                    : `🚀 ENTRADA PRINCIPAL ${signalType === 'BUY' ? 'COMPRA' : 'VENDA'} EXECUTADA!`,

                  description: useLimitEntry

                    ? `Limit em ${pyrLimitPrice.toLocaleString('pt-BR')} pts (${pyrEntryType === 'BOX_OPEN_LIMIT' ? 'entrada do box' : '50% do box'}). Só executa se o preço recuar.`

                    : `Surfe iniciado a ${tick.price.toLocaleString('pt-BR')} pts (${config.contracts} ct). Aberta até a virada do fluxo.`,

                  timestamp: Date.now(),

                });



                sendEntryToBridgeOnce(tick.timestamp, {

                  action: 'ORDER_SEND',

                  symbol: config.symbol || (asset.activeContract || asset.primarySymbol),

                  type: signalType,

                  isLimit: useLimitEntry,

                  limitPrice: useLimitEntry ? pyrLimitPrice : undefined,

                  contracts: config.contracts,

                  comment: `PIRAMIDE_MAIN_${signalType}_${mt5TagShort}`,

                  magic: mainRobotMagic(config),

                  timestamp: tick.timestamp,

                });

              } else {

                // Ordem da Pirâmide (Subadd com TP de 50 pontos)

                const pyramidOrders = openSameSide.filter((o) => o.role === 'PYRAMID');

                const pyramidLevel = pyramidOrders.length + 1;

                // ACUMULAÇÃO C/V: nenhum alvo e nenhum stop por contrato — a única saída é o
                // sinal oposto. Zero aqui é intencional e é o que a estratégia promete.
                const isSignalStack = config.strategyMode === 'SIGNAL_STACK';
                const tpPoints = isSignalStack
                  ? 0
                  : config.strategyMode === 'PYRAMID_FLOW_CONFLUENCE'
                    ? Math.max(config.boxPoints, config.pyramidTpPoints || config.boxPoints)
                    : (config.pyramidTpPoints || 50);

                // TP/SL são ancorados no preço real de entrada (fechamento ou nível do Limit)

                const entryAnchor = useLimitEntry ? pyrLimitPrice : tick.price;

                const targetTp =

                  signalType === 'BUY' ? entryAnchor + tpPoints : entryAnchor - tpPoints;

                const pyrContracts = config.pyramidContracts || 1;

                // Stop OPCIONAL da pirâmide: 0 = sem stop fixo (saída só pela inversão do fluxo)

                const pyrSlPoints = !isSignalStack && (config.pyramidSlPoints ?? 0) > 0 ? config.pyramidSlPoints : 0;

                const targetSl = pyrSlPoints > 0

                  ? (signalType === 'BUY' ? entryAnchor - pyrSlPoints : entryAnchor + pyrSlPoints)

                  : 0;



                const pyrEvt = OrderAuditService.createEvent(

                  'ORDER_DISPATCHED',

                  `Ordem da Pirâmide #${pyramidLevel} (${signalType === 'BUY' ? 'COMPRA' : 'VENDA'}) [Robô ${robotTag}]`,

                  `Nova compra/venda no fechamento do bloco ${signalType === 'BUY' ? 'verde' : 'vermelho'} (${pyrContracts} ctro). ${useLimitEntry ? `Ordem LIMITADA em ${pyrLimitPrice} pts (${pyrEntryType === 'BOX_OPEN_LIMIT' ? 'entrada do box' : '50% do box'}).` : `Entrada a mercado a ${tick.price} pts.`} Alvo TP fixo em +${tpPoints} pts (${targetTp} pts).${pyrSlPoints > 0 ? ` Stop de proteção em ${targetSl} pts (-${pyrSlPoints} pts).` : ' Sem stop fixo (saída por inversão).'}`,

                  tick.price,

                  pyrContracts,

                  result.closedBox!.delta

                );



                newOrder = {

                  id: `ord-pyr-${Date.now()}-${pyramidLevel}`,

                  ticket: Math.floor(100000 + Math.random() * 900000),

                  timestamp: Date.now(),

                  timeStr: new Date().toTimeString().split(' ')[0],

                  type: signalType,

                  role: 'PYRAMID',

                  pyramidLevel,

                  entryPrice: entryAnchor,

                  limitPrice: useLimitEntry ? pyrLimitPrice : undefined,

                  pendingBoxIndex: useLimitEntry ? result.closedBox!.index : undefined,

                  contracts: pyrContracts,

                  stopLoss: isSignalStack ? 0 : targetSl,

                  takeProfit: isSignalStack ? 0 : targetTp,

                  status: useLimitEntry ? 'PENDING_LIMIT' : 'OPEN',

                  source: mt5State.status === 'CONNECTED' ? 'MT5_LIVE' : 'ROBOT_EA',

                  magicNumber: mainRobotMagic(config),

                  session_type: (isReplaying || isReplayingRef.current || isSimulating) ? 'REPLAY' : 'DEMO',

                  is_replay: Boolean(isReplaying || isReplayingRef.current || isSimulating),

                  triggerReason: `Pirâmide #${pyramidLevel} ${signalType === 'BUY' ? 'Compra' : 'Venda'} ${robotTag} (+${tpPoints}p TP)`,

                  isRealMT5: mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current,

                  auditTrail: [pyrEvt],

                };



                setLatestToast({

                  id: `pyr-toast-${Date.now()}`,

                  type: signalType,

                  chartOnly: true,

                  title: useLimitEntry

                    ? `🎯 PIRÂMIDE #${pyramidLevel} LIMIT POSICIONADA [${mt5TagShort}] (+${tpPoints}p TP)`

                    : `🔺 PIRÂMIDE #${pyramidLevel} ${signalType === 'BUY' ? 'COMPRA' : 'VENDA'} [${mt5TagShort}] (+${tpPoints}p TP)!`,

                  description: useLimitEntry

                    ? `Aguardando recuo até ${pyrLimitPrice.toLocaleString('pt-BR')} pts (${pyrEntryType === 'BOX_OPEN_LIMIT' ? 'entrada do box' : '50% do box'}). TP em ${targetTp.toLocaleString('pt-BR')} pts.`

                    : `Entrada a ${tick.price.toLocaleString('pt-BR')} pts. Alvo TP em ${targetTp.toLocaleString('pt-BR')} pts (+1 box).`,

                  timestamp: Date.now(),

                });



                sendEntryToBridgeOnce(tick.timestamp, {

                  action: 'ORDER_SEND',

                  symbol: config.symbol || (asset.activeContract || asset.primarySymbol),

                  type: signalType,

                  isLimit: useLimitEntry,

                  limitPrice: useLimitEntry ? pyrLimitPrice : undefined,

                  contracts: pyrContracts,

                  tp: tpPoints,

                  sl: pyrSlPoints,

                  comment: `PIRAMIDE_SUB_${pyramidLevel}_${mt5TagShort}`,

                  magic: mainRobotMagic(config),

                  timestamp: tick.timestamp,

                });

              }



              if (newOrder && isReplayingRef.current) {
                replaySessionOrdersRef.current = [newOrder, ...replaySessionOrdersRef.current];
              }

              return [newOrder, ...updatedPrev];

            });

          } else {

            // =========================================================================

            // ESTRATÉGIA 2: RETESTE / PULLBACK CLÁSSICO INSTITUCIONAL

            // =========================================================================

            const signalType = result.signal;

            const isPullbackMode = config.entryTriggerType === 'PULLBACK_ENTRY';



            // Calcula o preço do reteste/pullback na entrada
            let limitPrice = tick.price;
            if (isPullbackMode) {
              if (config.pullbackTarget === 'BOX_OPEN') {
                limitPrice = result.closedBox.open; // Retorna 100% até a abertura onde o bloco iniciou
              } else if (config.pullbackTarget === 'BOX_50_PCT') {
                limitPrice = (result.closedBox.open + result.closedBox.close) / 2; // Retorno de 50%
              } else {
                let customPts = config.pullbackCustomPoints || 0;
                // No Mini Dólar (WDO), limita o recuo customizado para não ultrapassar o tamanho do box (evita ordem órfã)
                if (asset.id === 'WDO' && customPts > (config.boxPoints || 2.5)) {
                  customPts = (config.boxPoints || 2.5) * 0.5;
                }
                limitPrice =
                  signalType === 'BUY'
                    ? result.closedBox.close - customPts
                    : result.closedBox.close + customPts;
              }
              // Arredonda rigorosamente para o tick size do ativo (0.5 no WDO, 5 no WIN)
              if (asset.tickSize && asset.tickSize > 0) {
                limitPrice = Math.round(limitPrice / asset.tickSize) * asset.tickSize;
              }
            }



            const effectivePrice = isPullbackMode ? limitPrice : tick.price;

            const sl =

              signalType === 'BUY'

                ? effectivePrice - config.stopLossPoints

                : effectivePrice + config.stopLossPoints;

            const tp =

              signalType === 'BUY'

                ? effectivePrice + config.takeProfitPoints

                : effectivePrice - config.takeProfitPoints;



            // Aviso na tela + envio à ponte: só quando a ordem REALMENTE entra no livro.

            // Antes ficava depois do setOrders, então disparava mesmo quando um gate

            // bloqueava a criação — com o MT5 conectado seria uma ordem real não autorizada.

            const announceAndDispatchPullback = () => {

              if (isPullbackMode) {

                setLatestToast({

                  id: `ord-toast-${Date.now()}`,

                  type: signalType,

                  title: `ORDEM LIMITADA POSICIONADA NO RETESTE [${robotTag}]`,

                  description: `Convergência detectada! Aguardando o preço VOLTAR para testar a entrada em ${limitPrice.toLocaleString('pt-BR')} pts.`,

                  chartOnly: true,

                  timestamp: Date.now(),

                });

              } else {

                setLatestToast({

                  id: `ord-toast-${Date.now()}`,

                  type: signalType,

                  title: `ORDEM ${signalType === 'BUY' ? 'COMPRA' : 'VENDA'} DISPARADA A MERCADO [${robotTag}]`,

                  description: `${result.signalReason} a ${tick.price.toLocaleString('pt-BR')} pts`,

                  chartOnly: true,

                  timestamp: Date.now(),

                });

              }



              sendEntryToBridgeOnce(tick.timestamp, {

                action: 'ORDER_SEND',

                symbol: config.symbol || (asset.activeContract || asset.primarySymbol),

                type: signalType,

                isLimit: isPullbackMode,

                limitPrice: isPullbackMode ? limitPrice : undefined,

                contracts: config.contracts,

                sl: config.stopLossPoints,

                tp: config.takeProfitPoints,

                comment: isPullbackMode ? `Reteste ${signalType} ${mt5TagShort}` : `${mt5TagShort} ${signalType}`,

                magic: mainRobotMagic(config),

                timestamp: tick.timestamp,

              });

            };



            setOrders((prev) => {

              // Portões do Reteste — os MESMOS da Pirâmide.
              const isMainRobotArmed = Boolean(config.active);
              const canOperateInReplay = isReplayingRef.current ? Boolean(replayOperates) : true;
              if (!isMainRobotArmed || !canOperateInReplay) return prev;

              if (!isWithinTradingWindow(tick.timestamp, config, isReplayingRef.current)) return prev;



              // TRAVA FINANCEIRA: meta / perda / limite de trades batidos → para de abrir

              const finLockPullback = sessionFinancialLock(prev, config, sessionStartRef.current);

              if (finLockPullback) {

                if (config.closeAllOnFinancialLock) {

                  const hadOpen = prev.some((o) => o.status === 'OPEN' || o.status === 'PENDING_LIMIT');

                  if (hadOpen && mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {

                    wsRef.current.send(JSON.stringify({
                      action: 'CLOSE_POSITIONS',
                      symbol: config.symbol || (asset.activeContract || asset.primarySymbol),
                      robotMagic: mainRobotMagic(config),
                    }));

                  }

                  announceFinancialLock(finLockPullback);

                  return liquidateForFinancialLock(prev, tick.price, finLockPullback);

                }

                announceFinancialLock(finLockPullback);

                return prev;

              }



              const currentOpen = prev.filter((o) => o.status === 'OPEN' || o.status === 'PENDING_LIMIT');



              let updatedPrev = prev;

              if (config.accountMode === 'HEDGE') {

                if (config.hedgeOppositeAction === 'CLOSE_OPPOSITE') {

                  const oppositeType = signalType === 'BUY' ? 'SELL' : 'BUY';

                  updatedPrev = prev.map((o) => {
                    if (o.status === 'OPEN' && o.type === oppositeType && isOrderForAsset(o, asset)) {
                      if (!isPriceSaneForAsset(tick.price, asset) || !isPriceSaneForAsset(o.entryPrice, asset)) {
                        return o;
                      }

                      const pts = o.type === 'BUY' ? tick.price - o.entryPrice : o.entryPrice - tick.price;

                      return {
                        ...o,
                        status: 'CLOSED_MANUAL' as const,
                        exitPrice: tick.price,
                        pointsResult: pts,
                        financialResult: pointsToBRL(pts, o.contracts, asset),
                      };
                    }
                    return o;
                  });

                } else if (config.hedgeOppositeAction === 'IGNORE_NEW') {

                  const oppositeType = signalType === 'BUY' ? 'SELL' : 'BUY';

                  if (currentOpen.some((o) => o.type === oppositeType && o.status === 'OPEN')) {

                    return prev;

                  }

                }



                if (currentOpen.filter((o) => o.status === 'OPEN').length >= config.maxSimultaneousPositions) {

                  return updatedPrev;

                }



                const initialAuditEvt = OrderAuditService.createEvent(

                  'ORDER_DISPATCHED',

                  isPullbackMode ? 'Ordem Limitada Posicionada no Reteste' : 'Ordem a Mercado Disparada',

                  isPullbackMode

                    ? `Aguardando pullback de reteste na abertura do box em ${limitPrice} pts. Sinal: ${result.signalReason}`

                    : `Execução imediata a mercado em ${effectivePrice} pts. Sinal: ${result.signalReason}`,

                  isPullbackMode ? limitPrice : effectivePrice,

                  config.contracts,

                  result.closedBox!.delta

                );



                const newOrder: TradeOrder = {

                  id: `ord-${Date.now()}`,

                  ticket: Math.floor(100000 + Math.random() * 900000),

                  timestamp: Date.now(),

                  timeStr: new Date().toTimeString().split(' ')[0],

                  type: signalType,

                  entryPrice: effectivePrice,

                  limitPrice: isPullbackMode ? limitPrice : undefined,

                  pendingBoxIndex: result.closedBox!.index,

                  contracts: config.contracts,

                  stopLoss: sl,

                  takeProfit: tp,

                  status: isPullbackMode ? 'PENDING_LIMIT' : 'OPEN',

                  triggerReason: isPullbackMode

                    ? `${result.signalReason} [Aguardando Reteste em ${limitPrice.toLocaleString('pt-BR')} pts]`

                    : `${result.signalReason} [MERCADO]`,

                  isRealMT5: mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current,

                  session_type: (isReplaying || isReplayingRef.current || isSimulating) ? 'REPLAY' : 'DEMO',

                  is_replay: Boolean(isReplaying || isReplayingRef.current || isSimulating),

                  source: mt5State.status === 'CONNECTED' ? 'MT5_LIVE' : 'ROBOT_EA',

                  magicNumber: mainRobotMagic(config),

                  auditTrail: [initialAuditEvt],

                };



                announceAndDispatchPullback();

                if (newOrder && isReplayingRef.current) {
                replaySessionOrdersRef.current = [newOrder, ...replaySessionOrdersRef.current];
              }

              return [newOrder, ...updatedPrev];

              } else {

                if (currentOpen.length > 0) return prev;



                const initialAuditEvt = OrderAuditService.createEvent(

                  'ORDER_DISPATCHED',

                  isPullbackMode ? 'Ordem Limitada Posicionada no Reteste' : 'Ordem a Mercado Disparada',

                  isPullbackMode

                    ? `Aguardando pullback de reteste na abertura do box em ${limitPrice} pts. Sinal: ${result.signalReason}`

                    : `Execução imediata a mercado em ${effectivePrice} pts. Sinal: ${result.signalReason}`,

                  isPullbackMode ? limitPrice : effectivePrice,

                  config.contracts,

                  result.closedBox!.delta

                );



                const newOrder: TradeOrder = {

                  id: `ord-${Date.now()}`,

                  ticket: Math.floor(100000 + Math.random() * 900000),

                  timestamp: Date.now(),

                  timeStr: new Date().toTimeString().split(' ')[0],

                  type: signalType,

                  entryPrice: effectivePrice,

                  limitPrice: isPullbackMode ? limitPrice : undefined,

                  pendingBoxIndex: result.closedBox!.index,

                  contracts: config.contracts,

                  stopLoss: sl,

                  takeProfit: tp,

                  status: isPullbackMode ? 'PENDING_LIMIT' : 'OPEN',

                  triggerReason: isPullbackMode

                    ? `${result.signalReason} [Aguardando Retorno na Entrada]`

                    : `${result.signalReason}`,

                  isRealMT5: mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current,

                  session_type: (isReplaying || isReplayingRef.current || isSimulating) ? 'REPLAY' : 'DEMO',

                  is_replay: Boolean(isReplaying || isReplayingRef.current || isSimulating),

                  source: mt5State.status === 'CONNECTED' ? 'MT5_LIVE' : 'ROBOT_EA',

                  magicNumber: mainRobotMagic(config),

                  auditTrail: [initialAuditEvt],

                };



                announceAndDispatchPullback();

                if (newOrder && isReplayingRef.current) {
                  replaySessionOrdersRef.current = [newOrder, ...replaySessionOrdersRef.current];
                }

                return [newOrder, ...prev];

              }

            });

          }

        }

      }



      // 1. Monitoramento de ordens pendentes de PULLBACK (aciona quando o preço recua para testar a entrada)

      // 2. Checagem de ordens abertas para Stop Loss ou Take Profit

      // A validade da limitada é contada em BOXES FECHADOS DA SÉRIE ATIVA, então o índice é lido do

      // MOTOR (ref) e não do estado `boxes`: o estado só é commitado no render seguinte, então num

      // passo de replay com dezenas de ticks por vez ele congelaria e a expiração aconteceria em

      // momentos diferentes só porque a velocidade é outra. Na série Range o índice também não

      // batia com o `pendingBoxIndex` (vinha da escala Renko), expirando ordem no ritmo errado.

      const validityBoxes = chartSeries === 'range' ? rangeEng.getBoxes() : engine.getBoxes();

      const liveCurrentBoxIdx = validityBoxes.length > 0 ? validityBoxes[validityBoxes.length - 1].index : 0;

      setOrders((prevOrders) => {

        let changed = false;

        let dayClosedCount = 0;

        const currentBoxIdx = liveCurrentBoxIdx;

        // Direções das ordens mãe que devem ser protegidas no breakeven (TP de pirâmide batido neste tick)

        const breakevenMainDirs: ('BUY' | 'SELL')[] = [];



        let updated = prevOrders.map((ord) => {
          // Isolamento por ativo: ticks de WIN NÃO podem processar nem encerrar ordens de WDO ou BIT (e vice-versa).
          // Sem essa verificação, um tick de WIN (171.000 pts) liquidava posições de WDO (5.500 pts) gerando PnL fictício de +R$ 1.600.000,00!
          if (!isOrderForAsset(ord, asset)) {
            return ord;
          }
          if (!isPriceSaneForAsset(ord.entryPrice, asset)) {
            return ord;
          }

          // Ordens de TODOS os EAs direcionais (Hedge 100001/100002 e 201001…206002) são geridas só pelo
          // DirectionalRobot.onTick. Antes só o par Hedge era isolado: as outras estratégias caíam aqui e
          // o trailing/SL/TP do robô principal brigava com o break even do próprio EA.
          if (ord.magicNumber && ALL_DIRECTIONAL_MAGICS.has(ord.magicNumber)) {
            return ord;
          }
          const isManagedByMT5 = (Boolean(ord.ticket) || ord.isRealMT5) && mt5State.status === 'CONNECTED' && !isReplayMode;

          // SE FOR ORDEM LIMITADA PENDENTE DE PULLBACK
          if (ord.status === 'PENDING_LIMIT' && ord.limitPrice !== undefined) {
            // Se gerenciada pelo MT5, a corretora/terminal é quem comanda execução e expiração real
            if (isManagedByMT5) {
              return ord;
            }

            // TRAVA DE FIM DE PREGÃO (hora da estratégia): limitada que não virou posição é cancelada

            if (sessionLock) {

              changed = true;

              dayClosedCount += 1;

              const lockEvt = OrderAuditService.createEvent(

                'DAY_CLOSE_FORCED',

                `Cancelada na trava de fim de pregão (${closeLockLabel})`,

                `Entrada limitada em ${ord.limitPrice} pts não foi executada antes do encerramento do pregão e foi cancelada.`,

                tick.price,

                ord.contracts

              );

              return {

                ...ord,

                status: 'EXPIRED_PULLBACK' as const,

                exitTimestamp: isReplayMode ? tick.timestamp : Date.now(),

                exitTimeStr: isReplayMode ? (tick.timeStr || new Date(tick.timestamp).toTimeString().split(' ')[0]) : new Date().toTimeString().split(' ')[0],

                exitReason: 'DAY_CLOSE' as const,

                triggerReason: `Cancelada: trava de fim de pregão (${closeLockLabel}).`,

                auditTrail: ord.auditTrail ? [...ord.auditTrail, lockEvt] : [lockEvt],

              };

            }

            // Se for COMPRA pendente e o preço recuou até o preço limite da entrada (ou abaixo)

            if (ord.type === 'BUY' && tick.price <= ord.limitPrice) {

              changed = true;

              setLatestToast({

                id: `fill-toast-${Date.now()}`,

                type: 'BUY',

                title: `🎯 COMPRA ACIONADA NO RETESTE DA ENTRADA!`,

                description: `O preço voltou e executou a compra a ${ord.limitPrice.toLocaleString('pt-BR')} pts (Abertura do Box)!`,

                chartOnly: true,

                timestamp: Date.now(),

              });

              const fillEvt = OrderAuditService.createEvent(

                'ORDER_FILLED',

                'Ordem Executada no Reteste (COMPRA)',

                `Preço recuou para a abertura do box e executou a entrada em ${ord.limitPrice} pts.`,

                ord.limitPrice,

                ord.contracts

              );

              return {

                ...ord,

                status: 'OPEN' as const,

                entryPrice: ord.limitPrice,

                fillTimestamp: isReplayMode ? tick.timestamp : Date.now(),

                fillTimeStr: isReplayMode ? (tick.timeStr || new Date(tick.timestamp).toTimeString().split(' ')[0]) : new Date().toTimeString().split(' ')[0],

                triggerReason: `Executado no Reteste da Entrada (${ord.limitPrice} pts)`,

                auditTrail: ord.auditTrail ? [...ord.auditTrail, fillEvt] : [fillEvt],

              };

            }



            // Se for VENDA pendente e o preço subiu até o preço limite da entrada (ou acima)

            if (ord.type === 'SELL' && tick.price >= ord.limitPrice) {

              changed = true;

              setLatestToast({

                id: `fill-toast-${Date.now()}`,

                type: 'SELL',

                title: `🎯 VENDA ACIONADA NO RETESTE DA ENTRADA!`,

                description: `O preço subiu e executou a venda a ${ord.limitPrice.toLocaleString('pt-BR')} pts (Abertura do Box)!`,

                chartOnly: true,

                timestamp: Date.now(),

              });

              const fillEvt = OrderAuditService.createEvent(

                'ORDER_FILLED',

                'Ordem Executada no Reteste (VENDA)',

                `Preço subiu para a abertura do box e executou a venda em ${ord.limitPrice} pts.`,

                ord.limitPrice,

                ord.contracts

              );

              return {

                ...ord,

                status: 'OPEN' as const,

                entryPrice: ord.limitPrice,

                fillTimestamp: isReplayMode ? tick.timestamp : Date.now(),

                fillTimeStr: isReplayMode ? (tick.timeStr || new Date(tick.timestamp).toTimeString().split(' ')[0]) : new Date().toTimeString().split(' ')[0],

                triggerReason: `Executado no Reteste da Entrada (${ord.limitPrice} pts)`,

                auditTrail: ord.auditTrail ? [...ord.auditTrail, fillEvt] : [fillEvt],

              };

            }



            // Se o preço se afastou sem voltar e ultrapassou a validade

            if (ord.pendingBoxIndex !== undefined && currentBoxIdx - ord.pendingBoxIndex >= config.pullbackMaxBoxesWait) {

              changed = true;

              const expEvt = OrderAuditService.createEvent(

                'ORDER_EXPIRED',

                'Validade da Ordem Expirada',

                `Preço se afastou ${config.pullbackMaxBoxesWait} boxes sem retornar ao patamar de ${ord.limitPrice} pts.`,

                tick.price,

                ord.contracts

              );

              return {

                ...ord,

                status: 'EXPIRED_PULLBACK' as const,

                exitTimestamp: isReplayMode ? tick.timestamp : Date.now(),

                exitTimeStr: isReplayMode ? (tick.timeStr || new Date(tick.timestamp).toTimeString().split(' ')[0]) : new Date().toTimeString().split(' ')[0],

                exitReason: 'EXPIRED_PULLBACK' as const,

                triggerReason: 'Expirada: Preço continuou sem retornar para testar a entrada.',

                auditTrail: ord.auditTrail ? [...ord.auditTrail, expEvt] : [expEvt],

              };

            }



            return ord;

          }



          // SE FOR POSIÇÃO ABERTA (VERIFICA PARCIAL, TRAILING STOP, SL E TP)

          if (ord.status === 'OPEN') {

            const isBuy = ord.type === 'BUY';

            const curPrice = tick.price;

            // Parcial e Trailing são exclusivos da estratégia Reteste; na Pirâmide só valem TP/stop próprios

            // C/V também entra aqui: sem alvo, sem stop e sem parcial por contrato — a única saída
            // é o sinal oposto. Sem essa marca, a C/V caía no ramo do Reteste e a parcial/breakeven
            // liquidavam a posição sozinhas (foi o que fechou a operação com o SL em zero).
            const isPyramidMode =
              config.strategyMode === 'PYRAMID_FLOW_CONFLUENCE' || config.strategyMode === 'SIGNAL_STACK';



            // 0. TRAVA DE FIM DE PREGÃO (apenas simulação local/replay; MT5 real é gerenciado pela ponte)
            if (sessionLock && !isManagedByMT5) {
              changed = true;
              dayClosedCount += 1;
              const points = isBuy ? curPrice - ord.entryPrice : ord.entryPrice - curPrice;
              const activeCtros = ord.remainingContracts || ord.contracts;
              const fin = pointsToBRL(points, activeCtros, asset) + (ord.partialFinancial || 0);

              const lockEvt = OrderAuditService.createEvent(
                'DAY_CLOSE_FORCED',
                `Fechamento obrigatório do pregão (${points >= 0 ? '+' : ''}${points} pts)`,
                `Trava das ${closeLockLabel}: posição ${ord.role === 'MAIN' ? 'principal (surfe)' : `pirâmide #${ord.pyramidLevel || 1}`} liquidada a mercado a ${curPrice} pts antes do encerramento do WIN$N. Resultado: R$ ${fin.toFixed(2)}.`,
                curPrice,
                activeCtros
              );

              return {
                ...ord,
                status: fin >= 0 ? ('CLOSED_PROFIT' as const) : ('CLOSED_LOSS' as const),
                exitPrice: curPrice,
                exitTimestamp: isReplayMode ? tick.timestamp : Date.now(),
                exitTimeStr: isReplayMode ? (tick.timeStr || new Date(tick.timestamp).toTimeString().split(' ')[0]) : new Date().toTimeString().split(' ')[0],
                exitReason: 'DAY_CLOSE' as const,
                pointsResult: points,
                financialResult: fin,
                auditTrail: ord.auditTrail ? [...ord.auditTrail, lockEvt] : [lockEvt],
              };
            }

            // 1. CHECAGEM DE REALIZAÇÃO PARCIAL (apenas simulação local/replay; no MT5 real a saída é executada via bridge/broker)
            if (!isManagedByMT5 && !isPyramidMode && config.enablePartialExit && !ord.partialExecuted && ord.contracts > 1) {

              const reachedPartial = isBuy

                ? curPrice >= ord.entryPrice + config.partialPoints

                : curPrice <= ord.entryPrice - config.partialPoints;



              if (reachedPartial) {

                changed = true;

                const partialCtros = Math.min(config.partialContracts, ord.contracts - 1);

                const pts = config.partialPoints;

                const partialFin = pointsToBRL(pts, partialCtros, asset);

                const remaining = ord.contracts - partialCtros;



                // Move Stop Loss para Breakeven (+ offset de segurança) se configurado

                const newSL = config.moveStopToBreakevenOnPartial

                  ? isBuy

                    ? ord.entryPrice + config.breakevenOffsetPoints

                    : ord.entryPrice - config.breakevenOffsetPoints

                  : ord.stopLoss;



                setLatestToast({

                  id: `partial-toast-${Date.now()}`,

                  type: ord.type,

                  title: `🎯 SAÍDA PARCIAL EXECUTADA (+${pts} pts)!`,

                  chartOnly: true,

                  description: `${partialCtros} contrato(s) realizado(s) com lucro de R$ ${partialFin.toFixed(2)}. ${config.moveStopToBreakevenOnPartial ? 'Stop Loss movido para o Breakeven protegido!' : ''

                    }`,

                  timestamp: Date.now(),

                });



                if (mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {

                  wsRef.current.send(

                    JSON.stringify({

                      action: 'ORDER_PARTIAL_CLOSE',

                      ticket: ord.ticket,

                      partialVolume: partialCtros,

                      newSL: config.moveStopToBreakevenOnPartial ? newSL : undefined,

                      robotMagic: mainRobotMagic(config),

                    })

                  );

                }



                const partialEvt = OrderAuditService.createEvent(

                  'PARTIAL_FILLED',

                  `Saída Parcial Concluída (+${pts} pts)`,

                  `${partialCtros} contrato(s) realizado(s) com lucro de R$ ${partialFin.toFixed(2)}. Restante: ${remaining} contrato(s).`,

                  isBuy ? ord.entryPrice + config.partialPoints : ord.entryPrice - config.partialPoints,

                  partialCtros

                );



                const newAuditTrail = ord.auditTrail ? [...ord.auditTrail, partialEvt] : [partialEvt];

                if (config.moveStopToBreakevenOnPartial) {

                  newAuditTrail.push(

                    OrderAuditService.createEvent(

                      'BREAKEVEN_MOVED',

                      'Stop Loss Movido para o Breakeven',

                      `SL protegido em ${newSL} pts (+${config.breakevenOffsetPoints} pts offset taxas B3).`,

                      newSL

                    )

                  );

                }



                return {

                  ...ord,

                  partialExecuted: true,

                  partialPrice: isBuy ? ord.entryPrice + config.partialPoints : ord.entryPrice - config.partialPoints,

                  partialPoints: pts,

                  partialFinancial: partialFin,

                  partialTimestamp: Date.now(),

                  remainingContracts: remaining,

                  stopLoss: newSL,

                  isBreakevenActive: config.moveStopToBreakevenOnPartial,

                  auditTrail: newAuditTrail,

                };

              }

            }



            // 2. CHECAGEM DE TRAILING STOP DINÂMICO

            // Duas etapas: o GATILHO dispara a proteção (piso na entrada + offset das taxas) e

            // depois o ACCOMPANHAMENTO arrasta o stop sempre a N pts da máxima/mínima da perna.

            // Na Pirâmide vale só para a ORDEM MÃE (as pirâmides morrem no próprio TP).

            let currentSL = ord.stopLoss;

            let beActive = ord.isBreakevenActive;

            let curHigh = ord.highestPriceSinceEntry || ord.entryPrice;

            let curLow = ord.lowestPriceSinceEntry || ord.entryPrice;



            const trailApplies = config.trailingStop && (!isPyramidMode || ord.role === 'MAIN');

            if (trailApplies) {

              const actPts = config.trailingActivationPoints ?? 60;

              const distPts = config.trailingDistancePoints ?? 50;

              const offsetPts = config.breakevenOffsetPoints ?? 0;

              const tickStep = asset.tickSize || 5;

              if (isBuy) {

                curHigh = Math.max(curHigh, curPrice);

                const maxFav = curHigh - ord.entryPrice;

                if (maxFav >= actPts) {

                  // piso do gatilho (entrada + offset) ou o rastro da máxima — nunca acima do extremo atingido
                  const safeOffset = Math.min(offsetPts, Math.max(0, maxFav - tickStep));

                  const trailTarget = Math.min(curHigh - tickStep, Math.max(ord.entryPrice + safeOffset, curHigh - distPts));

                  // sem stop fixo (0) é o próprio trailing que coloca o primeiro stop da operação

                  if (trailTarget > 0 && (currentSL <= 0 || trailTarget > currentSL)) {

                    currentSL = trailTarget;

                    beActive = true;

                    changed = true;

                  }

                }

              } else {

                curLow = Math.min(curLow, curPrice);

                const maxFav = ord.entryPrice - curLow;

                if (maxFav >= actPts) {

                  const safeOffset = Math.min(offsetPts, Math.max(0, maxFav - tickStep));

                  const trailTarget = Math.max(curLow + tickStep, Math.min(ord.entryPrice - safeOffset, curLow + distPts));

                  if (trailTarget > 0 && (currentSL <= 0 || trailTarget < currentSL)) {

                    currentSL = trailTarget;

                    beActive = true;

                    changed = true;

                  }

                }

              }

              if (currentSL !== ord.stopLoss && currentSL > 0 && isManagedByMT5 && ord.ticket && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(
                  JSON.stringify({
                    action: 'ORDER_MODIFY_SL',
                    ticket: ord.ticket,
                    symbol: ord.symbol || asset.activeContract || asset.primarySymbol,
                    newSL: currentSL,
                    robotMagic: ord.magicNumber || mainRobotMagic(config),
                  })
                );
              }

            }



            // 3. CHECAGEM DE TAKE PROFIT (apenas se configurado > 0 e NÃO for gerenciado pelo MT5 real)
            //    Para posições do MT5, a liquidação no TP é feita pela corretora e sincronizada pelo MT5_EQUITY_UPDATE.
            //    Liquidar localmente antes do broker causa conflito cíclico (abrir/fechar/abrir) e faz as ordens piscarem.
            const hitTP = !isManagedByMT5 && ord.takeProfit > 0 && (isBuy ? curPrice >= ord.takeProfit : curPrice <= ord.takeProfit);

            if (hitTP) {

              changed = true;

              const points = isBuy ? ord.takeProfit - ord.entryPrice : ord.entryPrice - ord.takeProfit;

              const activeCtros = ord.remainingContracts || ord.contracts;

              const fin = pointsToBRL(points, activeCtros, asset) + (ord.partialFinancial || 0);

              const isPyr = ord.role === 'PYRAMID';

              // TP da pirâmide batido → liberar a proteção da ordem mãe no breakeven

              const protectMainOnBE =

                isPyr && isPyramidMode && config.moveMainToBreakevenOnPyramidTp === true;

              if (protectMainOnBE && ord.type) {

                breakevenMainDirs.push(ord.type);

              }



              const tpEvt = OrderAuditService.createEvent(

                'TAKE_PROFIT_HIT',

                isPyr

                  ? `TP da Pirâmide #${ord.pyramidLevel || 1} Atingido (+${points} pts)`

                  : `Take Profit Atingido (+${points} pts)`,

                `Alvo alcançado e liquidado a ${ord.takeProfit} pts. Lucro: R$ ${fin.toFixed(2)}. ${isPyr

                  ? protectMainOnBE

                    ? 'Entrada principal segue surfando com o stop protegido no breakeven.'

                    : 'A entrada principal continua aberta surfando a perna!'

                  : ''

                }`,

                ord.takeProfit,

                activeCtros

              );



              setLatestToast({

                id: `tp-toast-${Date.now()}`,

                type: ord.type,

                title: isPyr ? `🎯 TP PIRÂMIDE (+${points} pts)!` : `🎯 TAKE PROFIT BATIDO (+${points} pts)!`,

                chartOnly: true,

                description: `${isPyr ? `Ordem da pirâmide #${ord.pyramidLevel || 1}` : 'Operação'} liquidada com lucro de R$ ${fin.toFixed(2)}. ${isPyr

                    ? config.moveMainToBreakevenOnPyramidTp

                      ? 'Ordem mãe segue surfando com o stop protegido no breakeven!'

                      : 'Ordem mãe segue aberta surfando!'

                    : ''

                  }`,

                timestamp: Date.now(),

              });



              return {

                ...ord,

                status: 'CLOSED_PROFIT' as const,

                exitPrice: ord.takeProfit,

                exitTimestamp: Date.now(),

                exitTimeStr: new Date().toTimeString().split(' ')[0],

                exitReason: 'TAKE_PROFIT' as const,

                pointsResult: points,

                financialResult: fin,

                auditTrail: ord.auditTrail ? [...ord.auditTrail, tpEvt] : [tpEvt],

              };

            }



            // 4. CHECAGEM DE STOP LOSS E BREAKEVEN
            const hitSL = currentSL > 0 && (isBuy ? curPrice <= currentSL : curPrice >= currentSL);

            if (hitSL) {

              changed = true;

              const points = isBuy ? currentSL - ord.entryPrice : ord.entryPrice - currentSL;

              const activeCtros = ord.remainingContracts || ord.contracts;

              const fin = pointsToBRL(points, activeCtros, asset) + (ord.partialFinancial || 0);

              const isBE = beActive && fin >= 0;

              if (isManagedByMT5 && ord.ticket && !sentDirCloseRef.current.has(ord.ticket) && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                sentDirCloseRef.current.add(ord.ticket);
                wsRef.current.send(
                  JSON.stringify({
                    action: 'ORDER_PARTIAL_CLOSE',
                    ticket: ord.ticket,
                    symbol: ord.symbol || asset.activeContract || asset.primarySymbol,
                    partialVolume: activeCtros,
                    robotMagic: ord.magicNumber || mainRobotMagic(config),
                  })
                );
              }



              const slEvt = OrderAuditService.createEvent(

                'STOP_LOSS_HIT',

                isBE ? `Saída Protegida no Breakeven (${points >= 0 ? '+' : ''}${points} pts)` : `Stop Loss Atingido (${points} pts)`,

                `Executada saída de contenção de risco a ${currentSL} pts. Resultado: R$ ${fin.toFixed(2)}.`,

                currentSL,

                activeCtros

              );



              return {

                ...ord,

                status: fin >= 0 ? ('CLOSED_PROFIT' as const) : ('CLOSED_LOSS' as const),

                exitPrice: currentSL,

                exitTimestamp: Date.now(),

                exitTimeStr: new Date().toTimeString().split(' ')[0],

                exitReason: isBE ? ('BREAKEVEN' as const) : ('STOP_LOSS' as const),

                pointsResult: points,

                financialResult: fin,

                stopLoss: currentSL,

                auditTrail: ord.auditTrail ? [...ord.auditTrail, slEvt] : [slEvt],

              };

            }



            // Se o Trailing Stop atualizou o SL ou o preço extremo

            if (

              currentSL !== ord.stopLoss ||

              curHigh !== ord.highestPriceSinceEntry ||

              curLow !== ord.lowestPriceSinceEntry

            ) {

              const trailEvt = currentSL !== ord.stopLoss ? [

                OrderAuditService.createEvent(

                  'TRAILING_STOP_MOVED',

                  'Trailing Stop Atualizado',

                  `SL movido para ${currentSL} pts acompanhando nova máxima/mínima.`,

                  currentSL

                )

              ] : [];



              return {

                ...ord,

                stopLoss: currentSL,

                isBreakevenActive: beActive,

                highestPriceSinceEntry: curHigh,

                lowestPriceSinceEntry: curLow,

                auditTrail: trailEvt.length > 0 && ord.auditTrail ? [...ord.auditTrail, ...trailEvt] : ord.auditTrail,

              };

            }

          }



          return ord;

        });



        // 5. BREAKEVEN DA ORDEM MÃE (Pirâmide): a cada TP de pirâmide batido, o stop da mãe

        // sobe/desce para a entrada + offset de taxas, travando o resultado da perna.

        if (breakevenMainDirs.length > 0) {

          const offset = config.breakevenOffsetPoints ?? 0;

          const dirs = new Set(breakevenMainDirs);

          updated = updated.map((ord) => {

            if (ord.status !== 'OPEN' || ord.role !== 'MAIN' || !dirs.has(ord.type)) return ord;

            const isBuy = ord.type === 'BUY';

            const beSL = isBuy ? ord.entryPrice + offset : ord.entryPrice - offset;

            const improves =

              ord.stopLoss <= 0 || (isBuy ? beSL > ord.stopLoss : beSL < ord.stopLoss);

            if (!improves || beSL <= 0) return ord;

            changed = true;

            const beEvt = OrderAuditService.createEvent(

              'BREAKEVEN_MOVED',

              `Ordem Mãe protegida no Breakeven (+${offset} pts)`,

              `TP de uma pirâmide da direção ${isBuy ? 'COMPRA' : 'VENDA'} foi batido. Stop da entrada mãe movido para ${beSL} pts (entrada +${offset} pts de offset para taxas B3).`,

              beSL,

              ord.remainingContracts || ord.contracts

            );



            if (mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {

              wsRef.current.send(

                JSON.stringify({ action: 'ORDER_MODIFY_SL', ticket: ord.ticket, newSL: beSL, robotMagic: mainRobotMagic(config) })

              );

            }



            return {

              ...ord,

              stopLoss: beSL,

              isBreakevenActive: true,

              auditTrail: ord.auditTrail ? [...ord.auditTrail, beEvt] : [beEvt],

            };

          });

        }



        // Aviso único da trava no tick (não repete para cada ordem liquidada na mesma vez)

        if (dayClosedCount > 0) {

          setLatestToast({

            id: `dayclose-toast-${Date.now()}`,

            type: 'INFO',

            title: `🔒 TRAVA DE FIM DE PREGÃO (${closeLockLabel})`,

            description: `${dayClosedCount} ordem(ns) zerada(s) a mercado a ${tick.price.toLocaleString('pt-BR')} pts. O robô não abre operação nova até o próximo pregão.`,

            timestamp: Date.now(),

          });

        }



        if (isReplayingRef.current && changed) {
          replaySessionOrdersRef.current = replaySessionOrdersRef.current.map((ro) => {
            const match = updated.find((u) => u.id === ro.id);
            return match || ro;
          });
        }

        return changed ? updated : prevOrders;

      });

    },

    [config, mt5State.status, chartSeries, rangePoints, timeframeSec, replayOperates]

  );



  // =========================================================================
  // SISTEMA DE AUDITORIA & LOG DE CONEXÃO MT5 (DETECÇÃO DE QUEDAS & DIAGNÓSTICO)
  // =========================================================================
  const [connectionLogs, setConnectionLogs] = useState<ConnectionLogEntry[]>([]);
  const [isConnLogModalOpen, setIsConnLogModalOpen] = useState<boolean>(false);
  const [connDisconnectCount, setConnDisconnectCount] = useState<number>(0);
  const [currentLatency, setCurrentLatency] = useState<number | null>(null);
  const [terminalConnected, setTerminalConnected] = useState<boolean>(true);
  const [sessionUptimeSeconds, setSessionUptimeSeconds] = useState<number>(0);

  const addConnectionLog = useCallback((
    type: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR',
    category: 'WEBSOCKET' | 'MT5_TERMINAL' | 'PING_LATENCY' | 'RECONNECT',
    message: string,
    extra?: { details?: string; code?: number; reason?: string; latencyMs?: number }
  ) => {
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}.${String(now.getMilliseconds()).padStart(3, '0')}`;
    const entry: ConnectionLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      timeStr,
      type,
      category,
      message,
      ...extra,
    };
    setConnectionLogs((prev) => [entry, ...prev].slice(0, 200));
  }, []);

  // Heartbeat PING e contagem de Uptime ativo
  useEffect(() => {
    if (mt5State.status !== 'CONNECTED') return;

    const uptimeTimer = setInterval(() => {
      setSessionUptimeSeconds((s) => s + 1);
    }, 1000);

    const pingTimer = setInterval(() => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ action: 'PING', timestamp: Date.now() }));
        } catch { }
      }
    }, 4000);

    return () => {
      clearInterval(uptimeTimer);
      clearInterval(pingTimer);
    };
  }, [mt5State.status]);

  const handleIncomingTickRef = useRef(handleIncomingTick);
  handleIncomingTickRef.current = handleIncomingTick;

  // Conexão WebSocket com o MetaTrader 5 (Local Bridge)
  const toggleMT5Connect = useCallback((manualAction?: 'CONNECT' | 'DISCONNECT', isRemoteSync?: boolean) => {
    // Quem ligar esta função direto em onClick (sem arrow) recebe o MouseEvent como primeiro
    // argumento. Um objeto de evento não é pedido de conexão: ele tem que ser tratado como
    // "toggle", senão o botão de desconectar passa reto no ramo de CONNECT e abre outra ponte.
    const pedido = manualAction === 'CONNECT' || manualAction === 'DISCONNECT' ? manualAction : undefined;
    const currentMt5Status = mt5StateRef.current.status;

    if (pedido === 'DISCONNECT' || (pedido === undefined && (currentMt5Status === 'CONNECTED' || currentMt5Status === 'CONNECTING'))) {
      userDisconnectedRef.current = true;
      if (!isRemoteSync) {
        try {
          saasChannelRef.current?.postMessage({
            type: 'MT5_CONNECT_SYNC',
            action: 'DISCONNECT'
          });
        } catch { }
      }
      if (wsRef.current) {
        const oldWs = wsRef.current;
        wsRef.current = null;
        oldWs.onopen = null;
        oldWs.onmessage = null;
        oldWs.onerror = null;
        oldWs.onclose = null;
        try { oldWs.close(1000, 'User disconnect'); } catch { }
      }
      setMt5State({ status: 'DISCONNECTED' });
      addConnectionLog('INFO', 'WEBSOCKET', 'Desconexão manual solicitada pelo operador.');
      return;
    }

    // Evita abrir conexões duplicadas/órfãs se já houver um socket ativo ou conectando
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    if (!isRemoteSync) {
      try {
        saasChannelRef.current?.postMessage({
          type: 'MT5_CONNECT_SYNC',
          action: 'CONNECT'
        });
      } catch { }
    }

    // Limpa qualquer socket residual antes de criar um novo
    if (wsRef.current) {
      const staleWs = wsRef.current;
      wsRef.current = null;
      staleWs.onopen = null;
      staleWs.onmessage = null;
      staleWs.onerror = null;
      staleWs.onclose = null;
      try { staleWs.close(); } catch { }
    }

    userDisconnectedRef.current = false;
    setMt5State({ status: 'CONNECTING' });
    let host = '127.0.0.1';
    const cfg = configRef.current;
    const rawHost = (cfg.mt5Host || '').trim();
    if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      host = '127.0.0.1';
    } else if (rawHost && rawHost.toLowerCase() !== 'localhost' && rawHost !== '127.0.0.1') {
      host = rawHost;
    }
    const port = cfg.mt5Port || 8765;
    const wsUrl = `ws://${host}:${port}`;
    addConnectionLog('INFO', 'WEBSOCKET', `Iniciando conexão WebSocket com ${wsUrl}...`);

    try {
      syncBridgeTokenWithServer().catch(() => { });
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        if (wsRef.current !== socket) return;
        addConnectionLog('SUCCESS', 'WEBSOCKET', `Conexão WebSocket aberta com sucesso em ${wsUrl}. Realizando autenticação e subscrição...`);
        try {
          const activeCfg = configRef.current;
          socket.send(JSON.stringify({ action: 'AUTH', token: getBridgeToken(), armed: activeCfg.active }));
          // Informa à ponte qual ativo está selecionado nesta aba logo na conexão
          socket.send(JSON.stringify({
            action: 'SELECT_ASSET',
            assetId: asset.id,
            symbol: chartSymbolFor(asset),
            boxPoints: activeCfg.boxPoints,
          }));
          // Informa à ponte QUAL estratégia está ativa neste navegador. Sem o profileName a ponte
          // mantinha o default dela ("Janela de Fluxo & Agressão") e o devolvia em broadcast,
          // trocando a estratégia do operador a cada F5.
          strategyConnectAtRef.current = Date.now();
          try {
            const syncMsg = JSON.parse(EaConfigService.buildBridgeSyncMessage(activeCfg));
            const localName = activeStrategyNameRef.current;
            if (localName) syncMsg.profileName = localName;
            socket.send(JSON.stringify(syncMsg));
          } catch {
            socket.send(EaConfigService.buildBridgeSyncMessage(activeCfg));
          }
          // Backfill inicial do ativo já é enviado automaticamente na resposta do AUTH pelo backend.
          socket.send(JSON.stringify({ action: 'LIST_LOCAL_PREGOES', symbol: chartSymbolFor(asset) }));
        } catch { }

        setMt5State({
          status: 'CONNECTED',
          brokerCompany: 'MetaTrader 5 Live Bridge',
        });
        setIsSimulating(false); // Pausa simulação quando conectado ao MT5 real
        // Preserva a integridade da boleta e da sessão ao (re)conectar: não avança sessionStartRef se já iniciado hoje
        if (!isReplayingRef.current && (!sessionStartRef.current || new Date(sessionStartRef.current).toDateString() !== new Date().toDateString())) {
          sessionStartRef.current = Date.now();
        }
        setLatestToast({
          id: `mt5-conn-${Date.now()}`,
          type: 'BUY',
          title: 'METATRADER 5 CONECTADO COM SUCESSO',
          description: `Ponte ativa em ${wsUrl}. Apresentando o token da ponte...`,
          timestamp: Date.now(),
        });
      };

      // esta conexão respondeu ao handshake AUTH? se não, é script antigo (modo legado)
      let authResultSeen = false;

      socket.onmessage = (event) => {
        if (wsRef.current !== socket) return;
        try {
          const payload = JSON.parse(event.data);

          // Resposta do Heartbeat PING / Diagnóstico de Latência
          if (payload.type === 'PONG') {
            const rtt = Math.max(0, Date.now() - (payload.clientTimestamp || Date.now()));
            setCurrentLatency(rtt);
            if (payload.terminalConnected !== undefined) {
              setTerminalConnected(payload.terminalConnected);
              if (!payload.terminalConnected) {
                addConnectionLog('WARN', 'MT5_TERMINAL', 'Alerta: Terminal MT5 reporta estar SEM SINAL com a corretora XP (queda de internet ou servidor XP offline).');
              }
            }
            if (rtt > 120) {
              addConnectionLog('WARN', 'PING_LATENCY', `Latência local alta detectada: ${rtt}ms (Processador da máquina sob carga).`, { latencyMs: rtt });
            }
            return;
          }

          // Alerta direto da ponte quando a conexão MT5 ↔ XP muda
          if (payload.type === 'BROKER_CONNECTION_STATUS') {
            setTerminalConnected(payload.connected);
            addConnectionLog(
              payload.connected ? 'SUCCESS' : 'ERROR',
              'MT5_TERMINAL',
              payload.connected
                ? `Sinal do MT5 com a corretora XP restabelecido (${payload.server || 'XP Live'}).`
                : `Alerta Crítico: Terminal MT5 perdeu sinal com os servidores da corretora XP!`,
              { details: payload.broker ? `Corretora: ${payload.broker}` : undefined }
            );
            return;
          }

          const syncActiveContractsFromBridge = (
            rawContracts: any,
            rolledInfo?: { from?: string; to?: string }
          ) => {
            if (!rawContracts || typeof rawContracts !== 'object') return;
            const changes = applyBridgeActiveContracts(rawContracts);
            updateMultiRobotsSymbols(rawContracts);

            // Migra automaticamente qualquer slot em memória/localStorage cujo contrato venceu
            setConfigsByAsset((prevMap) => {
              let dirty = false;
              const nextMap = { ...prevMap };
              (['WIN', 'WDO', 'BIT'] as AssetKey[]).forEach((ak) => {
                const cur = prevMap[ak];
                if (!cur) return;
                const aId: AssetId = ak === 'BIT' ? 'BTCBR' : ak;
                const official = ASSETS[aId]?.activeContract;
                const check = migrateExpiredB3Symbol(cur.symbol, aId, official);
                if (check.migrated && check.symbol !== cur.symbol) {
                  dirty = true;
                  const updatedCfg = { ...cur, symbol: check.symbol, lastSavedTimestamp: Date.now() };
                  nextMap[ak] = updatedCfg;
                  EaConfigService.saveConfigForAsset(ak, updatedCfg);
                }
              });
              return dirty ? nextMap : prevMap;
            });

            setConfig((prev) => {
              const aId = (prev.assetId || resolveAsset(prev.symbol).id) as AssetId;
              const official = ASSETS[aId]?.activeContract;
              const check = migrateExpiredB3Symbol(prev.symbol, aId, official);
              if (check.migrated && check.symbol !== prev.symbol) {
                const updated = { ...prev, symbol: check.symbol, lastSavedTimestamp: Date.now() };
                EaConfigService.saveConfig(updated);
                return updated;
              }
              return prev;
            });

            if (rolledInfo?.from && rolledInfo?.to) {
              setLatestToast({
                id: `contract-rolled-${Date.now()}`,
                type: 'INFO',
                title: `🔄 ROLAGEM AUTOMÁTICA DE SÉRIE`,
                description: `Contrato vencido ${rolledInfo.from} foi atualizado automaticamente para ${rolledInfo.to}.`,
                timestamp: Date.now(),
              });
            } else if (changes.length > 0) {
              const summary = changes.map((c) => `${c.from || c.assetId} → ${c.to}`).join(' · ');
              setLatestToast({
                id: `contracts-sync-${Date.now()}`,
                type: 'INFO',
                title: '📅 CONTRATOS VIGENTES SINCRONIZADOS (B3)',
                description: `Séries ativas atualizadas pelo MT5: ${summary}`,
                timestamp: Date.now(),
              });
            }
          };

          if (payload.type === 'ACTIVE_CONTRACTS_SYNC') {
            syncActiveContractsFromBridge(payload.data, payload.data?.rolled);
            return;
          }

          if (payload.type === 'AUTH_RESULT') {
            authResultSeen = true;
            const ok = Boolean(payload.data?.ok);
            const armed = Boolean(payload.data?.armed);
            const requireToken = Boolean(payload.data?.requireToken);
            if (ok && typeof payload.data?.token === 'string' && payload.data.token.length >= 16) {
              setBridgeToken(payload.data.token);
            }
            if (payload.data?.activeContracts) {
              syncActiveContractsFromBridge(payload.data.activeContracts);
            }
            reconnectAttemptsRef.current = 0;

            addConnectionLog(
              ok ? 'SUCCESS' : 'ERROR',
              'WEBSOCKET',
              ok ? `Autenticação AUTH aprovada pelo servidor. Robô: ${armed ? 'ARMADO' : 'EM SEGURO'}` : 'Autenticação RECUSADA: Token incorreto.',
              { details: `requireToken: ${requireToken}, maxOrdersPerMin: ${payload.data?.maxOrdersPerMinute ?? 'N/A'}` }
            );

            setMt5State((prev) => ({
              ...prev,
              bridgeAuthOk: ok,
              bridgeArmed: armed,
              bridgeLegacy: !requireToken,
              ...(payload.data?.ordersBlocked !== undefined ? { bridgeOrdersBlocked: Boolean(payload.data.ordersBlocked) } : {}),
              ...(payload.data?.replayMode !== undefined ? { bridgeReplayMode: Boolean(payload.data.replayMode) } : {}),
              ...(payload.data?.travaAmbiente !== undefined ? { bridgeEnvLock: Boolean(payload.data.travaAmbiente) } : {}),
            }));
            if (payload.data?.armed !== undefined) {
              const serverArmed = Boolean(payload.data.armed);
              setConfig((prev) => {
                if (prev.active === serverArmed) return prev;
                isRemoteArmSyncRef.current = true;
                return { ...prev, active: serverArmed, lastSavedTimestamp: Date.now() };
              });
              setReplayOperates(serverArmed);
            }

            if (!ok) {

              setLatestToast({

                id: `mt5-auth-${Date.now()}`,

                type: 'SELL',

                title: '🔒 PONTE RECUSOU O TOKEN',

                description: 'O script .py do PC do MT5 tem um token diferente deste navegador. Gere um token novo em Ajustes > Segurança da Ponte e baixe o script de novo.',

                timestamp: Date.now(),

              });

              if (wsRef.current) wsRef.current.close();

              setMt5State({ status: 'DISCONNECTED' });

              // Ponte recusada = tela para, não mercado fantasma automático (Ciclo 12).

              return;

            }

            setLatestToast({

              id: `mt5-auth-${Date.now()}`,

              type: armed ? 'BUY' : 'INFO',

              title: armed ? '🔓 PONTE AUTENTICADA E ARMADA' : '🔒 PONTE AUTENTICADA (EM SEGURO)',

              description: requireToken

                ? armed

                  ? `Token aceito. Tetos da ponte: ${payload.data?.maxContractsPerOrder ?? '?'} ctros por ordem e ${payload.data?.maxOrdersPerMinute ?? '?'} entradas por minuto.`

                  : 'Token aceito, mas o Robô está desligado: a ponte recusa qualquer ordem de ENTRADA até você ligar o robô.'

                : 'O script atual não exige token: ele aceita ordem de qualquer dispositivo da rede. Baixe o script novo em Ajustes > Segurança da Ponte.',

              timestamp: Date.now(),

            });

          } else if (payload.type === 'ACCOUNT_INFO') {

            // script antigo nunca manda AUTH_RESULT: o ACCOUNT_INFO antes denuncia a ponte legado

            if (!authResultSeen) {

              setLatestToast({

                id: `mt5-legacy-${Date.now()}`,

                type: 'INFO',

                title: '⚠️ PONTE SEM AUTENTICAÇÃO (SCRIPT ANTIGO)',

                description: 'Este script .py não exige token: qualquer aparelho da rede pode operar sua conta. Baixe o script novo (Ajustes > Segurança da Ponte) e rode no lugar do antigo.',

                timestamp: Date.now(),

              });

            }

            setMt5State((prev) => ({

              ...prev,

              accountLogin: payload.data.login,

              brokerCompany: payload.data.broker,

              server: payload.data.server ?? prev.server,

              tradeMode: payload.data.tradeMode ?? prev.tradeMode,

              balance: payload.data.balance,

              equity: payload.data.equity ?? prev.equity,

              floatingProfit: payload.data.floatingProfit ?? prev.floatingProfit,

              margin: payload.data.margin ?? prev.margin,

              marginFree: payload.data.marginFree ?? prev.marginFree,

              deals: (() => {
                const incoming = Array.isArray(payload.data.deals) ? payload.data.deals : [];
                const existing = Array.isArray(prev.deals) ? prev.deals : [];
                if (incoming.length === 0) return existing;
                if (existing.length === 0) return incoming;
                const byTicket = new Map<number, any>();
                for (const d of existing) {
                  if (d && d.ticket !== undefined) byTicket.set(Number(d.ticket), d);
                }
                for (const d of incoming) {
                  if (d && d.ticket !== undefined) byTicket.set(Number(d.ticket), d);
                }
                return Array.from(byTicket.values()).sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
              })(),

              positions: payload.data.positions ?? prev.positions,

              // Qual contrato o script .py está transmitindo agora: se for outro do que este

              // navegador tem selecionado, o seletor avisa (o histórico real viria do mercado errado)

              scriptSymbol: payload.data?.symbol ?? prev.scriptSymbol,

              // Placa do robô embutida no script: se divergir do Ajustes, o filtro por magic da

              // ponte fecharia posições de outra corrida — aviso central (regra: nada silencioso)

              scriptRobotMagic: payload.data?.robotMagic ?? prev.scriptRobotMagic,

              scriptPointValue: payload.data?.pointValue ?? prev.scriptPointValue,

              bridgeArmed: payload.data.armed ?? prev.bridgeArmed,

              // Trava de execução do LADO do processo da ponte (ORDERS_BLOCKED no PC do MT5): não
              // adianta o robô estar ligado aqui se o processo está em modo replay/validação.
              bridgeOrdersBlocked: payload.data?.ordersBlocked ?? prev.bridgeOrdersBlocked,

              bridgeReplayMode: payload.data?.replayMode ?? prev.bridgeReplayMode,

              bridgeEnvLock: payload.data?.travaAmbiente ?? prev.bridgeEnvLock,

              dayStats: payload.data?.dayStats ?? prev.dayStats,

              dayStatsBySymbol: payload.data?.dayStatsBySymbol ?? (prev as any).dayStatsBySymbol,

              pendingOrders: payload.data?.pendingOrders ?? prev.pendingOrders,

              varalConfig: payload.data?.varalConfig ?? prev.varalConfig,

              ...(!authResultSeen ? { bridgeAuthOk: true, bridgeLegacy: true } : {}),

            }));

            if (payload.data?.activeContracts) {
              syncActiveContractsFromBridge(payload.data.activeContracts);
            }

            if (payload.data?.dayStats) {
              try {
                saasChannelRef.current?.postMessage({
                  type: 'MT5_DAY_STATS_SYNC',
                  dayStats: payload.data.dayStats,
                  dayStatsBySymbol: payload.data.dayStatsBySymbol,
                  balance: payload.data.balance,
                  equity: payload.data.equity,
                  floatingProfit: payload.data.floatingProfit,
                });
              } catch { }
            }

            // Sincroniza posições reais do MetaTrader 5 diretamente na boleta e no gráfico
            // (Trava de isolamento: NUNCA injeta posições ao vivo do MT5 dentro de uma sessão de Replay!)
            if (Array.isArray(payload.data?.positions) && !isReplaying && !isReplayingRef.current) {
              setOrders((prev) => {
                const curActiveAsset = activeAssetRef.current;
                const curPrice = currentPriceRef.current;
                const livePositions: Array<{
                  ticket: number;
                  symbol: string;
                  type: 'BUY' | 'SELL';
                  volume: number;
                  priceOpen?: number;
                  price_open?: number;
                  priceCurrent?: number;
                  price_current?: number;
                  sl: number;
                  tp: number;
                  profit: number;
                  comment?: string;
                  magic?: number;
                  time?: number;
                }> = payload.data.positions;
                const dealsList: any[] = Array.isArray(payload.data?.deals) && payload.data.deals.length > 0
                  ? payload.data.deals
                  : (Array.isArray(mt5State.deals) ? mt5State.deals : []);

                const relevantLive = livePositions.filter((p) => isSymbolForAsset(p.symbol, curActiveAsset));
                const liveTicketSet = new Set(relevantLive.map((p) => p.ticket));

                // 1. Fecha ordens locais que não existem mais na lista de posições reais do MT5
                let updated = prev.map((o) => {
                  if (!isOrderForAsset(o, curActiveAsset)) return o;
                  const isAlive = o.status === 'OPEN' || o.status === 'PENDING_LIMIT';
                  const isRecent = (Date.now() - o.timestamp < 15000);
                  const hasRealTicket = Boolean(o.ticket && o.ticket >= 1000000);

                  // Só encerra ordens que já possuíam ticket definitivo no MT5 e que de fato saíram do liveTicketSet.
                  // Ordens recém-disparadas ou aguardando vinculação não são prematuramente descartadas.
                  if (isAlive && !isRecent && hasRealTicket && !liveTicketSet.has(o.ticket!)) {
                    const exitDeal = dealsList.slice().reverse().find((d) =>
                      ((d.position_id && d.position_id === o.ticket) || d.order === o.ticket || d.ticket === o.ticket) &&
                      isSymbolForAsset(d.symbol, curActiveAsset)
                    );
                    const safeEntry = isPriceSaneForAsset(o.entryPrice, curActiveAsset) ? o.entryPrice : curActiveAsset.basePrice;
                    const rawExit = exitDeal && Number(exitDeal.price) > 0 ? Number(exitDeal.price) : curPrice;
                    const safeExit = isPriceSaneForAsset(rawExit, curActiveAsset) ? rawExit : safeEntry;
                    const ptsRes = isPriceSaneForAsset(safeExit, curActiveAsset) && isPriceSaneForAsset(safeEntry, curActiveAsset)
                      ? (o.type === 'BUY' ? (safeExit - safeEntry) : (safeEntry - safeExit))
                      : (o.pointsResult ?? 0);
                    const calculatedFin = pointsToBRL(ptsRes, o.remainingContracts || o.contracts || 1, curActiveAsset);
                    const finRes = exitDeal && Number.isFinite(exitDeal.profit) && exitDeal.profit !== 0
                      ? Number(exitDeal.profit)
                      : (Number.isFinite(calculatedFin) && calculatedFin !== 0 ? calculatedFin : (o.financialResult ?? 0));
                    const isWin = finRes >= 0;
                    return {
                      ...o,
                      status: (isWin ? 'CLOSED_PROFIT' : 'CLOSED_LOSS') as TradeOrder['status'],
                      exitPrice: safeExit,
                      exitTimestamp: Date.now(),
                      exitTimeStr: new Date().toLocaleTimeString(),
                      exitReason: (isWin ? 'TAKE_PROFIT' : 'STOP_LOSS') as TradeOrder['exitReason'],
                      pointsResult: Number.isFinite(ptsRes) ? ptsRes : 0,
                      financialResult: Number.isFinite(finRes) ? finRes : 0,
                    };
                  }
                  // Descarta ordens locais abertas sem ticket apenas se foram disparadas para o MT5 (isRealMT5)
                  // e passaram mais de 60 segundos sem confirmação do terminal (rejeitadas pela corretora).
                  // Ordens puramente simuladas / paper jamais são descartadas aqui.
                  if (o.isRealMT5 && o.status === 'OPEN' && (!o.ticket || o.ticket < 1000000) && (Date.now() - o.timestamp > 60000)) {
                    const safeExit = isPriceSaneForAsset(curPrice, curActiveAsset) ? curPrice : (isPriceSaneForAsset(o.entryPrice, curActiveAsset) ? o.entryPrice : curActiveAsset.basePrice);
                    return {
                      ...o,
                      status: 'CLOSED_LOSS' as TradeOrder['status'],
                      exitPrice: safeExit,
                      exitTimestamp: Date.now(),
                      exitTimeStr: new Date().toLocaleTimeString(),
                      exitReason: 'STOP_LOSS' as const,
                    };
                  }
                  return o;
                });

                // 2. Atualiza ou vincula ordens vivas vindas do terminal MT5 (sem duplicatas)
                for (const pos of relevantLive) {
                  // Se já enviamos fechamento por SL/TP/BE para este ticket, não ressuscita a ordem enquanto o MT5 liquida
                  if (sentDirCloseRef.current.has(pos.ticket)) continue;

                  // Procura primeiro pelo ticket exato
                  let existingIdx = updated.findIndex((o) => o.ticket === pos.ticket);

                  // Se já foi encerrada localmente (status !== 'OPEN'), não reabre
                  if (existingIdx >= 0 && updated[existingIdx].status !== 'OPEN' && updated[existingIdx].status !== 'PENDING_LIMIT') {
                    continue;
                  }

                  // Se não achou pelo ticket, vincula a ordem local recente aberta do mesmo tipo E mesmo magic
                  if (existingIdx < 0) {
                    existingIdx = updated.findIndex(
                      (o) => (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') &&
                        (!o.ticket || o.ticket < 1000000) &&
                        o.type === pos.type &&
                        (!o.magicNumber || !pos.magic || Number(o.magicNumber) === Number(pos.magic)) &&
                        isOrderForAsset(o, curActiveAsset)
                    );
                  }

                  const openPrice = Number(pos.priceOpen ?? pos.price_open ?? 0);
                  const posCurPrice = Number(pos.priceCurrent ?? pos.price_current ?? curPrice);
                  const posSl = Number(pos.sl ?? 0);
                  const posTp = Number(pos.tp ?? 0);
                  const posProfit = Number(pos.profit ?? 0);
                  const isBuy = pos.type === 'BUY';
                  const saneOpen = isPriceSaneForAsset(openPrice, curActiveAsset) ? openPrice : (isPriceSaneForAsset(curPrice, curActiveAsset) ? curPrice : curActiveAsset.basePrice);
                  const saneCur = isPriceSaneForAsset(posCurPrice, curActiveAsset) ? posCurPrice : saneOpen;
                  const pnlPts = isBuy ? (saneCur - saneOpen) : (saneOpen - saneCur);

                  const isHedgeEA = ALL_DIRECTIONAL_MAGICS.has(Number(pos.magic) || 0);
                  const defSlPts = config.stopLossPoints && config.stopLossPoints > 0 ? config.stopLossPoints : 100;
                  const fallbackSl = isBuy ? saneOpen - defSlPts : saneOpen + defSlPts;
                  const fallbackTp = isHedgeEA ? (isBuy ? saneOpen + 50 : saneOpen - 50) : 0;

                  if (existingIdx >= 0) {
                    updated[existingIdx] = {
                      ...updated[existingIdx],
                      ticket: pos.ticket,
                      symbol: pos.symbol || updated[existingIdx].symbol || chartSymbolFor(curActiveAsset),
                      source: 'MT5_LIVE',
                      isRealMT5: true,
                      entryPrice: isPriceSaneForAsset(openPrice, curActiveAsset) ? openPrice : updated[existingIdx].entryPrice,
                      contracts: pos.volume,
                      remainingContracts: pos.volume,
                      status: 'OPEN',
                      stopLoss: posSl > 0 ? posSl : (updated[existingIdx].stopLoss > 0 ? updated[existingIdx].stopLoss : fallbackSl),
                      takeProfit: posTp > 0 ? posTp : (updated[existingIdx].takeProfit > 0 ? updated[existingIdx].takeProfit : fallbackTp),
                      pointsResult: Number.isFinite(pnlPts) ? pnlPts : 0,
                      financialResult: Number.isFinite(posProfit) ? posProfit : 0,
                    };
                  } else {
                    const posTsMs = pos.time ? (Number(pos.time) > 1e12 ? Number(pos.time) : Number(pos.time) * 1000) : Date.now();
                    const newOrd: TradeOrder = {
                      id: `mt5-${pos.ticket}`,
                      ticket: pos.ticket,
                      symbol: pos.symbol || chartSymbolFor(curActiveAsset),
                      timestamp: posTsMs,
                      timeStr: new Date(posTsMs).toLocaleTimeString(),
                      type: pos.type,
                      role: String(pos.comment || '').toLowerCase().includes('pyr') ? 'PYRAMID' : 'MAIN',
                      entryPrice: saneOpen,
                      contracts: pos.volume,
                      remainingContracts: pos.volume,
                      status: 'OPEN',
                      source: 'MT5_LIVE',
                      magicNumber: pos.magic,
                      session_type: (pos as any).session_type || (payload.data?.session_type as any) || 'DEMO',
                      is_replay: Boolean((pos as any).is_replay ?? payload.data?.is_replay ?? false),
                      stopLoss: posSl > 0 ? posSl : fallbackSl,
                      takeProfit: posTp > 0 ? posTp : fallbackTp,
                      triggerReason: 'Execução MT5 Terminal',
                      isRealMT5: true,
                      pointsResult: Number.isFinite(pnlPts) ? pnlPts : 0,
                      financialResult: Number.isFinite(posProfit) ? posProfit : 0,
                    };
                    updated = [newOrd, ...updated];
                  }
                }
                return updated;
              });
            }

            if (

              typeof payload.data?.robotMagic === 'number' &&

              payload.data.robotMagic !== mainRobotMagic(config)

            ) {

              setLatestToast({

                id: `mt5-magic-${Date.now()}`,

                type: 'INFO',

                title: '⚠️ MAGIC DIVERGENTE (APP × SCRIPT)',

                description: `O script no Windows carrega o magic ${payload.data.robotMagic}, mas o Ajustes deste navegador define ${mainRobotMagic(config)}. Baixe o script de novo para as duas placas baterem — é o filtro que isola o robô da boleta manual.`,

                timestamp: Date.now(),

              });

            }

          } else if (payload.type === 'ARM_RESULT') {

            const armed = Boolean(payload.data?.armed);
            const ordersBlocked = payload.data?.ordersBlocked !== undefined ? Boolean(payload.data.ordersBlocked) : undefined;

            setMt5State((prev) => ({
              ...prev,
              bridgeArmed: armed,
              ...(ordersBlocked !== undefined ? { bridgeOrdersBlocked: ordersBlocked } : {}),
              ...(payload.data?.replayMode !== undefined ? { bridgeReplayMode: Boolean(payload.data.replayMode) } : {}),
              ...(payload.data?.travaAmbiente !== undefined ? { bridgeEnvLock: Boolean(payload.data.travaAmbiente) } : {}),
            }));
            setConfig((prev) => {
              if (prev.active === armed) return prev;
              isRemoteArmSyncRef.current = true;
              return { ...prev, active: armed, lastSavedTimestamp: Date.now() };
            });
            setReplayOperates(armed);
            try {
              saasChannelRef.current?.postMessage({ type: 'ROBOT_ARMED_SYNC', armed });
            } catch { }

            setLatestToast({

              id: `mt5-arm-${Date.now()}`,

              type: armed ? (ordersBlocked ? 'INFO' : 'BUY') : 'INFO',

              title: armed
                ? ordersBlocked
                  ? '🟡 ROBÔ ARMADO, MAS PONTE EM MODO REPLAY'
                  : '🟢 ROBÔ ARMADO E PONTE LIBERADA'
                : '🔒 ROBÔ EM SEGURO (SINCRONIZADO)',

              description: armed
                ? ordersBlocked
                  ? 'O robô está armado, porém a Trava de Replay está ativa na ponte (nenhuma ordem vai ao MT5). Clique em "🔒 Ponte: Replay (Destravar)" no topo para liberar envios ao MT5.'
                  : 'A ponte do MT5 liberou as ordens de entrada em todos os dispositivos.'
                : 'A ponte do MT5 pausou as entradas em todos os dispositivos. Saídas e zeragem seguem liberadas.',

              timestamp: Date.now(),

            });

          } else if (payload.type === 'VARAL_CONFIG_UPDATE') {

            const updatedCfg = payload.data;
            if (updatedCfg) {
              setMt5State((prev) => ({
                ...prev,
                varalConfig: updatedCfg,
              }));
            }

          } else if (payload.type === 'STRATEGY_SYNC_BROADCAST') {

            const stratName = payload.data?.profileName;
            const remoteCfg = payload.data?.config;
            // Logo após (re)conectar, o broadcast da ponte pode ser só o estado padrão dela (sem
            // config enviada por nenhum cliente): não pode sobrescrever a estratégia local.
            const justConnected = Date.now() - strategyConnectAtRef.current < 5000;
            if (justConnected && !remoteCfg) {
              return;
            }
            if (stratName && stratName !== activeStrategyNameRef.current) {
              const library = StrategyLibraryService.list();
              const existing = library.find((s) => s.name.toLowerCase() === stratName.toLowerCase());
              if (existing) {
                handleActivateStrategy(existing, true);
              } else if (remoteCfg) {
                handleApplyConfigBundle(remoteCfg, stratName, true);
              } else {
                const preset = builtInPresets.find((p) => p.name.toLowerCase() === stratName.toLowerCase());
                if (preset) {
                  handleApplyConfigBundle(preset.config, preset.name, true);
                }
              }
              setLatestToast({
                id: `strat-sync-${Date.now()}`,
                type: 'INFO',
                title: '🔄 ESTRATÉGIA SINCRONIZADA',
                description: `Terminal sincronizado com o servidor: "${stratName}".`,
                timestamp: Date.now(),
              });
            }

          } else if (payload.type === 'GLOBAL_REPLAY_START') {
            // Ignora eco originado pela própria aba e bloqueia se já estiver em replay
            if (payload.data?.senderId && payload.data.senderId === tabSessionIdRef.current) {
              return;
            }
            if (isReplayingRef.current) {
              return;
            }

            const rDays = payload.data?.days ?? 1;
            const rSpd = payload.data?.speed;
            const rSeed = payload.data?.seed;
            const rDayKey = payload.data?.dayKey;
            const rBoxPoints = Number(payload.data?.boxPoints);
            const rTargetAssetSpec = (payload.data?.symbol || payload.data?.assetId)
              ? resolveAsset(payload.data?.symbol, payload.data?.assetId)
              : null;
            if (rBoxPoints > 0 && rTargetAssetSpec) {
              saveAssetTradeParams(rTargetAssetSpec.id, { boxPoints: rBoxPoints });
              if (assetStateRef.current[rTargetAssetSpec.id]) {
                assetStateRef.current[rTargetAssetSpec.id].engine.setBoxPoints(rBoxPoints);
              }
            }
            if (rSpd) setSimulationSpeed(rSpd);
            setReplayDays(rDays);
            if (rBoxPoints > 0 && (!rTargetAssetSpec || rTargetAssetSpec.id === activeAssetIdRef.current)) {
              const clamped = clampBoxPoints(rBoxPoints, asset);
              handleBoletaConfigPatchRef.current?.({ boxPoints: clamped }, true);
            }
            handleReplayHistoryRef.current?.(rDays, rSeed, rDayKey, true);

          } else if (payload.type === 'GLOBAL_REPLAY_STOP') {
            if (payload.data?.senderId && payload.data.senderId === tabSessionIdRef.current) {
              return;
            }
            if (isReplayingRef.current) {
              handleStopReplayRef.current?.(true);
            }

          } else if (payload.type === 'GLOBAL_REPLAY_SPEED') {

            if (payload.data?.speed) setSimulationSpeed(payload.data.speed);

          } else if (payload.type === 'GLOBAL_REPLAY_DAYS') {

            if (payload.data?.days) setReplayDays(payload.data.days);

          } else if (payload.type === 'GLOBAL_BOX_POINTS_SYNC') {

            const bPts = Number(payload.data?.boxPoints);
            const targetAssetSpec = resolveAsset(payload.data?.symbol, payload.data?.assetId);
            const targetAssetId = targetAssetSpec.id;
            if (bPts > 0 && targetAssetId) {
              // Salva isolado no storage do ativo específico
              saveAssetTradeParams(targetAssetId, { boxPoints: bPts });
              if (assetStateRef.current[targetAssetId]) {
                assetStateRef.current[targetAssetId].engine.setBoxPoints(bPts);
              }
              // Só atualiza a tela se a sincronização for para o ativo atualmente selecionado
              if (targetAssetId === activeAssetIdRef.current) {
                const clamped = clampBoxPoints(bPts, asset);
                handleBoletaConfigPatchRef.current?.({ boxPoints: clamped }, true);
              }
            }

          } else if (payload.type === 'REPLAY_MODE_RESULT') {

            // A ponte bateu a trava do ambiente? Então o clique em "desligar" não ligou nada e a

            // tela precisa dizer isso em vez de mostrar o botão errado.

            const on = Boolean(payload.data?.on);

            const blocked = Boolean(payload.data?.blocked);

            const armedNow = payload.data?.armed !== undefined ? Boolean(payload.data.armed) : undefined;

            setMt5State((prev) => ({

              ...prev,

              bridgeReplayMode: on,

              bridgeOrdersBlocked: blocked,

              bridgeEnvLock: Boolean(payload.data?.envLocked),

              ...(armedNow !== undefined ? { bridgeArmed: armedNow } : {}),

            }));

            if (!on && !blocked) {
              setConfig((prev) => {
                if (prev.active) return prev;
                isRemoteArmSyncRef.current = true;
                const updated = { ...prev, active: true, lastSavedTimestamp: Date.now() };
                EaConfigService.saveConfig(updated);
                return updated;
              });
              setReplayOperates(true);
            }

            setLatestToast({

              id: `mt5-replay-mode-${Date.now()}`,

              type: on ? 'INFO' : blocked ? 'SELL' : 'BUY',

              title: on ? '🎥 MODO REPLAY/VALIDAÇÃO LIGADO' : blocked ? '⚠️ TRAVA DO AMBIENTE CONTINUA LIGADA' : '▶️ EXECUÇÃO LIBERADA',

              description: String(payload.data?.note || 'a ponte respondeu o estado da trava de execução.'),

              timestamp: Date.now(),

            });

          } else if (payload.type === 'ORDERS_BLOCKED_RESULT') {

            const ok = payload.data?.ok !== false;
            const blocked = Boolean(payload.data?.blocked ?? payload.data?.ordersBlocked);
            const envLocked = Boolean(payload.data?.travaAmbiente ?? payload.data?.envLocked);
            const replayNow = Boolean(payload.data?.replayMode);
            const armedNow = payload.data?.armed !== undefined ? Boolean(payload.data.armed) : undefined;

            setMt5State((prev) => ({
              ...prev,
              bridgeOrdersBlocked: blocked,
              bridgeEnvLock: envLocked,
              bridgeReplayMode: replayNow,
              ...(armedNow !== undefined ? { bridgeArmed: armedNow } : {}),
            }));

            setLatestToast({
              id: `mt5-orders-blocked-${Date.now()}`,
              type: !ok ? 'SELL' : blocked ? 'INFO' : 'BUY',
              title: !ok
                ? '⛔ DESTRAVAMENTO RECUSADO'
                : blocked
                  ? '🔒 PONTE TRAVADA (MODO SEGURO)'
                  : '🔓 PONTE DESTRAVADA (CONTA DEMO)',
              description: String(
                payload.data?.note ||
                  (blocked
                    ? 'Trava de execução ativada na ponte.'
                    : 'Trava de execução desligada na conta DEMO.')
              ),
              timestamp: Date.now(),
            });

          } else if (payload.type === 'RISK_REJECT' || payload.type === 'ORDER_REJECTED') {
            const rejReason = String(payload.data?.reason || payload.reason || 'motivo não informado');
            const rejAction = payload.data?.action || 'ORDER_SEND';
            const rejMagic = payload.data?.magic ? Number(payload.data.magic) : null;
            const rejType = payload.data?.type as 'BUY' | 'SELL' | undefined;

            if (payload.type === 'ORDER_REJECTED' || rejAction === 'ORDER_SEND') {
              setOrders((prev) => {
                let marked = false;
                return prev.map((o) => {
                  if (
                    !marked &&
                    (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') &&
                    (!o.ticket || o.ticket < 1000000) &&
                    (!rejType || o.type === rejType) &&
                    (!rejMagic || Number(o.magicNumber) === rejMagic)
                  ) {
                    marked = true;
                    const rejEvt = OrderAuditService.createEvent(
                      'ORDER_REJECTED',
                      'Ordem recusada pela ponte/MT5',
                      rejReason,
                      o.limitPrice || o.entryPrice,
                      o.contracts
                    );
                    return {
                      ...o,
                      status: 'REJECTED' as const,
                      exitReason: 'REJECTED' as const,
                      rejectReason: rejReason,
                      exitTimestamp: Date.now(),
                      exitTimeStr: new Date().toTimeString().split(' ')[0],
                      auditTrail: [...(o.auditTrail || []), rejEvt],
                    };
                  }
                  return o;
                });
              });
            }

            setLatestToast({

              id: `mt5-reject-${Date.now()}`,

              type: 'SELL',

              title: '⛔ ORDEM RECUSADA PELA PONTE',

              description: `${rejReason} — a ponte/MT5 bloqueou ou rejeitou esta ordem.`,

              timestamp: Date.now(),

            });

          } else if (payload.type === 'ORDER_RESULT') {

            // A ponte executou (ou não) no MT5. Antes isso era mudo: a ordem saía do app, passava
            // pela trava de risco e morria no execute_market_order sem a tela dizer nada.

            const ok = Boolean(payload.data?.ok);
            const resTicket = payload.data?.ticket ? Number(payload.data.ticket) : null;
            const resMagic = payload.data?.magic ? Number(payload.data.magic) : null;
            const resType = payload.data?.type;
            const resReason = String(payload.data?.reason || 'motivo não informado pelo script');

            if (ok && resTicket && resTicket >= 1000000) {
              setOrders((prev) => {
                let linked = false;
                return prev.map((o) => {
                  if (!linked && (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') && (!o.ticket || o.ticket < 1000000)) {
                    if (!resType || o.type === resType) {
                      if (!resMagic || Number(o.magicNumber) === resMagic) {
                        linked = true;
                        return {
                          ...o,
                          ticket: resTicket,
                          isRealMT5: true,
                        };
                      }
                    }
                  }
                  return o;
                });
              });
            } else if (!ok) {
              setOrders((prev) => {
                let marked = false;
                return prev.map((o) => {
                  if (!marked && (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') && (!o.ticket || o.ticket < 1000000)) {
                    if (!resType || o.type === resType) {
                      if (!resMagic || Number(o.magicNumber) === resMagic) {
                        marked = true;
                        const rejEvt = OrderAuditService.createEvent(
                          'ORDER_REJECTED',
                          'Ordem não executada no MT5',
                          resReason,
                          o.limitPrice || o.entryPrice,
                          o.contracts
                        );
                        return {
                          ...o,
                          status: 'REJECTED' as const,
                          exitReason: 'REJECTED' as const,
                          rejectReason: resReason,
                          exitTimestamp: Date.now(),
                          exitTimeStr: new Date().toTimeString().split(' ')[0],
                          auditTrail: [...(o.auditTrail || []), rejEvt],
                        };
                      }
                    }
                  }
                  return o;
                });
              });
            }

            setLatestToast({

              id: `mt5-order-${Date.now()}`,

              type: ok ? 'BUY' : 'SELL',

              title: ok ? '✅ ORDEM EXECUTADA NO MT5' : '⛔ MT5 NÃO ACEITOU A ORDEM',

              description: ok

                ? `A ponte confirmou a entrada no terminal (Ticket ${payload.data?.ticket ?? ''}).`

                : `${resReason} — a ordem chegou à ponte, mas o MT5 não executou.`,

              timestamp: Date.now(),

            });

          } else if (payload.type === 'PRICE_QUOTE') {
            const qSym = String(payload.symbol || '').toUpperCase();
            const qSpec = resolveAsset(qSym);
            const qAssetId = qSpec.id;
            const qPrice = Number(payload.price);
            if (qPrice > 0 && Math.abs(qPrice - qSpec.basePrice) / qSpec.basePrice < 0.4) {
              const targetState = assetStateRef.current[qAssetId];
              if (targetState) {
                targetState.currentPrice = qPrice;
              }
              if (qAssetId === activeAssetIdRef.current) {
                setCurrentPrice(qPrice);
                const allRobotsList = allDirectionalRobotsRef.current
                  ? Object.values(allDirectionalRobotsRef.current)
                  : [directionalRobots.buy, directionalRobots.sell];
                for (const r of allRobotsList) {
                  r.onTick(qPrice);
                }
              }
            }
          } else if (payload.type === 'TICK' || payload.type === 'TICKS_BATCH') {
            const rawTicks: Tick[] = payload.type === 'TICKS_BATCH'
              ? (Array.isArray(payload.data) ? payload.data : payload.data?.ticks || [])
              : (payload.data ? [payload.data] : []);

            for (const rawTick of rawTicks) {
              if (!rawTick || !(rawTick.price > 0)) continue;
              const tickSym = String(payload.symbol || (rawTick as any).symbol || '').toUpperCase();
              const targetSpec = resolveAsset(tickSym);
              const tickAssetId = targetSpec.id;
              if (Math.abs(rawTick.price - targetSpec.basePrice) / targetSpec.basePrice >= 0.4) {
                continue;
              }
              const targetState = assetStateRef.current[tickAssetId];

              // O timeStr da ponte vem do relógio do servidor MT5; a fita deve bater com o gráfico
              if (Number.isFinite(Number(rawTick.timestamp))) {
                rawTick.timeStr = formatTickTimeStr(Number(rawTick.timestamp));
              }

              const isCurrent = tickAssetId === activeAssetIdRef.current;

              if (isCurrent) {
                // Sincroniza referências e histórico do ativo ativo na tela
                if (targetState) {
                  engineRef.current = targetState.engine;
                  rangeEngineRef.current = targetState.rangeEngine;
                  timeEngineRef.current = targetState.timeEngine;
                  targetState.currentPrice = rawTick.price;
                  targetState.ticks = [rawTick, ...targetState.ticks.slice(0, 99)];
                  if (targetState.allTicks.length < 50000) targetState.allTicks.push(rawTick);
                  allTicksRef.current = targetState.allTicks;
                }
                // Processa o tick no motor principal, fita, robô e ordens (sem chamada duplicada)
                handleIncomingTickRef.current(rawTick);
              } else if (targetState) {
                // Ativo secundário em background: processa em memória silenciosamente com as regras e escala DELE
                targetState.ticks = [rawTick, ...targetState.ticks.slice(0, 99)];
                targetState.currentPrice = rawTick.price;
                if (targetState.allTicks.length < 50000) targetState.allTicks.push(rawTick);

                const bgParams = getAssetTradeParams(tickAssetId);
                const bgConfig: AutomationConfig = {
                  ...config,
                  assetId: tickAssetId,
                  boxPoints: bgParams.boxPoints,
                  minDeltaThreshold: bgParams.minDeltaThreshold,
                };

                const renkoRes = targetState.engine.processTick(rawTick, bgConfig);
                targetState.cvd = targetState.engine.getCvd();
                targetState.currentBox = targetState.engine.getCurrentBox();
                if (renkoRes.newBoxClosed && renkoRes.closedBox) {
                  targetState.boxes = [...targetState.engine.getBoxes()];
                }

                const rangeRes = targetState.rangeEngine.processTick(rawTick);
                targetState.rangeCurrentBox = targetState.rangeEngine.getCurrentBox();
                if (rangeRes.newBarClosed) {
                  targetState.rangeBoxes = [...targetState.rangeEngine.getBoxes()];
                }
              }
            }

          } else if (MarketHistoryService.handles(payload.type)) {

            // HISTÓRICO REAL (Fase 2): chunks/done/erro do pedido feito pelo replay. A correlação,

            // a deduplicação por id e o timeout moram no serviço, não aqui.

            marketHistoryService.ingest(payload);

          } else if (payload.type === 'SESSION_BACKFILL') {
            const bfSym = String(payload.symbol || '').toUpperCase();
            const bfAssetSpec = resolveAsset(bfSym);
            const bfAssetId = bfAssetSpec.id;

            // Determina os pontos do box com sanitização rigorosa por ativo (evita contaminação de 50 pts no WDO)
            let effectiveBoxPoints = Number(payload.data?.boxPoints);
            if (!effectiveBoxPoints || (bfAssetId === 'WDO' && effectiveBoxPoints > 15) || (bfAssetId === 'WIN' && effectiveBoxPoints < 10)) {
              effectiveBoxPoints = bfAssetSpec.tradeDefaults.boxPoints || (bfAssetId === 'WDO' ? 2.5 : (bfAssetId === 'WIN' ? 50 : 100));
            }
            const bfBoxPoints = effectiveBoxPoints;

            // A ponte manda os boxes do ÚLTIMO PREGÃO já formados ou os ticks M1 (SESSION_BACKFILL).
            let rawBfBoxes: RenkoBox[] = [];
            const incomingTicks: Tick[] = Array.isArray(payload.data?.ticks) ? payload.data.ticks : [];
            const bfRecebidos = (payload.data?.boxes || []).length || incomingTicks.length;

            if (Array.isArray(payload.data?.boxes) && payload.data.boxes.length > 0) {
              rawBfBoxes = (payload.data.boxes || [])
                .map((b: any, i: number) => ({
                  index: Number(b?.index ?? i),
                  direction: b?.direction === 'UP' ? 'UP' : 'DOWN',
                  open: Number(b?.open),
                  close: Number(b?.close),
                  high: Number(b?.high),
                  low: Number(b?.low),
                  timeStart: Number(b?.time_start || b?.timestamp) || 0,
                  timeEnd: Number(b?.timestamp) || 0,
                  ticksCount: Number(b?.ticks_count) || 0,
                  totalVolume: (Number(b?.buy_volume) || 0) + (Number(b?.sell_volume) || 0),
                  buyVolume: Number(b?.buy_volume) || 0,
                  sellVolume: Number(b?.sell_volume) || 0,
                  delta: Number(b?.delta) || 0,
                  cvdAtClose: Number(b?.cvd_at_close) || 0,
                  isConvergence: false,
                  regimeFactor: Number(b?.regime_factor) || undefined,
                }))
                .filter((b: RenkoBox) => Number.isFinite(b.close) && b.close > 0 && Number.isFinite(b.open) && b.open > 0);
            } else if (incomingTicks.length > 0) {
              const tempEngine = new RenkoFlowEngine(bfBoxPoints, bfAssetSpec);
              const firstTick = incomingTicks[0];
              if (firstTick && firstTick.price > 0) {
                tempEngine.initialize(firstTick.price, firstTick.timestamp);
              }
              const tempConfig: AutomationConfig = {
                ...config,
                assetId: bfAssetId,
                boxPoints: bfBoxPoints,
                minDeltaThreshold: bfAssetSpec.tradeDefaults.minDeltaThreshold,
              };
              for (const t of incomingTicks) {
                if (t && t.price > 0) {
                  tempEngine.processTick(t, tempConfig);
                }
              }
              rawBfBoxes = tempEngine.getBoxes();
            }

            const bfBoxes: RenkoBox[] = [];
            const bfPriceLbl = renkoScaleLabel(bfBoxPoints, bfAssetSpec);
            for (let i = 0; i < rawBfBoxes.length; i++) {
              const bx = { ...rawBfBoxes[i], index: i };
              annotateActiveBar(bx, bfBoxes, config, bfPriceLbl);
              bfBoxes.push(bx);
            }

            // Diagnóstico visível apenas se a ponte mandou dados corrompidos (> 0 recebidos mas 0 válidos)
            if (bfBoxes.length === 0 && bfRecebidos > 0 && !isReplayingRef.current) {
              setBfDiag(`PONTE → ${bfSym}: ${bfRecebidos} box(es) recebido(s), NENHUM válido · box em uso ${bfBoxPoints} pts`);
            }

            if (bfBoxes.length > 0) {
              const lastBf = bfBoxes[bfBoxes.length - 1];
              const lastPrice = Number(payload.data?.lastPrice) || lastBf.close;
              const targetState = assetStateRef.current[bfAssetId];

              // Diagnóstico na tela: diz quantos boxes a ponte mandou e quantos sobreviveram ao
              // filtro. Sem isso o descarte era silencioso ("aguardando ticks" eterno).
              setBfDiag(`PONTE → ${bfSym}: ${bfRecebidos} box(es) recebido(s), ${bfBoxes.length} válido(s) · ativo=${bfAssetId} · série=${chartSeries}`);

              const synthTicks = synthesizeTicksFromBoxes(bfBoxes);
              const baseTicks = incomingTicks.length > 0 ? incomingTicks : synthTicks;
              const targetRangePts = bfAssetId === activeAssetIdRef.current
                ? rangePoints
                : (getAssetTradeParams(bfAssetId).rangePoints || bfAssetSpec.tradeDefaults.rangePoints);

              if (targetState) {
                targetState.boxes = bfBoxes;
                targetState.currentPrice = lastPrice;
                targetState.cvd = Number(payload.data?.cvd) || lastBf.cvdAtClose;
                targetState.engine.loadBackfillBoxes(bfBoxes, lastPrice, targetState.cvd);
                targetState.sessionGaps = [...targetState.engine.getSessionGaps()];
                if (baseTicks.length > 0) {
                  // Preserva ticks ao vivo que já tenham chegado após o fim do último box do backfill
                  const lastBfTs = lastBf.timeEnd || lastBf.timeStart || 0;
                  const recentLive = targetState.allTicks.filter((t) => !String(t.id).startsWith('synth-') && !String(t.id).startsWith('mt5-bf-') && t.timestamp > lastBfTs);
                  targetState.allTicks = [...baseTicks, ...recentLive];

                  targetState.rangeEngine.setRangePoints(targetRangePts);
                  targetState.rangeEngine.initialize(targetState.allTicks[0].price, targetState.allTicks[0].timestamp);
                  for (const st of targetState.allTicks) {
                    const rr = targetState.rangeEngine.processTick(st);
                    if (rr.newBarClosed && rr.closedBoxes.length > 0) {
                      const allR = targetState.rangeEngine.getBoxes();
                      for (const cb of rr.closedBoxes) {
                        annotateActiveBar(cb, allR.slice(0, cb.index), config, `Range ${targetRangePts} pts`, targetState.rangeEngine.getRegimeMeter());
                      }
                    }
                  }
                  targetState.rangeBoxes = [...targetState.rangeEngine.getBoxes()];
                  targetState.rangeCurrentBox = targetState.rangeEngine.getCurrentBox();
                }
              }

              const isCurrent = bfAssetId === activeAssetIdRef.current;

              if (isCurrent) {
                if (targetState) {
                  engineRef.current = targetState.engine;
                  rangeEngineRef.current = targetState.rangeEngine;
                  timeEngineRef.current = targetState.timeEngine;
                }
                engineRef.current.loadBackfillBoxes(bfBoxes, lastPrice, Number(payload.data?.cvd) || lastBf.cvdAtClose);
                setBoxes(bfBoxes);
                setSessionGaps([...engineRef.current.getSessionGaps()]);
                setCurrentPrice(lastPrice);
                setCurrentBox(engineRef.current.getCurrentBox());
                if (Number.isFinite(Number(payload.data?.cvd))) setCvd(Number(payload.data.cvd));

                // Popula imediatamente o motor de Range e o buffer de ticks na escala ativa
                if (baseTicks.length > 0) {
                  allTicksRef.current = targetState ? targetState.allTicks : baseTicks;
                  const rEng = rangeEngineRef.current;
                  if (!targetState) {
                    rEng.setRangePoints(rangePoints);
                    rEng.initialize(baseTicks[0].price, baseTicks[0].timestamp);
                    for (const st of allTicksRef.current) {
                      const rr = rEng.processTick(st);
                      if (rr.newBarClosed && rr.closedBoxes.length > 0) {
                        const allR = rEng.getBoxes();
                        for (const cb of rr.closedBoxes) {
                          annotateActiveBar(cb, allR.slice(0, cb.index), config, `Range ${rangePoints} pts`, rEng.getRegimeMeter());
                        }
                      }
                    }
                  }
                  setRangeBoxes([...rEng.getBoxes()]);
                  setRangeCurrentBox(rEng.getCurrentBox());
                }
                setLatestToast({
                  id: `bf-${Date.now()}`,
                  type: 'INFO',
                  title: '📈 PREGÃO CARREGADO DA PONTE',
                  description: `${bfBoxes.length} boxes Renko de ${bfSym} (${payload.data?.tickSource === 'TICKS' ? 'tick real' : 'barras de 1 min'}), box de ${bfBoxPoints} pts. Gráfico parado para estudo.`,
                  timestamp: Date.now(),
                });
              }
            }

          } else if (payload.type === 'POSITIONS_CLOSED_CONFIRM') {
            const curActiveAsset = activeAssetRef.current;
            const closedSym = payload.data?.symbol;
            const closedSide = payload.data?.type;
            setOrders((prev) => {
              const updated = prev.map((o) => {
                if (o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT') return o;
                if (closedSide && closedSide !== 'ALL' && o.type !== closedSide) return o;
                if (closedSym && closedSym !== 'ALL' && !isSymbolForAsset(closedSym, curActiveAsset) && o.symbol !== closedSym) return o;
                return {
                  ...o,
                  status: 'CLOSED_MANUAL' as const,
                  exitPrice: currentPriceRef.current || o.entryPrice,
                  exitTimestamp: Date.now(),
                  exitTimeStr: new Date().toLocaleTimeString(),
                  exitReason: 'MANUAL' as const,
                };
              });
              try {
                OrderAuditService.saveIntradayOrders(updated, curActiveAsset.id);
              } catch { }
              return updated;
            });
            if (closedSide === 'BUY' || !closedSide || closedSide === 'ALL') {
              directionalRobots.buy.closeAllPositions?.(currentPriceRef.current, 'MANUAL');
              directionalRobots.buy.resetBook();
            }
            if (closedSide === 'SELL' || !closedSide || closedSide === 'ALL') {
              directionalRobots.sell.closeAllPositions?.(currentPriceRef.current, 'MANUAL');
              directionalRobots.sell.resetBook();
            }
            if (allDirectionalRobotsRef.current) {
              for (const r of Object.values(allDirectionalRobotsRef.current)) {
                if (!closedSide || closedSide === 'ALL' || r.direction === closedSide) {
                  r.closeAllPositions?.(currentPriceRef.current, 'MANUAL');
                  r.resetBook();
                }
              }
            }
            syncDirectionalSnapshots();

          } else if (payload.type === 'MT5_EQUITY_UPDATE') {

            setMt5State((prev) => ({

              ...prev,

              accountLogin: payload.data.accountLogin ?? prev.accountLogin,

              brokerCompany: payload.data.brokerCompany ?? prev.brokerCompany,

              session_type: payload.data?.session_type ?? prev.session_type,

              is_replay: payload.data?.is_replay ?? prev.is_replay,

              balance: payload.data.balance ?? prev.balance,

              equity: payload.data.equity ?? prev.equity,

              floatingProfit: payload.data.floatingProfit ?? prev.floatingProfit,

              margin: payload.data.margin ?? prev.margin,

              marginFree: payload.data.marginFree ?? prev.marginFree,

              deals: (() => {
                const incoming = Array.isArray(payload.data.deals) ? payload.data.deals : [];
                const existing = Array.isArray(prev.deals) ? prev.deals : [];
                if (incoming.length === 0) return existing;
                if (existing.length === 0) return incoming;
                const byTicket = new Map<number, any>();
                for (const d of existing) {
                  if (d && d.ticket !== undefined) byTicket.set(Number(d.ticket), d);
                }
                for (const d of incoming) {
                  if (d && d.ticket !== undefined) byTicket.set(Number(d.ticket), d);
                }
                return Array.from(byTicket.values()).sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
              })(),

              positions: payload.data.positions ?? prev.positions,

              pendingOrders: payload.data?.pendingOrders ?? prev.pendingOrders,

              varalConfig: payload.data?.varalConfig ?? prev.varalConfig,

              dayStats: payload.data?.dayStats ?? prev.dayStats,

              dayStatsBySymbol: payload.data?.dayStatsBySymbol ?? (prev as any).dayStatsBySymbol,

              ...(payload.data?.ordersBlocked !== undefined ? { bridgeOrdersBlocked: Boolean(payload.data.ordersBlocked) } : {}),
              ...(payload.data?.replayMode !== undefined ? { bridgeReplayMode: Boolean(payload.data.replayMode) } : {}),
              ...(payload.data?.travaAmbiente !== undefined ? { bridgeEnvLock: Boolean(payload.data.travaAmbiente) } : {}),
              ...(payload.data?.armed !== undefined ? { bridgeArmed: Boolean(payload.data.armed) } : {}),

            }));

            if (payload.data?.dayStats) {
              try {
                saasChannelRef.current?.postMessage({
                  type: 'MT5_DAY_STATS_SYNC',
                  dayStats: payload.data.dayStats,
                  dayStatsBySymbol: payload.data.dayStatsBySymbol,
                  balance: payload.data.balance,
                  equity: payload.data.equity,
                  floatingProfit: payload.data.floatingProfit,
                });
              } catch { }
            }

            // Sincroniza posições vivas a cada pulso de equity broadcast (atualiza boleta e caixas)
            // (Trava de isolamento: NUNCA injeta posições ao vivo do MT5 dentro de uma sessão de Replay!)
            if (Array.isArray(payload.data?.positions) && !isReplaying && !isReplayingRef.current) {
              setOrders((prev) => {
                const curActiveAsset = activeAssetRef.current;
                const curPrice = currentPriceRef.current;
                const livePositions: Array<{
                  ticket: number;
                  symbol: string;
                  type: 'BUY' | 'SELL';
                  volume: number;
                  priceOpen?: number;
                  price_open?: number;
                  priceCurrent?: number;
                  price_current?: number;
                  sl: number;
                  tp: number;
                  profit: number;
                  comment?: string;
                  magic?: number;
                  time?: number;
                }> = payload.data.positions;
                const dealsList: any[] = Array.isArray(payload.data?.deals) && payload.data.deals.length > 0
                  ? payload.data.deals
                  : (Array.isArray(mt5State.deals) ? mt5State.deals : []);

                const relevantLive = livePositions.filter((p) => isSymbolForAsset(p.symbol, curActiveAsset));
                const liveTicketSet = new Set(relevantLive.map((p) => p.ticket));

                let updated = prev.map((o) => {
                  if (!isOrderForAsset(o, curActiveAsset)) return o;
                  const isAlive = o.status === 'OPEN' || o.status === 'PENDING_LIMIT';
                  const isRecent = (Date.now() - o.timestamp < 15000);
                  const hasRealTicket = Boolean(o.ticket && o.ticket >= 1000000);

                  // Só encerra ordens que já possuíam ticket definitivo no MT5 e que de fato saíram do liveTicketSet.
                  // Ordens recém-disparadas ou aguardando vinculação não são prematuramente descartadas.
                  if (isAlive && !isRecent && hasRealTicket && !liveTicketSet.has(o.ticket!)) {
                    const exitDeal = dealsList.slice().reverse().find((d) =>
                      ((d.position_id && d.position_id === o.ticket) || d.order === o.ticket || d.ticket === o.ticket) &&
                      isSymbolForAsset(d.symbol, curActiveAsset)
                    );
                    const safeEntry = isPriceSaneForAsset(o.entryPrice, curActiveAsset) ? o.entryPrice : curActiveAsset.basePrice;
                    const rawExit = exitDeal && Number(exitDeal.price) > 0 ? Number(exitDeal.price) : curPrice;
                    const safeExit = isPriceSaneForAsset(rawExit, curActiveAsset) ? rawExit : safeEntry;
                    const ptsRes = isPriceSaneForAsset(safeExit, curActiveAsset) && isPriceSaneForAsset(safeEntry, curActiveAsset)
                      ? (o.type === 'BUY' ? (safeExit - safeEntry) : (safeEntry - safeExit))
                      : (o.pointsResult ?? 0);
                    const calculatedFin = pointsToBRL(ptsRes, o.remainingContracts || o.contracts || 1, curActiveAsset);
                    const finRes = exitDeal && Number.isFinite(exitDeal.profit) && exitDeal.profit !== 0
                      ? Number(exitDeal.profit)
                      : (Number.isFinite(calculatedFin) && calculatedFin !== 0 ? calculatedFin : (o.financialResult ?? 0));
                    const isWin = finRes >= 0;
                    return {
                      ...o,
                      status: (isWin ? 'CLOSED_PROFIT' : 'CLOSED_LOSS') as TradeOrder['status'],
                      exitPrice: safeExit,
                      exitTimestamp: Date.now(),
                      exitTimeStr: new Date().toLocaleTimeString(),
                      exitReason: (isWin ? 'TAKE_PROFIT' : 'STOP_LOSS') as TradeOrder['exitReason'],
                      pointsResult: Number.isFinite(ptsRes) ? ptsRes : 0,
                      financialResult: Number.isFinite(finRes) ? finRes : 0,
                    };
                  }
                  // Descarta ordens locais abertas sem ticket apenas se foram disparadas para o MT5 (isRealMT5)
                  // e passaram mais de 60 segundos sem confirmação do terminal (rejeitadas pela corretora).
                  // Ordens puramente simuladas / paper jamais são descartadas aqui.
                  if (o.isRealMT5 && o.status === 'OPEN' && (!o.ticket || o.ticket < 1000000) && (Date.now() - o.timestamp > 60000)) {
                    const safeExit = isPriceSaneForAsset(curPrice, curActiveAsset) ? curPrice : (isPriceSaneForAsset(o.entryPrice, curActiveAsset) ? o.entryPrice : curActiveAsset.basePrice);
                    return {
                      ...o,
                      status: 'CLOSED_LOSS' as TradeOrder['status'],
                      exitPrice: safeExit,
                      exitTimestamp: Date.now(),
                      exitTimeStr: new Date().toLocaleTimeString(),
                      exitReason: 'STOP_LOSS' as const,
                    };
                  }
                  return o;
                });

                for (const pos of relevantLive) {
                  let existingIdx = updated.findIndex((o) => o.ticket === pos.ticket);
                  if (existingIdx >= 0 && updated[existingIdx].status !== 'OPEN' && updated[existingIdx].status !== 'PENDING_LIMIT') {
                    continue;
                  }
                  if (existingIdx < 0) {
                    existingIdx = updated.findIndex(
                      (o) => (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') &&
                        (!o.ticket || o.ticket < 1000000) &&
                        o.type === pos.type &&
                        isOrderForAsset(o, curActiveAsset)
                    );
                  }

                  const openPrice = Number(pos.priceOpen ?? pos.price_open ?? 0);
                  const posCurPrice = Number(pos.priceCurrent ?? pos.price_current ?? curPrice);
                  const posSl = Number(pos.sl ?? 0);
                  const posTp = Number(pos.tp ?? 0);
                  const posProfit = Number(pos.profit ?? 0);
                  const isBuy = pos.type === 'BUY';
                  const saneOpen = isPriceSaneForAsset(openPrice, curActiveAsset) ? openPrice : (isPriceSaneForAsset(curPrice, curActiveAsset) ? curPrice : curActiveAsset.basePrice);
                  const saneCur = isPriceSaneForAsset(posCurPrice, curActiveAsset) ? posCurPrice : saneOpen;
                  const pnlPts = isBuy ? (saneCur - saneOpen) : (saneOpen - saneCur);

                  const isHedgeEA = ALL_DIRECTIONAL_MAGICS.has(Number(pos.magic) || 0);
                  const fallbackSl = isHedgeEA ? (isBuy ? saneOpen - 100 : saneOpen + 100) : 0;
                  const fallbackTp = isHedgeEA ? (isBuy ? saneOpen + 50 : saneOpen - 50) : 0;

                  if (existingIdx >= 0) {
                    updated[existingIdx] = {
                      ...updated[existingIdx],
                      ticket: pos.ticket,
                      symbol: pos.symbol || updated[existingIdx].symbol || chartSymbolFor(curActiveAsset),
                      source: 'MT5_LIVE',
                      isRealMT5: true,
                      entryPrice: isPriceSaneForAsset(openPrice, curActiveAsset) ? openPrice : updated[existingIdx].entryPrice,
                      contracts: pos.volume,
                      remainingContracts: pos.volume,
                      status: 'OPEN',
                      stopLoss: posSl > 0 ? posSl : (updated[existingIdx].stopLoss > 0 ? updated[existingIdx].stopLoss : fallbackSl),
                      takeProfit: posTp > 0 ? posTp : (updated[existingIdx].takeProfit > 0 ? updated[existingIdx].takeProfit : fallbackTp),
                      pointsResult: Number.isFinite(pnlPts) ? pnlPts : 0,
                      financialResult: Number.isFinite(posProfit) ? posProfit : 0,
                    };
                  } else {
                    const posTsMs = pos.time ? (Number(pos.time) > 1e12 ? Number(pos.time) : Number(pos.time) * 1000) : Date.now();
                    const newOrd: TradeOrder = {
                      id: `mt5-${pos.ticket}`,
                      ticket: pos.ticket,
                      symbol: pos.symbol || chartSymbolFor(curActiveAsset),
                      timestamp: posTsMs,
                      timeStr: new Date(posTsMs).toLocaleTimeString(),
                      type: pos.type,
                      role: String(pos.comment || '').toLowerCase().includes('pyr') ? 'PYRAMID' : 'MAIN',
                      entryPrice: saneOpen,
                      contracts: pos.volume,
                      remainingContracts: pos.volume,
                      status: 'OPEN',
                      source: 'MT5_LIVE',
                      magicNumber: pos.magic,
                      session_type: (pos as any).session_type || (payload.data?.session_type as any) || 'DEMO',
                      is_replay: Boolean((pos as any).is_replay ?? payload.data?.is_replay ?? false),
                      stopLoss: posSl > 0 ? posSl : fallbackSl,
                      takeProfit: posTp > 0 ? posTp : fallbackTp,
                      triggerReason: 'Execução MT5 Terminal',
                      isRealMT5: true,
                      pointsResult: Number.isFinite(pnlPts) ? pnlPts : 0,
                      financialResult: Number.isFinite(posProfit) ? posProfit : 0,
                    };
                    updated = [newOrd, ...updated];
                  }
                }
                return updated;
              });
            }

          } else if (payload.type === 'LOCAL_PREGOES_LIST') {
            const raw = payload.data;
            const listaPonte: LocalPregao[] = Array.isArray(raw)
              ? raw
              : (raw?.symbols && raw.symbols[chartSymbolFor(asset)])
                ? raw.symbols[chartSymbolFor(asset)]
                : (raw?.symbols ? (Object.values(raw.symbols).flat() as LocalPregao[]) : []);

            if (listaPonte.length > 0) {
              setLocalPregoes((atual) => mesclarPregoes(atual, listaPonte));
            }
          } else if (payload.type === 'BACKTEST_RESULT') {

            setIsBacktestingReal(false);

            if (payload.status === 'DONE') {

              setRealBacktestResult(payload.data);

              setLatestToast({

                id: `bt-done-${Date.now()}`,

                type: 'BUY',

                title: '✅ BACKTEST CONCLUÍDO!',

                description: `Pregão ${payload.data.date}: ${payload.data.total_ops ?? payload.data.totalTrades} trades, Win Rate ${payload.data.win_rate ?? payload.data.winRate}%, Resultado: R$ ${(payload.data.pnl ?? payload.data.pnlBrl)?.toFixed(2) ?? '0.00'}`,

                timestamp: Date.now(),

              });

            } else {

              setLatestToast({

                id: `bt-err-${Date.now()}`,

                type: 'SELL',

                title: '❌ ERRO NO BACKTEST',

                description: payload.error || 'Falha ao processar ticks do pregão no MT5.',

                timestamp: Date.now(),

              });

            }

          } else if (payload.type === 'RISK_LOCK_RESET_OK') {

            setLatestToast({
              id: `risk-reset-ack-${Date.now()}`,
              type: 'INFO',
              title: '✅ EA DESBLOQUEADO (TRAVA RESETADA)',
              description: 'A ponte MT5 confirmou a liberação dos limites de perda. Novos sinais voltam a ser operados.',
              timestamp: Date.now(),
            });

          } else if (payload.type === 'SIGNAL_GENERATED') {
            const sym = String(payload.symbol || '');
            const data = payload.data || {};
            const assetKey: MultiRobotId = sym.includes('WDO') ? 'WDO' : (sym.includes('BIT') ? 'BIT' : 'WIN');
            const signalAssetId = assetKey === 'BIT' ? 'BTCBR' : assetKey;
            setMultiRobotSignals((prev) => ({
              ...prev,
              [sym]: {
                symbol: sym,
                assetKey,
                signal: data.signal,
                reason: data.reason || '',
                price: Number(data.price) || 0,
                boxIndex: Number(data.boxIndex) || 0,
                timestamp: Number(data.timestamp) || Date.now(),
              },
            }));

            // Despacha o sinal gerado diretamente para os Robôs Hedge SOMENTE quando o sinal
            // pertence ao ativo atualmente focado nos robôs (evita enviar SL de WDO em WIN!).
            const sigType = data.signal as 'BUY' | 'SELL';
            const isMatchingAsset = signalAssetId === activeAssetIdRef.current;
            const isOutsideTradingWindow = config.tradingHoursEnabled && !isWithinTradingWindow(Number(data.timestamp) || Date.now(), config);
            if (isMatchingAsset && sigType && data.price && !isReplayingRef.current && !isOutsideTradingWindow) {
              const bRes = directionalRobots.buy.onSignal(sigType, Number(data.boxIndex) || 0, Number(data.price));
              const sRes = directionalRobots.sell.onSignal(sigType, Number(data.boxIndex) || 0, Number(data.price));

              const activeHedgeRobot = sigType === 'BUY' ? directionalRobots.buy : directionalRobots.sell;
              const activeHedgeRes = sigType === 'BUY' ? bRes : sRes;
              if (!activeHedgeRobot.paused && activeHedgeRes.intent) {
                const int = activeHedgeRes.intent;
                const isLiveExec = activeHedgeRobot.executionMode === 'LIVE';
                const newDirOrder: TradeOrder = {
                  id: int.id,
                  symbol: int.symbol,
                  timestamp: int.createdAt,
                  timeStr: new Date(int.createdAt).toTimeString().split(' ')[0],
                  fillTimestamp: int.createdAt,
                  fillTimeStr: new Date(int.createdAt).toTimeString().split(' ')[0],
                  type: int.direction,
                  role: 'MAIN',
                  entryPrice: int.entryPrice,
                  contracts: int.contracts,
                  remainingContracts: int.contracts,
                  stopLoss: int.stopLoss,
                  takeProfit: int.takeProfit,
                  status: 'OPEN',
                  source: isLiveExec ? 'MT5_LIVE' : 'ROBOT_EA',
                  magicNumber: int.magic,
                  triggerReason: `Robô ${int.magic === 100001 ? 'RoboCompra' : 'RoboVenda'} (magic ${int.magic})`,
                  isRealMT5: isLiveExec,
                };
                setOrders((prev) => [newDirOrder, ...prev]);
              }
              syncDirectionalSnapshots();

              // Piso seguro de Stop Loss por ativo (espelho de ASSET_MIN_STOPS no backend)
              const minSlForSym = assetKey === 'WDO' ? 0.5 : (assetKey === 'BIT' ? 250 : 50);
              const clampSlForSym = (rawSl?: number) => {
                const v = Number(rawSl || 0);
                if (v <= 0) return assetKey === 'WDO' ? 5 : (assetKey === 'BIT' ? 250 : 100);
                return Math.max(v, minSlForSym);
              };

              // Disparo imediato da ordem para a Demo XP se o robô direcional estiver ATIVO e em modo LIVE (e NUNCA durante replay)
              if (!isReplaying && !isReplayingRef.current && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                if (sigType === 'BUY' && !directionalRobots.buy.paused && directionalRobots.buy.executionMode === 'LIVE' && bRes.intent) {
                  wsRef.current.send(JSON.stringify({
                    action: 'ORDER_SEND',
                    symbol: sym || config.symbol || (asset.activeContract || asset.primarySymbol),
                    type: 'BUY',
                    contracts: bRes.intent.contracts || config.contracts || 1,
                    sl: clampSlForSym(directionalRobots.buy.config.stopLossPoints),
                    tp: directionalRobots.buy.config.takeProfitPoints || (assetKey === 'WDO' ? 10 : 50),
                    magic: 100001,
                    comment: `RCOMP_${sym}`.substring(0, 24),
                  }));
                } else if (sigType === 'SELL' && !directionalRobots.sell.paused && directionalRobots.sell.executionMode === 'LIVE' && sRes.intent) {
                  wsRef.current.send(JSON.stringify({
                    action: 'ORDER_SEND',
                    symbol: sym || config.symbol || (asset.activeContract || asset.primarySymbol),
                    type: 'SELL',
                    contracts: sRes.intent.contracts || config.contracts || 1,
                    sl: clampSlForSym(directionalRobots.sell.config.stopLossPoints),
                    tp: directionalRobots.sell.config.takeProfitPoints || (assetKey === 'WDO' ? 10 : 50),
                    magic: 100002,
                    comment: `RVEND_${sym}`.substring(0, 24),
                  }));
                }

                if (bRes.closed.length > 0 && directionalRobots.buy.executionMode === 'LIVE') {
                  wsRef.current.send(JSON.stringify({
                    action: 'CLOSE_POSITIONS',
                    symbol: sym || config.symbol || (asset.activeContract || asset.primarySymbol),
                    type: 'BUY',
                    robotMagic: 100001,
                    magic: 100001,
                  }));
                }
                if (sRes.closed.length > 0 && directionalRobots.sell.executionMode === 'LIVE') {
                  wsRef.current.send(JSON.stringify({
                    action: 'CLOSE_POSITIONS',
                    symbol: sym || config.symbol || (asset.activeContract || asset.primarySymbol),
                    type: 'SELL',
                    robotMagic: 100002,
                    magic: 100002,
                  }));
                }
              }
            }
          }

        } catch {

          // Erro de parse ignorado

        }

      };



      socket.onerror = () => {
        if (wsRef.current !== socket) return;
        const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
        const msg = isHttps
          ? `Ambiente HTTPS (AI Studio / Nuvem): os navegadores bloqueiam comunicação direta com o MT5 local do seu computador (Mixed Content). No AI Studio, utilize o modo Replay ou acesse http://localhost:3000 no seu PC para feed ao vivo!`
          : `Não foi possível conectar em ${wsUrl}. Certifique-se de executar 'iniciar_ponte.bat' no seu PC.`;

        addConnectionLog('ERROR', 'WEBSOCKET', `Falha de conexão com ${wsUrl}`, { details: msg });

        setMt5State({
          status: 'ERROR',
          lastError: msg,
        });

        setLatestToast({
          id: `mt5-err-${Date.now()}`,
          type: 'SELL',
          title: isHttps ? 'MT5 LOCAL INDISPONÍVEL NA NUVEM' : 'FALHA NA CONEXÃO COM O MT5',
          description: msg,
          timestamp: Date.now(),
        });
      };

      socket.onclose = (event) => {
        if (wsRef.current !== socket) return;
        wsRef.current = null;
        marketHistoryService.dispose();
        setConnDisconnectCount((c) => c + 1);
        setCurrentLatency(null);

        const codeMap: Record<number, string> = {
          1000: 'Normal Closure (Fechamento Normal)',
          1001: 'Going Away (Navegador Fechou ou Atualizou)',
          1006: 'Abnormal Closure (Fechamento Anormal - timeout TCP, processo Python caiu ou conexão abortada pela rede/firewall)',
          1011: 'Internal Server Error (Erro Interno no Python)',
          4001: 'Token Recusado',
        };
        const friendlyDesc = codeMap[event.code] || 'Código não documentado';

        addConnectionLog(
          'ERROR',
          'WEBSOCKET',
          `Conexão WebSocket com o MT5 encerrada! Código: ${event.code} (${friendlyDesc})`,
          {
            code: event.code,
            reason: event.reason || friendlyDesc,
            details: `A ponte em ${wsUrl} foi desconectada. A reconexão automática tentará restabelecer em instantes.`,
          }
        );

        if (event && event.code === 4001) {
          syncBridgeTokenWithServer().catch(() => { });
        }
        setMt5State((prev) => ({ ...prev, status: 'DISCONNECTED', bridgeAuthOk: undefined, bridgeArmed: undefined, bridgeLegacy: undefined }));
      };

    } catch {

      setMt5State({ status: 'ERROR', lastError: 'Falha ao instanciar WebSocket.' });

      // idem Ciclo 12: erro de boot da ponte não liga o SIM por conta própria

    }

  }, [asset]);



  // Sincronização sob demanda da aba Curva de Patrimônio com o MT5

  useEffect(() => {

    if (activeTab === 'equity' && mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {

      wsRef.current.send(JSON.stringify({ action: 'GET_MT5_EQUITY', limit: 1000, days: 30 }));

    }

  }, [activeTab, mt5State.status]);



  // RECONEXÃO CONTÍNUA COM O MT5 COM EXPONENTIAL BACKOFF E JITTER:
  // Evita rajadas de conexões que sobrecarregam a porta 8765 (gerando quedas repetidas).
  // Intervalo inicial de ~2.0s, escalando até no máximo 15s com jitter de ±400ms.
  const reconnectAttemptsRef = useRef(0);

  useEffect(() => {
    if (userDisconnectedRef.current) {
      reconnectAttemptsRef.current = 0;
      return;
    }
    if (mt5State.status === 'CONNECTED') {
      reconnectAttemptsRef.current = 0;
      return;
    }
    if (mt5State.status === 'CONNECTING') return;

    const attempts = reconnectAttemptsRef.current;
    // Backoff exponencial: 2.0s, 3.5s, 6.0s, 10.0s até o teto de 15.0s
    const baseDelay = Math.min(15000, 2000 * Math.pow(1.6, Math.min(attempts, 5)));
    const jitter = Math.floor(Math.random() * 800) - 400; // ±400ms de dispersão
    const delay = Math.max(1500, Math.round(baseDelay + jitter));

    const timer = setTimeout(() => {
      if (!userDisconnectedRef.current && (mt5State.status === 'DISCONNECTED' || mt5State.status === 'ERROR')) {
        reconnectAttemptsRef.current += 1;
        addConnectionLog(
          'INFO',
          'RECONNECT',
          `Tentativa de reconexão #${reconnectAttemptsRef.current} à ponte (após espera de ${(delay / 1000).toFixed(1)}s com backoff)...`
        );
        toggleMT5ConnectRef.current?.('CONNECT', true);
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [mt5State.status, addConnectionLog]);



  // Robô ligado/desligado no app decide se a ponte pode ABRIR posição (arm/disarm).

  // Saídas nunca dependem disso: você sempre pode zerar a conta pelo terminal.

  useEffect(() => {

    if (mt5State.status !== 'CONNECTED' || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

    if (isRemoteArmSyncRef.current) {
      isRemoteArmSyncRef.current = false;
      return;
    }

    try {

      wsRef.current.send(JSON.stringify({ action: config.active ? 'ARM' : 'DISARM' }));

    } catch {

      // conexão caindo: o onclose limpa o estado

    }

  }, [config.active]);



  // Fase A — banco de dados único. A boleta e o painel de Ajustes editam a ESTRATÉGIA ATIVA ao

  // vivo: cada patch de campo de estratégia é gravado de volta na biblioteca (upsert pelo id) e o

  // config ativo volta como VISÃO MATERIALIZADA (estratégia + runtime). Patch de runtime (shadowRobot,

  // host, porta, active) fica só no config. Robô, script Python e saídas leem o config materializado.

  const patchActiveStrategy = (patch: Partial<AutomationConfig>, isRemoteSync?: boolean) => {
    // Salva parâmetros operacionais no storage específico do ativo atual
    const tradeKeys = [
      'boxPoints',
      'stopLossPoints',
      'takeProfitPoints',
      'partialPoints',
      'breakevenOffsetPoints',
      'trailingDistancePoints',
      'breakevenTriggerPoints',
      'breakevenLockPoints',
      'minDeltaThreshold',
      'contracts',
      'rangePoints',
    ];
    const tradePatch: Record<string, unknown> = {};
    for (const k of tradeKeys) {
      if (k in patch) tradePatch[k] = (patch as Record<string, unknown>)[k];
    }
    if (Object.keys(tradePatch).length > 0) {
      saveAssetTradeParams(asset.id, tradePatch as Partial<AssetTradeDefaults>);
    }

    if (!isRemoteSync && patch.boxPoints !== undefined) {
      try {
        saasChannelRef.current?.postMessage({
          type: 'BOX_POINTS_SYNC',
          boxPoints: patch.boxPoints,
          assetId: asset.id,
          symbol: chartSymbolFor(asset),
        });
      } catch { }
    }

    if (!isRemoteSync && patch.boxPoints !== undefined && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        action: 'SET_BOX_POINTS',
        boxPoints: patch.boxPoints,
        assetId: asset.id,
        symbol: chartSymbolFor(asset),
      }));
    }

    setConfig((prev) => {
      const { strategy } = StrategyLibraryService.ensureActiveStrategy(prev);
      const { operational, runtime } = splitStrategyPatch(patch);
      let updatedStrategy = strategy;
      if (Object.keys(operational).length > 0) {
        const saved = StrategyLibraryService.updateStrategyConfig(strategy.id, operational);
        if (saved) updatedStrategy = saved;
      }
      const nextConfig = StrategyLibraryService.resolveOperational(updatedStrategy, { ...prev, ...runtime, ...operational, ...patch });
      const finalConfig: AutomationConfig = { ...nextConfig, ...patch };
      EaConfigService.saveConfig(finalConfig);
      const aKey = toAssetKey(asset.id || finalConfig.symbol);
      EaConfigService.saveConfigForAsset(aKey, finalConfig);
      setConfigsByAsset((prevMap) => ({ ...prevMap, [aKey]: finalConfig }));

      // Espelha alterações de SL/TP/Lote/BE/TS feitas na Boleta ou Motor de volta na linha do Robô Mãe
      if (
        patch.contracts !== undefined ||
        patch.stopLossPoints !== undefined ||
        patch.takeProfitPoints !== undefined ||
        patch.breakevenTriggerPoints !== undefined ||
        patch.breakevenOffsetPoints !== undefined ||
        patch.trailingActivationPoints !== undefined ||
        patch.trailingDistancePoints !== undefined ||
        patch.boxPoints !== undefined
      ) {
        setAssetStrategies((prevStrats) => {
          const curList = prevStrats[aKey] || [];
          const nextList = curList.map((s) => {
            if (!(s.magic === 102030 || s.id.includes('mother'))) return s;
            return {
              ...s,
              customParams: {
                ...(s.customParams || {}),
                ...(patch.contracts !== undefined ? { contracts: patch.contracts } : {}),
                ...(patch.stopLossPoints !== undefined ? { stopLossPoints: patch.stopLossPoints } : {}),
                ...(patch.takeProfitPoints !== undefined ? { takeProfitPoints: patch.takeProfitPoints } : {}),
                ...(patch.breakevenTriggerPoints !== undefined ? { breakevenTriggerPoints: patch.breakevenTriggerPoints } : {}),
                ...(patch.breakevenOffsetPoints !== undefined ? { breakevenOffsetPoints: patch.breakevenOffsetPoints } : {}),
                ...(patch.trailingActivationPoints !== undefined ? { trailingActivationPoints: patch.trailingActivationPoints } : {}),
                ...(patch.trailingDistancePoints !== undefined ? { trailingDistancePoints: patch.trailingDistancePoints } : {}),
                ...(patch.boxPoints !== undefined ? { boxPoints: patch.boxPoints } : {}),
              },
            };
          });
          return { ...prevStrats, [aKey]: nextList };
        });
      }

      // Envia SYNC_EA_CONFIG imediato à ponte sempre que parâmetros operacionais mudarem
      if (!isRemoteSync && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          const syncPayload = JSON.parse(EaConfigService.buildBridgeSyncMessage(finalConfig));
          syncPayload.assetKey = aKey;
          syncPayload.symbol = chartSymbolFor(asset);
          wsRef.current.send(JSON.stringify(syncPayload));
        } catch { }
      }
      return finalConfig;
    });
  };

  // Mesma funil para a boleta e para o `onPatchShadowConfig` (o patch de sombra é runtime e fica só no config).
  const handleBoletaConfigPatch = patchActiveStrategy;



  // Envio manual de ordem (boleta rápida da tela) com suporte à Pirâmide & Confluência

  const handleManualOrder = (type: 'BUY' | 'SELL') => {

    const entryPrice = currentPrice;

    const ticket = Math.floor(100000 + Math.random() * 900000);



    // Pirâmide & Confluência E Acumulação C/V: a ordem manual segue a regra da estratégia.
    // Na C/V não existe alvo nem stop — a saída é o sinal oposto. Sem isso, disparar pela boleta
    // faz a ordem nascer com o SL/TP da tela, exatamente o que o operador pediu para não ter.
    if (config.strategyMode === 'PYRAMID_FLOW_CONFLUENCE' || config.strategyMode === 'SIGNAL_STACK') {
      const isStackManual = config.strategyMode === 'SIGNAL_STACK';

      const activeSameDir = orders.filter((o) => o.status === 'OPEN' && o.type === type);



      // Hedge: a entrada manual NÃO zera mais o lado oposto. Compras e vendas convivem no livro

      // (cada perna com seu papel mãe/pirâmide); a forma de zerar essas ordens será definida a

      // seguir — por enquanto os botões por lado da boleta e o ZERAR geral decidem o destino.



      const hasMother = activeSameDir.some((o) => o.role === 'MAIN');

      const role: 'MAIN' | 'PYRAMID' = hasMother ? 'PYRAMID' : 'MAIN';

      const pyrCount = activeSameDir.filter((o) => o.role === 'PYRAMID').length;

      const pyrLevel = pyrCount + 1;

      const contracts = role === 'MAIN' ? config.contracts || 1 : config.pyramidContracts || 1;

      // A boleta é a BASE: ordem MANUAL disparada aqui obedece o Alvo/Stop escritos na própria

      // boleta (antes o código zerava os dois na Pirâmide — a ordem era enviada e NUNCA

      // executava por preço). Alvo 0 na mãe = surfe até a reversão, design do modo 10R; na

      // pirâmide, Alvo 0 cai no alvo da estratégia (pyramidTpPoints) para não virar ordem sem destino.

      const tpPts = isStackManual

        ? 0

        : config.takeProfitPoints > 0

          ? config.takeProfitPoints

          : role === 'PYRAMID'

            ? config.pyramidTpPoints || 50

            : 0;

      const tp = tpPts > 0 ? (type === 'BUY' ? entryPrice + tpPts : entryPrice - tpPts) : 0;

      const slPts = isStackManual ? 0 : config.stopLossPoints > 0 ? config.stopLossPoints : 0;

      const sl = slPts > 0 ? (type === 'BUY' ? entryPrice - slPts : entryPrice + slPts) : 0;



      const orderTitle =

        role === 'MAIN'

          ? `Ordem Mãe de ${type === 'BUY' ? 'COMPRA' : 'VENDA'} (${tp > 0 ? `Alvo +${tpPts}p` : 'Surfe'})`

          : `Pirâmide #${pyrLevel} de ${type === 'BUY' ? 'COMPRA' : 'VENDA'} (Alvo +${tpPts}p)`;

      const orderDetails =

        `Entrada manual a ${entryPrice} pts (${contracts}ct). ` +

        (tp > 0 ? `Alvo TP: ${tp} pts. ` : 'Sem TP fixo (surfe até a reversão). ') +

        (sl > 0 ? `Stop: ${sl} pts.` : 'Sem stop fixo (saída na virada do fluxo).');



      const manEvt = OrderAuditService.createEvent(

        'ORDER_DISPATCHED',

        orderTitle,

        orderDetails,

        entryPrice,

        contracts

      );



      const newOrder: TradeOrder = {

        id: `manual-${Date.now()}`,

        ticket,
        symbol: config.symbol || (asset.activeContract || asset.primarySymbol),

        timestamp: Date.now(),

        timeStr: new Date().toTimeString().split(' ')[0],

        type,

        role,

        pyramidLevel: role === 'PYRAMID' ? pyrLevel : undefined,

        entryPrice,

        contracts,

        stopLoss: sl,

        takeProfit: tp,

        status: 'OPEN',

        source: mt5State.status === 'CONNECTED' ? 'MT5_LIVE' : 'MANUAL',

        // Boleta manual carrega o magic MANUAL: a ponte isola essas posições das saídas

        // automáticas do robô (inversão/zeragem de horário nunca encostam nelas).

        magicNumber: MANUAL_ORDER_MAGIC,

        session_type: (isReplaying || isReplayingRef.current || isSimulating) ? 'REPLAY' : 'DEMO',

        is_replay: Boolean(isReplaying || isReplayingRef.current || isSimulating),

        triggerReason:

          role === 'MAIN'

            ? tp > 0

              ? `Boleta Rápida · Mãe com Alvo +${tpPts}p`

              : 'Boleta Rápida · Ordem Mãe de Surfe'

            : `Boleta Rápida · Pirâmide #${pyrLevel} (Alvo +${tpPts}p)`,

        isRealMT5: mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current,

        auditTrail: [manEvt],

      };



      setOrders((prev) => [newOrder, ...prev]);



      setLatestToast({

        id: newOrder.id,

        type,

        title:

          role === 'MAIN'

            ? `🟢 ORDEM MÃE ${type} EXECUTADA`

            : `🔺 PIRÂMIDE #${pyrLevel} ${type} EXECUTADA`,

        chartOnly: true,

        description:

          role === 'MAIN'

            ? `Entrada: ${entryPrice.toLocaleString('pt-BR')} pts · ${tp > 0 ? `Alvo TP: ${tp.toLocaleString('pt-BR')} pts (+${tpPts}p)` : 'Surfe até reversão'}${sl > 0 ? ` · Stop: ${sl.toLocaleString('pt-BR')} pts` : ''}`

            : `Entrada: ${entryPrice.toLocaleString('pt-BR')} pts · Alvo TP: ${tp.toLocaleString('pt-BR')} pts (+${tpPts}p)${sl > 0 ? ` · Stop: ${sl.toLocaleString('pt-BR')} pts` : ''}`,

        timestamp: Date.now(),

      });



      if (!isReplaying && !isReplayingRef.current && mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {

        wsRef.current.send(

          JSON.stringify({

            action: 'ORDER_SEND',

            symbol: config.symbol || (asset.activeContract || asset.primarySymbol),

            type,

            contracts,

            // Distâncias em PONTOS como na boleta do modo Reteste: a ponte converte em preços

            // absolutos sobre a execução real (sl/tp 0 = ordem "limpa" na corretora).

            sl: slPts,

            tp: tpPts,

            comment: role === 'MAIN' ? 'MAE_SURFE' : `PIR_${pyrLevel}`,

            magic: MANUAL_ORDER_MAGIC,

          })

        );

      }

      return;

    }



    const sl = type === 'BUY' ? entryPrice - config.stopLossPoints : entryPrice + config.stopLossPoints;

    const tp = type === 'BUY' ? entryPrice + config.takeProfitPoints : entryPrice - config.takeProfitPoints;



    const manEvt = OrderAuditService.createEvent(

      'ORDER_DISPATCHED',

      `Ordem Manual de ${type === 'BUY' ? 'COMPRA' : 'VENDA'} Enviada`,

      `Boleta manual rápida disparada a ${entryPrice} pts (${config.contracts} contrato(s)). SL: ${sl} pts | TP: ${tp} pts.`,

      entryPrice,

      config.contracts

    );



    const newOrder: TradeOrder = {

      id: `manual-${Date.now()}`,

      ticket,
      symbol: config.symbol || (asset.activeContract || asset.primarySymbol),

      timestamp: Date.now(),

      timeStr: new Date().toTimeString().split(' ')[0],

      type,

      entryPrice,

      contracts: config.contracts,

      stopLoss: sl,

      takeProfit: tp,

      status: 'OPEN',

      source: mt5State.status === 'CONNECTED' ? 'MT5_LIVE' : 'MANUAL',

      magicNumber: MANUAL_ORDER_MAGIC,

      session_type: (isReplaying || isReplayingRef.current || isSimulating) ? 'REPLAY' : 'DEMO',

      is_replay: Boolean(isReplaying || isReplayingRef.current || isSimulating),

      triggerReason: `Disparo Manual via Terminal (${config.contracts} ctros)`,

      isRealMT5: mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current,

      auditTrail: [manEvt],

    };



    setOrders((prev) => [newOrder, ...prev]);



    setLatestToast({

      id: newOrder.id,

      type,

      title: `ORDEM ${type === 'BUY' ? 'COMPRA' : 'VENDA'} MANUAL ENVIADA`,

      chartOnly: true,

      description: `Entrada: ${entryPrice.toLocaleString('pt-BR')} pts · SL: ${sl} · TP: ${tp}`,

      timestamp: Date.now(),

    });



    // Se conectado ao MT5 Live e NÃO em replay, envia para execução real

    if (!isReplaying && !isReplayingRef.current && mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {

      wsRef.current.send(

        JSON.stringify({

          action: 'ORDER_SEND',

          symbol: config.symbol || (asset.activeContract || asset.primarySymbol),

          type,

          contracts: config.contracts,

          sl: config.stopLossPoints,

          tp: config.takeProfitPoints,

          comment: 'Manual Web Terminal',

          magic: MANUAL_ORDER_MAGIC,

        })

      );

    }

  };



  // Executar demonstração ao vivo da estratégia da pirâmide (Ordem Mãe + Pirâmides com alvo +50p)

  const handleExecutePyramidDemo = useCallback(() => {

    const basePrice = Math.round(currentPrice / 50) * 50;

    const motherPrice = basePrice - 50;

    const pyr1Price = basePrice;

    const now = Date.now();



    const demoMother: TradeOrder = {

      id: `ord-mother-${now}`,

      ticket: Math.floor(840000 + Math.random() * 9000),

      role: 'MAIN',

      timestamp: now - 180000,

      timeStr: new Date(now - 180000).toTimeString().split(' ')[0],

      type: 'BUY',

      entryPrice: motherPrice,

      contracts: config.contracts || 1,

      remainingContracts: config.contracts || 1,

      stopLoss: 0,

      takeProfit: 0,

      status: 'OPEN',

      source: 'ROBOT_EA',

      magicNumber: mainRobotMagic(config),

      triggerReason: 'Virada de Fluxo Heikin-Ashi (Verde) · Ordem Mãe de Surfe',

      auditTrail: [

        OrderAuditService.createEvent(

          'ORDER_DISPATCHED',

          'Ordem Mãe de Surfe Executada',

          `Entrada em ${motherPrice} pts (1 contrato). Sem TP fixo (surfe contínuo até reversão) e sem SL fixo em pontos.`,

          motherPrice,

          config.contracts || 1

        ),

      ],

    };



    const demoPyr1: TradeOrder = {

      id: `ord-pyr-1-${now}`,

      ticket: Math.floor(840000 + Math.random() * 9000),

      role: 'PYRAMID',

      pyramidLevel: 1,

      timestamp: now - 60000,

      timeStr: new Date(now - 60000).toTimeString().split(' ')[0],

      type: 'BUY',

      entryPrice: pyr1Price,

      contracts: config.pyramidContracts || 1,

      remainingContracts: config.pyramidContracts || 1,

      stopLoss: 0,

      takeProfit: pyr1Price + (config.pyramidTpPoints || 50),

      status: 'OPEN',

      source: 'ROBOT_EA',

      magicNumber: mainRobotMagic(config),

      triggerReason: `Fechamento Box ${renkoScaleLabel(config.boxPoints, asset)} Verde · Pirâmide #1 (Alvo: +${config.pyramidTpPoints || 50}p)`,

      auditTrail: [

        OrderAuditService.createEvent(

          'ORDER_DISPATCHED',

          'Pirâmide #1 Disparada',

          `Entrada em ${pyr1Price} pts com alvo de +50 pontos (TP: ${pyr1Price + 50} pts).`,

          pyr1Price,

          config.pyramidContracts || 1

        ),

      ],

    };



    setOrders((prev) => {

      const closed = prev.filter((o) => o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT');

      const updated = [demoMother, demoPyr1, ...closed];

      OrderAuditService.saveIntradayOrders(updated, asset.id);

      return updated;

    });



    setIsSimulating(true);



    setLatestToast({

      id: `toast-pyr-${now}`,

      type: 'BUY',

      title: '🎯 ESTRATÉGIA PIRÂMIDE EXECUTANDO!',

      description: `Ordem Mãe @ ${motherPrice} pts (surfe) + Pirâmide #1 @ ${pyr1Price} pts (Alvo TP +50p: ${pyr1Price + 50} pts).`,

      chartOnly: true,

      timestamp: now,

    });

  }, [currentPrice, config]);



  // Zerar posições e ordens abertas. COM LADO é o início do hedge: 'BUY' zera só compras, 'SELL' só
  // vendas. SEM LADO zera tudo (compras, vendas e ordens pendentes do ativo).
  const handleClosePositions = (side?: 'BUY' | 'SELL') => {
    const curSym = config.symbol || (asset.activeContract || asset.primarySymbol);
    const targets = orders.filter((o) =>
      (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') &&
      (!side || o.type === side) &&
      isOrderForAsset(o, asset)
    );

    if (targets.length > 0) {
      setOrders((prev) => {
        const updated = prev.map((o) => {
          if (o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT') return o;
          if (side && o.type !== side) return o;
          if (!isOrderForAsset(o, asset)) return o;

          if (o.status === 'PENDING_LIMIT') {
            const cancelEvt = OrderAuditService.createEvent(
              'MANUAL_CLOSED',
              'Cancelamento Manual Pendente',
              `Ordem pendente cancelada pelo operador via Zerar.`,
              o.limitPrice || currentPrice,
              o.remainingContracts || o.contracts
            );
            return {
              ...o,
              status: 'CLOSED_MANUAL' as const,
              exitTimestamp: Date.now(),
              exitTimeStr: new Date().toTimeString().split(' ')[0],
              exitReason: 'MANUAL' as const,
              auditTrail: o.auditTrail ? [...o.auditTrail, cancelEvt] : [cancelEvt],
            };
          }

          const activeCtros = o.remainingContracts || o.contracts;
          const safePrice = isPriceSaneForAsset(currentPrice, asset) ? currentPrice : (isPriceSaneForAsset(o.entryPrice, asset) ? o.entryPrice : asset.basePrice);
          const pts = isPriceSaneForAsset(o.entryPrice, asset) ? (o.type === 'BUY' ? safePrice - o.entryPrice : o.entryPrice - safePrice) : 0;
          const fin = pointsToBRL(pts, activeCtros, asset) + (o.partialFinancial || 0);

          const closeEvt = OrderAuditService.createEvent(
            'MANUAL_CLOSED',
            side
              ? `Encerramento Manual ${side === 'BUY' ? 'COMPRAS' : 'VENDAS'}`
              : 'Encerramento Manual Compulsório',
            `Posição zerada a mercado a ${currentPrice} pts. Resultado obtido: ${pts > 0 ? '+' : ''}${pts} pts (R$ ${fin.toFixed(2)}).`,
            currentPrice,
            activeCtros
          );

          return {
            ...o,
            status: 'CLOSED_MANUAL' as const,
            exitPrice: currentPrice,
            exitTimestamp: Date.now(),
            exitTimeStr: new Date().toTimeString().split(' ')[0],
            exitReason: 'MANUAL' as const,
            pointsResult: pts,
            financialResult: fin,
            auditTrail: o.auditTrail ? [...o.auditTrail, closeEvt] : [closeEvt],
          };
        });
        try {
          OrderAuditService.saveIntradayOrders(updated, asset.id);
        } catch { }
        return updated;
      });
    }

    // 2. Limpa o livro de todos os robôs direcionais vinculados
    const curP = currentPriceRef.current || currentPrice;
    if (side === 'BUY' || !side) {
      directionalRobots.buy.closeAllPositions?.(curP, 'MANUAL');
      directionalRobots.buy.resetBook();
    }
    if (side === 'SELL' || !side) {
      directionalRobots.sell.closeAllPositions?.(curP, 'MANUAL');
      directionalRobots.sell.resetBook();
    }
    if (allDirectionalRobotsRef.current) {
      for (const r of Object.values(allDirectionalRobotsRef.current)) {
        if (!side || r.direction === side) {
          r.closeAllPositions?.(curP, 'MANUAL');
          r.resetBook();
        }
      }
    }
    syncDirectionalSnapshots();

    if (mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        action: 'CLOSE_POSITIONS',
        symbol: curSym,
        assetId: asset.id,
        type: side || 'ALL',
      }));
    }



    setLatestToast({

      id: `close-${Date.now()}`,

      type: side === 'BUY' ? 'BUY' : 'SELL',

      title: side ? (side === 'BUY' ? 'COMPRAS ZERADAS' : 'VENDAS ZERADAS') : 'POSIÇÕES ZERADAS',

      chartOnly: true,

      description: `${targets.length} posição(ões) ${side ? (side === 'BUY' ? 'de compra' : 'de venda') : 'aberta(s)'} encerrada(s) a mercado e registrada(s) na auditoria.`,

      timestamp: Date.now(),

    });

  };

  const handleCloseStrategyPositions = (strategyId: string, magic: number) => {
    const curSym = config.symbol || (asset.activeContract || asset.primarySymbol);
    const curP = currentPriceRef.current || currentPrice;

    // 1. Fecha ordens locais do magic no livro
    setOrders((prev) => {
      const updated = prev.map((o) => {
        if ((o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT') || !isOrderForAsset(o, asset)) return o;
        if (Number(o.magicNumber) !== magic) return o;

        const activeCtros = o.remainingContracts || o.contracts;
        const safePrice = isPriceSaneForAsset(curP, asset) ? curP : (isPriceSaneForAsset(o.entryPrice, asset) ? o.entryPrice : asset.basePrice);
        const pts = isPriceSaneForAsset(o.entryPrice, asset) ? (o.type === 'BUY' ? safePrice - o.entryPrice : o.entryPrice - safePrice) : 0;
        const fin = pointsToBRL(pts, activeCtros, asset) + (o.partialFinancial || 0);

        const closeEvt = OrderAuditService.createEvent(
          'MANUAL_CLOSED',
          `Zerar Estratégia #${magic}`,
          `Posição da estratégia #${magic} zerada a mercado a ${curP} pts. Resultado: R$ ${fin.toFixed(2)}.`,
          curP,
          activeCtros
        );

        return {
          ...o,
          status: 'CLOSED_MANUAL' as const,
          exitPrice: curP,
          exitTimestamp: Date.now(),
          exitTimeStr: new Date().toTimeString().split(' ')[0],
          exitReason: 'MANUAL' as const,
          pointsResult: pts,
          financialResult: fin,
          auditTrail: o.auditTrail ? [...o.auditTrail, closeEvt] : [closeEvt],
        };
      });
      try {
        OrderAuditService.saveIntradayOrders(updated, asset.id);
      } catch { }
      return updated;
    });

    // 2. Se for robô direcional com o magic correspondente, reseta o robô
    if (allDirectionalRobotsRef.current && allDirectionalRobotsRef.current[magic]) {
      const r = allDirectionalRobotsRef.current[magic];
      r.closeAllPositions?.(curP, 'MANUAL');
      r.resetBook();
      syncDirectionalSnapshots();
    }

    // 3. Envia zeragem específica do magic ao MT5
    if (mt5State.status === 'CONNECTED' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        action: 'CLOSE_POSITIONS',
        symbol: curSym,
        assetId: asset.id,
        robotMagic: magic,
        magic: magic,
        type: 'ALL',
      }));
    }

    setLatestToast({
      id: `close-strat-${Date.now()}`,
      type: 'SELL',
      title: `ESTRATÉGIA #${magic} ZERADA`,
      chartOnly: true,
      description: `Posições e ordens da estratégia #${magic} encerradas no mercado.`,
      timestamp: Date.now(),
    });
  };

  const handleCloseAllStrategiesPositions = () => {
    handleClosePositions(); // Zerar tudo do ativo corrente
  };



  // Persistência contínua do livro de auditoria intraday

  useEffect(() => {

    // No replay que "opera" o livro muda a cada bloco: serializar centenas de ordens 25x por

    // segundo travaria a tela — o fim da corrida grava tudo de uma vez (efeito re-executa ao

    // virar isReplaying para false na mesma renderização)

    if (isReplaying) return;

    OrderAuditService.saveIntradayOrders(orders, asset.id);

  }, [orders, isReplaying, asset.id]);



  // Zerar e reiniciar auditoria para novo pregão

  const handleResetAudit = () => {

    OrderAuditService.clearIntradayAudit(asset.id);

    setOrders([]);

    setLatestToast({

      id: `reset-audit-${Date.now()}`,

      type: 'BUY',

      title: 'AUDITORIA ZERADA',

      description: 'Novo pregão iniciado. Livro de ordens limpo para auditoria.',

      timestamp: Date.now(),

    });

  };



  // Loop de simulação em tempo real (quando não conectado ao MT5)

  useEffect(() => {

    if (!isSimulating || isReplaying || mt5State.status === 'CONNECTED') return;



    // Ritmo alinhado ao gerador histórico do replay (2000ms por tick em 1x), para a tela

    // principal obedecer o mesmo compasso dos testes de 1/3/5 dias

    const intervalMs = Math.max(50, Math.floor(2000 / simulationSpeed));

    const timer = setInterval(() => {

      const nextTick = simulatorRef.current.generateNextTick();

      handleIncomingTick(nextTick);

    }, intervalMs);



    return () => clearInterval(timer);

  }, [isSimulating, isReplaying, simulationSpeed, mt5State.status, handleIncomingTick]);



  // INTERRUPTOR DE REGIME dos portões de horário (Ciclo 12 — regra do operador): o relógio do

  // pregão (janela 08:55–17:30 + zeragem das 17:30) só vale nos dois mundos que imitam a B3 de

  // verdade — MT5 conectado (ordens REAIS) e replay (SESSÃO SIMULADA com hora de barra). No

  // simulador ao vivo o portão fica escancarado 24h: teste às 18:22 não pode virar "FORA DA

  // JANELA". Robôs sombra e coletor herdam a chave (mesmas funções puras).

  useEffect(() => {

    setEnforceTimeGates(isReplaying || mt5State.status === 'CONNECTED');

  }, [isReplaying, mt5State.status]);



  // Troca manual da série do gráfico: o robô passa a operar nela (Opção A).

  // Posições abertas NÃO são liquidadas automaticamente — apenas avisamos o operador.

  const handleSeriesChange = (s: ChartSeries) => {

    if (s === chartSeries) return;

    setChartSeries(s);

    if (s === 'range') {
      rebuildRangeSeries(rangePoints);
    }

    const label =

      s === 'renko'

        ? `Pontos (Renko ${renkoScaleLabel(config.boxPoints, asset)})`

        : s === 'range'

          ? `Range ${rangePoints} pts`

          : `Tempo ${timeframeSec}s`;

    const hasOpen = orders.some((o) => o.status === 'OPEN' || o.status === 'PENDING_LIMIT');

    setLatestToast({

      id: `series-switch-${Date.now()}`,

      type: 'INFO',

      title: `ROBÔ AGORA OPERA: ${label.toUpperCase()}`,

      description: hasOpen

        ? `Atenção: há posições abertas — elas foram mantidas e continuam sendo geridas por SL/TP/virada de fluxo. Os próximos disparos vêm do gráfico ${label}.`

        : `Próximas entradas serão disparadas no fechamento de barras do gráfico ${label}. O coletor de eficiência continua rodando os 3 em paralelo.`,

      timestamp: Date.now(),

    });

  };



  // Replay de histórico sintético (mínimo 1 dia útil, 08:55–17:45) nos gráficos e no

  // coletor de eficiência. NÃO toca ordens reais, auditoria nem MT5 — é um backtest 100%

  // em memória com os mesmos motores de barra do terminal.

  // A corrida é PROGRESSIVA: começa na PRIMEIRA barra e desenha o período inteiro aos

  // poucos, em vez de despejar tudo de uma vez. A velocidade (1x–10x) controla o compasso:

  // 1x ≈ 1min45 para rodar o período (bem lento, dá para acompanhar cada bloco nascendo),

  // 2x ≈ 55s, 5x ≈ 15s e 10x ≈ 5s (modo apresentação). O feed ao vivo em 1x continua no

  // ritmo real de 1 tick a cada 2s (mesmo passo do histórico).

  const [replayProgress, setReplayProgress] = useState<number>(0);
  const [replayDateLabel, setReplayDateLabel] = useState<string>('04/11/2026 (Hoje)');
  const [replayCurrentTimeStr, setReplayCurrentTimeStr] = useState<string>('');
  const replayAbortRef = useRef<(() => void) | null>(null);



  // Velocidade escolhida direto na tira de status: comanda o compasso do replay e o ritmo do

  // feed ao vivo. Antes era chip de ciclo (1x→2x→5x→10x); viraram opções explícitas porque um

  // teste de velocidade precisa SELECIONAR o valor, não clicar até ele aparecer.

  const SPEED_CHOICES = [1, 2, 3, 5, 10];

  // O slider da aba Simulador aceita qualquer valor de 1 a 10: se a velocidade atual não estiver

  // entre os chips, ela entra na lista para a seleção nunca ficar sem nenhum item aceso.

  const speedChoices = SPEED_CHOICES.includes(simulationSpeed) ? SPEED_CHOICES : [...SPEED_CHOICES, simulationSpeed].sort((x, y) => x - y);

  // Mesmo cuidado com os dias: um valor salvo antigo fora de 1/3/5 entra na lista, para a caixa

  // nunca ficar com o botão mostrando um número solto e nenhuma opção acesa.

  const dayChoices = REPLAY_DAY_CHOICES.includes(replayDays) ? REPLAY_DAY_CHOICES : [...REPLAY_DAY_CHOICES, replayDays].sort((a, b) => a - b);



  // Resultado da última corrida, congelado na linha de chegada (ver ReplayRunSummary acima).

  const [lastReplay, setLastReplay] = useState<ReplayRunSummary | null>(null);

  const pendingReplayMetaRef = useRef<{

    days: number; speed: number; seed: number; operated: boolean; aborted: boolean;

    source: 'REAL' | 'SYNTHETIC'; volumeSource?: VolumeSource; origin?: 'LIVE' | 'BANK'; fonte?: HistoryMeta; tickCount: number; pregaoLabel?: string;

  } | null>(null);

  // Instante (relógio de parede) em que a última corrida começou — piso para isolar as ORDENS REAIS

  // desta rodada no ledger (o livro real usa Date.now(); sombra e coletor entram por snapshot).

  const roundStartTsRef = useRef<number>(0);
  const completedReplayOrdersRef = useRef<TradeOrder[]>([]);

  // O fechamento, auditoria e gravação contínua do replay ocorrem de forma 100% síncrona
  // e imediata dentro da função finish() em handleReplayHistory, eliminando dependências
  // de ciclo de vida assíncrono ou perda de snapshot ao pausar.



  /**
   * Rótulo de PROCEDÊNCIA do replay (decisão 7: sem volume real não existe fluxo para validar).
   *
   * São três níveis de verdade, e a tela não pode embaçá-los: a FITA REAL comprimida valida
   * estratégia; a barra M1 fabricada ensaia a tela; o sintético é demonstração. A resolução do
   * bucket vai junto porque é ela que limita a virada mais fina que o Renko ainda enxerga —
   * omiti-la faria um replay de 4 s parecer igual a um de 250 ms.
   *
   * A ORIGEM (LIVE × BANK) entra no mesmo rótulo porque responde a outra pergunta: se a fita
   * saiu agora do terminal ou de um arquivo capturado. É o que diz se o ensaio depende da
   * corretora estar no ar, e se um resultado pode ser repetido tick a tick amanhã.
   */
  const fonteReplayLabel = (

    source: 'REAL' | 'SYNTHETIC',

    volumeSource?: VolumeSource,

    fonte?: HistoryMeta,

    origin?: 'LIVE' | 'BANK',

  ): string => {

    if (source === 'SYNTHETIC') return 'gerador SINTÉTICO (demonstração)';

    const origem = origin === 'BANK' ? ', capturada no banco local' : origin === 'LIVE' ? ', MT5 ao vivo' : '';

    const res = fonte?.resolucaoMs ? ` · buckets de ${fonte.resolucaoMs.toLocaleString('pt-BR')} ms` : '';

    // Se o orçamento de bytes obrigou a servir outra resolução, isso vai no rótulo: pedir 100 ms e
    // receber 1.000 ms sem aviso é o tipo de mentira que só sai do log do servidor.
    const troca = fonte?.resolucaoPedidaMs
      ? ` (pedido era ${fonte.resolucaoPedidaMs.toLocaleString('pt-BR')} ms; não coube no orçamento)`
      : '';

    const lidos = fonte?.ticksReaisLidos ? ` (${fonte.ticksReaisLidos.toLocaleString('pt-BR')} ticks de negócio lidos)` : '';

    if (volumeSource === 'TICKS_REAIS') {

      // A fita real comprimida só pode dizer "valida estratégia" na faixa onde o Δ foi MEDIDO
      // contra a fita cheia. Fora dela o caminho continua verdadeiro e o limiar não: dizer
      // "valida" num bucket de 8 s seria a tela vender uma coisa que ela não entregou.
      const fid = typeof fonte?.alinhamentoMedido === 'number'
        ? ` — ${Math.round(fonte.alinhamentoMedido * 100)}% dos boxes da fita cheia`
        : '';

      if (fonte?.validaEstrategia === false) {
        return `fita REAL da B3 comprimida${origem}${res}${troca}${lidos} — SÓ CAMINHO: Δ fora da faixa validada${fid}`;
      }

      if (fonte?.validaEstrategia !== true) {
        return `fita REAL da B3 comprimida${origem}${res}${troca}${lidos} — fidelidade desta resolução não medida`;
      }

      return `fita REAL da B3 comprimida${origem}${res}${troca}${lidos} — valida estratégia${fid}`;

    }

    if (volumeSource === 'M1_RATE') return `barras M1 do MT5${origem} com volume FABRICADO — não valida estratégia`;

    if (volumeSource === 'NONE') return `histórico SEM volume${origem} — delta/CVD não significam nada`;

    return `histórico real do MT5${origem}`;

  };



  /**

   * De onde vêm os ticks do replay (Fase 2): com a ponte do MT5 conectada pede HISTÓRICO REAL e só

   * cai no gerador sintético se a corretora não devolver nada — sempre ROTULANDO a origem, porque

   * um backtest inventado lido como mercado real é a pior mentira que esta tela pode contar.

   */

  const resolveReplayTicks = useCallback(
    async (
      targetDays: number,
      seed: number,
      targetDate?: string
    ): Promise<{
      ticks: Tick[];
      source: 'REAL' | 'SYNTHETIC';
      volumeSource?: VolumeSource;
      origin?: 'LIVE' | 'BANK';
      fonte?: HistoryMeta;
      note?: string;
    }> => {
      // Pede targetDays para carregar exatamente os dias solicitados sem mascarar o ensaio
      const daysToRequest = Math.max(1, Math.min(10, targetDays));
      const synthetic = () =>
        generateHistoricalTicks(daysToRequest, referencePrice(asset), seed, asset);

      // Se o usuário selecionou Mercado Sintético explicitamente, gera imediatamente com o Seed pedido
      if (targetDate === 'synthetic' || (!targetDate && selectedPregaoValue === 'synthetic')) {
        return {
          ticks: synthetic(),
          source: 'SYNTHETIC' as const,
          note: `Mercado Sintético Monte Carlo gerado via Seed #${seed}.`,
        };
      }

      const socket = wsRef.current;

      if (mt5State.status !== 'CONNECTED' || !socket || socket.readyState !== WebSocket.OPEN) {
        // Sem ponte, ainda assim podemos tocar REAL: o banco local guarda a fita dos pulls
        // conectados anteriores (isolado por ativo para nunca misturar WIN e WDO).
        // Só caímos no sintético se não houver NADA real capturado deste ativo.
        const bank = realTapeService.loadMostRecent(daysToRequest, asset.id);
        if (bank && bank.ticks.length > 0) {
          return {
            ticks: bank.ticks,
            source: 'REAL' as const,
            volumeSource: bank.volumeSource,
            origin: 'BANK' as const,
            note: `Origem: fita REAL CAPTURADA (banco local deste navegador, ${bank.days} dia(s)).${bank.truncated ? ' Obs.: algum dia foi recortado pelo teto de armazenamento.' : ''}`,
          };
        }
        return { ticks: synthetic(), source: 'SYNTHETIC' as const };
      }

      try {
        const res = await marketHistoryService.requestHistory({
          reqId: `hist-${Date.now()}`,
          symbol: chartSymbolFor(asset),
          days: daysToRequest,
          date: targetDate,
          asset,
          send: (payload) => socket.send(payload),
          timeoutMs: 30000,
        });

        if (res.ticks.length === 0) {
          return {
            ticks: synthetic(),
            source: 'SYNTHETIC' as const,
            note: 'O MT5 respondeu ao pedido de histórico, mas devolveu ZERO ticks. O replay rodou em mercado SINTÉTICO — confira a profundidade de histórico da sua conta na corretora.',
          };
        }

        // Banca a fita real: daqui pra frente o replay pode tocá-la mesmo sem ponte (particionado por ativo).
        realTapeService.save(res.ticks, res.volumeSource, asset.id);

        const sufficiency = MarketHistoryService.assessSufficiency(res.ticks);

        const sufficiencyNote =

          sufficiency.verdict === 'SEM_VOLUME'

            ? `Atenção: ${Math.round(sufficiency.zeroVolumePct * 100)}% dos ticks reais chegaram sem volume — CVD, delta e convergência ficam comprometidos neste replay.`

            : sufficiency.verdict === 'VOLUME_BAIXO'

              ? `Atenção: ${Math.round(sufficiency.zeroVolumePct * 100)}% dos ticks reais chegaram sem volume (fluxo parcialmente comprometido).`

              : undefined;

        return {

          ticks: res.ticks,

          source: 'REAL' as const,

          volumeSource: res.volumeSource,

          origin: 'LIVE' as const,

          fonte: res.meta,

          note: sufficiencyNote,

        };

      } catch (e) {

        return {

          ticks: synthetic(),

          source: 'SYNTHETIC' as const,

          note: `Histórico real indisponível (${e instanceof Error ? e.message : 'erro na ponte'}). O replay rodou no gerador SINTÉTICO.`,

        };

      }

    },

    [asset, mt5State.status]

  );



  const handleRunRealBacktest = (date: string, renkoR: number) => {

    const isCsv = date.endsWith('.csv') || date.includes('data/');

    if (!isCsv && mt5State.status !== 'CONNECTED') {

      setLatestToast({

        id: `bt-warn-${Date.now()}`,

        type: 'SELL',

        title: 'MT5 DESCONECTADO',

        description: 'Conecte o MetaTrader 5 para rodar o backtest com ticks reais de pregões online.',

        timestamp: Date.now(),

      });

      return;

    }

    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {

      setLatestToast({

        id: `bt-warn-${Date.now()}`,

        type: 'SELL',

        title: 'PONTE DESCONECTADA',

        description: 'A ponte local (bot_mt5) precisa estar ativa na porta 8765.',

        timestamp: Date.now(),

      });

      return;

    }

    setIsBacktestingReal(true);

    setRealBacktestResult(null);

    wsRef.current.send(

      JSON.stringify({

        action: 'RUN_BACKTEST',

        source: date,

        date,

        renkoR,

        symbol: chartSymbolFor(asset),

        strategy: config.strategyMode,

      })

    );

    setLatestToast({

      id: `bt-start-${Date.now()}`,

      type: 'INFO',

      title: isCsv ? '⏳ PROCESSANDO DATASET CSV...' : '⏳ PROCESSANDO BACKTEST MT5...',

      description: `Executando simulação tick-a-tick em ${date} (${renkoR}R).`,

      timestamp: Date.now(),

    });

  };



  /**
   * Liga/desliga a TRAVA DE EXECUÇÃO (ORDERS_BLOCKED) direto no processo da ponte,
   * sem precisar reiniciar o Python. O backend só permite destravar em conta DEMO.
   */
  const handleToggleOrdersBlocked = (blocked: boolean, armOnUnlock = false) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setLatestToast({
        id: `orders-blocked-offline-${Date.now()}`,
        type: 'SELL',
        title: '⛔ PONTE DESCONECTADA',
        description: 'Conecte-se à ponte MT5 antes de travar ou destravar a execução.',
        timestamp: Date.now(),
      });
      return;
    }
    try {
      wsRef.current.send(
        JSON.stringify({
          action: 'SET_ORDERS_BLOCKED',
          blocked,
          arm: !blocked && armOnUnlock,
        })
      );
    } catch {
      // conexão caindo: o onclose limpa o estado
    }
  };

  /**
   * Liga/desliga o MODO REPLAY direto no processo da ponte ({ action: 'SET_REPLAY_MODE' }).
   * Ao desligar o replay (on=false), solicita destravar ORDERS_BLOCKED (permitido em DEMO) e arma a execução.
   */
  const handleToggleReplayMode = (on: boolean) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setLatestToast({
        id: `replay-mode-offline-${Date.now()}`,
        type: 'SELL',
        title: '⛔ PONTE DESCONECTADA',
        description: 'Para ligar ou desligar o modo replay/validação é preciso estar conectado ao MT5.',
        timestamp: Date.now(),
      });
      return;
    }
    try {
      wsRef.current.send(JSON.stringify({ action: 'SET_REPLAY_MODE', on, unlockEnv: !on }));
      if (!on) {
        wsRef.current.send(JSON.stringify({ action: 'ARM' }));
      }
    } catch {
      // conexão caindo: o onclose limpa o estado
    }
  };



  const changeSimulationSpeed = (spd: number, isRemoteSync?: boolean) => {
    setSimulationSpeed(spd);
    if (!isRemoteSync) {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ action: 'REPLAY_SPEED_SYNC', speed: spd }));
        } catch { }
      }
      try {
        saasChannelRef.current?.postMessage({ type: 'REPLAY_SPEED_SYNC', speed: spd });
      } catch { }
    }
  };

  const changeReplayDays = (days: number, isRemoteSync?: boolean) => {
    setReplayDays(days);
    if (!isRemoteSync) {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ action: 'REPLAY_DAYS_SYNC', days }));
        } catch { }
      }
      try {
        saasChannelRef.current?.postMessage({ type: 'REPLAY_DAYS_SYNC', days });
      } catch { }
    }
  };

  const handleReplayHistory = (days: number, seedOverride?: number, dayKeyOverride?: string, isRemoteSync?: boolean) => {

    // Trava atômica síncrona imediata contra reentrância / cliques duplos / loops de mensagens
    if (isReplayingRef.current) {
      console.warn('⚠️ [Replay] Tentativa de iniciar replay enquanto já está ativo. Ignorada.');
      return;
    }
    isReplayingRef.current = true;
    setIsReplaying(true);

    // Instala o marco de início desta corrida: ledger e PnL da sessão zeram completamente
    // para não carregar resultados anteriores nem mascarar a validação.
    roundStartTsRef.current = Date.now();
    sessionStartRef.current = Date.now();

    // Tempo mínimo de uma corrida: 1 dia inteiro (nunca "só alguns minutos")
    const replayTargetDays = Math.max(1, Math.min(10, Math.round(days)));
    setReplayDays(replayTargetDays);

    const seedForRun = seedOverride ?? replaySeed ?? randomReplaySeed();

    // O replay derruba os gráficos e o coletor e começa um pregão DO ZERO: as ordens antigas
    // e o resultado financeiro da sessão são integralmente zerados em cada nova rodada.
    setLastReplay(null);
    OrderAuditService.clearIntradayAudit(asset.id);
    setOrders([]);
    replaySessionOrdersRef.current = [];
    shadowRobotService.resetBook();
    directionalRobots.buy.resetBook();
    directionalRobots.sell.resetBook();
    syncDirectionalSnapshots();
    seriesCollectorService.reset();
    setRealBacktestResult(null);

    // Limpa imediatamente o gráfico e séries na tela
    setTicks([]);
    setBoxes([]);
    setSessionGaps([]);
    setCurrentBox(null);
    setCvd(0);
    setRangeBoxes([]);
    setRangeCurrentBox(null);
    setTimeBoxes([]);
    setTimeCurrentBox(null);
    allTicksRef.current = [];

    // Modo OPERA agora sempre liberado no Replay em modo Paper Trading (sem envio à corretora)
    const operate = replayOperates;
    const isSyntheticRun = dayKeyOverride === 'synthetic' || (!dayKeyOverride && selectedPregaoValue === 'synthetic');
    setLatestToast({
      id: `replay-start-${Date.now()}`,
      type: 'INFO',
      title: isSyntheticRun
        ? `🎲 INICIANDO REPLAY SINTÉTICO (SEED #${seedForRun})`
        : '⏳ CARREGANDO PREGÃO REAL B3...',
      description: isSyntheticRun
        ? `Gerando mercado estocástico calibrado para ${asset.label} com Seed #${seedForRun}.`
        : operate
          ? 'Preparando dados do pregão e ligando simulação (paper trading com confluência de fluxo)...'
          : 'Carregando dados históricos para reprodução no gráfico e indicador de fluxo.',
      timestamp: Date.now(),
    });

    // A ponte segura o ensaio sozinha: entra em modo validação agora e só sai quando o replay
    // termina (REPLAY_END). Sincroniza também com todos os dispositivos da rede (SaaS Multi-Tela).
    if (!isRemoteSync) {
      try {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({
            action: 'REPLAY_START_SYNC',
            days: replayTargetDays,
            speed: simulationSpeed,
            seed: seedForRun,
            boxPoints: config.boxPoints,
            dayKey: dayKeyOverride,
            senderId: tabSessionIdRef.current
          }));
        }
      } catch { }
      try {
        saasChannelRef.current?.postMessage({
          type: 'REPLAY_START_SYNC',
          days: replayTargetDays,
          speed: simulationSpeed,
          seed: seedForRun,
          boxPoints: config.boxPoints,
          dayKey: dayKeyOverride,
          senderId: tabSessionIdRef.current
        });
      } catch { }
    }

    setReplayProgress(0);

    // Cede um frame para a UI mostrar "rodando 0%" antes de gerar os ticks (isso bloqueia um instante)
    window.setTimeout(async () => {
      const engine = engineRef.current;
      const rangeEng = rangeEngineRef.current;
      const timeEng = timeEngineRef.current;

      const targetDayToUse = dayKeyOverride || (selectedPregaoValue === 'synthetic' ? 'synthetic' : (selectedPregaoDate || undefined));
      const run = await resolveReplayTicks(replayTargetDays, seedForRun, targetDayToUse);
      const rawTicks = run.ticks;

      if (!rawTicks || rawTicks.length === 0) {
        isReplayingRef.current = false;
        setIsReplaying(false);

        // Isolamento de sessão: limpa ordens simuladas de replay para a sessão DEMO retornar sem contaminação
        setOrders((prev) => prev.filter((o) => (o.session_type || (o.isRealMT5 ? 'DEMO' : 'REPLAY')) !== 'REPLAY'));
        setLatestToast({
          id: `replay-empty-${Date.now()}`,
          type: 'SELL',
          title: 'HISTÓRICO INDISPONÍVEL',
          description: 'Nenhum tick encontrado para reprodução. Tente outro pregão ou verifique a conexão com a ponte.',
          timestamp: Date.now(),
        });
        return;
      }

      // Organiza e agrupa os ticks por data de pregão (YYYY-MM-DD local)
      const daysMap = new Map<string, Tick[]>();
      for (const t of rawTicks) {
        const d = new Date(t.timestamp);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        const key = `${y}-${m}-${day}`;
        if (!daysMap.has(key)) daysMap.set(key, []);
        daysMap.get(key)!.push(t);
      }
      const sortedDays = Array.from(daysMap.keys()).sort();

      let ticks: Tick[] = rawTicks;
      let label = '';
      let calculatedContextEnd = 0;

      if (targetDayToUse && daysMap.has(targetDayToUse)) {
        const targetDayKey = targetDayToUse;
        const targetIdx = sortedDays.indexOf(targetDayKey);
        // Se houver dia anterior no cache, usa ele como contexto estático (D-1)
        if (targetIdx > 0) {
          const prevDayKey = sortedDays[targetIdx - 1];
          const prevTicks = daysMap.get(prevDayKey) || [];
          const curTicks = daysMap.get(targetDayKey) || [];
          calculatedContextEnd = prevTicks.length;
          ticks = [...prevTicks, ...curTicks];
        } else {
          ticks = daysMap.get(targetDayKey) || rawTicks;
          calculatedContextEnd = 0;
        }
        const [y, m, d] = (targetDayKey || '').split('-');
        const flowIdx = currentAssetPregoes.findIndex((p) => p.date === targetDayKey);
        const flowCode = flowIdx >= 0 ? `Flow${flowIdx + 1}` : 'Flow';
        label = `${flowCode} (${d}/${m})`;
      } else if (sortedDays.length >= 1 && replayTargetDays === 1) {
        // Replay do pregão Flow1 (mais recente): se tiver pelo menos 2 pregões, carrega o D-1 como contexto estático
        const targetDayKey = sortedDays[sortedDays.length - 1];
        if (sortedDays.length >= 2) {
          const prevDayKey = sortedDays[sortedDays.length - 2];
          const prevTicks = daysMap.get(prevDayKey) || [];
          const curTicks = daysMap.get(targetDayKey) || [];
          calculatedContextEnd = prevTicks.length;
          ticks = [...prevTicks, ...curTicks];
        } else {
          ticks = daysMap.get(targetDayKey) || rawTicks;
          calculatedContextEnd = 0;
        }
        const [y, m, d] = (targetDayKey || '').split('-');
        label = `Flow1 (${d}/${m})`;
      } else if (sortedDays.length >= 2 && replayTargetDays === 2) {
        // Replay do pregão Flow2: se houver dia anterior a ele, inclui como contexto estático
        const targetDayKey = sortedDays[sortedDays.length - 2];
        const targetIdx = sortedDays.length - 2;
        if (targetIdx > 0) {
          const prevDayKey = sortedDays[targetIdx - 1];
          const prevTicks = daysMap.get(prevDayKey) || [];
          const curTicks = daysMap.get(targetDayKey) || [];
          calculatedContextEnd = prevTicks.length;
          ticks = [...prevTicks, ...curTicks];
        } else {
          ticks = daysMap.get(targetDayKey) || rawTicks;
          calculatedContextEnd = 0;
        }
        const [y, m, d] = (targetDayKey || '').split('-');
        label = `Flow2 (${d}/${m})`;
      } else {
        ticks = rawTicks;
        calculatedContextEnd = 0;
        label = `Flow ${replayTargetDays}D`;
      }

      setReplayDateLabel(label);

      if (run.note) {

        setLatestToast({

          id: `replay-source-${Date.now()}`,

          type: run.source === 'REAL' ? 'INFO' : 'SELL',

          title: run.source === 'REAL' ? 'HISTÓRICO REAL COM AVISO' : 'REPLAY EM MERCADO SINTÉTICO',

          description: run.note,

          timestamp: Date.now(),

        });

      }



      const tfShortLabel =

        timeframeSec < 60

          ? `${timeframeSec}s`

          : timeframeSec < 3600

            ? `${Math.round(timeframeSec / 60)}min`

            : `${Math.round(timeframeSec / 3600)}h`;

      const renkoScale = renkoScaleLabel(config.boxPoints, asset);



      // Zera os motores e o coletor para o replay limpo (ordens reais preservadas)

      engine.setBoxPoints(config.boxPoints);

      engine.initialize(ticks[0].price, ticks[0].timestamp);

      rangeEng.setRangePoints(rangePoints);

      rangeEng.initialize(ticks[0].price, ticks[0].timestamp);

      timeEng.setIntervalMs(timeframeSec * 1000);

      timeEng.initialize(ticks[0].price, ticks[0].timestamp);

      ALT_RENKO_SCALES.forEach((alt) => altEnginesRef.current[alt.key].initialize(ticks[0].price, ticks[0].timestamp));

      // Motor do Robô 2 entra na mesma régua da corrida (senão ele começaria de outro preço)

      if (shadowRobotService.getEffectiveConfig()) {

        const sEng = ensureShadowEngine();

        if (sEng) sEng.initialize(ticks[0].price, ticks[0].timestamp);

      }

      seriesCollectorService.reset();

      seriesCollectorService.beginBatch();

      // O livro da sombra já foi zerado no clique (junto com a boleta, em handleReplayHistory);

      // aqui só entra no modo lote — resetBook de novo jogaria fora os trades deste trecho inicial

      // nos segundos entre o clique e o começo da reprodução.

      shadowRobotService.beginBatch();
      allTicksRef.current = [];

      // Garante que a tela e os acumuladores iniciem 100% zerados
      setBoxes([]);
      setSessionGaps([]);
      setCurrentBox(null);
      setCvd(0);
      setRangeBoxes([]);
      setRangeCurrentBox(null);
      setTimeBoxes([]);
      setTimeCurrentBox(null);
      setCurrentPrice(ticks[0].price);



      // Um tick atravessa os 6 contadores. No modo "OPERA" ele passa pelo MESMO caminho do

      // feed ao vivo (estratégia, ordens, auditoria, PnL e coletor); no modo silencioso só

      // alimenta os contadores do coletor.

      const ingestSilent = (t: Tick) => {

        if (allTicksRef.current.length < 50000) allTicksRef.current.push(t);

        seriesCollectorService.markToMarket(t.price, t.timestamp);

        const r = engine.processTick(t, config);

        for (const box of r.closedBoxes) {

          seriesCollectorService.ingest('renko', box, engine.getBoxes().slice(0, box.index), config, renkoScale, engine.getRegimeMeter());

        }

        rangeEng.getRegimeMeter().setLookbackBoxes(config.regimeLookbackBoxes ?? 20);

        timeEng.getRegimeMeter().setLookbackBoxes(config.regimeLookbackBoxes ?? 20);

        const rr = rangeEng.processTick(t);

        if (rr.newBarClosed && rr.closedBoxes.length > 0) {
          const allRangeBxs = rangeEng.getBoxes();
          for (const rBox of rr.closedBoxes) {
            annotateActiveBar(rBox, allRangeBxs.slice(0, rBox.index), config, `Range ${rangePoints} pts`, rangeEng.getRegimeMeter());
            seriesCollectorService.ingest('range', rBox, allRangeBxs.slice(0, rBox.index), config, `${rangePoints} pts`, rangeEng.getRegimeMeter());
          }
        }

        const tr = timeEng.processTick(t);

        if (tr.newBarClosed && tr.closedBox) {

          annotateActiveBar(tr.closedBox, timeEng.getBoxes().slice(0, -1), config, `Tempo ${tfShortLabel}`, timeEng.getRegimeMeter());

          seriesCollectorService.ingest('tempo', tr.closedBox, timeEng.getBoxes().slice(0, -1), config, tfShortLabel, timeEng.getRegimeMeter());

        }

        for (const alt of ALT_RENKO_SCALES) {

          const altEng = altEnginesRef.current[alt.key];

          const ar = altEng.processTick(t, config);

          for (const box of ar.closedBoxes) {

            seriesCollectorService.ingest(alt.key, box, altEng.getBoxes().slice(0, box.index), config, `${alt.pts} pts`, altEng.getRegimeMeter());

          }

        }

        // Replay SEMPRE é mercado sintético: `false` para não marcar o dia como "dado real"

        shadowRobotService.markToMarket(t.price, t.timestamp, false);

        feedShadowEngine(t);

      };



      const stepFor = (t: Tick) => {

        if (operate) {

          handleIncomingTick(t);

          return;

        }

        ingestSilent(t);

      };



      // Publica o estado até o cursor atual (o React pinta a tela a cada passo, ~25fps)

      const publish = (upto: number) => {

        const last = ticks[Math.max(0, upto - 1)];

        simulatorRef.current.setPrice(last.price);
        if (last) {
          setReplayCurrentTimeStr(last.timeStr || new Date(last.timestamp).toLocaleTimeString('pt-BR'));
        }

        setCurrentPrice(last.price);

        setCvd(engine.getCvd());

        setBoxes([...engine.getBoxes()]);

        setCurrentBox(engine.getCurrentBox());

        setRangeBoxes([...rangeEng.getBoxes()]);

        setRangeCurrentBox(rangeEng.getCurrentBox());

        setTimeBoxes([...timeEng.getBoxes()]);

        setTimeCurrentBox(timeEng.getCurrentBox());

      };



      // DIA ANTERIOR ESTÁTICO: se houver ticks de contexto anterior, processa de uma vez
      // para aparecer no gráfico imediatamente, sem animação (servindo de suporte/resistência).
      const contextEnd = calculatedContextEnd;
      if (contextEnd > 0) {
        for (let i = 0; i < contextEnd; i += 1) ingestSilent(ticks[i]);
        const markStaticContext = (arr: { isStaticContext?: boolean }[]) => {
          for (const b of arr) b.isStaticContext = true;
        };
        markStaticContext(engine.getBoxes());
        markStaticContext(rangeEng.getBoxes());
        markStaticContext(timeEng.getBoxes());
        ALT_RENKO_SCALES.forEach((alt) => markStaticContext(altEnginesRef.current[alt.key].getBoxes()));
      }
      publish(contextEnd); // o dia anterior aparece instantaneamente inteiro na tela!
      const replayTicks = Math.max(1, ticks.length - contextEnd);

      // Compasso de velocidade adaptativo pelo volume total de ticks da fita:
      // Em 1x: reprodução em velocidade fluida permitindo acompanhar a formação dos blocos e Heikin-Ashi (~2-3min por pregão).
      // Em 2x, 3x, 5x, 10x: acelera o avanço para análise ágil e instantânea.
      const isDense = replayTicks > 25000;
      const paceFor = (s: number) => {
        // FRAÇÕES: 0,5x entrega 1 tick a cada 60ms e 0,25x a cada 120ms
        // SEM DESCARTAR NENHUM TICK — cada tick é processado fielmente.
        if (s <= 0.5) {
          return { speed: s, stepMs: s <= 0.25 ? 120 : 60, chunk: 1, divisor: 1 };
        }
        const speed = Math.max(1, Math.min(10, Math.round(s)));
        if (speed === 1) {
          return { speed: 1, stepMs: 30, chunk: isDense ? 45 : 4, divisor: 1 };
        }
        if (speed === 2) {
          return { speed: 2, stepMs: 25, chunk: isDense ? 100 : 8, divisor: 1 };
        }
        if (speed === 3) {
          return { speed: 3, stepMs: 20, chunk: isDense ? 220 : 18, divisor: 1 };
        }
        if (speed === 5) {
          return { speed: 5, stepMs: 16, chunk: isDense ? 500 : 40, divisor: 1 };
        }
        // 10x = Modo ultrarrápido
        return { speed: 10, stepMs: 16, chunk: isDense ? 1200 : 90, divisor: 1 };
      };

      let pace = paceFor(simulationSpeedRef.current);

      let cursor = contextEnd;

      let iters = 0;

      let timerId: number | null = null;

      let done = false;



      const finish = (aborted: boolean) => {

        if (done) return;

        done = true;

        if (timerId !== null) clearTimeout(timerId);

        replayAbortRef.current = null;

        seriesCollectorService.endBatch();

        shadowRobotService.endBatch();

        if (!operate) allTicksRef.current = ticks.slice(0, Math.max(cursor, contextEnd)); // no modo opera o próprio feed monta o buffer

        publish(cursor);

        setReplayProgress(0);

        // Se alguma ordem do replay ainda estiver aberta na linha de chegada,
        // liquida a mercado no preço final para consolidar o PnL sem deixar posições soltas
        const lastTick = ticks[Math.max(0, Math.min(cursor - 1, ticks.length - 1))];
        const finalPrice = lastTick ? lastTick.price : currentPrice;

        replaySessionOrdersRef.current = replaySessionOrdersRef.current.map((o) => {
          if ((o.status === 'OPEN' || o.status === 'PENDING_LIMIT') && isOrderForAsset(o, asset)) {
            const safeFinal = isPriceSaneForAsset(finalPrice, asset) ? finalPrice : (isPriceSaneForAsset(o.entryPrice, asset) ? o.entryPrice : asset.basePrice);
            const pts = isPriceSaneForAsset(o.entryPrice, asset) ? (o.type === 'BUY' ? safeFinal - o.entryPrice : o.entryPrice - safeFinal) : 0;
            const rc = o.remainingContracts ?? o.contracts ?? 1;
            const fin = pointsToBRL(pts, rc, asset) + (o.partialFinancial || 0);
            const closeEvt = OrderAuditService.createEvent(
              'DAY_CLOSE_FORCED',
              `Encerramento do Replay (${pts >= 0 ? '+' : ''}${pts} pts)`,
              `Ordem liquidada a mercado no preço de fechamento do replay (${finalPrice} pts) · R$ ${fin.toFixed(2)}`,
              finalPrice,
              rc
            );
            return {
              ...o,
              status: 'CLOSED_MANUAL' as const,
              exitPrice: finalPrice,
              exitTimestamp: Date.now(),
              exitTimeStr: new Date().toTimeString().split(' ')[0],
              exitReason: 'DAY_CLOSE' as const,
              pointsResult: pts,
              financialResult: fin,
              auditTrail: o.auditTrail ? [...o.auditTrail, closeEvt] : [closeEvt],
            };
          }
          return o;
        });

        const finalOrders = [...replaySessionOrdersRef.current];

        setOrders((prev) => {
          // Isolamento de sessão: limpa ordens simuladas de replay para a sessão DEMO retornar sem contaminação
          return prev.filter((o) => (o.session_type || (o.isRealMT5 ? 'DEMO' : 'REPLAY')) !== 'REPLAY' && o.isRealMT5);
        });

        const pregaoDateStr = targetDayToUse && targetDayToUse !== 'synthetic' ? targetDayToUse.split('-').reverse().join('/') : undefined;
        const closedOrdersForReplay = finalOrders.filter((o) => o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT');
        const metrics = ReplayHistoryService.computeMetrics(finalOrders, asset.id);

        try {
          ReplayHistoryService.saveSession({
            assetId: asset.id,
            symbol: asset.primarySymbol,
            strategyName: activeStrategyName || config.profileName || 'Estratégia Renko',
            strategyMode: config.strategyMode,
            entryTriggerType: config.entryTriggerType || 'MARKET_ON_CLOSE',
            pullbackTarget: config.pullbackTarget,
            pullbackCustomPoints: config.pullbackCustomPoints,
            antiClimaxFilterEnabled: config.antiClimaxFilterEnabled,
            boxPoints: config.boxPoints,
            totalTicks: cursor,
            totalTrades: metrics.totalTrades,
            wins: metrics.wins,
            losses: metrics.losses,
            flips: metrics.flips,
            winRate: metrics.winRate,
            profitFactor: metrics.profitFactor,
            totalPoints: metrics.totalPoints,
            totalFinancial: metrics.totalFinancial,
            maxDrawdownPoints: metrics.maxDrawdownPoints,
            maxDrawdownFinancial: metrics.maxDrawdownFinancial,
            orders: [...finalOrders],
          });

          // Notifica os componentes imediatamente via evento para atualizar em tempo real
          window.dispatchEvent(new CustomEvent('replay_history_updated'));

          setAssetStrategies((prev) => {
            const k = toAssetKey(asset.id);
            const list = prev[k] || [];
            // Agrupa PnL e contagem de trades estritamente por Magic das ordens fechadas
            const pnlByMagic: Record<number, { pnl: number; trades: number }> = {};
            for (const o of closedOrdersForReplay) {
              const m = o.magicNumber || 102030;
              if (!pnlByMagic[m]) pnlByMagic[m] = { pnl: 0, trades: 0 };
              pnlByMagic[m].pnl += o.financialResult || 0;
              pnlByMagic[m].trades += 1;
            }

            const nextList = list.map((s) => {
              const match = pnlByMagic[s.magic];
              if (match) {
                return { ...s, pnl: s.pnl + match.pnl, trades: s.trades + match.trades };
              }
              return s;
            });
            return { ...prev, [k]: nextList };
          });

          const shadowSnap = shadowRobotService.getSnapshot();
          const collectorSnap = seriesCollectorService.getSnapshot();
          const now = Date.now();
          const round = buildRound({
            startedAt: roundStartTsRef.current || now,
            finishedAt: now,
            roundStartTs: roundStartTsRef.current || now,
            meta: {
              days: replayTargetDays,
              speed: pace.speed,
              seed: run.source === 'REAL' ? 0 : seedForRun,
              operated: operate,
              aborted,
              source: run.source,
              volumeSource: run.volumeSource,
              fonte: run.fonte,
              tickCount: cursor,
            },
            assetId: asset.id,
            assetSymbol: asset.primarySymbol,
            boxLabel: renkoScaleLabel(config.boxPoints, asset),
            strategyName: activeStrategyName,
            strategyId: config.strategyId ?? null,
            liveMix: mt5State.status === 'CONNECTED',
            realOrders: finalOrders,
            shadowTrades: shadowSnap.trades,
            collectorTrades: (Object.keys(collectorSnap.series) as SeriesKey[]).map((k) => ({
              series: k,
              trades: collectorSnap.series[k].trades,
            })),
          });
          roundAuditService.record(round);
        } catch (e) {
          console.error('Erro ao registrar histórico de replay:', e);
        }

        setLastReplay({
          days: replayTargetDays, speed: pace.speed, seed: run.source === 'REAL' ? 0 : seedForRun, operated: operate, aborted,
          source: run.source, volumeSource: run.volumeSource, origin: run.origin, fonte: run.fonte,
          tickCount: cursor,
          pregaoLabel: run.source === 'REAL' ? (pregaoDateStr || label) : undefined,
          pnl: closedOrdersForReplay.reduce((acc, o) => acc + (o.financialResult || 0), 0),
          trades: closedOrdersForReplay.length,
          openCount: 0,
        });

        isReplayingRef.current = false;
        setIsReplaying(false);

        // Fim do ensaio: a ponte volta ao estado ao vivo e restaura o último pregão na tela.
        try {
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ action: 'REPLAY_END' }));
            wsRef.current.send(JSON.stringify({ action: 'GET_BACKFILL', symbol: chartSymbolFor(asset) }));
          }
        } catch { }

        setLatestToast({
          id: `replay-${Date.now()}`,
          type: 'INFO',
          title: aborted
            ? `REPLAY INTERROMPIDO: ${cursor.toLocaleString('pt-BR')} DE ${ticks.length.toLocaleString('pt-BR')} TICKS`
            : `REPLAY CONCLUÍDO: ${replayTargetDays} DIA(S) DE HISTÓRICO`,
          description: `${aborted
              ? `${cursor.toLocaleString('pt-BR')} ticks reproduzidos; o feed ao vivo retoma do último preço.`
              : `${replayTicks.toLocaleString('pt-BR')} ticks ${run.source === 'REAL' ? (run.origin === 'BANK' ? 'REAIS capturados' : 'REAIS do MT5') : 'sintéticos'
              } reproduzidos com sucesso no pregão de ${label}.`
            } ${run.source === 'REAL'
              ? `Fonte: Fita Real B3 (${pregaoDateStr || label}), ${fonteReplayLabel(run.source, run.volumeSource, run.fonte, run.origin)}.`
              : `Seed do pregão: #${seedForRun}.`
            } Velocidade ${pace.speed}x.${operate ? ' Operações ativas na simulação (Paper Trading).' : ' Replay silencioso (OPERA desligado).'}`,
          timestamp: Date.now(),
        });

      };



      const step = () => {

        // Velocidade relida a cada passo → a caixa "Nx" responde durante a corrida

        pace = paceFor(simulationSpeedRef.current);

        const upto = Math.min(ticks.length, cursor + pace.chunk);

        // Processa todos os ticks da fatia sequencialmente (sem descartar ticks)
        for (; cursor < upto; cursor += 1) stepFor(ticks[cursor]);
        publish(upto);

        // O buffer de ticks (contador da tela Simulador e repick das séries) sincroniza a cada

        // ~10 passos — copiar dezenas de milhares de ticks 25x por segundo sairia caro.

        // No modo OPERA quem preenche o buffer é o próprio handleIncomingTick.

        if (!operate && (iters % 10 === 0 || upto >= ticks.length)) allTicksRef.current = ticks.slice(0, upto);

        iters += 1;

        setReplayProgress(Math.round(((upto - contextEnd) / Math.max(1, replayTicks)) * 100));

        if (upto >= ticks.length) {

          finish(false);

          return;

        }

        timerId = window.setTimeout(step, pace.stepMs);

      };



      replayAbortRef.current = () => finish(true);

      step();

    }, 60);

  };



  // Parar a reprodução no meio do caminho (o período já desenhado fica na tela e no coletor)
  const handleStopReplay = (isRemoteSync?: boolean) => {
    if (replayAbortRef.current) {
      replayAbortRef.current();
    } else {
      isReplayingRef.current = false;
      setIsReplaying(false);
    }
    if (!isRemoteSync) {
      try {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ action: 'REPLAY_STOP_SYNC', senderId: tabSessionIdRef.current }));
          wsRef.current.send(JSON.stringify({ action: 'REPLAY_END' }));
          wsRef.current.send(JSON.stringify({ action: 'GET_BACKFILL', symbol: chartSymbolFor(asset) }));
        }
      } catch { }
      try {
        saasChannelRef.current?.postMessage({ type: 'REPLAY_STOP_SYNC', senderId: tabSessionIdRef.current });
      } catch { }
    }
  };

  useEffect(() => {
    handleReplayHistoryRef.current = handleReplayHistory;
    handleStopReplayRef.current = handleStopReplay;
    toggleMT5ConnectRef.current = toggleMT5Connect;
    handleBoletaConfigPatchRef.current = handleBoletaConfigPatch;
  });



  // Se a página fechar/HMR desmontar o App no meio do replay, encerra o timer restante

  useEffect(() => () => { replayAbortRef.current?.(); }, []);



  // SEM REPLAY AUTOMÁTICO NO BOOT (Ciclo 12 — regra do operador). Existia aqui um efeito que,

  // ao abrir a plataforma, disparava o replay sozinho: desenhava o pregão com timestamps de

  // HORA DE SESSÃO (à vezes à frente do relógio real), ZERAVA as ordens do livro e, enquanto

  // rodava (`isReplaying`), bloqueava o ▶ SIM — era o "auto roda de um jeito, manual de outro".

  // Agora o boot é parado e vazio por design: história na tela só por comando manual

  // (setinha da tira de status), mercado vivo só pelo ▶ SIM ou pela ponte MT5.



  // AVISO DA CONVERSÃO DA TRAVA DE HORÁRIO: a migração roda no initializer do `config` (antes de

  // qualquer efeito) e devolve o que ela tocou. Só aparece na primeira abertura depois dessa regra

  // e só fala de quem estava na janela antiga INTACTA — estratégia ajustada por você nunca é aberta.

  useEffect(() => {

    const m = windowMigrationRef.current;

    if (!m || (!m.config && m.strategies === 0)) return;

    const timer = setTimeout(() => {

      setLatestToast({

        id: `window-migration-${Date.now()}`,

        type: 'INFO',

        title: `TRAVA DE HORÁRIO: LIBERADO DAS 08:55 ÀS 17:30`,

        description: `${[

          m.config ? 'A estratégia ativa' : '',

          m.strategies > 0 ? `${m.strategies} estratégia(s) salvas do Estúdio` : '',

        ]

          .filter(Boolean)

          .join(' e ')} estavam na janela antiga sem nenhum ajuste e foram convertidas: entradas das 08:55 às 17:30 (leilão à vista, EA livre desde o 1º candle) e zeragem compulsória às 17:30. Valores que você tinha mexido ficaram intactos.`,

        timestamp: Date.now(),

      });

    }, 600);

    return () => clearTimeout(timer);

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, []);



  // AVISO DA ALAVANCA A (mãe no breakeven): roda uma vez por versão de flag e só fala de quem
  // estava com a mãe de Pirâmide 100% desprotegida. Estratégia que você já protegeu não é tocada.

  useEffect(() => {

    const m = mainBreakevenRef.current;

    if (!m || (!m.config && m.strategies === 0)) return;

    const timer = setTimeout(() => {

      setLatestToast({

        id: `main-breakeven-migration-${Date.now()}`,

        type: 'INFO',

        title: `PIRÂMIDE: MÃE AGORA PROTEGIDA NO BREAKEVEN`,

        description: `${[

          m.config ? 'A estratégia ativa' : '',

          m.strategies > 0 ? `${m.strategies} estratégia(s) salvas do Estúdio` : '',

        ]

          .filter(Boolean)

          .join(' e ')} estavam com a ordem mãe sem nenhuma proteção (o lucro da pirâmide voltava na virada de fluxo). Agora, a cada TP de pirâmide o stop da mãe sobe para o breakeven (+ as taxas). O banco A/B triplicou a mesa no pregão sintético. Você pode reverter na caixinha em Ajustes → Pirâmide.`,

        timestamp: Date.now(),

      });

    }, 1000);

    return () => clearTimeout(timer);

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, []);



  // AVISO DA ALAVANCA B (filtro de acumulação ER desligado): roda uma vez por versão de flag e só
  // fala de quem estava com o filtro no default intocado. Filtro que você calibrou não é tocado.
  useEffect(() => {
    const m = consolidationOffRef.current;
    if (!m || (!m.config && m.strategies === 0)) return;
    const timer = setTimeout(() => {
      setLatestToast({
        id: `consolidation-off-migration-${Date.now()}`,
        type: 'INFO',
        title: `PIRÂMIDE: FILTRO DE ACUMULAÇÃO (ER) DESLIGADO`,
        description: `${[
          m.config ? 'A estratégia ativa' : '',
          m.strategies > 0 ? `${m.strategies} estratégia(s) salvas do Estúdio` : '',
        ]
          .filter(Boolean)
          .join(' e ')} tinham o Filtro de Acumulação ligado no valor padrão. O banco A/B (3 pregões sintéticos + real) mostrou que ele estava sobre-filtrando: silenciava scalps de pirâmide que fechavam alvo. Sem o filtro, a expectativa quase triplica e o rebaixamento cai. Você pode religar em Ajustes → Filtros de Regime.`,
        timestamp: Date.now(),
      });
    }, 2000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // AVISO DO LIMIAR ADAPTATIVO (P60) DESLIGADO: roda uma vez por versão de flag e só fala de quem
  // estava com o adaptativo ligado no Δ padrão. Quem calibrou o Δ por conta própria não é tocado.
  useEffect(() => {
    const m = adaptiveOffRef.current;
    if (!m || (!m.config && m.strategies === 0)) return;
    const timer = setTimeout(() => {
      setLatestToast({
        id: `adaptive-off-migration-${Date.now()}`,
        type: 'INFO',
        title: `PIRÂMIDE: LIMIAR ADAPTATIVO (P60) DESLIGADO`,
        description: `${[
          m.config ? 'A estratégia ativa' : '',
          m.strategies > 0 ? `${m.strategies} estratégia(s) salvas do Estúdio` : '',
        ]
          .filter(Boolean)
          .join(' e ')} tinham o limiar adaptativo ligado no valor padrão. Em testes ao vivo, o corte pelo P60 do pregão subia acima do Δ dos boxes e travava as entradas (o "SINAL FRACO"). No banco A/B (3 seeds), desligá-lo deu mais ordens, rebaixamento ~30% menor e expectativa igual ou melhor. Revertido quando quiser: Ajustes → Gatilho → "Limiar adaptativo".`,
        timestamp: Date.now(),
      });
    }, 2600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // AVISO DO Δ FÍSICO DO FUNIL (150 → 100): roda uma vez por versão de flag e só fala de quem
  // estava com o Δ no padrão antigo. Quem calibrou o Δ por conta própria não é tocado.
  useEffect(() => {
    const m = delta100Ref.current;
    if (!m || (!m.config && m.strategies === 0)) return;
    const timer = setTimeout(() => {
      setLatestToast({
        id: `delta-100-migration-${Date.now()}`,
        type: 'INFO',
        title: `PIRÂMIDE: Δ MÍNIMO DO FUNIL BAIXOU PARA 100`,
        description: `${[
          m.config ? 'A estratégia ativa' : '',
          m.strategies > 0 ? `${m.strategies} estratégia(s) salvas do Estúdio` : '',
        ]
          .filter(Boolean)
          .join(' e ')} estavam com o Δ físico no padrão antigo (150). Com o limiar adaptativo desligado, o banco de 3 seeds mostrou que Δ 100 domina: mais ordens, maior fator de lucro e rebaixamento menor. Revertido quando quiser: Ajustes → Gatilho → "Delta mínimo".`,
        timestamp: Date.now(),
      });
    }, 3200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // AVISO DO Δ FÍSICO DO FUNIL (100 → 50): roda uma vez por versão de flag e só fala de quem
  // estava com o Δ no padrão antigo (100). Quem calibrou por conta própria não é tocado.
  useEffect(() => {
    const m = delta50Ref.current;
    if (!m || (!m.config && m.strategies === 0)) return;
    const timer = setTimeout(() => {
      setLatestToast({
        id: `delta-50-migration-${Date.now()}`,
        type: 'INFO',
        title: `PIRÂMIDE: Δ MÍNIMO DO FUNIL BAIXOU PARA 50`,
        description: `${[
          m.config ? 'A estratégia ativa' : '',
          m.strategies > 0 ? `${m.strategies} estratégia(s) salvas do Estúdio` : '',
        ]
          .filter(Boolean)
          .join(' e ')} estavam com o Δ físico no padrão antigo (100). No banco A/B headless (10 réplicas × 10 dias), Δ 50 dominou Δ 100 em todos os eixos e em 10/10 réplicas: +23% PnL, fator 1,93→2,06 e rebaixamento ~28% menor. Abaixo de ~50 é platô. Calibrado em sintético (a base real chega M1_RATE). Revertido quando quiser: Ajustes → Gatilho → "Delta mínimo".`,
        timestamp: Date.now(),
      });
    }, 3800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // AVISO DO FUNIL AUTO-CALIBRADO: roda uma vez por versão de flag e só fala de quem estava no
  // pacote padrão intocado (adaptativo OFF + Δ50 + sem divergência). Quem calibrou por conta própria não é tocado.
  useEffect(() => {
    const m = autoCalRef.current;
    if (!m || (!m.config && m.strategies === 0)) return;
    const timer = setTimeout(() => {
      setLatestToast({
        id: `auto-cal-migration-${Date.now()}`,
        type: 'INFO',
        title: 'PIRÂMIDE: FUNIL AGORA SE AUTO-CALIBRA PELO PREGÃO',
        description: `${[
          m.config ? 'A estratégia ativa' : '',
          m.strategies > 0 ? `${m.strategies} estratégia(s) salvas do Estúdio` : '',
        ]
          .filter(Boolean)
          .join(' e ')} estavam no pacote antigo. O corte de sinal deixou de ser um número físico fixo: agora é o MAIOR valor entre o percentil 60 das agressões do PRÓPRIO dia e 1,3× a média do dia, e só vale box cuja divergência de fluxo (|Δ| ÷ volume do tijolo) é ≥ 40% — régua relativa que sobrevive à mudança de volatilidade (eleição, pânico). Na base real WINZ26 (11 pregões): PF 2,43→3,94, rebaixamento R$ 759→318, o único braço com todos os pregões positivos. Δ 50 continua valendo só nos 10 primeiros boxes do dia (aquecimento). Reversível: Ajustes → Gatilho → desmarque "Limiar Auto-Calibrado" e leve "Divergência de Fluxo" a 0%.`,
        timestamp: Date.now(),
      });
    }, 4400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);



  // AVISO DO FUNIL SEL-A (P70 · piso 1,6 · div 50%): roda uma vez por versão de flag e só fala de
  // quem estava no pacote Cycle 17 intocado (ON + Δ50 + div 0,4). Quem calibrou por conta própria não é tocado.
  useEffect(() => {
    const m = funnelSelARef.current;
    if (!m || (!m.config && m.strategies === 0)) return;
    const timer = setTimeout(() => {
      setLatestToast({
        id: `funnel-sela-migration-${Date.now()}`,
        type: 'INFO',
        title: 'PIRÂMIDE: FUNIL APERTADO PARA MELHORAR A PERFORMANCE',
        description: `${[
          m.config ? 'A estratégia ativa' : '',
          m.strategies > 0 ? `${m.strategies} estratégia(s) salvas do Estúdio` : '',
        ]
          .filter(Boolean)
          .join(' e ')} estavam no pacote auto-calibrado anterior. Como o EA vinha no breakeven, um A/B na base real WINZ26 (11 pregões, a mesma máquina do terminal) mostrou que as alavancas que sobem a qualidade por trade são PISO e DIVERGÊNCIA (o percentil é quase inerte). O funil foi ao braço SEL-A: corte no maior valor entre o P60→P70 das agressões do dia e o piso 1,3×→1,6× a média, exigindo divergência de fluxo 40%→50% do volume do tijolo. Resultado no bench: PF 3,71→4,17 e R$/trade 15,9→21,4, mantendo os 11 pregões positivos (menos sinais, cada um melhor). Ajustável a qualquer momento no painel abaixo do gráfico (Percentil / Piso / Divergência).`,
        timestamp: Date.now(),
      });
    }, 5200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);



  // AVISO DA TROCA DO PREÇO DE REFERÊNCIA DO ATIVO: roda uma única vez por versão de flag e só

  // fala se havia ordem presa no preço antigo. Sai depois do aviso da trava de horário de propósito

  // (1,4s), porque a tela mostra um toast por vez — o que ficou por último é este.

  useEffect(() => {
    try {
      const raw = localStorage.getItem('fluxo_asset_last_price_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        let changed = false;
        for (const k of Object.keys(parsed)) {
          const sp = ASSETS[k as AssetId];
          if (sp && parsed[k]?.price) {
            const diff = Math.abs(parsed[k].price - sp.basePrice) / sp.basePrice;
            if (diff >= 0.4) {
              delete parsed[k];
              changed = true;
            }
          }
        }
        if (changed) {
          localStorage.setItem('fluxo_asset_last_price_v1', JSON.stringify(parsed));
        }
      }
    } catch { }
  }, []);

  useEffect(() => {

    const m = assetMigrationRef.current;

    if (!m || m.discarded === 0) return;

    const timer = setTimeout(() => {

      setLatestToast({

        id: `asset-migration-${Date.now()}`,

        type: 'INFO',

        title: `PREÇO DE REFERÊNCIA ATUALIZADO: ${asset.label} EM ${m.baseFormatted} PTS`,

        description: `${m.discarded} ordem(ns) do pregão salvo estava(m) aberta(s) em preço de outro nível de mercado e deixou(m) de ser posição viva (encerrada(s) manual, sem efeito no PnL). O histórico continua na auditoria. Conecte o MT5 para reconstruir o histórico real deste contrato.`,

        timestamp: Date.now(),

      });

    }, 1400);

    return () => clearTimeout(timer);

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, []);



  // AVISO DA SELEÇÃO DE ATIVO (Fase 2): a migração também roda no initializer do `config` e só

  // toca registro que não tinha `assetId` nem contrato reconhecível. Vai por último na fila

  // (2,2s) porque a tela mostra um toast por vez.

  useEffect(() => {

    const m = assetSelectionRef.current;

    if (!m || (!m.config && m.strategies === 0 && !m.auditCopied)) return;

    const timer = setTimeout(() => {

      const who = [

        m.config ? 'A estratégia ativa' : '',

        m.strategies > 0 ? `${m.strategies} estratégia(s) do Estúdio` : '',

      ]

        .filter(Boolean)

        .join(' e ');

      setLatestToast({

        id: `asset-selection-migration-${Date.now()}`,

        type: 'INFO',

        title: 'SELETOR DE ATIVO DISPONIBILIZADO',

        description: [

          who ? `${who} passaram a guardar o ativo escolhido (WIN) e o código do contrato.` : '',

          m.auditCopied

            ? 'O livro de auditoria ganhou uma prateleira por mercado (o conteúdo antigo foi copiado para WIN, nada apagado).'

            : '',

        ]

          .filter(Boolean)

          .join(' '),

        timestamp: Date.now(),

      });

    }, 2200);

    return () => clearTimeout(timer);

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, []);



  // AVISO DA TROCA DE CONTRATO DO GRÁFICO (vigente em vez de série contínua). Vai por último na

  // fila (3s) porque a tela mostra um toast por vez, e só aparece na primeira abertura depois da regra.

  useEffect(() => {

    const m = chartContractRef.current;

    if (!m || (!m.config && m.strategies === 0)) return;

    const timer = setTimeout(() => {

      setLatestToast({

        id: `chart-contract-migration-${Date.now()}`,

        type: 'INFO',

        title: `GRÁFICO AGORA ABRE O CONTRATO VIGENTE: ${m.to || asset.activeContract || asset.primarySymbol}`,

        description: `${[

          m.config ? 'A estratégia ativa' : '',

          m.strategies > 0 ? `${m.strategies} estratégia(s) salvas do Estúdio` : '',

        ]

          .filter(Boolean)

          .join(' e ')} estava(m) na série contínua ${asset.primarySymbol} sem nenhum ajuste manual e passou(ram) para ${chartSymbolFor(asset)

          }, o papel do pregão de hoje na corretora. A contínua continua sendo o símbolo dos testes longos de histórico; um vencimento digitado à mão por você nunca seria reescrito.`,

        timestamp: Date.now(),

      });

    }, 3000);

    return () => clearTimeout(timer);

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, []);



  // Avançar 1 tick manual

  const handleStepTick = () => {

    const nextTick = simulatorRef.current.generateNextTick();

    handleIncomingTick(nextTick);

  };



  // Injetar onda institucional (para testar convergência)

  const handleInjectLargeAggression = (type: 'BUY' | 'SELL') => {

    const now = Date.now();

    const currentP = simulatorRef.current.getPrice();

    const isBuy = type === 'BUY';

    // Uma variação mínima do ativo por tick injetado (WIN: 5 pts)

    const step = asset.tickSize;



    for (let i = 0; i < 6; i++) {

      const p = isBuy ? currentP + i * step : currentP - i * step;

      simulatorRef.current.setPrice(p);

      const tick: Tick = {

        id: `inject-${Date.now()}-${i}`,

        timestamp: now + i * 20,

        timeStr: new Date(now + i * 20).toTimeString().split(' ')[0],

        price: p,

        volume: 65 + i * 15,

        aggressor: isBuy ? 'BUY' : 'SELL',

        buyerBroker: isBuy ? 'BTG Pactual (Institucional)' : 'XP Investimentos',

        sellerBroker: isBuy ? 'Bradesco' : 'UBS Brasil (Institucional)',

      };

      handleIncomingTick(tick);

    }

  };



  // Limpar e reiniciar dados.

  // `assetOverride` (seletor, Fase 2): o config ainda é o ANTIGO quando a troca de ativo chama

  // isto no mesmo handler, então quem manda aqui é o spec passado, não o memo `asset`.

  // `keepAudit`: ao trocar de mercado NUNCA se limpa o livro do ativo antigo — ele é histórico

  // real de outro pregão; só o do ativo novo é que entra em cena.

  const handleResetData = (options?: {
    assetOverride?: AssetSpec;
    keepAudit?: boolean;
    boxPointsOverride?: number;
    rangePointsOverride?: number;
  }) => {
    const activeAsset = options?.assetOverride ?? asset;
    const newBoxPts = options?.boxPointsOverride ?? (options?.assetOverride ? nextBoxPointsFor(config.boxPoints, activeAsset).points : config.boxPoints);
    const newRangePts = options?.rangePointsOverride ?? (rangePoints || getAssetTradeParams(activeAsset.id).rangePoints || activeAsset.tradeDefaults.rangePoints);

    // A régua é o último preço REAL visto do ativo (se fresco) ou o basePrice do registro.
    const reference = referencePrice(activeAsset);
    const engine = engineRef.current;
    const sim = simulatorRef.current;

    if (options?.assetOverride) {
      engine.setAsset(activeAsset);
      sim.setAsset(activeAsset);
      ALT_RENKO_SCALES.forEach((alt) => altEnginesRef.current[alt.key].setAsset(activeAsset));
      shadowRobotService.resetBook();
      seriesCollectorService.reset();
    }

    sim.setPrice(reference);
    engine.setBoxPoints(newBoxPts);
    engine.initialize(reference);
    sessionStartRef.current = Date.now(); // PnL da sessão volta ao zero junto com o reinício

    setTicks([]);
    setBoxes([]);
    setSessionGaps([]);
    setCurrentBox(null);
    setCurrentPrice(reference);
    setCvd(0);
    setOrders([]);
    if (!options?.keepAudit) OrderAuditService.clearIntradayAudit(activeAsset.id);

    // Zera também as séries experimentais (Range e Tempo)
    allTicksRef.current = [];
    setRangePoints(newRangePts);
    rangeEngineRef.current.setRangePoints(newRangePts);
    rangeEngineRef.current.initialize(reference);
    timeEngineRef.current.initialize(reference);
    ALT_RENKO_SCALES.forEach((alt) => altEnginesRef.current[alt.key].initialize(reference));

    // Motor do Robô 2 na mesma régua e no ativo novo (a escala dele é derivada do tick atual)
    if (shadowRobotService.getEffectiveConfig()) {
      const sEng = ensureShadowEngine();
      if (sEng) {
        sEng.setAsset(activeAsset);
        sEng.initialize(reference);
      }
    }

    setRangeBoxes([]);
    setRangeCurrentBox(null);
    setTimeBoxes([]);
    setTimeCurrentBox(null);
  };

  const nextBoxPointsFor = (current: number, next: AssetSpec): { points: number; changed: boolean } => {

    const tick = next.tickSize > 0 ? next.tickSize : 1;

    const multipleOfTick = Number.isFinite(current / tick) && Math.abs(current / tick - Math.round(current / tick)) < 1e-9;

    const lo = Math.min(...next.renkoDefaults);

    const hi = Math.max(...next.renkoDefaults);

    if (multipleOfTick && current >= lo && current <= hi) return { points: current, changed: false };

    return { points: next.renkoDefaults[Math.floor(next.renkoDefaults.length / 2)] ?? current, changed: true };

  };



  /**

   * SELETOR DE ATIVO (Fase 2). Troca o spec, o símbolo que a ponte usa, a escala de Renko e o

   * livro de auditoria (cada ativo tem o seu). Três regras de segurança, todas de propósito:

   *  - posição aberta BLOQUEIA a troca (liquidar WIN a mercado para operar WDO é dinheiro real);

   *  - spec 'a_confirmar' (WDO/BTC) força o Robô OFF — o R$/ponto ainda não homologado não pode

   *    virar ordem na corretora;

   *  - nada apaga config, estratégias nem histórico do ativo que está saindo.

   */

  const handleSelectAsset = (id: AssetId) => {
    if (id === asset.id) return;
    const next = ASSETS[id];
    if (!next) return;

    const prevAssetKey = toAssetKey(asset.id || config.symbol);
    const nextAssetKey = toAssetKey(id);

    // 1. Salva o snapshot completo do ativo que estava na tela
    const currentState = assetStateRef.current[asset.id];
    if (currentState) {
      currentState.boxes = [...engineRef.current.getBoxes()];
      currentState.currentBox = engineRef.current.getCurrentBox();
      currentState.cvd = engineRef.current.getCvd();
      currentState.sessionGaps = [...engineRef.current.getSessionGaps()];
      currentState.rangeBoxes = [...rangeEngineRef.current.getBoxes()];
      currentState.rangeCurrentBox = rangeEngineRef.current.getCurrentBox();
      currentState.currentPrice = currentPrice;
      currentState.ticks = [...ticks];
      currentState.allTicks = [...allTicksRef.current];
    }
    OrderAuditService.saveIntradayOrders(orders, asset.id);

    // Salva os parâmetros e escalas do ativo saindo em seu slot individual
    EaConfigService.saveConfigForAsset(prevAssetKey, config);
    try {
      localStorage.setItem(`fluxo_chart_series_${prevAssetKey}`, chartSeries);
      localStorage.setItem(`fluxo_chart_range_pts_${prevAssetKey}`, String(rangePoints));
      localStorage.setItem(`fluxo_chart_time_sec_${prevAssetKey}`, String(timeframeSec));
    } catch { }

    saveAssetTradeParams(asset.id, {
      boxPoints: config.boxPoints,
      stopLossPoints: config.stopLossPoints,
      takeProfitPoints: config.takeProfitPoints,
      partialPoints: config.partialPoints,
      breakevenOffsetPoints: config.breakevenOffsetPoints,
      trailingDistancePoints: config.trailingDistancePoints,
      breakevenTriggerPoints: (config as any).breakevenTriggerPoints ?? 0,
      breakevenLockPoints: (config as any).breakevenLockPoints ?? 0,
      minDeltaThreshold: config.minDeltaThreshold,
      contracts: config.contracts,
      rangePoints: rangePoints,
    });

    // Limpeza de robôs em memória contra contaminação cruzada entre ativos (WIN vs WDO)
    shadowRobotService.resetBook();
    seriesCollectorService.reset();
    sessionStartRef.current = Date.now();

    const live = orders.filter((o) => o.status === 'OPEN' || o.status === 'PENDING_LIMIT');
    if (live.length > 0) {
      setLatestToast({
        id: `asset-switch-info-${Date.now()}`,
        type: 'INFO',
        title: `📊 VISUALIZANDO ABA ${next.label}`,
        description: `${live.length} posição(ões) em ${asset.label} continuam salvas e ativas em segundo plano no MT5.`,
        timestamp: Date.now(),
      });
    }

    const unconfirmed = next.status === 'a_confirmar';

    // 2. Carrega a configuração estritamente isolada do novo ativo (priorizando os parâmetros do Robô Mãe no painel)
    const loadedNextConfig = EaConfigService.loadSavedConfigForAsset(nextAssetKey);
    const defNext = EaConfigService.getDefaultConfigForAsset(nextAssetKey);
    const nextMotherStrat = (assetStrategies[nextAssetKey] || DEFAULT_STRATEGIES_BY_ASSET[nextAssetKey] || []).find(
      (s) => s.magic === 102030 || s.id.includes('mother')
    );
    const nextMp = nextMotherStrat?.customParams;

    let saneBoxPoints = nextMp?.boxPoints ?? loadedNextConfig.boxPoints ?? defNext.boxPoints;
    let saneDelta = nextMp?.minDeltaThreshold ?? loadedNextConfig.minDeltaThreshold ?? defNext.minDeltaThreshold;
    let saneSL = nextMp?.stopLossPoints ?? loadedNextConfig.stopLossPoints ?? defNext.stopLossPoints;
    let saneTP = nextMp?.takeProfitPoints ?? loadedNextConfig.takeProfitPoints ?? defNext.takeProfitPoints;
    const saneContracts = nextMp?.contracts ?? loadedNextConfig.contracts ?? defNext.contracts;

    if (id === 'WDO') {
      if (!saneBoxPoints || saneBoxPoints > 5) saneBoxPoints = 2.5;
      if (!saneDelta || saneDelta > 50) saneDelta = 15;
      if (!saneSL || saneSL > 20) saneSL = 2.5;
      if (!saneTP || saneTP > 30) saneTP = 5.0;
    } else if (id === 'BTCBR' || (id as string) === 'BIT') {
      if (!saneDelta || saneDelta > 100) saneDelta = 50;
    } else if (id === 'WIN') {
      if (!saneDelta || saneDelta < 150) saneDelta = 300;
      if (!saneBoxPoints) saneBoxPoints = 50;
    }

    const updated: AutomationConfig = {
      ...defNext,
      ...loadedNextConfig,
      boxPoints: saneBoxPoints,
      minDeltaThreshold: saneDelta,
      stopLossPoints: saneSL,
      takeProfitPoints: saneTP,
      contracts: saneContracts,
      ...(nextMp?.breakevenTriggerPoints !== undefined ? { breakevenTriggerPoints: nextMp.breakevenTriggerPoints } : {}),
      ...(nextMp?.breakevenOffsetPoints !== undefined ? { breakevenOffsetPoints: nextMp.breakevenOffsetPoints } : {}),
      ...(nextMp?.trailingActivationPoints !== undefined ? { trailingActivationPoints: nextMp.trailingActivationPoints } : {}),
      ...(nextMp?.trailingDistancePoints !== undefined ? { trailingDistancePoints: nextMp.trailingDistancePoints } : {}),
      ...(nextMp?.maxPyramids !== undefined ? { maxPyramids: nextMp.maxPyramids } : {}),
      // Filtros memorizados por ativo com fallback nos valores ótimos
      flowTrendFilterEnabled: loadedNextConfig.flowTrendFilterEnabled ?? defNext.flowTrendFilterEnabled ?? true,
      flowTrendLookback: loadedNextConfig.flowTrendLookback ?? defNext.flowTrendLookback ?? 20,
      antiClimaxFilterEnabled: loadedNextConfig.antiClimaxFilterEnabled ?? defNext.antiClimaxFilterEnabled ?? true,
      antiClimaxMinScore: loadedNextConfig.antiClimaxMinScore ?? defNext.antiClimaxMinScore ?? 4,
      antiClimaxMaxScore: loadedNextConfig.antiClimaxMaxScore ?? defNext.antiClimaxMaxScore ?? 6,
      consolidationFilterEnabled: loadedNextConfig.consolidationFilterEnabled ?? defNext.consolidationFilterEnabled ?? true,
      consolidationErMax: loadedNextConfig.consolidationErMax ?? defNext.consolidationErMax ?? (id === 'WDO' ? 0.25 : 0.35),
      exhaustionFilterEnabled: loadedNextConfig.exhaustionFilterEnabled ?? defNext.exhaustionFilterEnabled ?? true,
      adaptiveThresholdEnabled: loadedNextConfig.adaptiveThresholdEnabled ?? defNext.adaptiveThresholdEnabled ?? true,
      adaptiveThresholdPercentile: loadedNextConfig.adaptiveThresholdPercentile ?? defNext.adaptiveThresholdPercentile ?? (id === 'WDO' ? 0.65 : 0.70),
      adaptiveFloorMultiple: loadedNextConfig.adaptiveFloorMultiple ?? defNext.adaptiveFloorMultiple ?? (id === 'WDO' ? 1.2 : 1.6),
      flowDivergenceMin: loadedNextConfig.flowDivergenceMin ?? defNext.flowDivergenceMin ?? (id === 'WDO' ? 0.35 : 0.50),
      assetId: id,
      symbol: chartSymbolFor(next),
      active: unconfirmed ? false : (loadedNextConfig.active ?? false),
      lastSavedTimestamp: Date.now(),
    };

    activeAssetIdRef.current = id;
    EaConfigService.saveConfigForAsset(nextAssetKey, updated);
    EaConfigService.saveConfig(updated);
    setConfigsByAsset((prev) => ({
      ...prev,
      [prevAssetKey]: config,
      [nextAssetKey]: updated,
    }));
    setConfig(updated);
    setReplayOperates(false);

    // 3. Restaura as escalas e visualização isoladas do novo ativo
    let nextRangePts = next.tradeDefaults.rangePoints;
    try {
      const nextSeries = (localStorage.getItem(`fluxo_chart_series_${nextAssetKey}`) as ChartSeries) || 'renko';
      setChartSeries(nextSeries);
      const savedRange = Number(localStorage.getItem(`fluxo_chart_range_pts_${nextAssetKey}`));
      if (savedRange && Number.isFinite(savedRange)) {
        nextRangePts = savedRange;
      }
      setRangePoints(nextRangePts);
      const nextTimeSec = Number(localStorage.getItem(`fluxo_chart_time_sec_${nextAssetKey}`)) || 30;
      setTimeframeSec(nextTimeSec);
    } catch { }

    const assetParams = getAssetTradeParams(id);
    const targetState = assetStateRef.current[id];

    const isPriceSane = (p?: number) =>
      Number.isFinite(p) && (p || 0) > 0 && Math.abs((p || 0) - next.basePrice) / next.basePrice < 0.4;
    const isBoxSane = (b: RenkoBox) =>
      isPriceSane(b.close) && isPriceSane(b.open) && (!b.high || isPriceSane(b.high)) && (!b.low || isPriceSane(b.low));

    if (targetState) {
      targetState.boxes = targetState.boxes.filter(isBoxSane);
      targetState.allTicks = targetState.allTicks.filter((t) => isPriceSane(t.price));
      targetState.ticks = targetState.ticks.filter((t) => isPriceSane(t.price));
      if (targetState.currentBox && !isPriceSane(targetState.currentBox.open)) {
        targetState.currentBox = null;
      }
      if (!isPriceSane(targetState.currentPrice)) {
        targetState.currentPrice = targetState.boxes.length > 0
          ? targetState.boxes[targetState.boxes.length - 1].close
          : (targetState.allTicks.length > 0 ? targetState.allTicks[targetState.allTicks.length - 1].price : referencePrice(next));
      }
      targetState.engine.setAsset(next);
      targetState.engine.setBoxPoints(assetParams.boxPoints);
      engineRef.current = targetState.engine;
      rangeEngineRef.current = targetState.rangeEngine;
      timeEngineRef.current = targetState.timeEngine;
      allTicksRef.current = targetState.allTicks;
    }

    pendingUiUpdateRef.current.latestPrice = targetState ? targetState.currentPrice : referencePrice(next);
    pendingUiUpdateRef.current.pendingTicks = [];
    pendingUiUpdateRef.current.boxesChanged = false;
    pendingUiUpdateRef.current.rangeBoxesChanged = false;
    pendingUiUpdateRef.current.timeBoxesChanged = false;

    const hasSaneBoxes = Boolean(targetState && targetState.boxes.length > 0 && isPriceSane(targetState.boxes[0].open));

    if (hasSaneBoxes && targetState) {
      setBoxes([...targetState.boxes]);
      setSessionGaps([...targetState.sessionGaps]);
      setCurrentBox(targetState.currentBox);
      setCvd(targetState.cvd);
      setTicks([...targetState.ticks]);
      setRangeBoxes([...targetState.rangeBoxes]);
      setRangeCurrentBox(targetState.rangeCurrentBox);
      const safeP = isPriceSane(targetState.currentPrice) ? targetState.currentPrice : referencePrice(next);
      setCurrentPrice(safeP);
    } else if (targetState && targetState.allTicks.length > 0 && isPriceSane(targetState.allTicks[0].price)) {
      targetState.engine.setAsset(next);
      targetState.engine.setBoxPoints(assetParams.boxPoints);
      targetState.engine.initialize(targetState.allTicks[0].price, targetState.allTicks[0].timestamp);
      for (const t of targetState.allTicks) {
        targetState.engine.processTick(t, updated);
      }
      targetState.boxes = [...targetState.engine.getBoxes()];
      targetState.currentBox = targetState.engine.getCurrentBox();
      targetState.cvd = targetState.engine.getCvd();
      setBoxes([...targetState.boxes]);
      setCurrentBox(targetState.currentBox);
      setCvd(targetState.cvd);
      const lastP = targetState.allTicks[targetState.allTicks.length - 1].price;
      targetState.currentPrice = lastP;
      setCurrentPrice(lastP);
    } else {
      if (targetState) {
        targetState.engine.setAsset(next);
        targetState.engine.setBoxPoints(assetParams.boxPoints);
        targetState.engine.initialize(referencePrice(next));
        targetState.rangeEngine.setRangePoints(nextRangePts);
        targetState.rangeEngine.initialize(referencePrice(next));
        targetState.timeEngine.initialize(referencePrice(next));
        targetState.boxes = [];
        targetState.currentBox = null;
        targetState.allTicks = [];
        targetState.ticks = [];
        targetState.currentPrice = referencePrice(next);
      }
      setBoxes([]);
      setSessionGaps([]);
      setCurrentBox(null);
      setCurrentPrice(referencePrice(next));
      setCvd(0);
      setTicks([]);
      allTicksRef.current = [];
      setRangeBoxes([]);
      setRangeCurrentBox(null);
    }

    const nextSaved = OrderAuditService.loadIntradayOrders(next) ?? [];
    const filteredNext = mt5State.status === 'CONNECTED'
      ? nextSaved
      : nextSaved.filter((o) => o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT');
    setOrders(filteredNext);

    if (updated.strategyId) {
      StrategyLibraryService.updateStrategyConfig(updated.strategyId, {
        assetId: id,
        symbol: chartSymbolFor(next),
        boxPoints: updated.boxPoints,
        stopLossPoints: updated.stopLossPoints,
        takeProfitPoints: updated.takeProfitPoints,
        partialPoints: updated.partialPoints,
        breakevenOffsetPoints: updated.breakevenOffsetPoints,
        trailingDistancePoints: updated.trailingDistancePoints,
        minDeltaThreshold: updated.minDeltaThreshold,
        contracts: updated.contracts,
      });
    }

    // 4. Auto-ajusta e sincroniza as instâncias dos Robôs Direcionais com a escala e parâmetros ótimos do novo ativo
    if (allDirectionalRobotsRef.current) {
      const currentAssetStrats = assetStrategies[nextAssetKey] || DEFAULT_STRATEGIES_BY_ASSET[nextAssetKey] || [];
      const stratMap = new Map<number, StrategyCustomParams>();
      for (const s of currentAssetStrats) {
        if (s.customParams) {
          stratMap.set(s.magic, s.customParams);
        }
      }

      for (const r of Object.values(allDirectionalRobotsRef.current)) {
        r.setAsset(next);
        const matchingStrat = currentAssetStrats.find((s) => {
          if (s.magic === r.magic) return true;
          const pairItem = STRATEGY_EA_CATALOG.find((cat) => cat.buyMagic === s.magic || cat.sellMagic === s.magic);
          return Boolean(pairItem && (pairItem.buyMagic === r.magic || pairItem.sellMagic === r.magic));
        });

        if (matchingStrat && matchingStrat.isActive) {
          r.activate();
        } else {
          r.pause();
        }

        const custom = stratMap.get(r.magic);
        const rPatch: Partial<AutomationConfig> = {
          assetId: id,
          symbol: chartSymbolFor(next),
          contracts: custom?.contracts ?? updated.contracts,
          boxPoints: custom?.boxPoints ?? updated.boxPoints,
          stopLossPoints: custom?.stopLossPoints ?? updated.stopLossPoints,
          takeProfitPoints: custom?.takeProfitPoints ?? updated.takeProfitPoints,
          breakevenOffsetPoints: custom?.breakevenOffsetPoints ?? updated.breakevenOffsetPoints,
          trailingDistancePoints: custom?.trailingDistancePoints ?? updated.trailingDistancePoints,
          minDeltaThreshold: custom?.minDeltaThreshold ?? updated.minDeltaThreshold,
        };
        r.updateConfig(rPatch);
        r.resetBook();
      }
      syncDirectionalSnapshots();
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      setBfDiag(`ATIVO SELECIONADO → ${chartSymbolFor(next)} · box de ${assetParams.boxPoints} pts`);
      wsRef.current.send(JSON.stringify({
        action: 'SELECT_ASSET',
        assetId: id,
        symbol: chartSymbolFor(next),
        boxPoints: assetParams.boxPoints,
      }));
      try {
        const syncMsg = JSON.parse(EaConfigService.buildBridgeSyncMessage(updated));
        syncMsg.assetKey = nextAssetKey;
        syncMsg.symbol = chartSymbolFor(next);
        wsRef.current.send(JSON.stringify(syncMsg));
      } catch {
        wsRef.current.send(EaConfigService.buildBridgeSyncMessage(updated));
      }
      // O backfill é enviado automaticamente pelo backend ao processar SELECT_ASSET se o símbolo mudar.
      // Enviar GET_BACKFILL imediatamente após SELECT_ASSET duplicava a carga massiva de ticks no WebSocket.
      wsRef.current.send(JSON.stringify({ action: 'LIST_LOCAL_PREGOES', symbol: chartSymbolFor(next) }));
    }



    const sessionNote =

      updated.tradingStartTime === next.session.open && updated.tradingStopEntriesTime === next.session.close

        ? ''

        : ` A trava de horário continua em ${updated.tradingStartTime}–${updated.tradingStopEntriesTime}, e o pregão de ${next.label} é ${next.session.open}–${next.session.close} (ajustar por ativo vem na Fase 3).`;



    setLatestToast({

      id: `asset-switch-${Date.now()}`,

      type: 'INFO',

      title: unconfirmed ? `🧪 ENSAIO: ${next.label} (SPEC NÃO HOMOLOGADO)` : `ATIVO: ${next.label}`,

      description: `${next.contractNote}. Preço de referência ${formatPrice(referencePrice(next), next)} pts · escala ${formatPrice(assetParams.boxPoints, next)} pts (${renkoScaleLabel(assetParams.boxPoints, next)}).${unconfirmed ? ' Robô deixado OFF e ponte em seguro até você homologar R$/ponto, tick e casas decimais.' : ''}${sessionNote} Conectado ao MT5, baixe o script de novo: ele grava o símbolo na hora de subir a ponte.`,

      timestamp: Date.now(),

    });

  };



  // Estatísticas calculadas — contam SÓ o que foi fechado nesta abertura da página

  // (o livro de ordens continua persistido para a auditoria, mas o PnL do canto

  // direito zera a cada reinício para não confundir com resultados de sessões passadas)

  const sessionStartRef = React.useRef<number>(Date.now());

  // Chave de data local (YYYY-MM-DD) do pregão em tela, comparada a cada minuto para
  // detectar a virada do dia sem exigir recarregar o terminal.
  const hojeLocalRef = useRef<string>(hojeLocalKey());

  // ------------------------------------------------------------------
  // ESTADO DA BOLETA — troca de ativo OU virada de pregão (dia).
  // Cada ativo opera de forma isolada: o filtro isOrderForAsset(o, asset)
  // já garante que a boleta exiba apenas as ordens do ativo ativo.
  // Na troca de ativo, preservamos as ordens em memória (para poder alternar
  // entre WIN, WDO e BIT sem perder o histórico do pregão de cada um).
  // Apenas atualizamos a referência do ativo anterior.
  // A virada do dia (hojeLocalKey) continua zerando para iniciar novo pregão limpo.
  // ------------------------------------------------------------------
  const prevAssetIdRef = useRef<string | null>(null);

  useEffect(() => {
    prevAssetIdRef.current = asset.id;
  }, [asset.id]);

  // Reinicializa o preço corrente ao trocar de ativo: usa o basePrice do novo ativo
  // em vez de retainer o valor do ativo anterior (evita que a boleta fique com
  // o preço de WIN/R$ 171.500 ao abrir o WDO, por exemplo).
  useEffect(() => {
    if (prevAssetIdRef.current !== null && prevAssetIdRef.current !== asset.id) {
      setCurrentPrice(referencePrice(asset));
    }
  }, [asset.id]);

  // Detecção autônoma de virada de dia (pregão): zera a boleta quando o dia muda.
  useEffect(() => {
    const timer = setInterval(() => {
      const hoje = hojeLocalKey();
      if (hoje !== hojeLocalRef.current) {
        hojeLocalRef.current = hoje;
        setOrders([]);
        sessionStartRef.current = Date.now();
        // Novo pregão: limpa a auditoria do ativo corrente para começar do zero.
        try {
          OrderAuditService.clearIntradayAudit(asset.id);
        } catch { }
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [asset.id]);

  const stats: TerminalStats = React.useMemo(() => {
    const isSameDayOrder = (ts?: number) => Boolean(ts && new Date(ts).toDateString() === new Date().toDateString());

    // Estatísticas da plataforma real (DEMO / Live MT5): NUNCA inclui ordens de replay!
    const closed = orders.filter((o) => {
      if (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') return false;
      if (!isOrderForAsset(o, asset)) return false;
      if (o.is_replay || o.session_type === 'REPLAY') return false;
      return (o.exitTimestamp ?? 0) >= sessionStartRef.current || isSameDayOrder(o.exitTimestamp);
    });

    const winning = closed.filter((o) => (o.financialResult || 0) > 0);

    const losing = closed.filter((o) => (o.financialResult || 0) < 0);

    const totalWinR = winning.reduce((acc, o) => acc + (o.financialResult || 0), 0);

    const totalLossR = Math.abs(losing.reduce((acc, o) => acc + (o.financialResult || 0), 0));

    const netFin = closed.reduce((acc, o) => acc + (o.financialResult || 0), 0);

    const totalPts = closed.reduce((acc, o) => acc + (o.pointsResult || 0), 0);



    const winRate = closed.length > 0 ? (winning.length / closed.length) * 100 : 0;

    const profitFactor = totalLossR > 0 ? totalWinR / totalLossR : totalWinR > 0 ? 9.99 : 0;

    const convergencesCount = boxes.filter((b) => b.isConvergence || b.convergenceType?.includes('CONVERGENCE')).length;



    return {

      totalTrades: closed.length,

      winningTrades: winning.length,

      losingTrades: losing.length,

      winRate,

      totalPoints: totalPts,

      netFinancial: netFin,

      profitFactor,

      maxDrawdown: 100,

      convergencesDetected: convergencesCount,

    };

  }, [orders, boxes]);



  // Livro do hedge para a boleta (a fonte única é o App — dono das ordens): contratos e preço

  // médio por lado, flutuante de cada lado, realizado da sessão (ganhos/perdas) e PnL do dia.

  // Migração dos chips que viviam nas linhas de menu; os pontos flutuantes seguem a mesma

  // convenção do antigo chip do gráfico (soma dos pontos por ordem, sem ponderar contratos).

  const hedgeBook: HedgeBook = React.useMemo(() => {
    // Posições abertas no hedge só existem enquanto estiver conectado ao MT5 ou rodando replay/simulador
    const isReplayActive = Boolean(isReplaying || isReplayingRef.current || (isSimulating && mt5State.status !== 'CONNECTED'));
    const currentSessionType: 'DEMO' | 'REPLAY' = isReplayActive ? 'REPLAY' : 'DEMO';
    const canHaveLivePositions = mt5State.status === 'CONNECTED' || isReplayActive;
    const isRealMT5 = mt5State.status === 'CONNECTED' && !isReplayActive && currentSessionType === 'DEMO';
    const mt5LivePositionsForAsset: Array<any> = isRealMT5 && Array.isArray(mt5State.positions)
      ? mt5State.positions.filter((p: any) => isSymbolForAsset(p.symbol, asset))
      : [];

    const sideBook = (type: 'BUY' | 'SELL'): HedgeSideBook => {
      const mt5SidePos = isRealMT5 ? mt5LivePositionsForAsset.filter((p: any) => p.type === type) : [];
      const filled = canHaveLivePositions
        ? orders.filter((o) => {
          if (o.status !== 'OPEN' || o.type !== type || !isOrderForAsset(o, asset)) return false;
          const oSess = o.session_type || (o.isRealMT5 ? 'DEMO' : 'REPLAY');
          return oSess === currentSessionType;
        })
        : [];
      const pending = canHaveLivePositions
        ? orders.filter((o) => {
          if (o.status !== 'PENDING_LIMIT' || o.type !== type || !isOrderForAsset(o, asset)) return false;
          const oSess = o.session_type || (o.isRealMT5 ? 'DEMO' : 'REPLAY');
          return oSess === currentSessionType;
        }).length
        : 0;
      let ctros = 0;
      let avgNum = 0;
      let livePts = 0;
      let liveBRL = 0;
      let partialBRL = 0;

      // Quando conectado ao MT5 fora de replay e há posições vivas no terminal, elas são fonte soberana
      // (evita boleta zerada quando o motor Python abre/piramida ordens direto no MT5).
      if (isRealMT5 && mt5SidePos.length > 0) {
        mt5SidePos.forEach((p: any) => {
          const rc = Number(p.volume || 1);
          const openP = Number(p.priceOpen ?? p.price_open ?? 0);
          const curP = Number(p.priceCurrent ?? p.price_current ?? currentPrice);
          const safeEntry = isPriceSaneForAsset(openP, asset) ? openP : (isPriceSaneForAsset(currentPrice, asset) ? currentPrice : asset.basePrice);
          const safeCurPrice = isPriceSaneForAsset(curP, asset) ? curP : safeEntry;
          ctros += rc;
          avgNum += safeEntry * rc;
          const pts = type === 'BUY' ? safeCurPrice - safeEntry : safeEntry - safeCurPrice;
          const validPts = Number.isFinite(pts) ? pts : 0;
          livePts += validPts;
          const mt5Profit = Number(p.profit);
          const brlVal = Number.isFinite(mt5Profit) ? mt5Profit : pointsToBRL(validPts, rc, asset);
          liveBRL += Number.isFinite(brlVal) ? brlVal : 0;
        });

        return {
          orders: mt5SidePos.length + pending,
          filled: mt5SidePos.length,
          pending,
          contracts: ctros,
          avgEntry: ctros > 0 ? avgNum / ctros : 0,
          livePts: Number.isFinite(livePts) ? livePts : 0,
          liveBRL: Number.isFinite(liveBRL) ? liveBRL : 0,
          partialBRL: 0,
        };
      }

      filled.forEach((o) => {
        const rc = o.remainingContracts ?? o.contracts ?? 1;
        const safeEntry = isPriceSaneForAsset(o.entryPrice, asset) ? Number(o.entryPrice) : (isPriceSaneForAsset(currentPrice, asset) ? currentPrice : asset.basePrice);
        const safeCurPrice = isPriceSaneForAsset(currentPrice, asset) ? currentPrice : safeEntry;
        ctros += rc;
        avgNum += safeEntry * rc;
        const pts = type === 'BUY' ? safeCurPrice - safeEntry : safeEntry - safeCurPrice;
        const validPts = Number.isFinite(pts) ? pts : 0;
        livePts += validPts;
        const brlVal = pointsToBRL(validPts, rc, asset);
        liveBRL += Number.isFinite(brlVal) ? brlVal : 0;
        partialBRL += Number.isFinite(o.partialFinancial) ? (o.partialFinancial || 0) : 0;
      });

      return {
        orders: filled.length + pending,
        filled: filled.length,
        pending,
        contracts: ctros,
        avgEntry: ctros > 0 ? avgNum / ctros : 0,
        livePts: Number.isFinite(livePts) ? livePts : 0,
        liveBRL: Number.isFinite(liveBRL) ? liveBRL : 0,
        partialBRL: Number.isFinite(partialBRL) ? partialBRL : 0,
      };
    };

    // Ordens fechadas da sessão: DEVEM PERMANECER VISÍVEIS após o encerramento do replay
    // (para permitir a análise e auditoria na boleta), sendo zeradas apenas ao iniciar
    // um novo replay ou com o retorno do mercado real (MT5 conectado).
    const isReplayOrPaper = isReplayActive || orders.some((o) => !o.isRealMT5 && isOrderForAsset(o, asset));

    const isSameDayOrder = (ts?: number) => {
      if (!ts) return false;
      const ms = Number(ts) > 1e12 ? Number(ts) : Number(ts) * 1000;
      return new Date(ms).toDateString() === new Date().toDateString();
    };

    const closed = orders.filter((o) => {
      if (o.status === 'OPEN' || o.status === 'PENDING_LIMIT' || o.status === 'REJECTED' || !isOrderForAsset(o, asset)) return false;
      const oSess = o.session_type || (o.isRealMT5 ? 'DEMO' : 'REPLAY');
      return oSess === currentSessionType && (isReplayOrPaper || (o.exitTimestamp ?? 0) >= sessionStartRef.current || isSameDayOrder(o.exitTimestamp));
    });

    // Sanitização de segurança: descarta ordens com valores aberrantes (ex: bugs de entryPrice=0 multiplicados pelo preço do ativo)
    const validClosed = closed.filter((o) => {
      const res = Math.abs(o.financialResult || 0);
      return Number.isFinite(res) && res < 500000;
    });

    const localRealizedProfit = validClosed.reduce((a, o) => a + Math.max(0, o.financialResult || 0), 0);
    const localRealizedLoss = validClosed.reduce((a, o) => a + Math.min(0, o.financialResult || 0), 0);
    const buy = sideBook('BUY');
    const sell = sideBook('SELL');

    const traded = orders.filter((o) => {
      if (o.status === 'PENDING_LIMIT' || o.status === 'REJECTED' || !isOrderForAsset(o, asset)) return false;
      const oSess = o.session_type || (o.isRealMT5 ? 'DEMO' : 'REPLAY');
      return oSess === currentSessionType && (isReplayOrPaper || o.timestamp >= sessionStartRef.current || isSameDayOrder(o.timestamp));
    });

    const localBuyContractsToday = traded.filter((o) => o.type === 'BUY').reduce((a, o) => a + (o.contracts || 1), 0);
    const localSellContractsToday = traded.filter((o) => o.type === 'SELL').reduce((a, o) => a + (o.contracts || 1), 0);

    // Quando conectado ao MetaTrader 5 SEM estar em replay:
    // os contratos e o resultado são buscados do MT5 (dayStatsBySymbol → dayStats → deals de hoje).
    const statsBySym = (mt5State as any).dayStatsBySymbol;
    const isBitAsset = asset.id.includes('BTC') || asset.id.includes('BIT') || asset.prefixes.includes('BIT');
    const assetPrefix = isBitAsset ? 'BIT' : (asset.id || 'WIN').substring(0, 3).toUpperCase();
    const symStats = statsBySym
      ? (statsBySym[assetPrefix] || (isBitAsset ? (statsBySym['BIT'] || statsBySym['BTCBR'] || statsBySym['BTC']) : undefined) || statsBySym[asset.id] || statsBySym[asset.activeContract || ''] || statsBySym[asset.primarySymbol])
      : undefined;
    const directDayStats = (mt5State.dayStats && (!mt5State.scriptSymbol || isSymbolForAsset(mt5State.scriptSymbol, asset)))
      ? mt5State.dayStats
      : undefined;

    // Fallback direto sobre mt5State.deals de hoje caso dayStatsBySymbol ainda não tenha atualizado
    const dealsFallback = (() => {
      if (!isRealMT5 || !Array.isArray(mt5State.deals) || mt5State.deals.length === 0) return undefined;
      const todayDeals = mt5State.deals.filter((d: any) => isSameDayOrder(d.time) && isSymbolForAsset(d.symbol, asset));
      if (todayDeals.length === 0) return undefined;
      let realizedProfitD = 0;
      let realizedLossD = 0;
      let buyVolD = 0;
      let sellVolD = 0;
      todayDeals.forEach((d: any) => {
        const pnl = Number(d.profit || 0) + Number(d.commission || 0) + Number(d.swap || 0);
        if (pnl >= 0) realizedProfitD += pnl;
        else realizedLossD += pnl;
        if (d.type === 'BUY') buyVolD += Number(d.volume || 0);
        else if (d.type === 'SELL') sellVolD += Number(d.volume || 0);
      });
      return {
        buyContractsToday: buyVolD,
        sellContractsToday: sellVolD,
        totalContractsToday: buyVolD + sellVolD,
        realizedProfit: realizedProfitD,
        realizedLoss: realizedLossD,
        netRealized: realizedProfitD + realizedLossD,
        dealsCount: todayDeals.length,
      };
    })();

    const fallbackAssetStats = {
      buyContractsToday: 0,
      sellContractsToday: 0,
      totalContractsToday: 0,
      realizedProfit: 0,
      realizedLoss: 0,
      netRealized: 0,
      dealsCount: 0,
    };
    const pickedStats = (symStats && (symStats.dealsCount > 0 || symStats.totalContractsToday > 0))
      ? symStats
      : (directDayStats && (directDayStats.dealsCount > 0 || directDayStats.totalContractsToday > 0))
        ? directDayStats
        : (dealsFallback || symStats || directDayStats || fallbackAssetStats);
    const mt5Stats = isRealMT5 ? pickedStats : undefined;

    const buyContractsToday = isReplayActive ? localBuyContractsToday : Math.max(mt5Stats?.buyContractsToday || 0, localBuyContractsToday);
    const sellContractsToday = isReplayActive ? localSellContractsToday : Math.max(mt5Stats?.sellContractsToday || 0, localSellContractsToday);
    const contractsTodayTotal = isReplayActive
      ? (localBuyContractsToday + localSellContractsToday)
      : Math.max(
        mt5Stats?.totalContractsToday || (buyContractsToday + sellContractsToday),
        buyContractsToday + sellContractsToday
      );

    const hasMt5Deals = Boolean(mt5Stats && mt5Stats.dealsCount > 0);
    const realizedProfit = hasMt5Deals ? (mt5Stats?.realizedProfit || 0) : localRealizedProfit;
    const realizedLoss = hasMt5Deals ? (mt5Stats?.realizedLoss || 0) : localRealizedLoss;

    const floatingTotal = (buy.liveBRL + buy.partialBRL + sell.liveBRL + sell.partialBRL);
    const localNetRealized = Number(localRealizedProfit) + Number(localRealizedLoss);
    const rawNetRealized = hasMt5Deals
      ? Number(mt5Stats?.netRealized ?? (realizedProfit + realizedLoss))
      : localNetRealized;
    const dayPnl = (Number.isFinite(rawNetRealized) ? rawNetRealized : 0) + (Number.isFinite(floatingTotal) ? floatingTotal : 0);

    return {
      buy,
      sell,
      realizedProfit: Number.isFinite(realizedProfit) ? Number(realizedProfit) : 0,
      realizedLoss: Number.isFinite(realizedLoss) ? Number(realizedLoss) : 0,
      dayPnl: Number.isFinite(dayPnl) ? Number(dayPnl) : 0,
      buyContractsToday: Number(buyContractsToday) || 0,
      sellContractsToday: Number(sellContractsToday) || 0,
      contractsTodayTotal: Number(contractsTodayTotal) || 0,
    };
  }, [orders, currentPrice, asset, mt5State.status, mt5State.positions, mt5State.deals, mt5State.dayStats, (mt5State as any).dayStatsBySymbol, mt5State.scriptSymbol, mt5State.floatingProfit, isReplaying, isSimulating]);



  /**

   * Envio de ENTRADA à ponte, idempotente por tick: o updater de setOrders pode ser

   * reinvocado pelo React para o mesmo tick, e cada tick só pode gerar uma ordem real.

   * Saídas (CLOSE_POSITIONS) nunca passam por aqui — zerar sempre é permitido.

   */

  const bridgeEntrySentRef = useRef<number>(0);

  const sendEntryToBridgeOnce = (tickTimestamp: number, payload: Record<string, unknown>) => {
    if (isReplaying || isReplayingRef.current) return; // NUNCA envia ordem real durante o replay!

    if (mt5State.status !== 'CONNECTED' || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

    if (bridgeEntrySentRef.current === tickTimestamp) return;

    bridgeEntrySentRef.current = tickTimestamp;

    wsRef.current.send(JSON.stringify(payload));

  };



  // Trava destravada (novo pregão, replay, resete): libera um novo anúncio na próxima vez que bater

  useEffect(() => {

    if (!sessionFinancialLock(orders, config, sessionStartRef.current)) {

      financialLockAnnouncedRef.current = null;

    }

  }, [orders, config]);



  const openOrders = React.useMemo(() => {
    // Trava de realidade: sem MT5 conectado, sem replay ativo e sem simulação rodando,
    // não existe posição aberta no mercado. Retorna lista vazia imediatamente.
    if (mt5State.status !== 'CONNECTED' && !isReplaying && !isSimulating) {
      return [];
    }
    const isReplaySession = Boolean(isReplaying || isReplayingRef.current || (isSimulating && mt5State.status !== 'CONNECTED'));
    const currentSessionType: 'DEMO' | 'REPLAY' = isReplaySession ? 'REPLAY' : 'DEMO';
    const isLiveConnected = mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current;
    const seenTickets = new Set<number>();
    const list = orders.filter((o) => {
      if (o.status !== 'OPEN' && o.status !== 'PENDING_LIMIT') return false;
      if (!isOrderForAsset(o, asset)) return false;
      // Com MT5 conectado no pregão ao vivo, ordens do terminal real ou com ticket MT5 sempre aparecem
      if (isLiveConnected && (o.isRealMT5 || (o.ticket && o.ticket >= 1000000))) {
        // Permitida no gráfico ao vivo
      } else {
        const oSess = o.session_type || (o.isRealMT5 ? 'DEMO' : 'REPLAY');
        if (oSess !== currentSessionType) return false;
      }
      if (o.ticket) {
        if (seenTickets.has(o.ticket)) return false;
        seenTickets.add(o.ticket);
      }
      return true;
    });
    // Ordenação estável e determinística para evitar pulo/piscar de tags no canvas
    return list.sort((a, b) => {
      if (a.ticket && b.ticket) return a.ticket - b.ticket;
      return a.timestamp - b.timestamp;
    });
  }, [orders, asset, mt5State.status, isReplaying, isSimulating]);

  // Lista de ordens estritamente da parte real para o ativo em tela (MT5 DEMO/Live)
  // Alimenta abas de Ordens & Performance, Auditoria Intraday e Curva de Equity sem contaminação de replay
  const currentSessionOrders = React.useMemo(() => {
    return orders.filter((o) => !o.is_replay && o.session_type !== 'REPLAY' && isOrderForAsset(o, asset));
  }, [orders, asset]);

  // =========================================================================
  // PnL E TRADES DINÂMICOS POR ESTRATÉGIA NO ATIVO EM TELA
  // Calcula em tempo real o PnL fechado do pregão + PnL flutuante das posições
  // abertas (diretamente de mt5State.positions ou orders) para cada estratégia/EA.
  // =========================================================================
  const activeAssetKey = toAssetKey(asset.id);
  const currentAssetStrategies = assetStrategies[activeAssetKey] || [];

  const displayedAssetStrategies = React.useMemo(() => {
    const livePositions: Array<any> = Array.isArray(mt5State.positions) ? mt5State.positions : [];
    const liveDeals: Array<any> = Array.isArray(mt5State.deals) ? mt5State.deals : [];
    const isLiveMt5Session = mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current;
    const isSameDayOrder = (ts?: number) => {
      if (!ts) return false;
      const ms = Number(ts) > 1e12 ? Number(ts) : Number(ts) * 1000;
      return new Date(ms).toDateString() === new Date().toDateString();
    };

    return currentAssetStrategies.map((strat) => {
      // 1. Ordens fechadas da estratégia no pregão de hoje:
      //    Com MT5 conectado ao vivo, usa deals reais do MT5 (sobrevive ao F5 e captura ordens do motor Python 150101/150201/150301).
      let closedPnl = 0;
      let closedTrades = 0;

      const mt5DealsForStrat = isLiveMt5Session
        ? liveDeals.filter((d) =>
            isSameDayOrder(d.time) &&
            isSymbolForAsset(d.symbol, asset) &&
            isOrderMatchingStrategy(d.magic, strat, activeAssetKey)
          )
        : [];

      if (mt5DealsForStrat.length > 0) {
        closedPnl = mt5DealsForStrat.reduce(
          (sum, d) => sum + Number(d.profit || 0) + Number(d.commission || 0) + Number(d.swap || 0),
          0
        );
        closedTrades = mt5DealsForStrat.length;
      } else {
        const closedOrdersForStrat = orders.filter((o) => {
          if (o.status === 'OPEN' || o.status === 'PENDING_LIMIT' || o.status === 'REJECTED') return false;
          if (!isOrderForAsset(o, asset)) return false;
          if (!isOrderMatchingStrategy(o.magicNumber, strat, activeAssetKey)) return false;
          return isSameDayOrder(o.exitTimestamp || o.timestamp);
        });
        closedPnl = closedOrdersForStrat.reduce((sum, o) => sum + (o.financialResult || 0), 0);
        closedTrades = closedOrdersForStrat.length;
      }

      // 2. PnL Flutuante de posições abertas no momento
      let openPnl = 0;
      let openCount = 0;

      if (mt5State.status === 'CONNECTED') {
        const matchingLive = livePositions.filter((p) =>
          isSymbolForAsset(p.symbol, asset) && isOrderMatchingStrategy(p.magic, strat, activeAssetKey)
        );
        for (const p of matchingLive) {
          openPnl += Number(p.profit || 0);
          openCount++;
        }
      }

      // Se não encontrou no payload do MT5 mas temos ordens locais abertas
      if (openCount === 0) {
        const matchingLocalOpen = orders.filter((o) =>
          (o.status === 'OPEN' || o.status === 'PENDING_LIMIT') &&
          isOrderForAsset(o, asset) &&
          isOrderMatchingStrategy(o.magicNumber, strat, activeAssetKey)
        );
        for (const o of matchingLocalOpen) {
          if (o.status === 'OPEN') {
            const saneEntry = isPriceSaneForAsset(o.entryPrice, asset) ? o.entryPrice : currentPrice;
            const pts = o.type === 'BUY' ? currentPrice - saneEntry : saneEntry - currentPrice;
            openPnl += pointsToBRL(pts, o.remainingContracts || o.contracts || 1, asset);
            openCount++;
          }
        }
      }

      const totalPnl = isLiveMt5Session ? (closedPnl + openPnl) : ((strat.pnl || 0) + closedPnl + openPnl);
      const totalTrades = isLiveMt5Session ? (closedTrades + openCount) : ((strat.trades || 0) + closedTrades + openCount);

      return {
        ...strat,
        pnl: Number.isFinite(totalPnl) ? totalPnl : 0,
        trades: totalTrades,
      };
    });
  }, [currentAssetStrategies, orders, mt5State.positions, mt5State.deals, mt5State.status, asset, activeAssetKey, currentPrice, isReplaying, isSimulating]);

  // PnL real do dia por ativo (WIN/WDO/BIT) direto do MT5 para as abas do AssetStrategyPanel
  // (elimina valores antigos residuais salvos em localStorage, como WDO R$ -145 de dias passados).
  const assetPnlByKey = React.useMemo<Partial<Record<AssetKey, number>>>(() => {
    const isLiveMt5 = mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current;
    if (!isLiveMt5) return {};
    const statsBySym = (mt5State as any).dayStatsBySymbol || {};
    const livePositions: Array<any> = Array.isArray(mt5State.positions) ? mt5State.positions : [];
    const calcFor = (k: AssetKey): number => {
      const st = statsBySym[k] || (k === 'BIT' ? (statsBySym['BTCBR'] || statsBySym['BTC']) : undefined);
      const realized = Number(st?.netRealized ?? ((Number(st?.realizedProfit || 0) + Number(st?.realizedLoss || 0)) || 0));
      const floating = livePositions
        .filter((p) => {
          const sym = String(p.symbol || '').toUpperCase();
          if (k === 'WIN') return sym.includes('WIN');
          if (k === 'WDO') return sym.includes('WDO');
          return sym.includes('BIT') || sym.includes('BTC');
        })
        .reduce((acc, p) => acc + Number(p.profit || 0), 0);
      const total = realized + floating;
      return Number.isFinite(total) ? total : 0;
    };
    return {
      WIN: calcFor('WIN'),
      WDO: calcFor('WDO'),
      BIT: calcFor('BIT'),
    };
  }, [mt5State.status, (mt5State as any).dayStatsBySymbol, mt5State.positions, isReplaying]);

  // Diferença explícita entre Total Dia (Boleta/MT5) e soma dos Robôs (ex: ordens da Boleta Manual 999999 / terminal 0)
  const manualDayPnl = React.useMemo(() => {
    const isLiveMt5 = mt5State.status === 'CONNECTED' && !isReplaying && !isReplayingRef.current;
    if (!isLiveMt5) return 0;
    const robotsSum = displayedAssetStrategies.reduce((acc, s) => acc + (s.pnl || 0), 0);
    const totalDayAsset = assetPnlByKey[activeAssetKey] ?? hedgeBook.dayPnl;
    const diff = totalDayAsset - robotsSum;
    return Number.isFinite(diff) && Math.abs(diff) >= 0.01 ? diff : 0;
  }, [mt5State.status, isReplaying, displayedAssetStrategies, assetPnlByKey, activeAssetKey, hedgeBook.dayPnl]);



  // =========================================================================

  // NÍVEIS RELEVANTES DO PREGÃO (leilão, abertura, máx/mín + fechamento e ajuste do dia anterior)

  // e a CURVA DE VWAP do dia. Recalculados a cada 2s a partir do buffer completo de ticks

  // (allTicksRef), e não a cada tick: o buffer chega a 50.000 entradas e esses níveis se movem

  // devagar — 2 segundos é imperceptível para referência visual e custa uma fração do re-render.

  // =========================================================================

  const [sessionLevels, setSessionLevels] = useState<PriceLevel[]>([]);

  const [vwapCurve, setVwapCurve] = useState<VwapCurve>({ points: [], current: null });

  // A curva é amostrada nos tijolos da série que está na tela (Pontos / Range / Tempo): gráfico e

  // curva têm de concordar sobre qual é o "tijolo i". Um ref guarda a série ativa para o intervalo.

  const activeBoxesRef = useRef<{ timeEnd: number }[]>([]);

  useEffect(() => {

    activeBoxesRef.current =

      chartSeries === 'renko' ? boxes : chartSeries === 'range' ? rangeBoxes : timeBoxes;

  }, [chartSeries, boxes, rangeBoxes, timeBoxes]);



  useEffect(() => {

    const recompute = () => {

      const buffer = allTicksRef.current;

      const next = computeSessionLevels(buffer, asset);

      setSessionLevels((prev) =>

        prev.length === next.length && JSON.stringify(prev) === JSON.stringify(next) ? prev : next

      );



      const nextCurve = computeRunningVwap(buffer, activeBoxesRef.current);

      // Assinatura barata: mesma quantidade de pontos e mesma VWAP corrente = nada mudou na tela.

      setVwapCurve((prev) =>

        prev.points.length === nextCurve.points.length && prev.current === nextCurve.current

          ? prev

          : nextCurve

      );

    };

    recompute();

    const id = setInterval(recompute, 2000);

    return () => clearInterval(id);

  }, [asset]);



  // Auto-dismiss toast: 2,4s. O aviso dura o suficiente para registrar o disparo e sai antes

  // de virar propaganda na frente do gráfico.

  useEffect(() => {

    if (!latestToast) return;

    const t = setTimeout(() => {

      setLatestToast(null);

    }, 2400);

    return () => clearTimeout(t);

  }, [latestToast]);



  // Ao sair da aba Gráfico, descarta o aviso de ordem ainda pendente: ele só vive na tela do

  // gráfico, e não pode pipocar atrasado quando o operador voltar para a aba.

  useEffect(() => {

    if (activeTab !== 'chart') {

      setLatestToast((t) => (t && t.chartOnly ? null : t));

    }

  }, [activeTab]);



  // =========================================================================

  // DIAGNÓSTICO DOS PORTÕES DE ORDEM: com o MT5 conectado o robô obedece o tick real da

  // corretora e nenhum dos portões abaixo age. Em simulação o espelho chama as MESMAS funções

  // do portão real, medindo na HORA DO MERCADO (timestamp do último tick) — não no relógio de

  // parede. Era isso que fazia o chip acusar "FORA DA JANELA" no meio de um replay das 10h, dando

  // a impressão de trava invertida: o replay roda hora de pregão, o relógio da sala é outro.

  // =========================================================================

  const marketClockTs = ticks.length > 0 ? ticks[0].timestamp : Date.now();

  const marketClockHM = new Date(marketClockTs).toTimeString().slice(0, 5);

  const closeLockLabel = sessionCloseLockLabel(config.tradingCloseAllTime);

  const gateReasons: string[] = [];

  const finLockNow = sessionFinancialLock(orders, config, sessionStartRef.current);

  if (mt5State.status === 'CONNECTED') {
    if (mt5State.bridgeOrdersBlocked) {
      gateReasons.push('PONTE EM MODO REPLAY (TRAVA ATIVA): nenhuma ordem de entrada é enviada ao MT5. Clique em "🔒 Ponte: Replay (Destravar)" no topo para liberar.');
    }
    if (mt5State.bridgeArmed === false) {
      gateReasons.push('PONTE NÃO ARMADA (EM SEGURO): clique em "On" ou "Opera" para armar a ponte.');
    }
  } else {

    if (config.tradingHoursEnabled) {

      if (parseHHMM(config.tradingStartTime) === null || parseHHMM(config.tradingStopEntriesTime) === null) {

        // O portão falha ABERTO com horário ilegível (campo HH:MM vazio ou digitado errado), então o

        // robô segue operando — mas o operador precisa saber que a janela não está valendo.

        gateReasons.push(`JANELA IGNORADA: horário da estratégia fora de HH:MM (${config.tradingStartTime}–${config.tradingStopEntriesTime})`);

      } else if (!isWithinTradingWindow(marketClockTs, config)) {

        gateReasons.push(`FORA DA JANELA DE ENTRADAS ${config.tradingStartTime}–${config.tradingStopEntriesTime} · hora do pregão: ${marketClockHM}`);

      }

    }

    if (isSessionCloseLock(marketClockTs, config.tradingCloseAllTime)) {

      gateReasons.push(`TRAVA DE PREGÃO às ${closeLockLabel}: nenhum sinal novo e tudo o que estiver aberto é liquidado · hora do pregão: ${marketClockHM}`);

    }

    // Robô ativo sem feed = robô olhando tela congelada. O balão agora nomeia esse estado

    // (acontece quando o operador pausa o ▶ SIM com o Robô ligado — o On religa sozinho).

    if (config.active && !isSimulating && !isReplaying) {

      gateReasons.push('MERCADO PARADO: o Robô está ligado, mas sem ticks nada anda — aperte ▶ SIM no topo.');

    }

    // Laudo do sinal (Ciclo 12): Robô ligado + feed andando + dentro da janela, e AINDA ASSIM

    // nenhuma ordem sai? Na prática quase sempre é o DELTA do último box não passando do limiar

    // (fixo ou adaptativo) — ou a série ativa, que é Tempo e o Robô não opera Tempo. O balão

    // mostra os números da última barra fechada em vez de deixar o operador no escuro.

    if (

      config.active &&

      (isSimulating || isReplaying) &&

      !finLockNow &&

      !isSessionCloseLock(marketClockTs, config.tradingCloseAllTime) &&

      isWithinTradingWindow(marketClockTs, config)

    ) {

      if (chartSeries === 'tempo') {

        gateReasons.push('SÉRIE SEM ROBÔ: o gráfico está em Tempo, e as entradas disparam só nas séries Renko ou Range — troque no seletor acima do gráfico.');

      } else {

        const activeEng = chartSeries === 'renko' ? engineRef.current : rangeEngineRef.current;

        const bs = activeEng.getBoxes();

        const lastClosed = bs[bs.length - 2]; // o último elemento é o box EM FORMAÇÃO

        // Só dá o laudo quando o Robô está PASSANDO FOME: nenhum dos últimos 6 boxes fechados

        // sinalizou. Um box fraco isolado não liga o alerta (era isso que fazia o triângulo

        // piscar a cada tijolo).

        const recentClosed = bs.slice(Math.max(0, bs.length - 7), Math.max(0, bs.length - 1));

        const starving = recentClosed.length >= 5 && recentClosed.every((b) => !b.isConvergence);

        if (starving && lastClosed && lastClosed.direction) {

          const adaptive = config.adaptiveThresholdEnabled === true;

          const side: 'BUY' | 'SELL' = lastClosed.direction === 'UP' ? 'BUY' : 'SELL';

          const limit = adaptive

            ? activeEng.getRegimeMeter().getSelfCalibratedLimit(side, config.adaptiveThresholdPercentile ?? 0.6, config.adaptiveFloorMultiple ?? 1.3, config.minDeltaThreshold)

            : config.minDeltaThreshold;

          const weak = lastClosed.direction === 'UP' ? lastClosed.delta < limit : lastClosed.delta > -limit;

          if (weak) {

            gateReasons.push(

              `SINAL FRACO HÁ ${recentClosed.length} BOXES: último ${lastClosed.direction === 'UP' ? 'verde' : 'vermelho'} fechou com Δ ${lastClosed.delta} ctros e o limiar é ${adaptive ? `auto-calibrado do próprio pregão (percentil + piso da média do dia): ${limit} ctros` : `físico: ${limit} ctros`

              } — o Robô só entra com agressão acima do limiar. Baixe o Δ mínimo em Ajustes ou desligue o filtro adaptativo.`

            );

          } else if (config.requireCvdNewExtreme) {

            // A regra do CVD novo extremo agora vale nos dois modos: Pirâmide e Reteste.

            gateReasons.push('ESPERANDO CVD: os boxes passam no Δ calculado, mas a estratégia também exige o CVD fazendo máxima/mínima dos 3 boxes anteriores — é a confluência pedida, não um defeito.');

          }

        }

      }

    }

    // "Por que minha estratégia não dispara?" também mora no LIVRO: o caminho do Reteste em

    // modo NETTING só abre posição com o livro vazio, e o HEDGE tem teto de simultâneas — os

    // dois bloqueavam em silêncio absoluto. O balão do alerta agora diz o motivo e o que fazer.

    if (config.active) {

      const openNow = orders.filter((o) => o.status === 'OPEN').length;

      if (

        config.strategyMode !== 'PYRAMID_FLOW_CONFLUENCE' &&

        config.accountMode === 'NETTING' &&

        openNow > 0

      ) {

        gateReasons.push(`Modo NETTING: o Robô Reteste só abre posição com o livro vazio — zere a(s) ${openNow} aberta(s) no ZERAR da boleta.`);

      } else if (config.accountMode === 'HEDGE' && openNow >= config.maxSimultaneousPositions) {

        gateReasons.push(`Teto de posições simultâneas batido (${openNow}/${config.maxSimultaneousPositions}): o Robô não abre entrada nova — zere na boleta para liberar.`);

      }

    }

  }

  const blocksEntries = !config.active || finLockNow !== null || gateReasons.length > 0;



  // A ponte do MT5 transmite UM contrato, escolhido no script .py baixado. Se este navegador

  // selecionou outro ativo sem o operador gerar o script de novo, tick ao vivo e histórico real

  // viriam do mercado errado — por isso o seletor recebe esta checagem (undefined = sem info).

  const mt5SymbolOk =

    mt5State.status === 'CONNECTED' && mt5State.scriptSymbol

      ? asset.prefixes.some((p) => (mt5State.scriptSymbol ?? '').toUpperCase().startsWith(p))

      : undefined;



  // =========================================================================
  // FAIXA DO FUNIL: retrato vivo do limiar auto-calibrado (percentil da janela x
  // piso relativo à média do dia) para o operador avaliar em tela. Só para Renko e
  // Range (as séries com robô); na série Tempo não entregamos métrica e a faixa some.
  // O corte exibido vem do MESMO medidor que julga o sinal, então a tela nunca mente.
  // =========================================================================
  const funnelMetrics = React.useMemo(() => {
    if (chartSeries !== 'renko' && chartSeries !== 'range') return undefined;
    const eng = chartSeries === 'renko' ? engineRef.current : rangeEngineRef.current;
    const bx = chartSeries === 'renko' ? boxes : rangeBoxes;
    return computeFunnelMetrics(config, eng.getRegimeMeter(), bx);
    // boxes/rangeBoxes mudam de identidade a cada tick; config, a cada patch — o retrato reflete.
  }, [chartSeries, config, boxes, rangeBoxes]);

  // Chip do Robô 2 na 3ª linha: texto neutro + número colorido (a regra de cor da plataforma).

  const shadowRun = shadowSnap.run;

  const shadowChipSummary = shadowRun.enabled

    ? `Sombra ${shadowRun.scaleR}R${shadowRun.strategyName ? ` · "${shadowRun.strategyName}"` : ''}`

    : '+ Sombra';

  const shadowChipDetail = shadowRun.enabled

    ? [

      `Robô 2 (sombra) · ${shadowRun.scaleR}R = ${shadowRun.boxPoints} pts · ${shadowRun.assetId}`,

      shadowRun.strategyName ? `Estratégia: "${shadowRun.strategyName}"` : 'Sem estratégia',

      `Trades ${shadowSnap.stats.trades} · ${shadowSnap.stats.wins}W/${shadowSnap.stats.losses}L · win rate ${shadowSnap.stats.winRate.toFixed(1)}%`,

      `Rebaixamento máx. R$ ${shadowSnap.stats.maxDrawdown.toFixed(2)}`,

      shadowRun.warning || 'Clique para abrir o livro e os controles',

    ].join('\n')

    : 'Robô 2 (sombra) desligado — clique para abrir e escolher a estratégia';

  // Identidade do robô que ESTA caixa governa. Deixar o magic à vista é o que separa na tela
  // "principal" de "EAs direcionais": sem isso, o seletor parecia trocar a estratégia de todos.
  const mainStrategyMagic = config.magicNumber ?? 102030;

  const strategySelectorNode = (
    <div
      className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-900 border border-slate-700/80 text-[11px] shrink-0 shadow-sm"
      title={
        `Estratégia do ROBÔ PRINCIPAL do terminal (magic ${mainStrategyMagic}): troca modo, limiares, ` +
        'filtros e SL/TP, e PAUSA o robô por segurança. Não mexe nos EAs direcionais de compra (100001) ' +
        'e venda (100002) — esses têm estratégia própria na aba EAs.'
      }
    >
      <span className="hidden sm:inline text-amber-400 font-semibold">Principal</span>
      <span
        className="hidden sm:inline text-[9.5px] font-mono px-1 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700"
        title={`Magic do robô principal — o que esta caixa troca. EAs direcionais: 100001 (compra) e 100002 (venda).`}
      >
        #{mainStrategyMagic}
      </span>
      <select
        value={currentStratSelectValue}
        onChange={(e) => {
          const val = e.target.value;
          if (!val || val === '__CUSTOM__') return;

          if (val.startsWith('preset:')) {
            const pid = val.replace('preset:', '');
            const p = builtInPresets.find((x) => x.id === pid);
            if (p) {
              handleApplyConfigBundle(p.config, p.name);
              setLatestToast({
                id: `preset-applied-${Date.now()}`,
                type: 'BUY',
                title: 'PRESET OFICIAL APLICADO',
                description: `Estratégia "${p.name}" ativada no terminal (Robô pausado por segurança).`,
                timestamp: Date.now(),
              });
            }
          } else if (val.startsWith('strat:')) {
            const sid = val.replace('strat:', '');
            const list = StrategyLibraryService.list();
            setStrategyLibrary(list);
            const s = list.find((x) => x.id === sid);
            if (s) {
              handleActivateStrategy(s);
              setLatestToast({
                id: `strat-applied-${Date.now()}`,
                type: 'BUY',
                title: 'ESTRATÉGIA DO ESTÚDIO ATIVADA',
                description: `Estratégia "${s.name}" aplicada no terminal (Robô pausado por segurança).`,
                timestamp: Date.now(),
              });
            }
          }
        }}
        className="bg-transparent font-mono text-slate-100 font-medium focus:outline-none cursor-pointer max-w-[170px] sm:max-w-[240px] truncate"
      >
        {currentStratSelectValue === '__CUSTOM__' && (
          <option value="__CUSTOM__" className="bg-slate-900 text-amber-300 font-semibold">
            ★ {activeStrategyName || 'Configuração Atual (Manual)'}
          </option>
        )}
        {(() => {
          const activeKey = toAssetKey(config.assetId || config.symbol);
          const homologados = builtInPresets.filter((p) => (p.targetAsset || 'WIN') === activeKey);
          const outros = builtInPresets.filter((p) => (p.targetAsset || 'WIN') !== activeKey);
          return (
            <>
              {homologados.length > 0 && (
                <optgroup label={`── 🎯 HOMOLOGADOS PARA ${activeKey} ──`} className="bg-slate-950 font-bold text-emerald-400">
                  {homologados.map((p) => (
                    <option key={p.id} value={`preset:${p.id}`} className="bg-slate-900 text-slate-100 font-normal">
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {outros.length > 0 && (
                <optgroup label="── 🌐 DEMAIS ATIVOS B3 ──" className="bg-slate-950 font-bold text-slate-400">
                  {outros.map((p) => (
                    <option key={p.id} value={`preset:${p.id}`} className="bg-slate-900 text-slate-400 font-normal">
                      [{p.targetAsset}] {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </>
          );
        })()}
        <optgroup label="── 🎨 MINHAS ESTRATÉGIAS (ESTÚDIO) ──" className="bg-slate-950 font-bold text-sky-400">
          {strategyLibrary.length === 0 ? (
            <option value="" disabled className="bg-slate-900 text-slate-500 italic">
              (Nenhuma personalizada — use o Estúdio)
            </option>
          ) : (
            strategyLibrary.map((s) => (
              <option key={s.id} value={`strat:${s.id}`} className="bg-slate-900 text-slate-100 font-normal">
                {s.name}
              </option>
            ))
          )}
        </optgroup>
      </select>

      <button
        onClick={() => setActiveTab('eas')}
        className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-indigo-500/40 bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20 hover:text-indigo-200 transition-colors cursor-pointer"
        title="Abrir a aba EAs — robôs direcionais independentes: compra (100001) e venda (100002), cada um com sua estratégia"
      >
        <Sparkles className="w-3 h-3" />
        <span className="hidden sm:inline text-[9.5px] font-bold">EAs</span>
      </button>

      <span
        className={`w-1.5 h-1.5 rounded-full ${config.active ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'}`}
        title={config.active ? 'Robô ligado' : 'Robô pausado'}
      />
    </div>
  );

  const sessionTotalFinancialVolume = useMemo(() => {
    const pv = asset.pointValue || 0.2;
    const ticksArr = allTicksRef.current.length > 0 ? allTicksRef.current : ticks;
    let sum = 0;
    for (let i = 0; i < ticksArr.length; i++) {
      sum += (ticksArr[i].price || 0) * pv * (ticksArr[i].volume || 0);
    }
    return sum;
  }, [ticks, asset]);

  return (

    <div className="flex flex-col h-[100dvh] w-screen bg-[#0a0a0a] text-slate-100 overflow-hidden font-sans">

      {/* Top Bar seguindo o contrato de 3 zonas */}

      <Header

        activeTab={activeTab}

        setActiveTab={setActiveTab}

        totalFinancialVolume={sessionTotalFinancialVolume}

        isSimulating={isSimulating}

        setIsSimulating={setIsSimulating}

        robotActive={config.active}

        setRobotActive={(active) => {

          setConfig((prev) => {

            const updated = { ...prev, active, lastSavedTimestamp: Date.now() };

            EaConfigService.saveConfig(updated);

            return updated;

          });

          setAssetStrategies((prev) => {
            const k = toAssetKey(asset.id);
            const list = prev[k] || [];
            const nextList = list.map((s) => (s.magic === 102030 ? { ...s, isActive: active } : s));
            return { ...prev, [k]: nextList };
          });

          setReplayOperates(active);

          if (active && mt5State.bridgeOrdersBlocked) {
            handleToggleReplayMode(false);
          } else if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            try {
              wsRef.current.send(JSON.stringify({ action: active ? 'ARM' : 'DISARM' }));
            } catch { }
          }

          try {
            saasChannelRef.current?.postMessage({
              type: 'ROBOT_ARMED_SYNC',
              armed: active
            });
          } catch { }

          // Ligar o Robô é um comando manual do operador — e sem ticks ele ficaria "ativo"

          // olhando tela congelada (a regra de boot parado abriu esse buraco): em simulação,

          // On também põe o mercado para andar no ▶ SIM. Desligar o Robô NÃO pausa o feed —

          // quem quiser tela viva sem estratégia é só deixar o Robô Off.

          if (active && mt5State.status !== 'CONNECTED' && !isReplaying) setIsSimulating(true);

        }}

        lastPrice={currentPrice}

        openOrdersCount={openOrders.filter((o) => !o.is_replay && o.session_type !== 'REPLAY').length}

        mt5State={mt5State}

        onToggleMT5Connect={toggleMT5Connect}

        currentUser={currentUser}

        onUserChanged={(u) => setCurrentUser(u)}

        onOpenRenewModal={() => setShowRenewModal(true)}

        onOpenPdfModal={() => setShowPdfModal(true)}

        dadosPanelOpen={dadosPanelOpen}

        onToggleDadosPanel={handleToggleDadosPanel}

        boxWindowOpen={boxWindowOpen}

        onToggleBoxWindow={handleToggleBoxWindow}

        asset={asset}

        assetId={asset.id}

        onSelectAsset={handleSelectAsset}

        mt5SymbolOk={mt5SymbolOk}

        liveSymbol={assetSyms.live}

        activeStrategyName={activeStrategyName}

        activeStrategyId={config.strategyId ?? null}

        activeStrategyLive={!!config.strategyId && !!activeStrategy}

        onOpenStudio={() => setActiveTab('settings')}

        onToggleReplayMode={handleToggleReplayMode}

      />
      {/* Painel de Status de Risco — conexão WebSocket, modo de operação (ORDERS_BLOCKED) e regras de risco ativas */}

      <RiskStatusPanel
        mt5State={mt5State}
        asset={asset}
        onUnlockOrders={() => handleToggleOrdersBlocked(false, false)}
        onToggleOrdersBlocked={(blocked) => handleToggleOrdersBlocked(blocked, false)}
      />



      {/* Tira de Métricas e Status Rápido — a esquerda rola sozinha e o PnL fica SEMPRE à vista

          (antes, com o replay na linha, o conteúdo estourava a largura e o PnL sumia da tela) */}

      <div className="flex items-center gap-2.5 px-3 sm:px-4 md:px-5 py-1 bg-slate-950 border-b border-slate-900 text-[11px] sm:text-xs shrink-0 font-mono">

        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 overflow-x-auto no-scrollbar">

          {/* Botão de destaque OPERA: visual vibrante e fácil de identificar */}
          <button
            onClick={() => {
              const nextVal = !replayOperates;
              setReplayOperates(nextVal);
              setConfig((prev) => {
                const updated = { ...prev, active: nextVal, lastSavedTimestamp: Date.now() };
                EaConfigService.saveConfig(updated);
                return updated;
              });
              // Se ligou o Opera mas a ponte está em Replay, destrava automaticamente
              if (nextVal && mt5State.bridgeOrdersBlocked) {
                handleToggleReplayMode(false);
              } else if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                try {
                  wsRef.current.send(JSON.stringify({ action: nextVal ? 'ARM' : 'DISARM' }));
                } catch { }
              }
              try {
                saasChannelRef.current?.postMessage({
                  type: 'ROBOT_ARMED_SYNC',
                  armed: nextVal
                });
              } catch { }
            }}
            className={`flex items-center gap-1.5 h-6 px-2.5 rounded border transition-all cursor-pointer select-none text-[11px] font-bold ${replayOperates
                ? mt5State.status === 'CONNECTED' && mt5State.bridgeOrdersBlocked
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200 hover:bg-amber-500/30 shadow-[0_0_10px_rgba(245,158,11,0.3)]'
                  : 'bg-emerald-500/25 border-emerald-400 text-emerald-100 hover:bg-emerald-500/35 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200 hover:border-slate-600'
              }`}
            title={
              replayOperates
                ? mt5State.status === 'CONNECTED' && mt5State.bridgeOrdersBlocked
                  ? 'Opera LIGADO, mas a Ponte MT5 está em Modo Replay. Clique aqui ou no botão ao lado para DESTRAVAR e permitir ordens no MT5!'
                  : 'Robô Opera: LIGADO (Executando ordens ao vivo no MT5). Clique para pausar.'
                : 'Robô Opera: PAUSADO (Desligado). Clique para ligar e armar a execução no MT5.'
            }
          >
            <Zap className={`w-3.5 h-3.5 ${replayOperates ? (mt5State.status === 'CONNECTED' && mt5State.bridgeOrdersBlocked ? 'text-amber-400 fill-amber-400 animate-pulse' : 'text-emerald-400 fill-emerald-400') : 'text-slate-500'}`} />
            <span className={`w-2 h-2 rounded-full ${replayOperates ? (mt5State.status === 'CONNECTED' && mt5State.bridgeOrdersBlocked ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse') : 'bg-rose-500'}`} />
            <span>
              {replayOperates
                ? mt5State.status === 'CONNECTED' && mt5State.bridgeOrdersBlocked
                  ? 'Opera (Em Replay - Clique p/ Destravar)'
                  : '⚡ OPERA (ON)'
                : '⏸ Opera (Off)'}
            </span>
          </button>

          {/* Alerta e Atalho com 1 clique quando a ponte está travada (ORDERS_BLOCKED ou Replay) */}
          {mt5State.status === 'CONNECTED' && mt5State.bridgeOrdersBlocked && (
            <button
              onClick={() =>
                mt5State.bridgeEnvLock
                  ? handleToggleOrdersBlocked(false, true)
                  : handleToggleReplayMode(false)
              }
              className="flex items-center gap-1.5 h-6 px-2.5 rounded border border-amber-500 bg-amber-950/80 hover:bg-amber-900 text-amber-100 text-[11px] font-bold transition-all cursor-pointer select-none shrink-0 shadow-[0_0_10px_rgba(245,158,11,0.25)]"
              title="A ponte Python está segurando ordens (trava ativa). Clique aqui para DESTRAVAR imediatamente na conta DEMO e liberar envios ao MT5!"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
              <span>
                {mt5State.bridgeEnvLock
                  ? '🔓 DESTRAVAR PONTE (DEMO)'
                  : '🔓 DESTRAVAR MT5 (Sair do Replay)'}
              </span>
            </button>
          )}
          {mt5State.status === 'CONNECTED' && !mt5State.bridgeOrdersBlocked && mt5State.bridgeArmed === false && (
            <button
              onClick={() => {
                setReplayOperates(true);
                setConfig((prev) => {
                  const updated = { ...prev, active: true, lastSavedTimestamp: Date.now() };
                  EaConfigService.saveConfig(updated);
                  return updated;
                });
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  try {
                    wsRef.current.send(JSON.stringify({ action: 'ARM', unlockEnv: true }));
                  } catch { }
                }
              }}
              className="flex items-center gap-1.5 h-6 px-2 rounded border border-amber-500/60 bg-slate-900 hover:bg-slate-800 text-amber-300 text-[11px] font-bold transition-all cursor-pointer select-none shrink-0"
              title="A ponte está NÃO ARMADA (Em Seguro). Clique aqui para armar imediatamente."
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>Ponte Não Armada · Clique p/ Armar</span>
            </button>
          )}

          {/* Janela de Seleção do Pregão com chip compacto (mostra só o código Flow1, 2, 3) */}
          <div className="flex items-center gap-1.5 ml-3 pl-3 border-l border-slate-800">
            <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">Pregão:</span>
            <div className="relative inline-flex items-center" title="Escolha o pregão gravado da base ou período acumulado para o replay">
              {/* Botão visual compacto: mostra APENAS o código (1/3 da largura anterior!) */}
              <div className="h-6 px-2 rounded bg-slate-900 border border-slate-800 text-slate-200 text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer hover:bg-slate-800 transition-colors pointer-events-none">
                <span className="text-emerald-400">{getPregaoCompactCode(selectedPregaoValue)}</span>
                <ChevronDown className="w-3 h-3 text-slate-500" />
              </div>
              {/* Select nativo invisível por cima para disparar o menu nativo completo com datas e MB */}
              <select
                value={selectedPregaoValue}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedPregaoValue(val);
                  if (val.startsWith('date:')) {
                    const d = val.replace('date:', '');
                    setSelectedPregaoDate(d);
                    changeReplayDays(1);
                  } else if (val === 'synthetic') {
                    setSelectedPregaoDate(null);
                  }
                }}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                title="Escolha o pregão dos últimos 10 dias ou mercado sintético para o replay"
              >
                <optgroup label="── 🎲 SIMULAÇÃO SINTÉTICA ──" className="bg-slate-950 font-bold text-amber-400">
                  <option value="synthetic" className="bg-slate-900 text-amber-300 font-semibold">
                    🎲 Mercado Sintético (Monte Carlo / Seed)
                  </option>
                </optgroup>
                {currentAssetPregoes.length > 0 && (
                  <optgroup label={`── 📂 ÚLTIMOS 10 PREGÕES (${chartSymbolFor(asset)}) ──`} className="bg-slate-950 font-bold text-emerald-400">
                    {currentAssetPregoes.map((p, idx) => (
                      <option key={p.date} value={`date:${p.date}`} className="bg-slate-900 text-slate-100 font-normal">
                        Flow{idx + 1} · {p.date.split('-').reverse().join('/')} ({p.weekday}) · {p.sizeMb.toLocaleString('pt-BR')} MB
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          </div>

          {/* SELETOR DE VELOCIDADE EM CAIXA COMPACTA */}
          <div className="flex items-center gap-1 border-l border-slate-800 pl-2.5">
            <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wide flex items-center gap-0.5 shrink-0">
              ⚡ Vel:
            </span>
            <select
              value={simulationSpeed}
              onChange={(e) => changeSimulationSpeed(Number(e.target.value))}
              className="h-6 rounded bg-slate-900 border border-slate-800 text-amber-400 font-bold text-[11px] px-1.5 cursor-pointer focus:outline-none focus:border-amber-500 hover:bg-slate-800 transition-colors"
              title="Velocidade da reprodução do replay"
            >
              <option value={0.25}>¼x (Muito lenta)</option>
              <option value={0.5}>½x (Lenta)</option>
              <option value={1}>1x (Normal)</option>
              <option value={2}>2x (Rápida)</option>
              <option value={3}>3x (Dinâmica)</option>
              <option value={5}>5x (Acelerada)</option>
              <option value={10}>10x (Máxima)</option>
            </select>
          </div>

          {/* Botão de Disparo / Indicador de Replay Ativo — Clean, sem roxo, sem bordas */}
          {!isReplaying ? (
            <button
              onClick={() => handleReplayHistory(
                replayDays,
                undefined,
                selectedPregaoValue === 'synthetic' ? 'synthetic' : (selectedPregaoDate || undefined)
              )}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded text-slate-200 hover:text-white hover:bg-slate-800/60 text-[11px] font-bold cursor-pointer transition-all select-none ml-2"
              title={
                selectedPregaoValue === 'synthetic'
                  ? `Iniciar simulação com mercado sintético (Seed ${replaySeed === null ? 'AUTO' : `#${replaySeed}`})`
                  : `Iniciar simulação com dados reais do pregão selecionado (${getPregaoCompactCode(selectedPregaoValue)})`
              }
            >
              <Play className="w-3.5 h-3.5 fill-emerald-400 text-emerald-400" />
              <span>Replay</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 text-[10.5px] font-mono select-none ml-2">
              <button
                onClick={() => handleStopReplay()}
                className="flex items-center gap-1 px-2 py-0.5 rounded text-amber-300 hover:text-amber-200 hover:bg-amber-950/40 cursor-pointer transition-colors"
                title="Pausar replay"
              >
                <Pause className="w-3.5 h-3.5 fill-amber-400 text-amber-400 animate-pulse" />
                <span className="font-sans font-bold">Pausar</span>
              </button>
              <span className="text-slate-600">·</span>
              <span className="text-white font-bold">{replayDateLabel}</span>
              {replayCurrentTimeStr && <span className="text-emerald-400 font-normal">{replayCurrentTimeStr}</span>}
              <span className="text-amber-300 font-bold ml-0.5">({simulationSpeed}x)</span>
              <span className="text-emerald-300 tabular-nums">[{replayProgress}%]</span>
            </div>
          )}

          {/* Controle Integrado de Seed & Fita: em sintonia com a escolha de Pregão Real vs Sintético */}
          {selectedPregaoValue === 'synthetic' ? (
            <div className="flex items-center gap-1 shrink-0 ml-1 bg-amber-950/40 border border-amber-600/40 px-1.5 py-0.5 rounded shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wide text-amber-400">Seed</span>
              <button
                onClick={() => setReplaySeed((prev) => (prev === null ? lastReplay?.seed ?? randomReplaySeed() : null))}
                className={`px-1 py-0 rounded text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer font-mono tabular-nums ${replaySeed === null
                    ? 'text-amber-300 hover:text-white'
                    : 'text-emerald-400 hover:text-emerald-300'
                  }`}
                title={
                  replaySeed === null
                    ? `AUTO: cada corrida sorteia um pregão sintético diferente. Clique para FIXAR o seed da última corrida.`
                    : `Pregão sintético FIXO (seed #${replaySeed}): toda corrida reproduz o MESMO mercado. Clique para voltar ao AUTO.`
                }
              >
                {replaySeed === null ? 'AUTO' : `#${replaySeed}`}
              </button>
              {replaySeed !== null && (
                <button
                  onClick={() => setReplaySeed(randomReplaySeed())}
                  className="p-0.5 rounded text-amber-400 hover:text-white transition-colors cursor-pointer"
                  title="Sortear outro seed fixo"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSelectedPregaoValue('synthetic');
                setSelectedPregaoDate(null);
              }}
              className="flex items-center gap-1 shrink-0 ml-1 px-1.5 py-0.5 rounded bg-emerald-950/30 border border-emerald-800/40 text-[10px] text-emerald-400 hover:bg-emerald-900/40 transition-colors cursor-pointer"
              title={`Fita Real B3 (${selectedPregaoDate ? selectedPregaoDate.split('-').reverse().join('/') : 'Flow'}): ticks gravados 100% reais e determinísticos da B3 (Seed não se aplica à fita real). Clique para alternar para Simulação Sintética com Seed.`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span className="font-semibold uppercase tracking-wider">Fita Real B3</span>
              <span className="text-slate-500 font-mono text-[9px]">(Sem Seed)</span>
            </button>
          )}

          {/* HUD DE ESTRATÉGIAS ATIVAS NO ATIVO SELECIONADO: Mostra com clareza cristalina quais estratégias estão ligadas */}
          {(() => {
            const currentList = assetStrategies[toAssetKey(asset.id)] || [];
            const activeList = currentList.filter((s) => s.isActive);
            return (
              <div
                className="flex items-center gap-1.5 shrink-0 ml-2 px-2 py-0.5 rounded bg-indigo-950/60 border border-indigo-500/40 text-[10px] cursor-pointer hover:bg-indigo-900/60 transition-colors"
                onClick={() => setActiveTab('chart')}
                title={`Estratégias ativas em ${asset.primarySymbol} (${strategyExecutionMode}):\n` +
                  (activeList.length > 0
                    ? activeList.map((s) => `• ${s.name} (Magic ${s.magic}) [SL ${s.customParams?.stopLossPoints || 100}p / TP ${s.customParams?.takeProfitPoints || 50}p]`).join('\n')
                    : 'Nenhuma estratégia ativa! Clique para abrir o painel e ativar.') +
                  '\n\nClique para abrir o painel de Estratégias do Ativo.'}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${activeList.length > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                <span className="font-bold text-indigo-300 uppercase tracking-wider">Estratégias:</span>
                {activeList.length === 0 ? (
                  <span className="text-slate-400 font-bold">0 ATIVAS (PARADO)</span>
                ) : (
                  <div className="flex items-center gap-1">
                    {activeList.map((s) => (
                      <span
                        key={s.id}
                        className="px-1.5 py-0.2 rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-semibold font-mono text-[9.5px]"
                      >
                        {s.name.replace('Robo', '').replace(' (Principal)', '').trim()}
                      </span>
                    ))}
                  </div>
                )}
                <span className="text-indigo-400/80 font-mono text-[9px]">({strategyExecutionMode})</span>
              </div>
            );
          })()}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">

            {/* O código do contrato aberto saiu desta linha: ele já está no seletor de ativo do

                cabeçalho, e o mesmo símbolo escrito duas vezes na mesma tela era a duplicidade. */}

            <span className="text-emerald-400 font-semibold">{formatPrice(currentPrice, asset)} pts</span>

            {/* Spec não homologado mora no grupo DIREITO da tira, junto dos outros alertas: o grupo

                esquerdo rola com overflow-x-auto e recortaria o balão do AlertChip (armadilha já

                conhecida dos dropdowns da tira). O aviso continua na tela o tempo todo, porque um

                R$/ponto errado contamina PnL e a trava financeira em dinheiro real. */}

          </div>

          {/* O CVD saiu da tira: ele já mora no card do Box Renko (e na linha do próprio gráfico) —

              na tela do pregão a mesma medida escrita em dois lugares só convida a discordarem. */}

          <div className="hidden md:flex items-center gap-2 shrink-0">

            <span className="text-slate-400">Origem:</span>

            <span className={mt5State.status === 'CONNECTED' ? 'text-emerald-400 font-bold' : 'text-neutral-400'}>

              {mt5State.status === 'CONNECTED'

                ? `MT5 XP ${mt5State.accountLogin || ''}`.trim()

                : 'Simulação B3'}

            </span>

            {/* BOTÃO AUDITORIA & LOG DE CONEXÃO MT5 COM MEDIÇÃO DE LATÊNCIA E QUEDAS */}
            <button
              onClick={() => setIsConnLogModalOpen(true)}
              className={`flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all ml-1 ${connDisconnectCount > 0
                  ? 'bg-rose-950/60 text-rose-300 border border-rose-800'
                  : mt5State.status === 'CONNECTED'
                    ? 'bg-slate-900 text-emerald-400 border border-slate-800 hover:border-emerald-600'
                    : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              title="Abrir Auditoria e Log de Conexão com Diagnóstico de Quedas"
            >
              <Activity className="w-3 h-3 text-emerald-400" />
              <span>LOG CONEXÃO</span>
              {currentLatency !== null && mt5State.status === 'CONNECTED' && (
                <span className="text-emerald-400 font-semibold">{currentLatency}ms</span>
              )}
              {connDisconnectCount > 0 && (
                <span className="px-1 py-0.2 rounded bg-rose-600 text-white text-[9px] font-bold">
                  {connDisconnectCount} {connDisconnectCount === 1 ? 'queda' : 'quedas'}
                </span>
              )}
            </button>

          </div>

        </div>

        {/* ZONA FIXA DIREITA: Resumo da Corrida + Alertas (alinhados com a caixa Adm do topo).
            Possui shrink-0 para NUNCA sumir em telas estreitas como o navegador interno! */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* A medida da corrida fica na zona fixa (a direita nunca some). O eco de velocidade/seed
              que existia aqui saiu: os dois valores agora só têm um lugar na tela — o grupo do replay. */}
          {lastReplay && !isReplaying && (

            <div

              className="hidden sm:flex items-center gap-1.5 px-1.5 py-0 rounded border border-slate-800 bg-slate-900/70 text-[10px] shrink-0"

              title={`Corrida de ${lastReplay.days} dia(s) em ${lastReplay.speed}x · ${lastReplay.source === 'REAL'

                  ? `Fita Real B3 (${lastReplay.pregaoLabel || 'Fita'}), ${fonteReplayLabel(lastReplay.source, lastReplay.volumeSource, lastReplay.fonte, lastReplay.origin)}, ${lastReplay.tickCount.toLocaleString('pt-BR')} ticks na tela`

                  : `SINTÉTICO (Monte Carlo), seed #${lastReplay.seed}`

                }${lastReplay.aborted ? ' · interrompida no meio' : ''}.



PnL REALIZADO no fim da corrida: R$ ${lastReplay.pnl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} em ${lastReplay.trades} trade(s) fechado(s)${lastReplay.openCount > 0 ? `, com ${lastReplay.openCount} posição(ões) ainda aberta(s)` : ''}.



Diferente do PnL ao lado: este número congela na linha de chegada e não recebe os ticks do feed ao vivo.



${lastReplay.source === 'REAL'

                  ? 'O mercado real não se repete: a reprodutibilidade aqui é a MESMA janela de ticks devolvida pela corretora, não um seed.'

                  : 'Teste de determinismo: fixe este seed, rode a mesma corrida em outra velocidade e confira se o número se repete.'

                }`}

            >

              <Clock className="w-3 h-3 text-slate-500 shrink-0" />

              <span className="text-slate-500">Corrida</span>

              <span className={`font-bold ${lastReplay.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>

                R$ {lastReplay.pnl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}

              </span>

              {/* A ORIGEM da corrida (histórico real x sintético) saiu do texto do chip: a tira

                  "Origem" já diz de onde vem o mercado, e o hover do chip repete o detalhe. */}

              <span className="text-slate-500">

                {lastReplay.trades}t

              </span>

              {!lastReplay.operated && <span className="text-amber-400/80">silencioso</span>}

            </div>

          )}

          {/* Os dois alertas vivem no fim da tira, na coluna do selo Adm — caixas alinhadas à

              direita e balões que abrem no hover/toque (AlertChip), porque o `title` nativo não

              entregava a mensagem. Ordem: spec não homologado, depois portões de entrada. */}

          {asset.status === 'a_confirmar' && (

            <AlertChip

              tone="amber"

              align="right"

              icon={<ShieldAlert className="w-3.5 h-3.5" />}

              message={`SPEC NÃO HOMOLOGADO — ${asset.contractNote}\nO Robô fica travado em OFF enquanto o ativo estiver neste estado; homologar é mudar o status no registro de ativos.`}

            />

          )}

          {/* Por que nenhuma ordem sai? Espelho ao vivo dos portões de entrada (Robô / trava financeira / janela de entradas / trava de pregão). */}

          {blocksEntries && (

            <AlertChip

              tone={finLockNow && config.active ? 'rose' : 'amber'}

              align="right"

              icon={<AlertTriangle className="w-3.5 h-3.5" />}

              message={[

                ...(!config.active ? ['Robô pausado: nenhuma ordem sai — ligue no botão On/Off no topo direito. Ativar uma estratégia pausa o Robô de propósito.'] : []),

                ...(finLockNow ? [finLockNow.reason, config.closeAllOnFinancialLock ? 'Posições abertas foram zeradas a mercado (trava com zeragem ligada na estratégia).' : 'Posições abertas seguem gerenciadas até a saída natural (TP, trailing, virada de fluxo).'] : []),

                ...gateReasons,

                ...(isReplaying && !replayOperates ? ['O replay está no modo SILENCIOSO: ligue o chip OPERA ao lado da setinha para ele disparar ordens na tela.'] : []),

              ].join('\n')}

            />

          )}

          {/* Posições abertas e PnL da sessão saíram daqui: migraram para o painel Hedge da boleta,

              abaixo dos botões COMPRA/VENDA (contratos por lado, flutuante, ganhos, perdas, PnL do dia). */}

        </div>

      </div>



      {/* Conteúdo Principal com compensação inferior no celular. Sem vão no topo (p-todo menos

          pb): as três faixas do topo precisam colar uma na outra — qualquer padding superior aqui

          cria um segundo vão visível entre a tira de status e a barra do gráfico. */}

      <main className="flex-1 min-h-0 px-3 sm:px-4 md:px-5 pt-0 pb-16 lg:pb-1 bg-slate-950 overflow-hidden">

        {!AuthService.isSubscriptionActive(currentUser) && currentUser.role !== 'ADMIN' ? (

          <div className="h-full w-full overflow-y-auto">

            <SubscriptionPaywall

              user={currentUser}

              onRenewSuccess={(updatedUser) => {

                setCurrentUser(updatedUser);

                setLatestToast({

                  id: `toast-${Date.now()}`,

                  type: 'BUY',

                  title: 'Acesso Web Liberado!',

                  description: `Sua assinatura foi renovada e o terminal está ativo.`,

                  timestamp: Date.now(),

                });

              }}

              onSwitchUser={() => {

                const admin =

                  AuthService.getAllUsers().find((u) => u.role === 'ADMIN') || AuthService.getAllUsers()[0];

                AuthService.setCurrentUser(admin);

                setCurrentUser(admin);

              }}

            />

          </div>

        ) : (

          <>

            {activeTab === 'chart' && (
              <div className="relative h-full w-full rounded-lg border border-slate-800 overflow-hidden flex flex-col">
                {/* Painel de Autonomia por Ativo (WIN / WDO / BIT) com controles isolados e PnL */}
                <AssetStrategyPanel
                  assetId={toAssetKey(asset.id)}
                  assetLabel={asset.label}
                  strategies={displayedAssetStrategies}
                  allAssetStrategies={assetStrategies}
                  assetPnlByKey={assetPnlByKey}
                  manualDayPnl={manualDayPnl}
                  onSelectAsset={handleSelectAsset}
                  currentScaleLabel={renkoScaleLabel(config.boxPoints, asset)}
                  currentBoxPoints={config.boxPoints}
                  executionMode={strategyExecutionMode}
                  onToggleExecutionMode={handleToggleStrategyExecutionMode}
                  onBoxPointsChange={(pts) => handleBoletaConfigPatch({ boxPoints: pts })}
                  onToggleActive={handleToggleStrategyActive}
                  onToggleHedge={handleToggleStrategyHedge}
                  onResetPnl={handleResetStrategyPnl}
                  onResetAllPnl={handleResetAllStrategiesPnl}
                  onCloseStrategyPositions={handleCloseStrategyPositions}
                  onCloseAllStrategiesPositions={handleCloseAllStrategiesPositions}
                  onUpdateParams={handleUpdateStrategyParams}
                  onOpenMasterSettings={() => setActiveTab('settings')}
                />
                <RenkoFlowChart
                  rightContent={strategySelectorNode}
                  boxes={chartSeries === 'renko' ? boxes : chartSeries === 'range' ? rangeBoxes : timeBoxes}


                  sessionGaps={chartSeries === 'renko' ? sessionGaps : []}

                  currentBox={chartSeries === 'renko' ? currentBox : chartSeries === 'range' ? rangeCurrentBox : timeCurrentBox}

                  currentPrice={currentPrice}

                  openOrders={openOrders}

                  hedgeBook={hedgeBook}

                  minDeltaThreshold={config.minDeltaThreshold}

                  onManualOrder={handleManualOrder}

                  onClosePositions={handleClosePositions}

                  onClosePositionsSide={handleClosePositions}

                  contracts={config.contracts}

                  stopLossPoints={config.stopLossPoints}

                  takeProfitPoints={config.takeProfitPoints}

                  breakevenOffsetPoints={config.breakevenOffsetPoints}

                  trailingDistancePoints={config.trailingDistancePoints}

                  onTakeProfitChange={(v) => handleBoletaConfigPatch({ takeProfitPoints: v })}

                  onStopLossPointsChange={(v) => handleBoletaConfigPatch({ stopLossPoints: v })}

                  onPartialPointsChange={(v) => handleBoletaConfigPatch({ partialPoints: v })}

                  onBreakevenChange={(v) => handleBoletaConfigPatch({ breakevenOffsetPoints: v })}

                  breakevenTriggerPoints={config.breakevenTriggerPoints}

                  breakevenLockPoints={config.breakevenLockPoints}

                  onBreakevenTriggerChange={(v) => handleBoletaConfigPatch({ breakevenTriggerPoints: v })}

                  onBreakevenLockChange={(v) => handleBoletaConfigPatch({ breakevenLockPoints: v })}

                  onTrailingChange={(v) => handleBoletaConfigPatch({ trailingDistancePoints: v })}

                  onContractsChange={(v) => handleBoletaConfigPatch({ contracts: v })}

                  isRealMT5Connected={mt5State.status === 'CONNECTED'}

                  strategyMode={config.strategyMode}

                  enablePartialExit={config.enablePartialExit}

                  partialPoints={config.partialPoints}

                  partialContracts={config.partialContracts}

                  trailingStop={config.trailingStop}

                  onExecutePyramidDemo={handleExecutePyramidDemo}

                  chartSeries={chartSeries}

                  onSeriesChange={handleSeriesChange}

                  renkoBoxPoints={config.boxPoints}

                  onRenkoBoxPointsChange={(v) => handleBoletaConfigPatch({ boxPoints: v })}

                  onOpenRenkoParam={goToRenkoParam}

                  rangePoints={rangePoints}

                  onRangePointsChange={setRangePoints}

                  timeframeSec={timeframeSec}

                  onTimeframeChange={setTimeframeSec}

                  dadosWindowOpen={dadosPanelOpen}

                  onDadosWindowClose={() => setDadosPanelOpen(false)}

                  boxWindowOpen={boxWindowOpen}

                  onBoxWindowClose={() => setBoxWindowOpen(false)}

                  shadowEnabled={shadowRun.enabled}

                  shadowSummary={shadowChipSummary}

                  shadowPnl={shadowRun.enabled ? shadowSnap.stats.liveEquity : undefined}

                  shadowDetail={shadowChipDetail}

                  onOpenShadowWindow={handleToggleShadowWindow}

                  shadowWindowOpen={shadowWindowOpen}

                  onShadowWindowClose={() => setShadowWindowOpen(false)}

                  onPatchShadowConfig={handleBoletaConfigPatch}

                  multiRobotSignals={multiRobotSignals}

                  multiRobotPositions={multiRobotPositions}

                  multiRobotStates={multiRobotStates}

                  onChangeRobotState={handleChangeRobotState}

                  onExecuteMultiRobotSignal={handleExecuteMultiRobotSignal}

                  onManualMultiRobotOrder={handleManualMultiRobotOrder}

                  onCloseMultiRobotPosition={handleCloseMultiRobotPosition}

                  onResetRiskLock={handleResetRiskLock}

                  focusedRobotAsset={focusedRobotAsset}

                  onOpenMultiRobotWindow={handleOpenMultiRobotWindow}

                  varalPendingOrders={mt5State.pendingOrders}

                  varalConfig={mt5State.varalConfig}

                  onChangeVaralConfig={handleUpdateVaralConfig}

                  onClearVaral={handleClearVaral}

                  priceLevels={sessionLevels}

                  vwapCurve={vwapCurve}

                  asset={asset}

                  funnelMetrics={funnelMetrics}

                  onFunnelPatch={handleBoletaConfigPatch}

                  orderNotifsMuted={orderNotifsMuted}

                  onToggleOrderNotifs={handleToggleOrderNotifs}

                  dayStatsBySymbol={(mt5State as any)?.dayStatsBySymbol}

                />

              </div>

            )}



            {activeTab === 'tape' && (

              <div className="h-full w-full">

                <TimesAndTrades ticks={ticks} cvd={cvd} asset={asset} />

              </div>

            )}



            {activeTab === 'equity' && (

              <div className="h-full w-full">

                <EquityCurveView

                  orders={currentSessionOrders}

                  stats={stats}

                  currentPrice={currentPrice}

                  asset={asset}

                  mt5State={mt5State}

                  onRefreshMt5={() => {

                    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {

                      wsRef.current.send(JSON.stringify({ action: 'GET_MT5_EQUITY', limit: 1000, days: 30 }));

                    }

                  }}

                />

              </div>

            )}



            {activeTab === 'simulador' && (

              <div className="h-full w-full">

                <SimulatorView

                  isSimulating={isSimulating}

                  setIsSimulating={setIsSimulating}

                  simulationSpeed={simulationSpeed}

                  setSimulationSpeed={setSimulationSpeed}

                  robotActive={config.active}

                  onToggleRobot={() => {
                    const nextVal = !config.active;
                    setReplayOperates(nextVal);
                    setConfig((prev) => {
                      const updated = { ...prev, active: nextVal, lastSavedTimestamp: Date.now() };
                      EaConfigService.saveConfig(updated);
                      return updated;
                    });
                    setAssetStrategies((prev) => {
                      const k = toAssetKey(asset.id);
                      const list = prev[k] || [];
                      const nextList = list.map((s) => (s.magic === 102030 ? { ...s, isActive: nextVal } : s));
                      return { ...prev, [k]: nextList };
                    });
                    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                      try {
                        wsRef.current.send(JSON.stringify({ action: nextVal ? 'ARM' : 'DISARM' }));
                      } catch { }
                    }
                  }}

                  currentPrice={currentPrice}

                  mt5Status={mt5State.status}

                  bridgeOrdersBlocked={mt5State.bridgeOrdersBlocked}

                  bridgeReplayMode={mt5State.bridgeReplayMode}

                  bridgeEnvLock={mt5State.bridgeEnvLock}

                  onToggleReplayMode={handleToggleReplayMode}

                  chartSeries={chartSeries}

                  rangePoints={rangePoints}

                  timeframeSec={timeframeSec}

                  config={config}

                  boxCounts={{

                    renko: boxes.length,

                    range: rangeBoxes.length,

                    tempo: timeBoxes.length,

                    renko15r: altEnginesRef.current.renko15r.getBoxes().length,

                    renko20r: altEnginesRef.current.renko20r.getBoxes().length,

                    renko25r: altEnginesRef.current.renko25r.getBoxes().length,

                  }}

                  tickBufferCount={allTicksRef.current.length}

                  ordersOpen={openOrders.length}

                  ordersClosed={currentSessionOrders.filter((o) => o.status.startsWith('CLOSED') || o.status === 'EXPIRED_PULLBACK').length}

                  onStepTick={handleStepTick}

                  onInjectAggression={handleInjectLargeAggression}

                  onReplayHistory={handleReplayHistory}

                  isReplaying={isReplaying}

                  asset={asset}

                  onRunRealBacktest={handleRunRealBacktest}

                  isBacktestingReal={isBacktestingReal}

                  realBacktestResult={realBacktestResult}

                  localPregoes={localPregoes}

                />

              </div>

            )}



            {activeTab === 'comparativo' && (

              <div className="h-full w-full">

                <SeriesComparisonView

                  onReplayHistory={handleReplayHistory}

                  isReplaying={isReplaying}

                  onPatchConfig={handleBoletaConfigPatch}

                />

              </div>

            )}



            {activeTab === 'avaliacao' && (

              <div className="h-full w-full">

                <TechnicalEvaluationView onReplayHistory={handleReplayHistory} isReplaying={isReplaying} config={config} />

              </div>

            )}



            {activeTab === 'stats' && (

              <div className="h-full w-full">

                <OrdersAndStats

                  orders={currentSessionOrders}

                  stats={stats}

                  currentPrice={currentPrice}

                  asset={asset}

                  boxScaleLabel={renkoScaleLabel(config.boxPoints, asset)}

                  onNavigateToAudit={() => setActiveTab('audit')}

                />

              </div>

            )}



            {activeTab === 'audit' && (

              <div className="h-full w-full">

                <IntradayOrderAudit

                  orders={currentSessionOrders}

                  currentPrice={currentPrice}

                  symbol={config.symbol}

                  asset={asset}

                  boxScaleLabel={renkoScaleLabel(config.boxPoints, asset)}

                  onClearAudit={handleResetAudit}

                  onOpenSettings={() => setActiveTab('settings')}

                />

              </div>

            )}

            {activeTab === 'replayHistory' && (
              <div className="h-full w-full">
                <ReplayHistoryView currentAssetId={asset.id} />
              </div>
            )}

            {activeTab === 'eas' && (
              <div className="h-full w-full flex flex-col">
                {/* Faixa de escopo: aba EAs dedicada ao modelo novo em linhas (sem painel legado) */}
                <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-1.5 border-b border-slate-800 bg-slate-950/70 text-[11px]">
                  <span className="flex items-center gap-2 min-w-0 text-slate-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="truncate">
                      <b className="text-slate-200">Modelos, Hedge Direcional & EAs</b> — compra (100001), venda (100002), robô principal e estratégias por ativo.
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('chart')}
                    title="Voltar ao gráfico Renko com a Boleta e o painel de estratégias"
                    className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 font-semibold hover:bg-amber-500/20 transition-colors cursor-pointer shrink-0"
                  >
                    <Activity className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      Principal #{config.magicNumber ?? 102030} · {activeStrategyName || 'sem estratégia'} · gráfico
                    </span>
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto">
                  <AssetStrategyPanel
                    alwaysExpanded
                    assetId={toAssetKey(asset.id)}
                    assetLabel={asset.label}
                    strategies={displayedAssetStrategies}
                    allAssetStrategies={assetStrategies}
                    assetPnlByKey={assetPnlByKey}
                    manualDayPnl={manualDayPnl}
                    onSelectAsset={handleSelectAsset}
                    currentScaleLabel={renkoScaleLabel(config.boxPoints, asset)}
                    currentBoxPoints={config.boxPoints}
                    executionMode={strategyExecutionMode}
                    onToggleExecutionMode={handleToggleStrategyExecutionMode}
                    onBoxPointsChange={(pts) => handleBoletaConfigPatch({ boxPoints: pts })}
                    onToggleActive={handleToggleStrategyActive}
                    onToggleHedge={handleToggleStrategyHedge}
                    onResetPnl={handleResetStrategyPnl}
                    onResetAllPnl={handleResetAllStrategiesPnl}
                    onCloseStrategyPositions={handleCloseStrategyPositions}
                    onCloseAllStrategiesPositions={handleCloseAllStrategiesPositions}
                    onUpdateParams={handleUpdateStrategyParams}
                    onOpenMasterSettings={() => setActiveTab('settings')}
                  />
                </div>
              </div>
            )}



            {activeTab === 'python' && (

              <div className="h-full w-full">

                <PythonScriptView config={config} />

              </div>

            )}



            {activeTab === 'docs' && (

              <div className="h-full w-full">

                <DocumentationView

                  config={config}

                  mt5State={mt5State}

                  onToggleMT5Connect={toggleMT5Connect}

                  onOpenPdfModal={() => setShowPdfModal(true)}

                  onConfigChange={(partial) => {

                    // Fase A: host/porta são runtime (ficam só no config); tetos da ponte são campo

                    // de estratégia (voltam para a biblioteca). O funil separa os dois.

                    patchActiveStrategy(partial);

                  }}

                />

              </div>

            )}



            {activeTab === 'settings' && (

              <div className="h-full w-full">

                <AutomationPanel

                  config={config}

                  setConfig={setConfig}

                  onPatchStrategy={patchActiveStrategy}

                  onApplyConfigBundle={handleApplyConfigBundle}

                  activeStrategyName={activeStrategyName}

                  simulationSpeed={simulationSpeed}

                  setSimulationSpeed={setSimulationSpeed}

                  onStepTick={handleStepTick}

                  onInjectLargeAggression={handleInjectLargeAggression}

                  // Arrow explícita: handleResetData ganhou opções (troca de ativo) e o clique do

                  // botão passaria o MouseEvent como se fosse `options`.

                  onResetData={() => handleResetData()}

                  focusParam={paramFocus}

                  onFocusParamConsumed={() => setParamFocus(null)}

                  directionalSnapshots={
                    directionalSnapshots || {
                      buy: directionalRobots.buy.getSnapshot(),
                      sell: directionalRobots.sell.getSnapshot(),
                    }
                  }

                  onToggleDirectionalRobot={handleToggleDirectionalRobot}
                  assetStrategies={assetStrategies}
                  onToggleStrategyActive={handleToggleStrategyActive}
                  onSelectAsset={handleSelectAsset}

                />

              </div>

            )}



            {activeTab === 'admin' && (

              <div className="h-full w-full">

                <AdminPanel

                  currentUser={currentUser}

                  onUserListUpdated={() => {

                    setCurrentUser(AuthService.getCurrentUser());

                  }}

                  onSelectUserToTest={(targetUser) => {

                    AuthService.setCurrentUser(targetUser);

                    setCurrentUser(targetUser);

                    if (targetUser.role !== 'ADMIN') {

                      setActiveTab('chart');

                    }

                  }}

                />

              </div>

            )}

          </>

        )}

      </main>



      {/* Barra de Navegação Inferior Móvel (< 1024px) — 4 abas principais + menu "Mais" (sem rolagem) */}

      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-slate-950/95 backdrop-blur-md border-t border-slate-800 lg:hidden px-2 py-1.5 flex items-center justify-around safe-area-pb shadow-lg">

        <button

          onClick={() => setActiveTab('chart')}

          className={`flex flex-col items-center justify-center py-1 px-2 rounded-lg text-[10px] font-medium transition-all ${activeTab === 'chart'

              ? 'text-neutral-400 bg-neutral-950/40 font-semibold'

              : 'text-slate-400 hover:text-slate-200'

            }`}

        >

          <TrendingUp className="w-4 h-4 mb-0.5" />

          <span>Gráfico</span>

        </button>



        <button

          onClick={() => setActiveTab('tape')}

          className={`flex flex-col items-center justify-center py-1 px-2 rounded-lg text-[10px] font-medium transition-all ${activeTab === 'tape'

              ? 'text-neutral-400 bg-neutral-950/40 font-semibold'

              : 'text-slate-400 hover:text-slate-200'

            }`}

        >

          <Activity className="w-4 h-4 mb-0.5" />

          <span>Fluxo</span>

        </button>



        <button
          onClick={() => setActiveTab('equity')}
          className={`flex flex-col items-center justify-center py-1 px-2 rounded-lg text-[10px] font-medium transition-all ${activeTab === 'equity'
              ? 'text-neutral-400 bg-neutral-950/40 font-semibold'
              : 'text-slate-400 hover:text-slate-200'
            }`}
          title="Curva de Patrimônio & Gráfico Subaquático de Exposição (Drawdown)"
        >
          <LineChart className="w-4 h-4 mb-0.5" />
          <span>Patrimônio</span>
        </button>



        <button

          onClick={() => setActiveTab('stats')}

          className={`relative flex flex-col items-center justify-center py-1 px-2 rounded-lg text-[10px] font-medium transition-all ${activeTab === 'stats'

              ? 'text-neutral-400 bg-neutral-950/40 font-semibold'

              : 'text-slate-400 hover:text-slate-200'

            }`}

        >

          {openOrders.length > 0 && (

            <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-neutral-400 animate-pulse" />

          )}

          <Layers className="w-4 h-4 mb-0.5" />

          <span>Ordens</span>

        </button>



        <button

          onClick={() => setMoreNavOpen(true)}

          className={`relative flex flex-col items-center justify-center py-1 px-2 rounded-lg text-[10px] font-medium transition-all ${mobileMoreTabsActive

              ? 'text-neutral-400 bg-neutral-950/40 font-semibold'

              : 'text-slate-400 hover:text-slate-200'

            }`}

        >

          {mobileMoreTabsActive && (

            <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />

          )}

          <MoreHorizontal className="w-4 h-4 mb-0.5" />

          <span>Mais</span>

        </button>

      </nav>



      {/* Menu "Mais" — painel que sobe acima da barra inferior com as abas secundárias */}

      {moreNavOpen && (

        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setMoreNavOpen(false)}>

          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" />

          <div

            className="absolute bottom-20 left-2 right-2 bg-slate-900 border border-slate-700 rounded-xl p-3 shadow-2xl"

            onClick={(e) => e.stopPropagation()}

          >

            <div className="flex items-center justify-between mb-2 px-1">

              <span className="text-[10px] font-bold tracking-widest text-slate-500 uppercase">Mais abas</span>

              <button

                onClick={() => setMoreNavOpen(false)}

                className="text-[10px] text-slate-400 hover:text-white px-2 py-1 rounded-md bg-slate-800 font-medium"

              >

                Fechar ✕

              </button>

            </div>

            <div className="grid grid-cols-3 gap-1.5">

              <button

                onClick={() => { setActiveTab('simulador'); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'simulador' ? 'border-slate-600 bg-slate-800 text-slate-100 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

              >

                <Cpu className="w-5 h-5 mb-1" />

                <span>Simulador</span>

              </button>

              <button

                onClick={() => { setActiveTab('comparativo'); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'comparativo' ? 'border-slate-600 bg-slate-800 text-slate-100 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

              >

                <BarChart3 className="w-5 h-5 mb-1" />

                <span>Comparativo</span>

              </button>

              <button

                onClick={() => { setActiveTab('avaliacao'); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'avaliacao' ? 'border-slate-600 bg-slate-800 text-slate-100 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

              >

                <BarChart3 className="w-5 h-5 mb-1" />

                <span>Avaliação</span>

              </button>

              <button

                onClick={() => { setActiveTab('audit'); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'audit' ? 'border-slate-600 bg-slate-800 text-slate-100 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

              >

                <ShieldCheck className="w-5 h-5 mb-1" />

                <span>Auditoria</span>

              </button>

              <button
                onClick={() => { setActiveTab('replayHistory'); setMoreNavOpen(false); }}
                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'replayHistory' ? 'border-emerald-600 bg-emerald-950/40 text-emerald-200 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'
                  }`}
                title="Histórico de Sessões de Replay Gravadas"
              >
                <HistoryIcon className="w-5 h-5 mb-1 text-emerald-400" />
                <span>Hist. Replays</span>
              </button>

              <button

                onClick={() => { handleToggleDadosPanel(); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${dadosPanelOpen && activeTab === 'chart' ? 'border-emerald-600 bg-emerald-950/40 text-emerald-200 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

              >

                <AppWindow className="w-5 h-5 mb-1" />

                <span>Dados</span>

              </button>

              <button

                onClick={() => { handleToggleBoxWindow(); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${boxWindowOpen && activeTab === 'chart' ? 'border-emerald-600 bg-emerald-950/40 text-emerald-200 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

              >

                <Box className="w-5 h-5 mb-1" />

                <span>Box Renko</span>

              </button>

              <button

                onClick={() => { handleToggleShadowWindow(); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${shadowWindowOpen && activeTab === 'chart' ? 'border-emerald-600 bg-emerald-950/40 text-emerald-200 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

                title="Janela do segundo robô, em papel, com estratégia e escala próprias"

              >

                <Cpu className="w-5 h-5 mb-1" />

                <span>Robô 2</span>

              </button>

              <button

                onClick={() => { setActiveTab('docs'); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'docs' ? 'border-slate-600 bg-slate-800 text-slate-100 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

              >

                <FileText className="w-5 h-5 mb-1" />

                <span>Guia</span>

              </button>

              <button

                onClick={() => { setActiveTab('settings'); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'settings' ? 'border-slate-600 bg-slate-800 text-slate-100 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

              >

                <Sliders className="w-5 h-5 mb-1" />

                <span>Ajustes</span>

              </button>

              <button

                onClick={() => { setActiveTab('eas'); setMoreNavOpen(false); }}

                className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'eas' ? 'border-indigo-500 bg-indigo-950/60 text-indigo-100 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                  }`}

              >

                <Sparkles className="w-5 h-5 mb-1 text-indigo-400" />

                <span>Hedge EAs</span>

              </button>

              {currentUser.role === 'ADMIN' ? (

                <button

                  onClick={() => { setActiveTab('admin'); setMoreNavOpen(false); }}

                  className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'admin' ? 'border-amber-600 bg-amber-950/40 text-amber-200 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                    }`}

                >

                  <ShieldCheck className="w-5 h-5 mb-1 text-amber-400/80" />

                  <span>Admin</span>

                </button>

              ) : (

                <button

                  onClick={() => { setActiveTab('python'); setMoreNavOpen(false); }}

                  className={`flex flex-col items-center justify-center py-3 rounded-lg text-[10px] font-medium border transition-colors ${activeTab === 'python' ? 'border-slate-600 bg-slate-800 text-slate-100 font-semibold' : 'border-slate-800 bg-slate-900/60 text-slate-400'

                    }`}

                >

                  <Terminal className="w-5 h-5 mb-1" />

                  <span>MT5 Bot</span>

                </button>

              )}

            </div>

          </div>

        </div>

      )}



      {/* Modal de Renovação Manual / Planos (quando clicado pelo usuário no header) */}

      {showRenewModal && (

        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">

          <div className="relative w-full max-w-4xl my-auto">

            <button

              onClick={() => setShowRenewModal(false)}

              className="absolute top-4 right-4 z-50 w-8 h-8 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center font-bold hover:bg-slate-700 transition-colors"

            >

              ✕

            </button>

            <SubscriptionPaywall

              user={currentUser}

              onRenewSuccess={(updatedUser) => {

                setCurrentUser(updatedUser);

                setShowRenewModal(false);

                setLatestToast({

                  id: `toast-${Date.now()}`,

                  type: 'BUY',

                  title: 'Assinatura Atualizada!',

                  description: `Sua assinatura foi renovada com sucesso.`,

                  timestamp: Date.now(),

                });

              }}

              onSwitchUser={() => {

                setShowRenewModal(false);

              }}

            />

          </div>

        </div>

      )}



      {/* Modal Executivo do Dossiê do Projeto & Exportação em PDF */}

      <ProjectDossierPdfModal

        isOpen={showPdfModal}

        onClose={() => setShowPdfModal(false)}

        config={config}

      />



      {/* Toast flutuante de Disparo de Ordem / Conexão — centrado no QUADRO DE DESENHO do

          gráfico (variáveis --fluxo-chart-left/--fluxo-chart-width publicadas pelo canvas como

          rect.left × lineRight): o MESMO centro do punho do divisor, nunca o da tela (que com a

          lateral docked deslocaria o aviso) nem o do canvas inteiro (que embute a reserva da

          boleta e a régua e empurraria o aviso para a faixa da boleta). Base a 14px ACIMA da

          linha divisória (--fluxo-divider-y), acompanhando o arrasto do divisor; os fallbacks

          valem só antes do primeiro desenho. Some sozinho em 2,4s ou no ✕. O palco é

          pointer-events-none (o gráfico continua clicável); só o cartão recebe eventos.

          Avisos marcados com chartOnly (ordens executadas/enviadas) só aparecem na aba Gráfico. */}

      {/* DIAGNÓSTICO DA PONTE: faixa fixa no topo, visível em qualquer aba. Existe porque o toast
          se sobrepõe a outros avisos e o operador não tinha como ver se o backfill chegou. */}
      {bfDiag && (
        <div className="fixed top-0 left-0 right-0 z-[60] bg-amber-500 text-slate-950 text-[11px] font-bold px-3 py-1 text-center">
          {bfDiag}
        </div>
      )}

      {latestToast && (activeTab === 'chart' || !latestToast.chartOnly) && (!orderNotifsMuted || latestToast.type === 'INFO') && (

        <div

          className="fixed z-50 flex justify-center pointer-events-none"

          style={{

            left: 'var(--fluxo-chart-left, 0px)',

            width: 'var(--fluxo-chart-width, 100vw)',

            top: 'calc(max(84px, var(--fluxo-divider-y, 46vh)) - 14px)',

            transform: 'translateY(-100%)',

          }}

        >

          <div className="flow-toast pointer-events-auto w-[min(92vw,320px)] bg-slate-900/95 border border-slate-700 rounded-md px-2.5 py-1.5 shadow-xl shadow-black/50 backdrop-blur-sm">

            <div className="flex items-start gap-1.5">

              <span

                className={`shrink-0 mt-[1px] ${latestToast.type === 'BUY'

                    ? 'text-emerald-400/80'

                    : latestToast.type === 'INFO'

                      ? 'text-amber-400/80'

                      : 'text-rose-400/80'

                  }`}

              >

                {latestToast.type === 'BUY' ? (

                  <ArrowUpRight className="w-3 h-3" />

                ) : latestToast.type === 'INFO' ? (

                  <Activity className="w-3 h-3" />

                ) : (

                  <ArrowDownRight className="w-3 h-3" />

                )}

              </span>

              <div className="flex-1 min-w-0">

                <span className="block text-[10px] font-semibold text-slate-200 leading-snug font-mono">

                  {latestToast.title}

                </span>

                {latestToast.description && (

                  <span className="block text-[9.5px] text-slate-400 leading-snug mt-0.5">

                    {latestToast.description}

                  </span>

                )}

              </div>

              <span className="shrink-0 flex items-center gap-0.5 text-[9px] text-slate-500 font-mono">

                <Clock className="w-2.5 h-2.5" />

                {mt5State.status === 'CONNECTED' ? 'MT5' : 'SIM'}

              </span>

              {/* O aviso mora em cima do gráfico mesmo: fechar na hora tem de ser um toque. */}

              <button

                onClick={() => setLatestToast(null)}

                className="shrink-0 -mr-1 -mt-0.5 px-1 text-[11px] leading-none text-slate-500 hover:text-slate-200 cursor-pointer"

                title="Fechar aviso"

                aria-label="Fechar aviso"

              >

                ✕

              </button>

            </div>

          </div>

        </div>

      )}

      {/* MODAL AUDITORIA & DIAGNÓSTICO DE CONEXÃO MT5 */}
      <ConnectionLogModal
        isOpen={isConnLogModalOpen}
        onClose={() => setIsConnLogModalOpen(false)}
        logs={connectionLogs}
        onClearLogs={() => setConnectionLogs([])}
        connectionStatus={mt5State.status}
        currentLatency={currentLatency}
        disconnectCount={connDisconnectCount}
        sessionUptimeSeconds={sessionUptimeSeconds}
        wsUrl={`ws://${config.mt5Host || '127.0.0.1'}:${config.mt5Port || 8765}`}
        brokerCompany={mt5State.brokerCompany}
        accountLogin={mt5State.accountLogin != null ? String(mt5State.accountLogin) : undefined}
        terminalConnected={terminalConnected}
      />

    </div>

  );

}

