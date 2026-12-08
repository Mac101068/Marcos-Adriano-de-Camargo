"""Prova do diário de auditoria — o que aconteceu DE VERDADE, linha por linha.

O diário só tem valor se garantir as três coisas que faltaram no pregão de 05/Nov/2026:

  A) todo box fechado vira UMA linha no CSV, inclusive os que não viraram sinal;
  B) a linha carrega o MOTIVO do corte — sem registrar os calados, nenhum filtro é auditável;
  C) tentativa de ordem que nunca chegou à corretora deixa rastro com o erro (foi o bug do
     filling: 15 prints de "[ABRINDO ORDEM MÃE]" e zero envios, e nada disso em lugar nenhum).

Rode com o Python do venv (o módulo MetaTrader5 é importado pela ponte). Nenhum envio de ordem
acontece aqui: o mt5 da ponte é trocado por um stub morto, então nenhum caminho chega a
order_send — o teste prova justamente a trilha de falha ANTES do envio.
"""

import csv
import os
import sys

# O console do Windows é cp850/cp1252 e morre em UnicodeEncodeError ao imprimir travessão
# com a saída redirecionada — que é exatamente o modo como log, launcher e agente rodam isto.
# Forçar UTF-8 no stdout é o que faz o mesmo script valer nas duas máquinas sem perder acento.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from datetime import datetime

import bot_mt5_ciclo15 as ponte
from auditoria_diario import (
    PASTA_AUDITORIA,
    EVENTOS_CAMPOS,
    ORDENS_CAMPOS,
    ANOMALIAS_FITA_CAMPOS,
    registrar_box,
    registrar_anomalia_fita,
    carregar_eventos,
)

FONTE = "TESTE"
SIMBOLO = "TESTE"
OK = "[OK] "
FALHA = "[FALHA] "

falhas = []


def checar(rotulo, obtido, esperado):
    if obtido == esperado:
        print(f"  {OK}{rotulo} | esperado={esperado} obtido={obtido}")
    else:
        print(f"  {FALHA}{rotulo} | esperado={esperado} obtido={obtido}")
        falhas.append(rotulo)


# Determinismo: este teste julga o DIÁRIO, não o avaliador (a paridade de regras é provada em
# test_paridade_regras.py). Desligamos adaptativo/consolidação/exaustão para que o veredito de
# cada box dependa só do Delta, e desligamos o horário para a ordem chegar ao envio.
_orig = dict(ponte.EVAL_CONFIG)
ponte.EVAL_CONFIG.update({
    "adaptive": False,
    "consolidation_enabled": False,
    "exhaustion_enabled": False,
    "flow_trend_filter": False,
    "strategy_mode": "PYRAMID_FLOW_CONFLUENCE",
    "pyramid_entry_market_on_close": True,
})
ponte.TRADING_HOURS_ENABLED = False


class _Mt5SemSimbolo:
    """Terminal aberto, mas o símbolo do ensaio não existe nele.

    Antes este stub devolvia None para tudo e o código saía cedo no "símbolo não encontrado",
    sem gravar nada — o teste passava só porque o MT5 estava fechado. Agora `symbol_info`
    devolve um objeto verdadeiro e vazio: o AttributeError nasce dentro do caminho do pedido,
    que é o mesmo formato da falha real de 05/Nov, e o guard tem de virar LINHA no diário.
    """

    def symbol_select(self, *_args, **_kwargs):
        return False

    def symbol_info(self, *_args, **_kwargs):
        return object()  # truthy e sem atributos: estoura em sym_info.trade_tick_size

    def __getattr__(self, nome):
        def _nada(*_args, **_kwargs):
            return None
        return _nada


class _Pos:
    """Posição aberta no MT5 (o mínimo que os caminhos de fechamento leem)."""

    def __init__(self, ticket, tipo, volume, magic, preco=5000.0):
        self.ticket = ticket
        self.type = tipo
        self.volume = volume
        self.magic = magic
        self.price_open = preco
        self.sl = 0.0
        self.tp = 0.0
        self.profit = 0.0  # lido por get_daily_pnl (limites de risco)


class _Res:
    def __init__(self, order=777, retcode=10009, comment="ok"):
        self.order = order
        self.retcode = retcode
        self.comment = comment


class _Simbolo:
    trade_mode = 4  # SYMBOL_TRADE_MODE_FULL
    trade_tick_size = 5.0
    digits = 0
    point = 5.0
    volume_min = 1.0
    volume_step = 1.0
    trade_stops_level = 0
    expiration_mode = 2  # SYMBOL_EXPIRATION_DAY (padrão B3/XP)


class _Tick:
    bid = 5000.0
    ask = 5000.0
    time = 0
    time_msc = 0


class _Mt5Vivo:
    """Corretora viva: aceita tudo e devolve TRADE_RETCODE_DONE.

    Serve para os caminhos que só gravam depois do envio (entrada e fechamento) — é a única
    forma de cobrir magic/position nas linhas de CLOSE_PARCIAL e CLOSE_POSITION sem terminal.
    """

    ORDER_TYPE_BUY = 0
    ORDER_TYPE_SELL = 1
    ORDER_TYPE_BUY_LIMIT = 2
    ORDER_TYPE_SELL_LIMIT = 3
    TRADE_ACTION_DEAL = 1
    TRADE_ACTION_PENDING = 5
    TRADE_ACTION_SLTP = 6
    TRADE_RETCODE_DONE = 10009
    ORDER_TIME_GTC = 0
    ORDER_TIME_DAY = 1
    SYMBOL_EXPIRATION_GTC = 1
    SYMBOL_EXPIRATION_DAY = 2
    SYMBOL_TRADE_MODE_DISABLED = 0

    def __init__(self, posicoes, return_none=False, last_err=(-2, 'Invalid "comment" argument')):
        self._posicoes = list(posicoes)
        self._return_none = return_none
        self._last_err = last_err
        self.last_request = None

    def symbol_select(self, *_args, **_kwargs):
        return True

    def symbol_info(self, *_args, **_kwargs):
        return _Simbolo()

    def symbol_info_tick(self, *_args, **_kwargs):
        return _Tick()

    def last_error(self):
        return self._last_err

    def positions_get(self, **filtros):
        if "ticket" in filtros:
            achadas = [p for p in self._posicoes if p.ticket == filtros["ticket"]]
        else:
            achadas = list(self._posicoes)
        return achadas or None

    def order_send(self, request):
        self.last_request = dict(request)
        if self._return_none:
            return None
        return _Res(order=request.get("position") or 777)

    def __getattr__(self, nome):
        def _nada(*_args, **_kwargs):
            return None
        return _nada


