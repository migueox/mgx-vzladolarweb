/**
 * TasaVE — Motor puro de cálculos financieros y conversión multimoneda
 * Sin dependencias de DOM para máxima precisión y pruebas automatizadas.
 */
import { formatDocId } from './profiles.js';

export const CURRENCIES = Object.freeze({
  VES: { code: 'VES', symbol: 'Bs', label: 'Bolívares', short: 'Bs' },
  USD_BCV: { code: 'USD_BCV', symbol: '$', label: 'Dólar BCV', short: 'USD BCV' },
  EUR_BCV: { code: 'EUR_BCV', symbol: '€', label: 'Euro BCV', short: 'EUR BCV' },
  USDT_BINANCE: { code: 'USDT_BINANCE', symbol: '₮', label: 'Binance USDT', short: 'USDT' }
});

/**
 * Normaliza entradas numéricas con coma o punto decimal (ej. "1.250,50", "1250,5", "1250.50")
 * y expresiones aritméticas simples (+, -, *, /, ×, ÷).
 */
export function parseAmount(input) {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : 0;
  }
  if (typeof input !== 'string') return 0;

  let cleaned = input.trim();
  if (!cleaned) return 0;

  // Normalizar símbolos visuales de multiplicación y división
  cleaned = cleaned.replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');

  // Si es una expresión aritmética con operadores (+ - * /)
  if (/^[0-9.,]+([+\-*/][0-9.,]+)+$/.test(cleaned)) {
    return evaluateSimpleExpression(cleaned);
  }

  return parseSingleNumber(cleaned);
}

export function parseSingleNumber(raw) {
  if (!raw) return 0;
  let s = String(raw).replace(/[^0-9.,-]/g, '');
  if (!s || s === '-' || s === '.' || s === ',') return 0;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    // El último separador suele ser el decimal
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = s.split(',');
    if (parts.length === 2) {
      s = `${parts[0]}.${parts[1]}`;
    } else {
      s = parts.join('');
    }
  } else if (hasDot) {
    if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
      // Separadores de miles al estilo venezolano (ej. "1.250", "1.250.000")
      s = s.replace(/\./g, '');
    } else {
      const parts = s.split('.');
      if (parts.length > 2) {
        const last = parts.pop();
        if (
          last.length === 3 &&
          parts.every((p, idx) => (idx === 0 ? p.length >= 1 && p.length <= 3 : p.length === 3))
        ) {
          s = `${parts.join('')}${last}`;
        } else {
          s = `${parts.join('')}.${last}`;
        }
      }
    }
  }

  const value = Number.parseFloat(s);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Formatea en tiempo real la entrada de monto del Conversor al estilo venezolano:
 * coloca automáticamente puntos (.) de miles y usa coma (,) para decimales.
 * Acepta tanto coma como punto en el teclado móvil para iniciar decimales,
 * preserva la posición del cursor y soporta pegado de montos ya formateados.
 */
