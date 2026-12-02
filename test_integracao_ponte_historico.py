"""Testes de integração: fluxo interface -> ponte WebSocket -> autenticação -> backfill/histórico.

Roda com:
    .\\venv\\Scripts\\python.exe test_integracao_ponte_historico.py

Cobre os requisitos de segurança e confiabilidade do protocolo da ponte:
  1. Conexão, autenticação e resposta AUTH_RESULT estruturada;
  2. Recusa de token inválido com fechamento seguro (code 4001) e bloqueio de histórico;
  3. REQUEST_HISTORY com fita real sem NameError em MAX_TICKS_POR_PEDIDO;
  4. Entrega de backfill em HISTORY_CHUNK e HISTORY_DONE com integridade de dados;
  5. Ausência/falha de histórico produz erro ou fallback explícito (HISTORY_ERROR);
  6. Desconexão do WebSocket restaura estado sem interpretação de autorização residual;
  7. Conexão e histórico NUNCA alteram ORDERS_BLOCKED nem armam entradas sem autorização.
"""

import asyncio
import json
import os
import sys
from pathlib import Path
import numpy as np

# Força UTF-8 sem buffer no stdout
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bot_mt5_ciclo15 as ponte
import replay_dados as replay

FALHAS = []
OK = "[OK ]"
FALHA = "[FALHA]"


def checar(rotulo, condicao, detalhe=""):
    msg = f"  {OK if condicao else FALHA} {rotulo}" + (f" — {detalhe}" if detalhe else "")
    print(msg, flush=True)
    if not condicao:
        FALHAS.append(rotulo)


class AccountInfoStub:
    login = 50534540
    company = "MetaTrader 5"
    server = "XPMT5-DEMO"
    trade_mode = 0
    balance = 100000.0
    equity = 100000.0
    profit = 0.0
    margin = 0.0
    margin_free = 100000.0
    margin_level = 0.0
    currency = "BRL"


class TerminalInfoStub:
    connected = True
    trade_allowed = True


class SymbolInfoStub:
    name = "WINZ26"
    trade_mode = 4
    trade_tick_size = 5.0
    digits = 0
    point = 5.0
    volume_min = 1.0
    volume_step = 1.0
    trade_stops_level = 0
    last = 100000.0
    bid = 100000.0
    ask = 100005.0


def _gerar_fake_rates(count=10):
    dtype = [
        ('time', '<i8'),
        ('open', '<f8'),
        ('high', '<f8'),
        ('low', '<f8'),
        ('close', '<f8'),
        ('tick_volume', '<u8')
    ]
    arr = np.zeros(count, dtype=dtype)
    base_ts = 1764334800
    for i in range(count):
        arr[i] = (base_ts + i * 60, 100000.0, 100050.0, 99950.0, 100000.0, 20)
    return arr


class Mt5Stub:
    """Stub determinístico e sem bloqueio IPC para testes de integração."""

    def __init__(self, original_mt5):
        self.orig = original_mt5

    def account_info(self):
        return AccountInfoStub()

    def terminal_info(self):
        return TerminalInfoStub()

    def symbol_info(self, sym):
        if "INEXISTENTE" in str(sym):
            return None
        stub = SymbolInfoStub()
        stub.name = str(sym)
        return stub

    def symbol_select(self, sym, enable=True):
        return "INEXISTENTE" not in str(sym)

    def copy_rates_from_pos(self, sym, tf, start, count):
        if "INEXISTENTE" in str(sym):
            return None
        return _gerar_fake_rates(min(10, count))

    def __getattr__(self, name):
        return lambda *a, **kw: None


# Instala stubs de isolamento do MT5
_orig_mt5 = ponte.mt5
ponte.mt5 = Mt5Stub(_orig_mt5)
_orig_fetch_deals = ponte.fetch_mt5_deals
_orig_fetch_pos = ponte.fetch_mt5_positions
_orig_fetch_orders = ponte.fetch_mt5_orders
_orig_fetch_stats = ponte.fetch_mt5_day_stats

ponte.fetch_mt5_deals = lambda *a, **k: []
ponte.fetch_mt5_positions = lambda: []
ponte.fetch_mt5_orders = lambda: []
ponte.fetch_mt5_day_stats = lambda s: {}