ponte.mt5 = _Mt5SemSimbolo()

agora_msc = int(datetime.now().timestamp() * 1000) // 1000 * 1000
dia_hoje = datetime.now().strftime("%Y%m%d")
caminho_eventos = os.path.join(PASTA_AUDITORIA, f"eventos_{SIMBOLO}_{dia_hoje}.csv")
caminho_ordens = os.path.join(PASTA_AUDITORIA, f"ordens_{SIMBOLO}_{dia_hoje}.csv")


def ler_ordens():
    if not os.path.exists(caminho_ordens):
        return []
    with open(caminho_ordens, encoding="utf-8") as f:
        return [r for r in csv.DictReader(f) if r["simbolo"] == SIMBOLO]

# Começa limpo: as contagens têm de dizer respeito a esta execução (o diário é append-only)
if os.path.isdir(PASTA_AUDITORIA):
    for _arq in os.listdir(PASTA_AUDITORIA):
        if f"_{SIMBOLO}_" in _arq:
            os.remove(os.path.join(PASTA_AUDITORIA, _arq))

print("\n=== A+B. Um box fechado = uma linha, com o motivo do veredito ===")

eng = ponte.RenkoFlowEngine(SIMBOLO, box_points=50.0, tick_size=5.0, min_delta_threshold=150)

# (volume, agressor): 12 blocos de alta e 2 de baixa. Com limiar estático 150 (piso 50),
# espera-se sinal exatamente nos Delta >= 150 (alta) e <= -150 (baixa).
ALTA = [
    (10, "BUY", None),
    (200, "BUY", "BUY"),
    (30, "BUY", None),
    (300, "BUY", "BUY"),
    (5, "BUY", None),
    (180, "BUY", "BUY"),
    (400, "BUY", "BUY"),
    (12, "BUY", None),
    (250, "BUY", "BUY"),
    (60, "BUY", None),
    (500, "BUY", "BUY"),
    (90, "BUY", None),
    (400, "SELL", "SELL"),   # inversão: bloco vermelho com agressão real
    (20, "SELL", None),      # bloco vermelho fraco: continua calado por Delta
]

# O gabarito é o veredito do PRÓPRIO motor: este teste julga o diário (o que foi para o CSV bate
# com o que o motor decidiu), não a regra de sinal — a paridade de regras é provada em
# test_paridade_regras.py. A lista ALTA continua definindo a fita; o terceiro campo dela não é
# mais um gabarito, porque no modo PYRAMID_FLOW_CONFLUENCE o sinal exige confluência além do Delta.
sinal_por_index = {}
fechados = 0
sinais = 0

for i, (vol, agg, esperado) in enumerate(ALTA):
    if i == 0:
        preco = 5000.0
        eng.init_engine(preco, agora_msc)
        ultimo = preco
        continue
    passo = 50.0 if agg == "BUY" else -50.0
    if esperado is None and agg == "SELL":
        # um bloco DOWN a partir de alta exige furo de 2 degraus; o resto anda 1 degrau
        ultimo = ultimo - 100.0 if fechados == 12 else ultimo + passo
    else:
        ultimo = ultimo + passo if agg == "BUY" else ultimo - 100.0
    new_box, signal, _reason = eng.process_tick(ultimo, vol, agg, agora_msc + i * 1000)
    if not new_box:
        continue
    fechados += 1
    sinal_por_index[new_box["index"]] = signal or ""
    if signal:
        sinais += 1
    # Réplica exata do que a ponte faz no loop vivo (bot_mt5_ciclo15, loop de ticks)
    registrar_box(new_box, new_box.get("audit"), FONTE, SIMBOLO)

checar("boxes fechados pelo motor", fechados, len(ALTA) - 1)
checar("o motor gera sinal e também cala (nem todos, nem nenhum)", 0 < sinais < fechados, True)

linhas = carregar_eventos(simbolo=SIMBOLO, fonte=FONTE)
checar("uma linha de diário por box fechado", len(linhas), fechados)
checar("nenhuma linha de outra fonte misturada", len([r for r in linhas if r["fonte"] != FONTE]), 0)

indices = [int(r["box_index"]) for r in linhas]
checar("box_index sem duplicidade", len(set(indices)), len(indices))

errados = [
    (r["box_index"], r["sinal"], sinal_por_index.get(int(r["box_index"])))
    for r in linhas
    if r["sinal"] != (sinal_por_index.get(int(r["box_index"])) or "")
]
checar("coluna `sinal` reproduz o veredito do motor", errados, [])

sem_motivo = [r["box_index"] for r in linhas if not (r["motivo"] or "").strip()]
checar("toda linha tem motivo preenchido", sem_motivo, [])

calados = [r for r in linhas if not r["sinal"]]
codigos = {r["motivo"].split("|")[0].strip() for r in calados}
checar("calados registrados com código de motivo", sorted(codigos), ["CALADO_DELTA"])
checar("metade dos boxes foi calada e ficou no papel", len(calados), fechados - sinais)

sinalizados = [r for r in linhas if r["sinal"]]
codigos_s = {r["motivo"].split("|")[0].strip() for r in sinalizados}
checar("sinal também deixa rastro (SINAL_*)", sorted(codigos_s), ["SINAL_BUY", "SINAL_SELL"])

