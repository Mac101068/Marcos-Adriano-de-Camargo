"""Testes unitários da resolução automática de contratos futuros B3 (WIN, WDO, BIT).

Roda com:
    .\\venv\\Scripts\\python.exe test_contratos_b3.py
"""

import os
import sys
from datetime import date, datetime
from types import SimpleNamespace

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import contratos_b3 as b3

FALHAS = []


def checar(nome: str, cond: bool, detalhe: str = ""):
    tag = "[OK ]" if cond else "[FALHA]"
    print(f"  {tag} {nome}" + (f" — {detalhe}" if detalhe else ""), flush=True)
    if not cond:
        FALHAS.append(nome)


def test_calendario_wdo():
    print("\n1. Calendário B3 — Mini-Dólar (WDO)", flush=True)
    casos = [
        (date(2026, 11, 30), "WDOZ26"),  # véspera da virada de dez
        (date(2026, 12, 1), "WDOF27"),   # 1º dia útil de dez -> vence Z26, opera F27
        (date(2026, 12, 31), "WDOF27"),  # fim de dez -> ainda F27
        (date(2027, 1, 1), "WDOF27"),    # feriado 01/01 antes do 1º dia útil de jan
        (date(2027, 1, 4), "WDOG27"),    # 1º dia útil de jan/27 (segunda) -> vence F27, opera G27
    ]
    for d, esp in casos:
        obt = b3.calcular_contrato_vigente("WDO", d)
        checar(f"WDO em {d.isoformat()} == {esp}", obt == esp, f"obtido={obt}")


def test_calendario_win():
    print("\n2. Calendário B3 — Mini-Índice (WIN)", flush=True)
    casos = [
        (date(2026, 12, 1), "WINZ26"),
        (date(2026, 12, 15), "WINZ26"),  # terça antes da quarta de vencimento (16/12)
        (date(2026, 12, 16), "WING27"),  # quarta mais próxima de 15/12 -> rola para Fev/27
        (date(2027, 1, 10), "WING27"),   # mês ímpar -> próximo mês par Fev/27
        (date(2027, 2, 16), "WING27"),
        (date(2027, 2, 17), "WINJ27"),   # quarta mais próxima de 15/02/2027
    ]
    for d, esp in casos:
        obt = b3.calcular_contrato_vigente("WIN", d)
        checar(f"WIN em {d.isoformat()} == {esp}", obt == esp, f"obtido={obt}")


def test_calendario_bit():
    print("\n3. Calendário B3 — Bitcoin Futuro (BIT)", flush=True)
    casos = [
        (date(2026, 11, 20), "BITX26"),
        (date(2026, 11, 27), "BITZ26"),  # última sexta de Nov/26 -> rola para Dez/26
        (date(2026, 12, 1), "BITZ26"),
        (date(2026, 12, 22), "BITZ26"),
        (date(2026, 12, 23), "BITF27"),  # antecipação de Natal (25/12) -> rola para Jan/27
    ]
    for d, esp in casos:
        obt = b3.calcular_contrato_vigente("BIT", d)
        checar(f"BIT em {d.isoformat()} == {esp}", obt == esp, f"obtido={obt}")


def test_vencimento_individual():
    print("\n4. Detecção de contrato vencido", flush=True)
    ref = date(2026, 12, 1)
    checar("WDOZ26 está vencido em 2026-12-01", b3.contrato_esta_vencido("WDOZ26", ref) is True)
    checar("WDOF27 NÃO está vencido em 2026-12-01", b3.contrato_esta_vencido("WDOF27", ref) is False)
    checar("BITX26 está vencido em 2026-12-01", b3.contrato_esta_vencido("BITX26", ref) is True)
    checar("BITZ26 NÃO está vencido em 2026-12-01", b3.contrato_esta_vencido("BITZ26", ref) is False)
    checar("WINZ26 NÃO está vencido em 2026-12-01", b3.contrato_esta_vencido("WINZ26", ref) is False)
    checar("Série contínua WIN$N nunca é marcada vencida", b3.contrato_esta_vencido("WIN$N", ref) is False)