class MockWebSocket:
    """Stub assíncrono de WebSocket para exercitar ws_handler deterministicamente."""

    def __init__(self, incoming_messages=None, remote_address=("127.0.0.1", 54321)):
        self.incoming = [
            json.dumps(m) if isinstance(m, dict) else str(m)
            for m in (incoming_messages or [])
        ]
        self.sent = []
        self.remote_address = remote_address
        self.closed = False
        self.close_code = None
        self.close_reason = None

    async def send(self, data):
        self.sent.append(data)

    async def close(self, code=1000, reason=""):
        self.closed = True
        self.close_code = code
        self.close_reason = reason

    def __aiter__(self):
        return self

    async def __anext__(self):
        if not self.incoming or self.closed:
            raise StopAsyncIteration
        return self.incoming.pop(0)

    def get_sent_json(self, type_filter=None):
        results = []
        for raw in self.sent:
            try:
                parsed = json.loads(raw)
                if type_filter is None or parsed.get("type") == type_filter:
                    results.append(parsed)
            except Exception:
                pass
        return results


async def test_1_autenticacao_sucesso():
    print("\n1. Autenticacao bem-sucedida com token valido", flush=True)
    token_esperado = ponte.AUTH_TOKEN
    if not token_esperado:
        try:
            token_file = Path(ponte.__file__).resolve().parent / "bridge_token.txt"
            if token_file.is_file():
                token_esperado = token_file.read_text(encoding="utf-8").strip()
        except Exception:
            token_esperado = "TOKEN_TESTE_INTEGRACAO_123456"

    ws = MockWebSocket([
        {"action": "AUTH", "token": token_esperado, "armed": False}
    ])

    print(" -> Chamando ws_handler...", flush=True)
    await ponte.ws_handler(ws)
    print(" -> ws_handler retornou!", flush=True)

    auth_res = ws.get_sent_json("AUTH_RESULT")
    checar("Recebeu resposta AUTH_RESULT", len(auth_res) == 1)
    if auth_res:
        data = auth_res[0].get("data", {})
        checar("AUTH_RESULT ok e True", data.get("ok") is True)
        checar("AUTH_RESULT reporta ordersBlocked coerente com a trava",
               data.get("ordersBlocked") == ponte.ordens_bloqueadas())
        checar("Socket nao foi fechado com erro", not ws.closed)


async def test_2_token_invalido_recusado():
    print("\n2. Token inválido recusado (IP não-local simulado)", flush=True)
    orig_require = ponte.REQUIRE_AUTH
    ponte.REQUIRE_AUTH = True
    try:
        ws = MockWebSocket(
            [{"action": "AUTH", "token": "TOKEN_TOTALMENTE_ERRADO_9999", "armed": False}],
            remote_address=("198.51.100.1", 45678)
        )

        await ponte.ws_handler(ws)

        auth_res = ws.get_sent_json("AUTH_RESULT")
        checar("Recebeu AUTH_RESULT reportando falha", len(auth_res) == 1 and auth_res[0].get("data", {}).get("ok") is False)
        checar("Socket fechado com código 4001 (Token Recusado)", ws.closed and ws.close_code == 4001)

        history_chunks = ws.get_sent_json("HISTORY_CHUNK")
        history_done = ws.get_sent_json("HISTORY_DONE")
        checar("Nenhum HISTORY_CHUNK entregue para sessão recusada", len(history_chunks) == 0)
        checar("Nenhum HISTORY_DONE entregue para sessão recusada", len(history_done) == 0)
    finally:
        ponte.REQUIRE_AUTH = orig_require


async def test_3_request_history_sem_nameerror_e_despacho():
    print("\n3. REQUEST_HISTORY sem NameError em MAX_TICKS_POR_PEDIDO e despacho do protocolo", flush=True)
    checar("Constante replay.MAX_TICKS_POR_PEDIDO acessível via módulo replay",
           hasattr(replay, "MAX_TICKS_POR_PEDIDO") and isinstance(replay.MAX_TICKS_POR_PEDIDO, int),
           f"valor={getattr(replay, 'MAX_TICKS_POR_PEDIDO', None)}")

    ws = MockWebSocket()
    req_id = "test-hist-req-001"

    fake_ticks_lote1 = [
        {"id": f"t-1-{i}", "timestamp": 1764334800000 + i * 1000, "price": 100000.0, "volume": 10, "aggressor": "BUY"}
        for i in range(1500)
    ]
    fake_ticks_lote2 = [
        {"id": f"t-2-{i}", "timestamp": 1764334800000 + (1500 + i) * 1000, "price": 100005.0, "volume": 5, "aggressor": "SELL"}
        for i in range(500)
    ]
    fake_payload = {
        "symbol": "WINZ26",
        "lotes": [fake_ticks_lote1, fake_ticks_lote2],
        "dias": ["20261104"],
        "arquivos": ["winz26_ticks_20261104.csv.gz"],
        "resolucaoMs": 1000,
        "resolucaoPedidaMs": None,
        "validaEstrategia": True,
        "fidelidade": {"alinhamento": 0.98, "erro_delta": 0.15, "sinais": "130/136"},
        "ticks_reais": 2000,
        "buckets": 2000,
        "contratos_buy": 15000,
        "contratos_sell": 2500,
    }

    await ponte._enviar_histico_replay(ws, req_id, fake_payload)

    chunks = ws.get_sent_json("HISTORY_CHUNK")
    done = ws.get_sent_json("HISTORY_DONE")

    checar("Despachou HISTORY_CHUNK dividido por HISTORY_CHUNK_TICKS (1500)", len(chunks) == 2, f"{len(chunks)} chunks")
    checar("Despachou evento final HISTORY_DONE", len(done) == 1)

    if done:
        done_data = done[0].get("data", {})
        checar("HISTORY_DONE volumeSource é TICKS_REAIS", done_data.get("volumeSource") == "TICKS_REAIS")
        checar("HISTORY_DONE count bate com ticks totais (2000)", done_data.get("count") == 2000)
        checar("HISTORY_DONE chunks reporta 2", done_data.get("chunks") == 2)
        checar("HISTORY_DONE contém diasServidos válidos", done_data.get("diasServidos") == ["20261104"])
        checar("HISTORY_DONE validaEstrategia é True", done_data.get("validaEstrategia") is True)