colunas_criticas = ["delta", "limiar_compra", "limiar_venda", "efficiency_ratio", "fechamento", "cvd"]
vazias = [(r["box_index"], c) for r in linhas for c in colunas_criticas if not (r[c] or "").strip()]
checar("números do julgamento presentes em toda linha", vazias, [])

er_fora = [r["box_index"] for r in linhas if not (0.0 <= float(r["efficiency_ratio"]) <= 1.0)]
checar("Efficiency Ratio medido sempre (0..1)", er_fora, [])

direcoes = sorted({r["direcao"] for r in linhas})
checar("UP e DOWN journalizados", direcoes, ["DOWN", "UP"])

print("\n=== A2. Reinício da ponte no meio do pregão não duplica a leitura ===")

# Se a ponte cair e subir replayando os ticks do dia, o mesmo box é gravado de novo. O
# arquivo continua append-only (nenhuma linha se perde), mas a LEITURA colapsa por box.
for _box in eng.boxes:
    registrar_box(_box, _box.get("audit"), FONTE, SIMBOLO)

brutas = len(list(csv.DictReader(open(caminho_eventos, encoding="utf-8"))))
checar("arquivo é append-only (nada sobrescrito na repetição)", brutas, fechados * 2)
checar("leitura colapsa box repetido", len(carregar_eventos(simbolo=SIMBOLO, fonte=FONTE)), fechados)
checar("sem dedup é possível ver o replay", len(carregar_eventos(simbolo=SIMBOLO, fonte=FONTE, dedup=False)), fechados * 2)

print("\n=== C. Ordem que não chega na corretora deixa rastro com o erro ===")

mgr = ponte.MT5OrderManager(SIMBOLO, 1, 999999)
box_sinal = eng.boxes[-2] if eng.boxes[-1]["direction"] == "UP" else eng.boxes[-3]
ok_envio, ticket, quem = mgr.execute_pyramid_confluence("BUY", box_sinal)

linhas_ordem = (
    [r for r in csv.DictReader(open(caminho_ordens, encoding="utf-8")) if r["simbolo"] == SIMBOLO]
    if os.path.exists(caminho_ordens) else []
)

checar("o diário de ordens foi criado no disco", os.path.exists(caminho_ordens), True)

checar("nenhuma ordem foi executada (corretora morta)", ok_envio, False)
checar("a tentativa virou exatamente 1 linha no diário", len(linhas_ordem), 1)
r_ordem = linhas_ordem[0] if linhas_ordem else {}
checar("executada=0 registrado", r_ordem.get("executada"), "0")
checar("sem ticket/retcode inventados", (r_ordem.get("ticket"), r_ordem.get("retcode")), ("", ""))
checar("motivo aponta EXCECAO_ANTES_DO_SEND",
       r_ordem.get("motivo", "").startswith("EXCECAO_ANTES_DO_SEND | AttributeError"), True)
checar("ação identificada como ORDEM_MAE", r_ordem.get("acao"), "ORDEM_MAE")
checar("preço do box que gerou o sinal foi guardado", bool(r_ordem.get("preco_box")), True)
checar("box_index da tentativa registrado", int(r_ordem.get("box_index") or -1), box_sinal["index"])
checar("tentativa sem magic explícito herda o dono do manager", r_ordem.get("magic"), "999999")

# Símbolo ausente no terminal é outro caminho que saía sem rastro: o app ficava achando que a
# tela não tinha tentado. Agora ele também vira linha na trilha.
class _Mt5SemSimboloNulo(_Mt5SemSimbolo):
    def symbol_info(self, *_args, **_kwargs):
        return None


ponte.mt5 = _Mt5SemSimboloNulo()
ok_nulo, _ = mgr.execute_market_order("BUY", comment="TESTE_SIMBOLO", magic=100001)
checar("símbolo inexistente não executa", ok_nulo, False)
linhas_nulas = [r for r in ler_ordens() if r["motivo"].startswith("SIMBOLO_INEXISTENTE")]
checar("símbolo inexistente vira linha na trilha", len(linhas_nulas), 1)
if linhas_nulas:
    checar("a linha do símbolo ausente guarda o magic", linhas_nulas[0]["magic"], "100001")

print("\n=== E. Cada ordem carrega o dono (magic) e a posição que toca ===")

with open(caminho_ordens, encoding="utf-8") as _f:
    _cabecalho = next(csv.reader(_f), [])
checar("cabeçalho da trilha tem magic e position",
       ("magic" in _cabecalho, "position" in _cabecalho), (True, True))

ponte.mt5 = _Mt5Vivo([
    _Pos(ticket=555, tipo=0, volume=1.0, magic=999999),
    _Pos(ticket=601, tipo=0, volume=1.0, magic=100001),
])
mgr2 = ponte.MT5OrderManager(SIMBOLO, 1, 100001)

enviou, _ticket = mgr2.execute_market_order("BUY", comment="TESTE_ENTRADA", magic=100001)
checar("entrada com corretora viva é executada", enviou, True)
linha_entrada = [r for r in ler_ordens() if r["motivo"] == "ORDEM_ACCEPTED"]
checar("entrada executada virou 1 linha", len(linha_entrada), 1)
if linha_entrada:
    checar("entrada carrega o magic de quem mandou", linha_entrada[0]["magic"], "100001")
    checar("entrada não inventa position", linha_entrada[0]["position"], "")

checar("fechamento parcial aceito pela corretora", mgr2.close_partial_position(555, 1.0, magic=999999), True)
linha_parcial = [r for r in ler_ordens() if r["acao"] == "CLOSE_PARCIAL"]
checar("CLOSE_PARCIAL virou linha na trilha", len(linha_parcial), 1)
if linha_parcial:
    checar("CLOSE_PARCIAL guarda a posição tocada", linha_parcial[0]["position"], "555")
    checar("CLOSE_PARCIAL guarda o magic da boleta", linha_parcial[0]["magic"], "999999")
    checar("CLOSE_PARCIAL registrada como executada", linha_parcial[0]["executada"], "1")