export function formatAmountInput(rawValue, cursorPos = null, prevValue = '') {
  let raw = String(rawValue ?? '');
  const prev = String(prevValue ?? '');
  let cursor =
    typeof cursorPos === 'number' && Number.isFinite(cursorPos)
      ? Math.max(0, Math.min(cursorPos, raw.length))
      : raw.length;

  if (!raw) {
    return { value: '', cursor: 0 };
  }

  // 1) Si el usuario borró justo un punto de miles con Backspace (ej. "1.|250" -> "1250"),
  //    eliminamos también el dígito anterior al punto para que el borrado sea fluido.
  if (
    prev &&
    raw.length === prev.length - 1 &&
    cursor >= 0 &&
    cursor < prev.length &&
    prev[cursor] === '.' &&
    prev.slice(0, cursor) + prev.slice(cursor + 1) === raw
  ) {
    if (cursor > 0) {
      raw = raw.slice(0, cursor - 1) + raw.slice(cursor);
      cursor -= 1;
    }
  }

  // 2) Detectar edición incremental sobre prev vs pegado/reemplazo completo
  let normalized = '';
  let sigBeforeCursor = 0;

  const isSingleCharInsertion =
    prev.length > 0 &&
    raw.length === prev.length + 1 &&
    cursor > 0 &&
    raw.slice(0, cursor - 1) + raw.slice(cursor) === prev;

  const isRangeDeletionFromPrev =
    prev.length > 0 &&
    raw.length < prev.length &&
    cursor <= raw.length &&
    prev.slice(0, cursor) + prev.slice(prev.length - (raw.length - cursor)) === raw;

  if (isSingleCharInsertion) {
    const insertedIdx = cursor - 1;
    const prevHasComma = prev.includes(',');

    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      let emitted = '';
      if (ch >= '0' && ch <= '9') {
        emitted = ch;
      } else if (ch === ',') {
        if (!(i === insertedIdx && prevHasComma) && !normalized.includes(',')) {
          emitted = ',';
        }
      } else if (ch === '.') {
        // Solo el punto recién tecleado actúa como coma decimal; los demás eran miles de prev.
        if (i === insertedIdx && !prevHasComma && !normalized.includes(',')) {
          emitted = ',';
        }
      }
      if (emitted) {
        normalized += emitted;
        if (i < cursor) sigBeforeCursor += 1;
      }
    }
  } else if (isRangeDeletionFromPrev) {
    // En un borrado sobre prev, todos los '.' remanentes eran separadores de miles.
    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      if ((ch >= '0' && ch <= '9') || (ch === ',' && !normalized.includes(','))) {
        normalized += ch;
        if (i < cursor) sigBeforeCursor += 1;
      }
    }
  } else {
    // Pegado, reemplazo múltiple o escritura desde campo vacío
    const cleanedChars = [];
    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      if ((ch >= '0' && ch <= '9') || ch === '.' || ch === ',') {
        cleanedChars.push({ ch, idx: i });
      }
    }
    const cleanedStr = cleanedChars.map((c) => c.ch).join('');
    if (!cleanedStr) {
      return { value: '', cursor: 0 };
    }

    let decimalPosInCleaned = -1;
    const hasComma = cleanedStr.includes(',');
    const hasDot = cleanedStr.includes('.');

    if (hasComma && hasDot) {
      const lastComma = cleanedStr.lastIndexOf(',');
      const lastDot = cleanedStr.lastIndexOf('.');
      decimalPosInCleaned = lastComma > lastDot ? lastComma : lastDot;
    } else if (hasComma) {
      const commaCount = (cleanedStr.match(/,/g) || []).length;
      if (commaCount === 1) {
        decimalPosInCleaned = cleanedStr.indexOf(',');
      }
    } else if (hasDot) {
      if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(cleanedStr)) {
        decimalPosInCleaned = -1;
      } else {
        const dotParts = cleanedStr.split('.');
        if (dotParts.length === 2) {
          decimalPosInCleaned = cleanedStr.indexOf('.');
        } else {
          const lastPart = dotParts[dotParts.length - 1];
          if (lastPart.length !== 3) {
            decimalPosInCleaned = cleanedStr.lastIndexOf('.');
          }
        }
      }
    }

    for (let i = 0; i < cleanedChars.length; i += 1) {
      const { ch, idx } = cleanedChars[i];
      let emitted = '';
      if (ch >= '0' && ch <= '9') {
        emitted = ch;
      } else if (i === decimalPosInCleaned) {
        emitted = ',';
      }
      if (emitted) {
        normalized += emitted;
        if (idx < cursor) sigBeforeCursor += 1;
      }
    }
  }

  if (!normalized) {
    return { value: '', cursor: 0 };
  }

  const hasDecimal = normalized.includes(',');
  let [intPart, decPart = ''] = normalized.split(',');

  // Si comienza con coma (",5" o ","), anteponer "0" -> "0,5" / "0,"
  if (hasDecimal && intPart === '') {
    intPart = '0';
    sigBeforeCursor += 1;
  }

  // Eliminar ceros a la izquierda innecesarios ("05" -> "5", "000" -> "0")
  if (intPart.length > 1) {
    const trimmedInt = intPart.replace(/^0+/, '') || '0';
    const removedLeadingZeros = intPart.length - trimmedInt.length;
    if (removedLeadingZeros > 0) {
      sigBeforeCursor = Math.max(0, sigBeforeCursor - Math.min(sigBeforeCursor, removedLeadingZeros));
      intPart = trimmedInt;
    }
  }

  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const formatted = hasDecimal ? `${formattedInt},${decPart}` : formattedInt;

  let newCursor = 0;
  let seen = 0;
  while (newCursor < formatted.length && seen < sigBeforeCursor) {
    if (formatted[newCursor] !== '.') {
      seen += 1;
    }
    newCursor += 1;
  }

  return { value: formatted, cursor: newCursor };
}

/**
 * Evaluador seguro (sin eval) para expresiones simples: +, -, *, /
 */
