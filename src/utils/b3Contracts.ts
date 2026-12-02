/**
 * Resolução automática de contratos futuros vigentes da B3 (WIN, WDO, BIT).
 * Espelho 1:1 de `contratos_b3.py` no backend Python.
 *
 * Regras oficiais B3:
 * - WDO (Mini-Dólar): mensal; vence no 1º dia útil do mês da série -> a partir do 1º dia útil
 *   do mês M o vigente já é M+1 (ex.: em 01/12/2026 -> WDOF27).
 * - WIN (Mini-Índice): bimestral (meses pares Fev/Abr/Jun/Ago/Out/Dez); vence na quarta-feira
 *   mais próxima do dia 15 -> a partir dela rola para o próximo mês par.
 * - BIT (Bitcoin Futuro B3): mensal; vence na última sexta-feira do mês (em Dez, antecipa 25/12 -> 23/12).
 */

export type B3Family = 'WIN' | 'WDO' | 'BIT';

const MONTH_TO_LETTER: Record<number, string> = {
  1: 'F',
  2: 'G',
  3: 'H',
  4: 'J',
  5: 'K',
  6: 'M',
  7: 'N',
  8: 'Q',
  9: 'U',
  10: 'V',
  11: 'X',
  12: 'Z',
};

const LETTER_TO_MONTH: Record<string, number> = Object.fromEntries(
  Object.entries(MONTH_TO_LETTER).map(([m, l]) => [l, Number(m)])
);

const B3_CONTRACT_RE = /^(WIN|WDO|BIT)([FGHJKMNQUVXZ])(\d{2})$/;

export function normalizeB3Family(input?: string | null): B3Family {
  const raw = String(input || '').toUpperCase().trim();
  if (raw.startsWith('WDO') || raw.startsWith('DOL')) return 'WDO';
  if (raw.startsWith('BIT') || raw.startsWith('BTC') || raw.startsWith('WBRA')) return 'BIT';
  return 'WIN';
}

function makeLocalDate(year: number, month1Based: number, day: number): Date {
  return new Date(year, month1Based - 1, day, 0, 0, 0, 0);
}

function stripTime(d: Date): Date {
  return makeLocalDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/** 1º dia útil (seg-sex) do mês; em janeiro pula 01/01 (feriado universal). */
function firstBusinessDay(year: number, month1Based: number): Date {
  let day = month1Based === 1 ? 2 : 1;
  let d = makeLocalDate(year, month1Based, day);
  while (d.getDay() === 0 || d.getDay() === 6) {
    day += 1;
    d = makeLocalDate(year, month1Based, day);
  }
  return d;
}

/** Quarta-feira mais próxima do dia 15 (regra oficial do WIN/IND na B3). */
function wednesdayNearest15(year: number, month1Based: number): Date {
  const d15 = makeLocalDate(year, month1Based, 15);
  const wd = d15.getDay(); // dom=0, seg=1, ter=2, qua=3, qui=4, sex=5, sab=6
  let delta = 3 - wd;
  if (delta < -3) delta += 7;
  else if (delta > 3) delta -= 7;
  return makeLocalDate(year, month1Based, 15 + delta);
}

/** Última sexta-feira do mês (BIT); em Dezembro antecipa 25/12 para 23/12. */
function lastFridayOfMonth(year: number, month1Based: number): Date {
  let day = new Date(year, month1Based, 0).getDate();
  let d = makeLocalDate(year, month1Based, day);
  while (d.getDay() !== 5) {
    day -= 1;
    d = makeLocalDate(year, month1Based, day);
  }
  if (month1Based === 12 && day === 25) {
    return makeLocalDate(year, 12, 23);
  }
  return d;
}

export function isB3FutureContract(symbol?: string | null): boolean {
  return B3_CONTRACT_RE.test(String(symbol || '').toUpperCase().trim());
}

export function getB3ContractExpirationDate(symbol?: string | null): Date | null {
  const m = B3_CONTRACT_RE.exec(String(symbol || '').toUpperCase().trim());
  if (!m) return null;
  const fam = m[1] as B3Family;
  const month = LETTER_TO_MONTH[m[2]];
  const year = 2000 + Number(m[3]);
  if (fam === 'WDO') return firstBusinessDay(year, month);
  if (fam === 'WIN') return wednesdayNearest15(year, month);
  return lastFridayOfMonth(year, month);
}

export function isExpiredB3Contract(symbol?: string | null, refDate: Date = new Date()): boolean {
  const exp = getB3ContractExpirationDate(symbol);
  if (!exp) return false;
  return stripTime(refDate).getTime() >= exp.getTime();
}

export function getActiveB3Contract(
  familyOrAssetId: string,
  refDate: Date = new Date()
): string {
  const fam = normalizeB3Family(familyOrAssetId);
  const today = stripTime(refDate);
  let year = today.getFullYear();
  let month = today.getMonth() + 1;

  if (fam === 'WDO') {
    const exp = firstBusinessDay(year, month);
    if (today.getTime() >= exp.getTime()) {
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
    return `WDO${MONTH_TO_LETTER[month]}${String(year % 100).padStart(2, '0')}`;
  }

  if (fam === 'WIN') {
    let evenMonth = month % 2 === 0 ? month : month + 1;
    let evenYear = year;
    if (evenMonth > 12) {
      evenMonth = 2;
      evenYear += 1;
    }
    const exp = wednesdayNearest15(evenYear, evenMonth);
    if (today.getTime() >= exp.getTime()) {
      evenMonth += 2;
      if (evenMonth > 12) {
        evenMonth = 2;
        evenYear += 1;
      }
    }
    return `WIN${MONTH_TO_LETTER[evenMonth]}${String(evenYear % 100).padStart(2, '0')}`;
  }

  // BIT
  const exp = lastFridayOfMonth(year, month);
  if (today.getTime() >= exp.getTime()) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return `BIT${MONTH_TO_LETTER[month]}${String(year % 100).padStart(2, '0')}`;
}

/**
 * Se `symbol` for um contrato futuro B3 já vencido (ex.: WDOZ26 em Dez/2026),
 * devolve o contrato vigente atual da família. Séries contínuas (`$`) e contratos válidos ficam intactos.
 */
export function migrateExpiredB3Symbol(
  symbol: string | undefined | null,
  familyOrAssetId: string,
  activeOverride?: string | null,
  refDate: Date = new Date()
): { symbol: string; migrated: boolean; previous?: string } {
  const raw = String(symbol || '').toUpperCase().trim();
  const target = (activeOverride || getActiveB3Contract(familyOrAssetId, refDate)).toUpperCase();
  if (!raw) return { symbol: target, migrated: false };
  if (raw.includes('$')) return { symbol: raw, migrated: false };
  if (isB3FutureContract(raw) && isExpiredB3Contract(raw, refDate)) {
    return { symbol: target, migrated: raw !== target, previous: raw };
  }
  return { symbol: raw, migrated: false };
}