mgr2.close_all_positions(magic=100001)
linha_zero = [r for r in ler_ordens() if r["acao"] == "CLOSE_POSITION"]
checar("CLOSE_POSITION virou linha na trilha", len(linha_zero), 1)
if linha_zero:
    checar("CLOSE_POSITION guarda a posição tocada", linha_zero[0]["position"], "601")
    checar("CLOSE_POSITION guarda o magic do dono", linha_zero[0]["magic"], "100001")

print("\n=== F. Auditoria de ordens limitadas, RetCode=None, nível já alcançado e estratégia desativada ===")

# 1. Sanitização de comentário MT5 (evita RetCode=None / Invalid "comment" argument em >= 30 chars ou acento)
cmt_longo = ponte.sanitize_mt5_comment("Renko10R_Flow Reteste SELL 10R Pirâmide")
checar("sanitize_mt5_comment mantém <= 24 chars ASCII", len(cmt_longo) <= 24 and cmt_longo.isascii(), True)

# 2. Ordem limitada WebSocket com corretora viva usa ORDER_TIME_DAY e calcula SL/TP em pontos B3 (sem * point)
stub_vivo = _Mt5Vivo([])
ponte.mt5 = stub_vivo
ok_lim, tk_lim = mgr2.place_websocket_limit_order(
    "SELL", 5052.3, comment="Reteste SELL 10R muito longo com acento", volume=1, sl_points=200, tp_points=150, magic=102030
)
checar("WEB LIMIT aceita pela corretora com ORDER_TIME_DAY", ok_lim and tk_lim == 777, True)
checar("WEB LIMIT usa type_time=ORDER_TIME_DAY na B3", stub_vivo.last_request.get("type_time"), stub_vivo.ORDER_TIME_DAY)
checar("WEB LIMIT trunca comment <= 24 chars", len(stub_vivo.last_request.get("comment", "")) <= 24, True)
checar("WEB LIMIT normaliza preço/SL/TP ao tick_size=5 sem multiplicar por point",
       (stub_vivo.last_request.get("price"), stub_vivo.last_request.get("sl"), stub_vivo.last_request.get("tp")),
       (5050.0, 5250.0, 4900.0))
linhas_lim_ok = [r for r in ler_ordens() if r["acao"] == "APP_ORDER_LIMIT" and r["motivo"] == "LIMIT_ACCEPTED"]
checar("WEB LIMIT executada gravou 1 linha na trilha", len(linhas_lim_ok), 1)

# 3. Ordem limitada WebSocket quando mt5.order_send retorna None grava MT5_SEM_RESPOSTA com last_error
ponte.mt5 = _Mt5Vivo([], return_none=True, last_err=(-2, 'Invalid "comment" argument'))
ok_lim_none, _ = mgr2.place_websocket_limit_order("SELL", 5050.0, comment="Reteste SELL", volume=1, sl_points=200, tp_points=150, magic=102030)
checar("WEB LIMIT com res=None retorna False", ok_lim_none, False)
linhas_lim_none = [r for r in ler_ordens() if r["acao"] == "APP_ORDER_LIMIT" and "MT5_SEM_RESPOSTA" in r["motivo"]]
checar("WEB LIMIT com res=None grava linha na trilha com retcode=-2",
       len(linhas_lim_none) == 1 and linhas_lim_none[0]["retcode"] == "-2", True)

# 4. Ordem a mercado com res=None também grava MT5_SEM_RESPOSTA na trilha
ok_mkt_none, _ = mgr2.execute_market_order("BUY", comment="TESTE_NONE", magic=100001)
checar("MERCADO com res=None retorna False", ok_mkt_none, False)
linhas_mkt_none = [r for r in ler_ordens() if r["acao"] == "MERCADO" and "MT5_SEM_RESPOSTA" in r["motivo"]]
checar("MERCADO com res=None grava linha na trilha", len(linhas_mkt_none), 1)

# 5. Estratégia desativada (magic não listado 888888) deixa linha ESTRATEGIA_DESATIVADA na trilha
ok_dis, mot_dis = mgr2.execute_market_order("BUY", comment="MAE_1267", magic=888888, box_index=1267, preco_box=5000.0, acao="ORDEM_MAE_S6")
checar("ESTRATÉGIA DESATIVADA retorna False", (ok_dis, mot_dis), (False, "STRATEGY_DISABLED"))
linhas_dis = [r for r in ler_ordens() if "ESTRATEGIA_DESATIVADA" in r["motivo"] and r["magic"] == "888888"]
checar("ESTRATÉGIA DESATIVADA grava linha na trilha com magic=888888", len(linhas_dis), 1)

# 6. LIMIT PIRÂMIDE com nível já alcançado grava LIMIT_NIVEL_JA_ALCANCADO na trilha
ponte.mt5 = _Mt5Vivo([])
_old_pyr_type = ponte.PYRAMID_ENTRY_TYPE
ponte.PYRAMID_ENTRY_TYPE = "BOX_OPEN_LIMIT"
try:
    ok_alc, _, _ = mgr2.place_pyramid_limit_order("SELL", {"index": 99, "open": 4950.0, "close": 4900.0}, comment="PIR_1", volume=1, sl_points=100, tp_points=50)
finally:
    ponte.PYRAMID_ENTRY_TYPE = _old_pyr_type
checar("LIMIT PIRÂMIDE já alcançado retorna False", ok_alc, False)
linhas_alc = [r for r in ler_ordens() if r["acao"] == "LIMIT_PIRAMIDE" and "LIMIT_NIVEL_JA_ALCANCADO" in r["motivo"]]
checar("LIMIT PIRÂMIDE já alcançado grava linha na trilha", len(linhas_alc), 1)

print("\n=== G. Integridade da fita ao vivo: IDs únicos no mesmo ms e registro de gaps ===")