export function evaluateSimpleExpression(expr) {
  const tokens = expr.match(/[0-9.,]+|[+\-*/]/g);
  if (!tokens || tokens.length === 0) return 0;

  // Primero resolver * y /
  const stack = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token === '*' || token === '/') {
      const prev = stack.pop() ?? 0;
      const next = parseSingleNumber(tokens[i + 1] ?? '0');
      if (token === '*') {
        stack.push(prev * next);
      } else {
        stack.push(next === 0 ? 0 : prev / next);
      }
      i += 2;
    } else if (token === '+' || token === '-') {
      stack.push(token);
      i += 1;
    } else {
      stack.push(parseSingleNumber(token));
      i += 1;
    }
  }

  // Luego resolver + y -
  let total = typeof stack[0] === 'number' ? stack[0] : 0;
  for (let j = 1; j < stack.length; j += 2) {
    const op = stack[j];
    const val = typeof stack[j + 1] === 'number' ? stack[j + 1] : 0;
    if (op === '+') total += val;
    else if (op === '-') total -= val;
  }

  return Number.isFinite(total) ? Math.max(0, total) : 0;
}

/**
 * Alterna la selección excluyente de Próxima Tasa BCV entre Dólar ($) y Euro (€).
 * Si se activa uno, el otro se desmarca automáticamente; si se pulsa el ya activo, ambos quedan en false.
 */
export function toggleExclusiveBcvNext(currentFlags = {}, currency = 'USD_BCV') {
  const isEur = currency === 'EUR_BCV';
  const wasActive = isEur ? Boolean(currentFlags.eur) : Boolean(currentFlags.usd);
  if (wasActive) {
    return { usd: false, eur: false, turningOn: false };
  }
  return isEur
    ? { usd: false, eur: true, turningOn: true }
    : { usd: true, eur: false, turningOn: true };
}

/**
 * Resuelve si la Próxima Tasa BCV está activa para USD ($), para EUR (€) o para ambos.
 * Acepta 'current', 'next', 'next-usd', 'next-eur' o un objeto { usd, eur }.
 */
export function resolveBcvModeFlags(bcvMode = 'current') {
  if (bcvMode && typeof bcvMode === 'object') {
    return {
      useNextUsd: Boolean(bcvMode.usd ?? bcvMode.useNextUsd),
      useNextEur: Boolean(bcvMode.eur ?? bcvMode.useNextEur)
    };
  }
  if (bcvMode === 'next') {
    return { useNextUsd: true, useNextEur: true };
  }
  if (bcvMode === 'next-usd') {
    return { useNextUsd: true, useNextEur: false };
  }
  if (bcvMode === 'next-eur') {
    return { useNextUsd: false, useNextEur: true };
  }
  return { useNextUsd: false, useNextEur: false };
}

/**
 * Obtiene el diccionario de tasas activas según el modo ('current', 'next' o por divisa { usd, eur })
 */
export function getEffectiveRates(rateState, bcvMode = 'current') {
  const { useNextUsd, useNextEur } = resolveBcvModeFlags(bcvMode);
  const usdBcv =
    useNextUsd && Number(rateState?.nextUsdBcv) > 0
      ? Number(rateState.nextUsdBcv)
      : Number(rateState?.usdBcv || 0);
  const eurBcv =
    useNextEur && Number(rateState?.nextEurBcv) > 0
      ? Number(rateState.nextEurBcv)
      : Number(rateState?.eurBcv || 0);
  const usdtBinance = Number(rateState?.usdtBinance || 0);

  return {
    usdBcv: usdBcv > 0 ? usdBcv : 1,
    eurBcv: eurBcv > 0 ? eurBcv : 1,
    usdtBinance: usdtBinance > 0 ? usdtBinance : 1
  };
}

/**
 * Convierte un monto desde cualquier divisa base a las 4 divisas simultáneamente.
 */
export function convertAll(amount, fromCurrency, rateState, options = {}) {
  const { bcvMode = 'current', includeIva = false, includeIgtf = false } = options;
  const rates = getEffectiveRates(rateState, bcvMode);
  const base = Math.max(0, parseAmount(amount));

  let ves = 0;
  switch (fromCurrency) {
    case 'VES':
      ves = base;
      break;
    case 'USD_BCV':
      ves = base * rates.usdBcv;
      break;
    case 'EUR_BCV':
      ves = base * rates.eurBcv;
      break;
    case 'USDT_BINANCE':
      ves = base * rates.usdtBinance;
      break;
    default:
      ves = base * rates.usdBcv;
  }

  const ivaVes = includeIva ? ves * 0.16 : 0;
  const igtfVes = includeIgtf ? (ves + ivaVes) * 0.03 : 0;
  const finalVes = ves + ivaVes + igtfVes;

  return {
    baseVes: ves,
    ivaVes,
    igtfVes,
    VES: finalVes,
    USD_BCV: finalVes / rates.usdBcv,
    EUR_BCV: finalVes / rates.eurBcv,
    USDT_BINANCE: finalVes / rates.usdtBinance,
    rates
  };
}