async def test_4_falha_de_historico_produz_erro_ou_fallback_explicito():
    print("\n4. Ausência de histórico produz HISTORY_ERROR ou fallback explícito", flush=True)
    ws = MockWebSocket()
    req_id = "test-hist-inexistente"

    await ponte.handle_request_history(
        websocket=ws,
        req_id=req_id,
        symbol="ATIVO_TOTALMENTE_INEXISTENTE_XYZ",
        days=1
    )

    history_err = ws.get_sent_json("HISTORY_ERROR")
    history_done = ws.get_sent_json("HISTORY_DONE")

    teve_tratamento_explicito = len(history_err) > 0 or len(history_done) > 0
    checar("Ativo sem dados retorna resposta explícita (sem silêncio)", teve_tratamento_explicito)
    if history_err:
        reason = history_err[0].get("data", {}).get("reason", "")
        checar("HISTORY_ERROR contém motivo legível", bool(reason), reason)


async def test_5_desconexao_e_isolamento_de_seguranca():
    print("\n5. Desconexão e isolamento de segurança das travas", flush=True)
    trava_inicial = ponte.ORDERS_BLOCKED
    ordens_bloq_inicial = ponte.ordens_bloqueadas()
    armed_inicial = ponte.BRIDGE_ARMED

    token_esperado = ponte.AUTH_TOKEN or "TOKEN_PADRAO"
    ws = MockWebSocket([
        {"action": "AUTH", "token": token_esperado, "armed": False},
        {"action": "PING"}
    ])

    await ponte.ws_handler(ws)

    checar("ORDERS_BLOCKED permaneceu inalterado", ponte.ORDERS_BLOCKED == trava_inicial)
    checar("ordens_bloqueadas() permaneceu inalterado", ponte.ordens_bloqueadas() == ordens_bloq_inicial)
    checar("BRIDGE_ARMED não foi alterado inadvertidamente", ponte.BRIDGE_ARMED == armed_inicial)
    checar("Cliente desconectado foi removido de CONNECTED_CLIENTS", ws not in ponte.CONNECTED_CLIENTS)