def test_resolucao_mt5_com_etfs_e_liquidez():
    print("\n5. Resolução ao vivo no MT5 (ignora ETFs/expirados e escolhe liquidez)", flush=True)
    ref = date(2026, 12, 1)

    def _ts(y, m, d):
        return int(datetime(y, m, d, 18, 0, 0).timestamp())

    class FakeMT5:
        def symbols_get(self, pattern):
            if pattern == "BIT*":
                return [
                    SimpleNamespace(name="BITH11", trade_mode=4, expiration_time=0, session_volume=999999.0, last=50.0),
                    SimpleNamespace(name="BITI11", trade_mode=4, expiration_time=0, session_volume=999999.0, last=50.0),
                    SimpleNamespace(name="BITX26", trade_mode=4, expiration_time=_ts(2026, 11, 27), session_volume=100.0, last=340000.0),
                    SimpleNamespace(name="BITZ26", trade_mode=4, expiration_time=_ts(2026, 12, 23), session_volume=62238.0, last=340560.0),
                    SimpleNamespace(name="BITF27", trade_mode=4, expiration_time=_ts(2027, 1, 29), session_volume=0.0, last=0.0),
                ]
            if pattern == "WDO*":
                return [
                    SimpleNamespace(name="WDOF27", trade_mode=4, expiration_time=_ts(2026, 12, 30), session_volume=1071557.0, last=5619.5),
                    SimpleNamespace(name="WDOG27", trade_mode=4, expiration_time=_ts(2027, 1, 29), session_volume=0.0, last=0.0),
                ]
            if pattern == "WIN*":
                # Simula dia de rolagem de liquidez onde WING27 já tem mais volume que WINZ26
                return [
                    SimpleNamespace(name="WINZ26", trade_mode=4, expiration_time=_ts(2026, 12, 16), session_volume=1000.0, last=177000.0),
                    SimpleNamespace(name="WING27", trade_mode=4, expiration_time=_ts(2027, 2, 17), session_volume=500000.0, last=180000.0),
                ]
            return []

    mt5_fake = FakeMT5()
    r_bit = b3.resolver_contrato_mt5(mt5_fake, "BIT", ref_date=ref)
    checar("BIT ignora ETFs/BITX26 vencido e escolhe BITZ26", r_bit["symbol"] == "BITZ26" and r_bit["source"] == "MT5_LIVE", str(r_bit))

    r_wdo = b3.resolver_contrato_mt5(mt5_fake, "WDO", ref_date=ref)
    checar("WDO escolhe WDOF27 do MT5", r_wdo["symbol"] == "WDOF27" and r_wdo["source"] == "MT5_LIVE", str(r_wdo))

    r_win = b3.resolver_contrato_mt5(mt5_fake, "WIN", ref_date=ref)
    checar("WIN migra para próximo contrato se liquidez já virou", r_win["symbol"] == "WING27", str(r_win))

    r_off = b3.resolver_contrato_mt5(None, "WDO", ref_date=ref)
    checar("Sem MT5 cai no calendário B3 (WDOF27)", r_off["symbol"] == "WDOF27" and r_off["source"] == "CALENDARIO_B3", str(r_off))


if __name__ == "__main__":
    print("=" * 70)
    print(" SUÍTE DE CONTRATOS B3 — VENCIMENTO & ROLAGEM AUTOMÁTICA")
    print("=" * 70)
    test_calendario_wdo()
    test_calendario_win()
    test_calendario_bit()
    test_vencimento_individual()
    test_resolucao_mt5_com_etfs_e_liquidez()
    print("\n" + "=" * 70)
    if FALHAS:
        print(f"❌ {len(FALHAS)} falha(s): {FALHAS}")
        sys.exit(1)
    print("✅ TODOS OS TESTES DE CONTRATOS B3 PASSARAM! (0 falhas)")
    sys.exit(0)