/**
 * Calcula la variación de la Próxima Tasa BCV frente a la tasa BCV vigente
 * para Dólar BCV ('USD_BCV') o Euro BCV ('EUR_BCV').
 */
export function calculateBcvNextChange(rateState, selectedCurrency = 'USD_BCV') {
  const isEur = selectedCurrency === 'EUR_BCV';
  const currency = isEur ? 'EUR_BCV' : 'USD_BCV';
  const symbol = isEur ? '€' : '$';
  const currentRate = Number(isEur ? rateState?.eurBcv : rateState?.usdBcv) || 0;
  const nextRate = Number(isEur ? rateState?.nextEurBcv : rateState?.nextUsdBcv) || 0;
  const hasNext = Number.isFinite(nextRate) && nextRate > 0;

  if (!hasNext) {
    return {
      hasNext: false,
      currency,
      symbol,
      currentRate,
      nextRate: null,
      diffBs: 0,
      changePercent: 0,
      direction: 'flat',
      nextEffectiveDate: rateState?.nextEffectiveDate || null
    };
  }

  const diffBs = currentRate > 0 ? nextRate - currentRate : 0;
  const changePercent = currentRate > 0 ? (diffBs / currentRate) * 100 : 0;
  let direction = 'flat';
  if (changePercent > 0.0001) direction = 'up';
  else if (changePercent < -0.0001) direction = 'down';

  return {
    hasNext: true,
    currency,
    symbol,
    currentRate,
    nextRate,
    diffBs,
    changePercent,
    direction,
    nextEffectiveDate: rateState?.nextEffectiveDate || null
  };
}

/**
 * Calcula la brecha cambiaria (spread) entre:
 *  - Binance USDT vs Dólar BCV ($)
 *  - Binance USDT vs Euro BCV (€)
 */
export function calculateSpread(rateState, bcvMode = 'current') {
  const rates = getEffectiveRates(rateState, bcvMode);
  const usdtDiffBs = rates.usdtBinance - rates.usdBcv;
  const usdtGapPercent = rates.usdBcv > 0 ? (usdtDiffBs / rates.usdBcv) * 100 : 0;

  const usdtEurDiffBs = rates.usdtBinance - rates.eurBcv;
  const usdtEurGapPercent = rates.eurBcv > 0 ? (usdtEurDiffBs / rates.eurBcv) * 100 : 0;

  return {
    usdtDiffBs,
    usdtGapPercent,
    usdtEurDiffBs,
    usdtEurGapPercent
  };
}

/**
 * Calculadora de Pago Mixto y Vuelto Inteligente (muy valorada por comercios y usuarios diarios).
 * Permite saber cuánto falta en Bs o cuánto corresponde de vuelto si entregas divisas + bolívares.
 */
export function calculateMixedPayment({
  totalAmount,
  totalCurrency = 'USD_BCV',
  paidUsdCash = 0,
  paidUsdt = 0,
  paidVes = 0,
  rateState,
  bcvMode = 'current'
}) {
  const rates = getEffectiveRates(rateState, bcvMode);
  const totalConv = convertAll(totalAmount, totalCurrency, rateState, { bcvMode });
  const totalVes = totalConv.VES;

  const usdCashVes = Math.max(0, parseAmount(paidUsdCash)) * rates.usdBcv;
  const usdtVes = Math.max(0, parseAmount(paidUsdt)) * rates.usdtBinance;
  const paidBsValue = Math.max(0, parseAmount(paidVes));

  const coveredVes = usdCashVes + usdtVes + paidBsValue;
  const balanceVes = totalVes - coveredVes;

  // Equivalencia del total si pagaras todo en Bs comprando Bs con USDT (para ver ahorro real)
  const usdtNeededIfPayingInBs = totalVes / rates.usdtBinance;
  const usdBcvTotal = totalVes / rates.usdBcv;
  const savingsPayingBsWithUsdt = usdBcvTotal - usdtNeededIfPayingInBs;

  return {
    totalVes,
    coveredVes,
    isPaidInFull: balanceVes <= 0.005,
    remainingVes: balanceVes > 0 ? balanceVes : 0,
    remainingUsdBcv: balanceVes > 0 ? balanceVes / rates.usdBcv : 0,
    remainingUsdt: balanceVes > 0 ? balanceVes / rates.usdtBinance : 0,
    changeVes: balanceVes < 0 ? Math.abs(balanceVes) : 0,
    changeUsdBcv: balanceVes < 0 ? Math.abs(balanceVes) / rates.usdBcv : 0,
    usdBcvTotal,
    usdtNeededIfPayingInBs,
    savingsPayingBsWithUsdt
  };
}