# 1. 10 ticks no mesmo milissegundo geram 10 IDs distintos (0 colisões no deduplicador da tela)
ponte.LAST_TICK_TIMES.pop(SIMBOLO, None)
ponte.LAST_TICK_OCC.pop(SIMBOLO, None)
raw_mesmo_ms = 1764700000123
ids_mesmo_ms = []
for k in range(10):
    occ_k = ponte.cursor_seguinte(SIMBOLO, raw_mesmo_ms)
    tk_k = ponte.montar_tick_stream(SIMBOLO, raw_mesmo_ms, occ_k, 130000.0 + k * 5.0, 5, "BUY")
    ids_mesmo_ms.append(tk_k["id"])
checar("10 ticks no mesmo ms produzem 10 IDs únicos", len(set(ids_mesmo_ms)), 10)
checar("ID do tick carrega o índice de ocorrência no final",
       ids_mesmo_ms[0].endswith("-0") and ids_mesmo_ms[9].endswith("-9"), True)

# 2. Detecção de salto de cursor (Anti-Lag Catch-up > 2500ms) e gravação de anomalia em CSV
sem_gap, cur_ok, lag_ok = ponte.avaliar_salto_cursor(1000000, 1002000)
checar("atraso <= 2500 ms não dispara salto de cursor", (sem_gap, cur_ok, lag_ok), (False, 1000000, 2000))
com_gap, cur_novo, lag_gap = ponte.avaliar_salto_cursor(1000000, 1003500)
checar("atraso > 2500 ms sinaliza gap explícito e recua 500 ms",
       (com_gap, cur_novo, lag_gap), (True, 1003000, 3500))

ok_anom = registrar_anomalia_fita(SIMBOLO, "STREAM_GAP_CATCHUP", 1000000, cur_novo, lag_gap, detalhe="teste", fonte=FONTE)
checar("registrar_anomalia_fita retorna True", ok_anom, True)
arq_anom = os.path.join(PASTA_AUDITORIA, f"fita_anomalias_{SIMBOLO}_{datetime.now().strftime('%Y%m%d')}.csv")
checar("arquivo CSV de anomalias da fita existe", os.path.exists(arq_anom), True)
with open(arq_anom, encoding="utf-8") as f:
    linhas_anom = list(csv.DictReader(f))
checar("CSV de anomalias grava tipo, lag_ms e campos completos",
       len(linhas_anom) == 1
       and linhas_anom[0]["tipo"] == "STREAM_GAP_CATCHUP"
       and linhas_anom[0]["lag_ms"] == "3500"
       and list(linhas_anom[0].keys()) == ANOMALIAS_FITA_CAMPOS,
       True)

print("\n=== H. StoplossGuard: cooldown de 20 min após 2 stops consecutivos ===")


class _DealFake:
    def __init__(self, ts, profit, magic=100001, symbol=SIMBOLO, entry=1):
        self.time = ts
        self.profit = profit
        self.commission = 0.0
        self.swap = 0.0
        self.magic = magic
        self.symbol = symbol
        self.entry = entry


class _Mt5ComDeals(_Mt5Vivo):
    DEAL_ENTRY_OUT = 1

    def __init__(self, deals):
        super().__init__([])
        self._deals = list(deals)

    def history_deals_get(self, *_args, **_kwargs):
        return self._deals


agora_ts = int(datetime.now().timestamp())
mgr_guard = ponte.MT5OrderManager(SIMBOLO, 1, 100001)

# 1 stop apenas -> liberado
ponte.mt5 = _Mt5ComDeals([_DealFake(agora_ts - 60, -25.0)])
ok_g1, mot_g1 = mgr_guard.check_stoploss_guard(now_ts=agora_ts)
checar("StoplossGuard libera com apenas 1 stop", ok_g1, True)

# 2 stops seguidos há 2 minutos -> bloqueado por cooldown (faltam ~18 min)
ponte.mt5 = _Mt5ComDeals([_DealFake(agora_ts - 300, -25.0), _DealFake(agora_ts - 120, -25.0)])
ok_g2, mot_g2 = mgr_guard.check_stoploss_guard(now_ts=agora_ts)
checar("StoplossGuard bloqueia após 2 stops seguidos dentro de 20 min",
       (not ok_g2) and ("STOPLOSS_GUARD_COOLDOWN" in mot_g2), True)

# Tentativa de limitada sob cooldown grava STOPLOSS_GUARD_COOLDOWN na trilha
ok_lim_cd, _, _ = mgr_guard.place_pyramid_limit_order("BUY", {"index": 120, "open": 4950.0, "close": 5025.0}, volume=1, sl_points=115, tp_points=225)
checar("ordem sob StoplossGuard é bloqueada", ok_lim_cd, False)
linhas_cd = [r for r in ler_ordens() if "STOPLOSS_GUARD_COOLDOWN" in r["motivo"]]
checar("bloqueio do StoplossGuard grava linha auditável na trilha", len(linhas_cd) >= 1, True)

# Após 21 minutos do último stop -> cooldown expira e libera
ok_g3, _ = mgr_guard.check_stoploss_guard(now_ts=agora_ts + 21 * 60)
checar("StoplossGuard volta a liberar após 20 min do último stop", ok_g3, True)

# Ganho após os 2 stops zera a sequência -> libera imediatamente
ponte.mt5 = _Mt5ComDeals([
    _DealFake(agora_ts - 300, -25.0),
    _DealFake(agora_ts - 180, -25.0),
    _DealFake(agora_ts - 60, +45.0),
])
ok_g4, _ = mgr_guard.check_stoploss_guard(now_ts=agora_ts)
checar("ganho após 2 stops zera sequência e libera", ok_g4, True)

print("\n=== I. Estratégia E6 Absorção VWAP 15R (magic 207001 isolado) ===")

# Monta histórico sintético de 12 boxes: 10 boxes equilibrados + box[-2] esticado +2.0σ com delta forte + box[-1] virando DOWN
ts_1030 = int(datetime.now().replace(hour=10, minute=30, second=0, microsecond=0).timestamp() * 1000)
ts_0910 = int(datetime.now().replace(hour=9, minute=10, second=0, microsecond=0).timestamp() * 1000)
vwap_ref = 130000.0
std_ref = 150.0  # +1.5σ = 130225
boxes_abs = [
    {"index": idx, "direction": "UP", "open": 130000.0, "close": 130075.0, "delta": 200.0}
    for idx in range(10)
]
boxes_abs.append({"index": 10, "direction": "UP", "open": 130250.0, "close": 130325.0, "delta": 600.0})  # z=+2.17σ, delta forte
boxes_abs.append({"index": 11, "direction": "DOWN", "open": 130250.0, "close": 130175.0, "delta": -250.0})

