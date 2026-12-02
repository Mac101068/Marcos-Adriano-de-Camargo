"""Resolução automática de contratos futuros vigentes da B3 (WIN, WDO, BIT).

Combina duas camadas determinísticas e complementares:
1. Calendário oficial da B3 (funciona offline, em replay e na inicialização antes do MT5):
   - WDO (Mini-Dólar): mensal; vence no 1º dia útil do mês da série -> a partir do 1º dia útil
     do mês M, o contrato vigente já é o da série M+1 (ex.: em 01/12/2026 -> WDOF27).
   - WIN (Mini-Índice): bimestral (meses pares Fev/Abr/Jun/Ago/Out/Dez); vence na quarta-feira
     mais próxima do dia 15 -> a partir da quarta-feira de vencimento, rola para o próximo mês par.
   - BIT (Bitcoin Futuro B3): mensal; vence na última sexta-feira do mês (em Dezembro, se cair
     em 25/12 Natal, antecipa para dia 23/12).
2. Detecção ao vivo no MetaTrader 5 (`mt5.symbols_get`):
   - Consulta os contratos listados na corretora, filtra por regex futuro (ignorando ETFs/BDRs
     como BITH11/BITI11/BITO39 e séries contínuas), descarta expirados (`expiration_time <= hoje`)
     e prefere o vencimento ativo mais próximo / de maior liquidez (`session_volume`).
"""

from __future__ import annotations

import calendar
import re
from datetime import date, datetime
from typing import Any, Dict, Optional, Tuple

MES_PARA_LETRA: Dict[int, str] = {
    1: "F",
    2: "G",
    3: "H",
    4: "J",
    5: "K",
    6: "M",
    7: "N",
    8: "Q",
    9: "U",
    10: "V",
    11: "X",
    12: "Z",
}
LETRA_PARA_MES: Dict[str, int] = {v: k for k, v in MES_PARA_LETRA.items()}

FAMILIAS_SUPORTADAS = ("WIN", "WDO", "BIT")
_RE_CONTRATO = re.compile(r"^(WIN|WDO|BIT)([FGHJKMNQUVXZ])(\d{2})$")


def normalizar_familia(familia_ou_simbolo: Optional[str]) -> str:
    raw = str(familia_ou_simbolo or "").upper().strip()
    if raw.startswith(("WDO", "DOL")):
        return "WDO"
    if raw.startswith(("BIT", "BTC", "WBRA")):
        return "BIT"
    return "WIN"


def _primeiro_dia_util(ano: int, mes: int) -> date:
    """Primeiro dia útil (seg-sex) do mês, pulando 01/01 (feriado universal B3)."""
    dia = 2 if mes == 1 else 1
    d = date(ano, mes, dia)
    while d.weekday() >= 5:  # 5=sáb, 6=dom
        dia += 1
        d = date(ano, mes, dia)
    return d


def _quarta_mais_proxima_dia_15(ano: int, mes: int) -> date:
    """Quarta-feira mais próxima do dia 15 (regra oficial do WIN/IND na B3)."""
    d15 = date(ano, mes, 15)
    wd = d15.weekday()  # seg=0, ter=1, qua=2, qui=3, sex=4, sab=5, dom=6
    # Distância assinada até quarta (2) no intervalo [-3, +3]:
    # seg(+2)->17, ter(+1)->16, qua(0)->15, qui(-1)->14, sex(-2)->13, sab(-3)->12, dom(+3)->18
    delta = 2 - wd
    if delta < -3:
        delta += 7
    elif delta > 3:
        delta -= 7
    return date(ano, mes, 15 + delta)


def _ultima_sexta_mes(ano: int, mes: int) -> date:
    """Última sexta-feira do mês (regra oficial do BIT na B3; antecipa 25/12 para 23/12)."""
    ultimo_dia = calendar.monthrange(ano, mes)[1]
    d = date(ano, mes, ultimo_dia)
    while d.weekday() != 4:  # 4=sexta
        ultimo_dia -= 1
        d = date(ano, mes, ultimo_dia)
    if mes == 12 and d.day == 25:
        return date(ano, 12, 23)
    return d


def data_vencimento_contrato(symbol: str) -> Optional[date]:
    """Retorna a data estimada de vencimento de um contrato futuro B3 (ex.: WDOZ26 -> 2026-12-01)."""
    m = _RE_CONTRATO.match(str(symbol or "").upper().strip())
    if not m:
        return None
    fam, letra, ano_yy = m.group(1), m.group(2), int(m.group(3))
    mes = LETRA_PARA_MES[letra]
    ano = 2000 + ano_yy
    if fam == "WDO":
        return _primeiro_dia_util(ano, mes)
    if fam == "WIN":
        return _quarta_mais_proxima_dia_15(ano, mes)
    if fam == "BIT":
        return _ultima_sexta_mes(ano, mes)
    return None


def eh_contrato_futuro_b3(symbol: Optional[str]) -> bool:
    return bool(_RE_CONTRATO.match(str(symbol or "").upper().strip()))