async def test_6_controle_trava_execucao_somente_demo():
    print("\n6. Controle da trava ORDERS_BLOCKED pela tela (somente conta DEMO)", flush=True)
    orig_orders_blocked = ponte.ORDERS_BLOCKED
    orig_replay_mode = ponte.REPLAY_MODE
    orig_armed = ponte.BRIDGE_ARMED
    orig_account_info = ponte.mt5.account_info
    token_esperado = ponte.AUTH_TOKEN or "TOKEN_PADRAO"

    class RealAccountInfoStub(AccountInfoStub):
        login = 99999999
        server = "XPMT5-PRD"
        trade_mode = 2

    try:
        # 6a) Sem autenticação, SET_ORDERS_BLOCKED é ignorado
        ponte.ORDERS_BLOCKED = True
        ponte.REPLAY_MODE = False
        ws_unauth = MockWebSocket([
            {"action": "SET_ORDERS_BLOCKED", "blocked": False},
        ])
        await ponte.ws_handler(ws_unauth)
        checar("SET_ORDERS_BLOCKED sem AUTH é ignorado", ponte.ORDERS_BLOCKED is True)
        checar("Sem AUTH não recebe ORDERS_BLOCKED_RESULT", len(ws_unauth.get_sent_json("ORDERS_BLOCKED_RESULT")) == 0)

        # 6b) Em conta REAL, destravamento pelo app é RECUSADO
        ponte.ORDERS_BLOCKED = True
        ponte.REPLAY_MODE = False
        ponte.mt5.account_info = lambda: RealAccountInfoStub()
        ws_real = MockWebSocket([
            {"action": "AUTH", "token": token_esperado, "armed": False},
            {"action": "SET_ORDERS_BLOCKED", "blocked": False},
        ])
        await ponte.ws_handler(ws_real)
        res_real = ws_real.get_sent_json("ORDERS_BLOCKED_RESULT")
        checar("Conta REAL recebe ORDERS_BLOCKED_RESULT", len(res_real) == 1)
        if res_real:
            d = res_real[0].get("data", {})
            checar("Conta REAL recusa destravamento (ok=False)", d.get("ok") is False, str(d))
            checar("Conta REAL mantém ORDERS_BLOCKED=True", ponte.ORDERS_BLOCKED is True and d.get("blocked") is True)

        # 6c) Em conta DEMO, operador consegue destravar e travar de volta pela tela
        ponte.ORDERS_BLOCKED = True
        ponte.REPLAY_MODE = True
        ponte.mt5.account_info = lambda: AccountInfoStub()
        ws_demo = MockWebSocket([
            {"action": "AUTH", "token": token_esperado, "armed": False},
            {"action": "SET_ORDERS_BLOCKED", "blocked": False},
            {"action": "SET_ORDERS_BLOCKED", "blocked": True},
        ])
        await ponte.ws_handler(ws_demo)
        res_demo = ws_demo.get_sent_json("ORDERS_BLOCKED_RESULT")
        checar("Conta DEMO recebe 2 respostas ORDERS_BLOCKED_RESULT", len(res_demo) == 2, f"count={len(res_demo)}")
        if len(res_demo) == 2:
            d_unlock = res_demo[0].get("data", {})
            d_lock = res_demo[1].get("data", {})
            checar("Conta DEMO destrava (ok=True, blocked=False)", d_unlock.get("ok") is True and d_unlock.get("blocked") is False and d_unlock.get("travaAmbiente") is False)
            checar("Conta DEMO trava de volta (ok=True, blocked=True)", d_lock.get("ok") is True and d_lock.get("blocked") is True and d_lock.get("travaAmbiente") is True)
        checar("Estado final após travar de volta é ORDERS_BLOCKED=True", ponte.ORDERS_BLOCKED is True)

        # 6d) SET_REPLAY_MODE com on=False e unlockEnv=True destrava na DEMO
        ponte.ORDERS_BLOCKED = True
        ponte.REPLAY_MODE = True
        ws_replay_unlock = MockWebSocket([
            {"action": "AUTH", "token": token_esperado, "armed": False},
            {"action": "SET_REPLAY_MODE", "on": False, "unlockEnv": True},
        ])
        await ponte.ws_handler(ws_replay_unlock)
        res_rep = ws_replay_unlock.get_sent_json("REPLAY_MODE_RESULT")
        checar("SET_REPLAY_MODE(on=False, unlockEnv=True) na DEMO destrava", len(res_rep) == 1 and res_rep[0].get("data", {}).get("blocked") is False and ponte.ORDERS_BLOCKED is False)
    finally:
        ponte.ORDERS_BLOCKED = orig_orders_blocked
        ponte.REPLAY_MODE = orig_replay_mode
        ponte.BRIDGE_ARMED = orig_armed
        ponte.mt5.account_info = orig_account_info


async def main():
    print("=" * 70, flush=True)
    print(" SUÍTE DE INTEGRAÇÃO: INTERFACE -> PONTE MT5 -> HISTÓRICO", flush=True)
    print("=" * 70, flush=True)

    try:
        await test_1_autenticacao_sucesso()
        await test_2_token_invalido_recusado()
        await test_3_request_history_sem_nameerror_e_despacho()
        await test_4_falha_de_historico_produz_erro_ou_fallback_explicito()
        await test_5_desconexao_e_isolamento_de_seguranca()
        await test_6_controle_trava_execucao_somente_demo()
    finally:
        ponte.mt5 = _orig_mt5
        ponte.fetch_mt5_deals = _orig_fetch_deals
        ponte.fetch_mt5_positions = _orig_fetch_pos
        ponte.fetch_mt5_orders = _orig_fetch_orders
        ponte.fetch_mt5_day_stats = _orig_fetch_stats

    print("\n" + "=" * 70, flush=True)
    if not FALHAS:
        print(f"✅ TODOS OS TESTES PASSARAM COM SUCESSO! (0 falhas)", flush=True)
        return 0
    else:
        print(f"❌ {len(FALHAS)} TESTE(S) FALHARAM: {FALHAS}", flush=True)
        return 1


if __name__ == "__main__":
    code = asyncio.run(main())
    sys.exit(code)