sig_abs = ponte.avaliar_absorcao_vwap(boxes_abs, boxes_abs[-1], vwap_ref, std_ref, tick_time_msc=ts_1030, tick_size=5.0)
checar("absorção de topo acima de +1,5σ dispara SELL com alvo na VWAP",
       sig_abs is not None and sig_abs["signal"] == "SELL" and sig_abs["sl_points"] == 100.0 and sig_abs["tp_points"] >= 100.0,
       True)
sig_cedo = ponte.avaliar_absorcao_vwap(boxes_abs, boxes_abs[-1], vwap_ref, std_ref, tick_time_msc=ts_0910, tick_size=5.0)
checar("absorção VWAP não dispara antes das 09:30", sig_cedo is None, True)

# Execução isolada com magic 207001 e stub vivo (respeitando can_execute=False vs True)
stub_abs = _Mt5Vivo([])
stub_abs_tick = _Tick()
stub_abs_tick.bid = 130175.0
stub_abs_tick.ask = 130180.0
stub_abs.symbol_info_tick = lambda *_a, **_kw: stub_abs_tick
ponte.mt5 = stub_abs
abs_mgr = ponte.MT5VwapAbsorptionManager(SIMBOLO, contracts=1.0, magic_number=207001)

sig_blk, ok_blk, _ = abs_mgr.on_box_closed(boxes_abs, boxes_abs[-1], vwap_ref, std_ref, tick_time_msc=ts_1030, can_execute=False)
checar("com can_execute=False (trava ligada), detecta sinal mas NÃO envia ordem",
       sig_blk is not None and not ok_blk and stub_abs.last_request is None, True)

sig_go, ok_go, tk_go = abs_mgr.on_box_closed(boxes_abs, boxes_abs[-1], vwap_ref, std_ref, tick_time_msc=ts_1030, can_execute=True)
checar("com can_execute=True, envia SELL_LIMIT em 50% do box com magic=207001",
       ok_go and tk_go == 777
       and stub_abs.last_request.get("magic") == 207001
       and stub_abs.last_request.get("type") == stub_abs.ORDER_TYPE_SELL_LIMIT
       and stub_abs.last_request.get("price") == 130210.0,
       True)
linhas_abs = [r for r in ler_ordens() if r["magic"] == "207001" and r["executada"] == "1"]
checar("execução da Absorção VWAP grava linha auditável com magic=207001", len(linhas_abs), 1)

# Multi-ativo: WDO (#207002) e BIT (#207003, incluindo BITX26/BITZ26)
checar("get_asset_spec('BITX26') resolve Bitcoin B3 (tick=20, box=100) sem cair em WIN",
       ponte.get_asset_spec("BITX26")["tick_size"] == 20.0 and ponte.get_asset_spec("BITX26")["box_points"] == 100.0,
       True)
checar("STRATEGY_ENABLED ativa os 3 magics da Absorção VWAP (207001/207002/207003)",
       all(ponte.STRATEGY_ENABLED.get(m, False) for m in (207001, 207002, 207003)),
       True)

abs_wdo = ponte.MT5VwapAbsorptionManager("WDOF27", contracts=1.0)
boxes_wdo = [
    {"index": idx, "direction": "DOWN", "open": 5535.0, "close": 5532.5, "delta": -150.0}
    for idx in range(10)
]
boxes_wdo.append({"index": 10, "direction": "DOWN", "open": 5505.0, "close": 5502.5, "delta": -450.0})  # z=-1.81σ
boxes_wdo.append({"index": 11, "direction": "UP", "open": 5505.0, "close": 5507.5, "delta": 220.0})
sig_wdo = abs_wdo.evaluate_box(boxes_wdo, boxes_wdo[-1], vwap=5535.0, vwap_std=18.0, tick_time_msc=ts_1030)
checar("Absorção VWAP WDO (#207002) usa SL 12 pts e dispara BUY em -1,8σ com alvo na VWAP",
       abs_wdo.magic_number == 207002 and sig_wdo is not None
       and sig_wdo["signal"] == "BUY" and sig_wdo["sl_points"] == 12.0 and sig_wdo["tp_points"] >= 5.0,
       True)

abs_bit = ponte.MT5VwapAbsorptionManager("BITX26", contracts=1.0)
boxes_bit = [
    {"index": idx, "direction": "UP", "open": 331000.0, "close": 331100.0, "delta": 20.0}
    for idx in range(10)
]
boxes_bit.append({"index": 10, "direction": "UP", "open": 334000.0, "close": 334100.0, "delta": 60.0})  # z=+2.07σ
boxes_bit.append({"index": 11, "direction": "DOWN", "open": 334000.0, "close": 333900.0, "delta": -30.0})
sig_bit = abs_bit.evaluate_box(boxes_bit, boxes_bit[-1], vwap=331000.0, vwap_std=1500.0, tick_time_msc=ts_1030)
checar("Absorção VWAP BIT (#207003) usa SL 300 pts e dispara SELL em +2,0σ com alvo na VWAP",
       abs_bit.magic_number == 207003 and sig_bit is not None
       and sig_bit["signal"] == "SELL" and sig_bit["sl_points"] == 300.0 and sig_bit["tp_points"] >= 250.0,
       True)

print("\n=== J. Isolamento estrito de close_partial_position e modify_position_stops ===")


class _PosFake:
    def __init__(self, ticket, symbol, magic, pos_type=0, volume=1.0, price_open=5650.0, sl=5646.0, tp=5658.0):
        self.ticket = ticket
        self.symbol = symbol
        self.magic = magic
        self.type = pos_type
        self.volume = volume
        self.price_open = price_open
        self.sl = sl
        self.tp = tp