def contrato_esta_vencido(symbol: Optional[str], ref_date: Optional[date] = None) -> bool:
    """Indica se um código de vencimento específico já venceu na data `ref_date`."""
    venc = data_vencimento_contrato(str(symbol or ""))
    if venc is None:
        return False
    hoje = ref_date or date.today()
    return hoje >= venc


def calcular_contrato_vigente(familia: str, ref_date: Optional[date] = None) -> str:
    """Calcula deterministicamente o código do contrato vigente B3 para a data informada."""
    fam = normalizar_familia(familia)
    hoje = ref_date or date.today()
    ano, mes = hoje.year, hoje.month

    if fam == "WDO":
        venc_mes = _primeiro_dia_util(ano, mes)
        if hoje >= venc_mes:
            mes += 1
            if mes > 12:
                mes = 1
                ano += 1
        return f"WDO{MES_PARA_LETRA[mes]}{ano % 100:02d}"

    if fam == "WIN":
        mes_par = mes if (mes % 2 == 0) else (mes + 1)
        ano_par = ano
        if mes_par > 12:
            mes_par = 2
            ano_par += 1
        venc_par = _quarta_mais_proxima_dia_15(ano_par, mes_par)
        if hoje >= venc_par:
            mes_par += 2
            if mes_par > 12:
                mes_par = 2
                ano_par += 1
        return f"WIN{MES_PARA_LETRA[mes_par]}{ano_par % 100:02d}"

    # BIT (Bitcoin Futuro B3)
    venc_bit = _ultima_sexta_mes(ano, mes)
    if hoje >= venc_bit:
        mes += 1
        if mes > 12:
            mes = 1
            ano += 1
    return f"BIT{MES_PARA_LETRA[mes]}{ano % 100:02d}"


def resolver_contrato_mt5(
    mt5_mod: Any,
    familia: str,
    ref_date: Optional[date] = None,
) -> Dict[str, Any]:
    """Descobre o contrato vigente diretamente no MT5, com fallback para o calendário B3."""
    fam = normalizar_familia(familia)
    hoje = ref_date or date.today()
    calendario_sym = calcular_contrato_vigente(fam, hoje)
    calendario_venc = data_vencimento_contrato(calendario_sym)

    candidatos = []
    if mt5_mod is not None and hasattr(mt5_mod, "symbols_get"):
        try:
            raw_syms = mt5_mod.symbols_get(f"{fam}*") or []
        except Exception:
            raw_syms = []

        for s in raw_syms:
            nome = str(getattr(s, "name", "") or "").upper().strip()
            m = _RE_CONTRATO.match(nome)
            if not m or m.group(1) != fam:
                continue
            trade_mode = int(getattr(s, "trade_mode", 4) or 0)
            if trade_mode == 0:  # SYMBOL_TRADE_MODE_DISABLED
                continue
            exp_ts = int(getattr(s, "expiration_time", 0) or 0)
            if exp_ts <= 0 or exp_ts >= 4102444800:  # ignora ETFs/BDRs ou timestamps inválidos
                continue
            try:
                exp_date = datetime.fromtimestamp(exp_ts).date()
            except (OSError, OverflowError, ValueError):
                continue
            # Contrato com vencimento no passado já morreu; vencendo hoje para WIN/BIT/WDO já rolou
            if exp_date <= hoje:
                continue
            vol = float(getattr(s, "session_volume", 0.0) or 0.0)
            last_px = float(getattr(s, "last", 0.0) or 0.0)
            candidatos.append({
                "symbol": nome,
                "exp_date": exp_date,
                "volume": vol,
                "last": last_px,
            })

    if candidatos:
        candidatos.sort(key=lambda c: c["exp_date"])
        escolhido = candidatos[0]
        # Se houver 2 contratos próximos e o segundo já absorveu a liquidez (dia de rolagem),
        # adota automaticamente o mais líquido.
        if len(candidatos) >= 2:
            c0, c1 = candidatos[0], candidatos[1]
            if c1["volume"] > c0["volume"] and c1["volume"] > 0:
                escolhido = c1
        exp_d = escolhido["exp_date"]
        return {
            "family": fam,
            "symbol": escolhido["symbol"],
            "expiration": exp_d.isoformat(),
            "daysToExpiry": (exp_d - hoje).days,
            "source": "MT5_LIVE",
            "calendarSymbol": calendario_sym,
        }

    return {
        "family": fam,
        "symbol": calendario_sym,
        "expiration": calendario_venc.isoformat() if calendario_venc else None,
        "daysToExpiry": (calendario_venc - hoje).days if calendario_venc else None,
        "source": "CALENDARIO_B3",
        "calendarSymbol": calendario_sym,
    }


def resolver_todos_contratos_mt5(
    mt5_mod: Any,
    ref_date: Optional[date] = None,
) -> Dict[str, Dict[str, Any]]:
    return {fam: resolver_contrato_mt5(mt5_mod, fam, ref_date=ref_date) for fam in FAMILIAS_SUPORTADAS}