/**
 * Formateadores deterministas al estilo venezolano:
 * punto (.) para miles y coma (,) para decimales, siempre a 2 decimales por defecto.
 */
export function formatNumber(value, decimals = 2) {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  const sign = num < 0 ? '-' : '';
  const fixed = Math.abs(num).toFixed(decimals);
  const [intPart, decPart] = fixed.split('.');
  const withThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decimals > 0 ? `${sign}${withThousands},${decPart}` : `${sign}${withThousands}`;
}

export function formatRate(value) {
  return formatNumber(value, 2);
}

/**
 * Devuelve las equivalencias compactas de las otras 2 divisas del Conversor
 * (excluyendo la divisa seleccionada actualmente) para comparación instantánea.
 */
export function getSecondaryEquivalents(conversion, selectedCurrency = 'USD_BCV') {
  const others = ['USD_BCV', 'EUR_BCV', 'USDT_BINANCE'].filter((code) => code !== selectedCurrency);
  return others.map((code) => {
    const raw = Number(conversion?.[code]);
    const value = Number.isFinite(raw) ? raw : 0;
    const formatted = formatNumber(value, 2);
    if (code === 'USD_BCV') {
      return { code, label: '$ BCV', display: `$${formatted}`, copyValue: formatted, value };
    }
    if (code === 'EUR_BCV') {
      return { code, label: '€ BCV', display: `€${formatted}`, copyValue: formatted, value };
    }
    return { code, label: 'USDT', display: `${formatted} USDT`, copyValue: formatted, value };
  });
}

export function buildShareSummary({ amount, fromCurrency, conversion, rateState, bcvMode, profile }) {
  const { useNextUsd, useNextEur } = resolveBcvModeFlags(bcvMode);
  const activeNextUsd = useNextUsd && (!rateState || Number(rateState.nextUsdBcv) > 0);
  const activeNextEur = useNextEur && (!rateState || Number(rateState.nextEurBcv) > 0);
  let modeLabel = 'BCV Vigente';
  if (activeNextUsd && activeNextEur) {
    modeLabel = 'BCV Próxima';
  } else if (activeNextUsd) {
    modeLabel = 'BCV Próxima ($)';
  } else if (activeNextEur) {
    modeLabel = 'BCV Próxima (€)';
  }
  const sections = [
    '💱 *Cálculo VzlaDolar*',
    `• Monto base: ${formatNumber(parseAmount(amount), 2)} ${CURRENCIES[fromCurrency]?.short || fromCurrency}`
  ];

  if (conversion.ivaVes > 0) {
    sections.push(`• IVA (16%): Bs ${formatNumber(conversion.ivaVes, 2)}`);
  }
  if (conversion.igtfVes > 0) {
    sections.push(`• IGTF (3%): Bs ${formatNumber(conversion.igtfVes, 2)}`);
  }

  sections.push(`• Bolívares: *Bs ${formatNumber(conversion.VES, 2)}*`);
  sections.push(`• Dólar BCV: $${formatNumber(conversion.USD_BCV, 2)} (Tasa: ${formatRate(conversion.rates.usdBcv)})`);
  sections.push(`• Euro BCV: €${formatNumber(conversion.EUR_BCV, 2)} (Tasa: ${formatRate(conversion.rates.eurBcv)})`);
  sections.push(`• Binance USDT: ${formatNumber(conversion.USDT_BINANCE, 2)} USDT (Ref: ${formatRate(conversion.rates.usdtBinance)})`);
  sections.push(`• Referencia: ${modeLabel}`);

  if (profile) {
    sections.push('📲 *Datos Pago Móvil*');
    sections.push(`${profile.bankCode} - ${profile.bankName}`);
    sections.push(`${profile.phone}`);
    sections.push(`${formatDocId(profile.docId)}`);
    sections.push(`*Bs ${formatNumber(conversion.VES, 2)}*`);
  }

  return sections.join('\n\n');
}