class _Mt5Isolamento(_Mt5Vivo):
    TRADE_ACTION_SLTP = 6

    def __init__(self, posicoes):
        super().__init__(posicoes)
        self._posicoes = list(posicoes)
        self.requests = []

    def positions_get(self, **kwargs):
        if "ticket" in kwargs and kwargs["ticket"] is not None:
            tk = int(kwargs["ticket"])
            found = [p for p in self._posicoes if p.ticket == tk]
            return tuple(found) if found else ()
        if "symbol" in kwargs and kwargs["symbol"]:
            sym = kwargs["symbol"]
            found = [p for p in self._posicoes if p.symbol == sym]
            return tuple(found) if found else ()
        return tuple(self._posicoes)

    def order_send(self, request):
        self.requests.append(dict(request))
        return super().order_send(request)


pos_principal = _PosFake(ticket=5001, symbol=SIMBOLO, magic=102030, pos_type=0, volume=1.0, price_open=5647.5)
pos_venda = _PosFake(ticket=5002, symbol=SIMBOLO, magic=100002, pos_type=1, volume=1.0, price_open=5688.0)

stub_iso = _Mt5Isolamento([pos_principal, pos_venda])
stub_iso_tick = _Tick()
stub_iso_tick.bid = 5642.0
stub_iso_tick.ask = 5642.5
stub_iso.symbol_info_tick = lambda *_a, **_kw: stub_iso_tick
ponte.mt5 = stub_iso
mgr_iso = ponte.MT5OrderManager(SIMBOLO, 1, 102030)

# 1) Ticket já fechado do 100002 NÃO pode cair no fallback e fechar pos_principal (102030)
ok_ghost = mgr_iso.close_partial_position(ticket=999999, partial_volume=1.0, magic=100002)
checar("close_partial com ticket já encerrado aborta sem tocar posição de outro robô",
       (not ok_ghost) and len(stub_iso.requests) == 0, True)

# 2) Ticket existente do 102030 com solicitante magic=100002 é bloqueado
ok_cross = mgr_iso.close_partial_position(ticket=5001, partial_volume=1.0, magic=100002)
checar("close_partial bloqueia divergência entre ticket.magic (102030) e solicitante (100002)",
       (not ok_cross) and len(stub_iso.requests) == 0, True)

# 3) Sem ticket, magic sem posição aberta (100001) NÃO cai em positions[0] (102030)
ok_empty_magic = mgr_iso.close_partial_position(ticket=None, partial_volume=1.0, magic=100001)
checar("close_partial sem ticket e sem posição do magic 100001 aborta sem fallback",
       (not ok_empty_magic) and len(stub_iso.requests) == 0, True)

# 4) Ticket válido do 100002 fecha normalmente preservando pos.magic == 100002 no request
ok_own = mgr_iso.close_partial_position(ticket=5002, partial_volume=1.0, magic=None)
checar("close_partial em ticket próprio envia ordem preservando pos.magic (100002)",
       ok_own and len(stub_iso.requests) == 1
       and stub_iso.requests[0]["position"] == 5002
       and stub_iso.requests[0]["magic"] == 100002, True)

# 5) modify_position_stops com ticket já fechado NÃO altera stops de posição do 102030
ok_mod_ghost = mgr_iso.modify_position_stops(ticket=999999, new_sl=5645.0, magic=100002)
checar("modify_position_stops com ticket inexistente aborta sem tocar posição do 102030",
       (not ok_mod_ghost) and len(stub_iso.requests) == 1, True)

# 6) modify_position_stops com ticket do 102030 mas magic=100002 é bloqueado
ok_mod_cross = mgr_iso.modify_position_stops(ticket=5001, new_sl=5645.0, magic=100002)
checar("modify_position_stops bloqueia divergência de magic entre ticket e solicitante",
       (not ok_mod_cross) and len(stub_iso.requests) == 1, True)

print("\n=== K. Estratégia E7 Abertura -> Busca ao Ajuste (±0,5%, magics 208001/208002/208003) ===")

ts_0900 = int(datetime.now().replace(hour=9, minute=0, second=30, microsecond=0).timestamp() * 1000)
ts_0905 = int(datetime.now().replace(hour=9, minute=5, second=0, microsecond=0).timestamp() * 1000)
ts_0912 = int(datetime.now().replace(hour=9, minute=12, second=0, microsecond=0).timestamp() * 1000)
ts_0920 = int(datetime.now().replace(hour=9, minute=20, second=0, microsecond=0).timestamp() * 1000)
ts_0925 = int(datetime.now().replace(hour=9, minute=25, second=0, microsecond=0).timestamp() * 1000)

# Ajuste = 170.000 -> banda ±0,5% = [169.150 .. 170.850]
# Abertura em 169.500 (-0,29%, dentro de ±0,5%), OR=[169.450..169.600], rompe máxima em 169.610 -> BUY até 170.000 (TP=390p)
sig_e7_buy = ponte.avaliar_busca_ajuste(
    price=169610.0, or_high=169600.0, or_low=169450.0, ajuste_ref=170000.0,
    open_price=169500.0, tick_time_msc=ts_0920, tick_size=5.0,
)
checar("E7 rompimento de máxima dentro de ±0,5% rumo ao ajuste dispara BUY com TP no ajuste",
       sig_e7_buy is not None and sig_e7_buy["signal"] == "BUY"
       and sig_e7_buy["tp_points"] == 390.0 and sig_e7_buy["sl_points"] == 155.0, True)

# Rompimento de mínima acima do ajuste (abertura +0,30% = 170.510, OR=[170.400..170.550], rompe mínima 170.390 -> SELL até 170.000)
sig_e7_sell = ponte.avaliar_busca_ajuste(
    price=170390.0, or_high=170550.0, or_low=170400.0, ajuste_ref=170000.0,
    open_price=170510.0, tick_time_msc=ts_0920, tick_size=5.0,
)
checar("E7 rompimento de mínima dentro de ±0,5% rumo ao ajuste dispara SELL com TP no ajuste",
       sig_e7_sell is not None and sig_e7_sell["signal"] == "SELL" and sig_e7_sell["tp_points"] == 390.0, True)

# Filtro ±0,5%: abertura com gap de -0,80% (168.640) é bloqueada quando require_open_within_band=True
sig_e7_gap = ponte.avaliar_busca_ajuste(
    price=168800.0, or_high=168750.0, or_low=168600.0, ajuste_ref=170000.0,
    open_price=168640.0, tick_time_msc=ts_0920, tick_size=5.0, require_open_within_band=True,
)
checar("E7 respeita variação ±0,5% e bloqueia abertura fora da banda no WIN", sig_e7_gap is None, True)

# Rompimento afastando-se do ajuste (preço 170.600 rompendo máxima acima do ajuste 170.000) é barrado
sig_e7_away = ponte.avaliar_busca_ajuste(
    price=170600.0, or_high=170550.0, or_low=170400.0, ajuste_ref=170000.0,
    open_price=170510.0, tick_time_msc=ts_0920, tick_size=5.0,
)
checar("E7 não compra se o ajuste está abaixo (afastando-se do ajuste)", sig_e7_away is None, True)

# Fluxo completo do MT5AdjustmentBreakoutManager: ignora leilão 09:00, marca OR 09:01-09:15, executa 1x e move Breakeven em 50%
stub_e7 = _Mt5Isolamento([])
stub_e7_tick = _Tick()
stub_e7_tick.bid = 169610.0
stub_e7_tick.ask = 169615.0
stub_e7.symbol_info_tick = lambda *_a, **_kw: stub_e7_tick
ponte.mt5 = stub_e7
e7_mgr = ponte.MT5AdjustmentBreakoutManager(SIMBOLO, contracts=1.0, magic_number=208001, ajuste_override=170000.0)

e7_mgr.on_tick(187000.0, tick_time_msc=ts_0900, can_execute=True)  # leilão 09:00 -> deve ser ignorado!
checar("E7 ignora ticks de leilão às 09:00 na marcação de OR", e7_mgr.or_high is None and e7_mgr.or_low is None, True)

e7_mgr.on_tick(169500.0, tick_time_msc=ts_0905, can_execute=True)
e7_mgr.on_tick(169600.0, tick_time_msc=ts_0912, can_execute=True)
e7_mgr.on_tick(169450.0, tick_time_msc=ts_0912, can_execute=True)
checar("E7 marca máxima/mínima reais entre 09:01 e 09:15", (e7_mgr.or_low, e7_mgr.or_high), (169450.0, 169600.0))

# Com can_execute=False (trava ligada): detecta sinal mas NÃO envia ordem
s_blk, ok_e7_blk, _ = e7_mgr.on_tick(169610.0, tick_time_msc=ts_0920, can_execute=False)
checar("E7 com can_execute=False detecta sinal mas não envia ordem",
       s_blk is not None and not ok_e7_blk and len(stub_e7.requests) == 0, True)

# Com can_execute=True: envia ordem a mercado com magic 208001 e trava em 1 trade/dia
s_ok, ok_e7, tk_e7 = e7_mgr.on_tick(169610.0, tick_time_msc=ts_0920, can_execute=True)
checar("E7 com can_execute=True dispara ordem a mercado com magic 208001",
       ok_e7 and tk_e7 == 777 and len(stub_e7.requests) == 1
       and stub_e7.requests[0]["magic"] == 208001, True)

# Simula posição aberta #777 e preço atingindo 50% do caminho até o ajuste (+195 pts -> 169.805) -> move Breakeven!
stub_e7._posicoes = [_PosFake(ticket=777, symbol=SIMBOLO, magic=208001, pos_type=0, volume=1.0, price_open=169610.0)]
stub_e7_tick.bid = 169820.0
stub_e7_tick.ask = 169825.0
e7_mgr.on_tick(169820.0, tick_time_msc=ts_0925, can_execute=True)
checar("E7 move Breakeven ao atingir 50% do caminho até o ajuste e respeita máx. 1 trade/dia",
       e7_mgr.active_trade["be_moved"] is True and e7_mgr.trades_today == 1
       and len(stub_e7.requests) == 2 and stub_e7.requests[1]["action"] == stub_e7.TRADE_ACTION_SLTP, True)

checar("STRATEGY_ENABLED ativa os 3 magics da Busca ao Ajuste (208001/208002/208003)",
       all(ponte.STRATEGY_ENABLED.get(m, False) for m in (208001, 208002, 208003)), True)

print("\n=== D. Fiação: os ganchos estão nos caminhos que importam ===")

fonte_bot = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "bot_mt5_ciclo15.py"),
                 encoding="utf-8").read()
checar("loop vivo journaliza cada box", fonte_bot.count("audit_registrar_box(new_box"), 1)
checar("todas as trilhas de ordem usam _audit_ordem", fonte_bot.count("self._audit_ordem(") >= 6, True)
checar("guards de exceção antes do send (mãe/mercado/limit)",
       fonte_bot.count("EXCECAO_ANTES_DO_SEND"), 3)
checar("interrupor AUDITORIA_OFF existe (kill-switch)", "AUDITORIA_OFF" in fonte_bot, True)

print("\n" + "=" * 62)
if falhas:
    print(f"X DIÁRIO COM PROBLEMAS ({len(falhas)}): {falhas}")
else:
    print("OK DIÁRIO CONFIÁVEL: cada box, cada corte e cada ordem morta viram linha consultável.")

# Não suja o diretório de auditoria dos pregões reais
for arq in os.listdir(PASTA_AUDITORIA):
    if f"_{SIMBOLO}_" in arq:
        os.remove(os.path.join(PASTA_AUDITORIA, arq))

ponte.EVAL_CONFIG.clear()
ponte.EVAL_CONFIG.update(_orig)
sys.exit(1 if falhas else 0)
