/**
 * VzlaDolar — Motor de tasas en vivo (Dólar BCV, Euro BCV, Binance USDT P2P)
 * con caché 100% offline, historial de 30 días, calendario bancario venezolano
 * y programación automática:
 *  - USDT (Binance P2P): cada 15 minutos
 *  - BCV (USD / EUR): a cada hora en punto (1:00, 2:00, 3:00...)
 */

const STORAGE_KEY = 'vzladolar_rates_v1';
const HISTORY_KEY = 'vzladolar_history_v1';

export const USDT_REFRESH_INTERVAL_MS = 15 * 60 * 1000; // 15 minutos

// Valores de respaldo iniciales si nunca se ha sincronizado en un dispositivo sin conexión
export const DEFAULT_RATES = Object.freeze({
  usdBcv: 935.4819,
  eurBcv: 1012.0698,
  usdtBinance: 1085.0000,
  nextUsdBcv: null,
  nextEurBcv: null,
  nextEffectiveDate: null,
  source: 'Respaldo local (sin sincronizar)',
  isLive: false,
  isManualOverride: false,
  updatedAt: new Date().toISOString(),
  usdtUpdatedAt: null,
  bcvUpdatedAt: null
});

// Feriados bancarios fijos clave en Venezuela (mes-día) para alertas informativas
const FIXED_VE_HOLIDAYS = new Set([
  '01-01', // Año Nuevo
  '04-19', // Declaración de la Independencia
  '05-01', // Día del Trabajador
  '06-24', // Batalla de Carabobo
  '07-05', // Día de la Independencia
  '07-24', // Natalicio del Libertador
  '10-12', // Día de la Resistencia Indígena
  '12-24', // Nochebuena (bancario)
  '12-25', // Navidad
  '12-31'  // Fin de Año (bancario)
]);

export function getBankingDayStatus(date = new Date()) {
  const day = date.getDay(); // 0 domingo, 6 sábado
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const key = `${mm}-${dd}`;

  if (day === 0 || day === 6) {
    return {
      isBusinessDay: false,
      badge: 'Fin de semana bancario',
      note: 'Aplica la última tasa BCV hábil publicada (generalmente del viernes).'
    };
  }
  if (FIXED_VE_HOLIDAYS.has(key)) {
    return {
      isBusinessDay: false,
      badge: 'Feriado bancario VE',
      note: 'Aplica la tasa BCV vigente del día hábil anterior.'
    };
  }
  return {
    isBusinessDay: true,
    badge: 'Día hábil bancario',
    note: 'El BCV suele publicar la tasa del día siguiente hábil después de las 4:00 p.m. (VET).'
  };
}

/**
 * Calcula los milisegundos exactos hasta la próxima hora en punto (ej: 1:00, 2:00, 3:00).
 */
export function getMsUntilNextHour(now = new Date()) {
  const next = new Date(now.getTime());
  next.setMinutes(0, 0, 0);
  next.setHours(next.getHours() + 1);
  return Math.max(1000, next.getTime() - now.getTime());
}

/**
 * Fecha actual en zona horaria de Venezuela (VET = UTC-4 fijo todo el año) en formato YYYY-MM-DD.
 */
export function getVenezuelaDateKey(now = new Date()) {
  const vetMs = now.getTime() - 4 * 60 * 60 * 1000;
  const d = new Date(vetMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Resuelve la tasa BCV vigente hoy y la próxima tasa BCV (con fecha valor futura)
 * a partir de una lista de registros `{ date: 'YYYY-MM-DD', usd, eur }`.
 */
export function resolveBcvCurrentAndNext(entries, todayVe = getVenezuelaDateKey()) {
  const byDate = new Map();
  for (const item of entries || []) {
    const date = typeof item?.date === 'string' ? item.date.slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const prev = byDate.get(date) || { date, usd: null, eur: null };
    const usd = Number(item?.usd);
    const eur = Number(item?.eur);
    if (Number.isFinite(usd) && usd > 0) prev.usd = usd;
    if (Number.isFinite(eur) && eur > 0) prev.eur = eur;
    if (prev.usd || prev.eur) {
      byDate.set(date, prev);
    }
  }

  const sorted = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const activeList = sorted.filter((entry) => entry.date <= todayVe);
  const futureList = sorted.filter((entry) => entry.date > todayVe);

  const active = activeList.length > 0 ? activeList[activeList.length - 1] : null;
  const future = futureList.length > 0 ? futureList[0] : null;

  return {
    usdBcv: active?.usd ?? null,
    eurBcv: active?.eur ?? null,
    currentEffectiveDate: active?.date ?? null,
    nextUsdBcv: future?.usd ?? null,
    nextEurBcv: future?.eur ?? null,
    nextEffectiveDate: future?.date ?? null
  };
}

/**
 * Clave horaria local (YYYY-MM-DDTHH) para detectar si ya cambió la hora en punto al volver del segundo plano.
 */
export function getHourKey(date = new Date()) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}`;
}

export function shouldRefreshUsdt(rateState, now = new Date()) {
  if (!rateState?.usdtUpdatedAt) return true;
  const elapsed = now.getTime() - new Date(rateState.usdtUpdatedAt).getTime();
  return !Number.isFinite(elapsed) || elapsed >= USDT_REFRESH_INTERVAL_MS;
}

export function shouldRefreshBcv(rateState, now = new Date()) {
  if (!rateState?.bcvUpdatedAt) return true;
  const lastDate = new Date(rateState.bcvUpdatedAt);
  if (Number.isNaN(lastDate.getTime())) return true;
  return getHourKey(lastDate) !== getHourKey(now);
}

export function loadCachedRates(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RATES };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_RATES,
      ...parsed
    };
  } catch {
    return { ...DEFAULT_RATES };
  }
}

export function saveCachedRates(rateState, storage = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(rateState));
  } catch {
    // Ignorar límites de almacenamiento
  }
}

/**
 * Genera o carga un historial de hasta 30 días para las gráficas comparativas.
 */
export function loadHistory(currentRates, storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(HISTORY_KEY);
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list) && list.length >= 2) {
        return list.slice(-30);
      }
    }
  } catch {
    // fallback a serie inicial
  }
  const seed = buildSeedHistory(currentRates, 30);
  saveHistory(seed, storage);
  return seed;
}

export function saveHistory(history, storage = globalThis.localStorage) {
  try {
    storage?.setItem(HISTORY_KEY, JSON.stringify(history.slice(-30)));
  } catch {
    // Ignorar límites de almacenamiento
  }
}

export function appendHistoryPoint(rateState, storage = globalThis.localStorage) {
  const today = new Date().toISOString().slice(0, 10);
  const current = loadHistory(rateState, storage);
  const point = {
    date: today,
    usdBcv: Number(rateState.usdBcv),
    eurBcv: Number(rateState.eurBcv),
    usdtBinance: Number(rateState.usdtBinance)
  };

  const idx = current.findIndex((item) => item.date === today);
  if (idx >= 0) {
    current[idx] = point;
  } else {
    current.push(point);
  }
  const trimmed = current.slice(-30);
  saveHistory(trimmed, storage);
  return trimmed;
}

export function buildSeedHistory(rates, days = 30) {
  const baseUsd = Number(rates?.usdBcv) || DEFAULT_RATES.usdBcv;
  const baseEur = Number(rates?.eurBcv) || DEFAULT_RATES.eurBcv;
  const baseUsdt = Number(rates?.usdtBinance) || DEFAULT_RATES.usdtBinance;

  const list = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const progress = (days - 1 - i) / Math.max(1, days - 1);
    const factorUsd = 0.94 + 0.06 * progress;
    const waveUsdt = Math.sin(i * 0.7) * 0.008;
    const factorUsdt = 0.92 + 0.08 * progress + waveUsdt;

    list.push({
      date: d.toISOString().slice(0, 10),
      usdBcv: Number((i === 0 ? baseUsd : baseUsd * factorUsd).toFixed(4)),
      eurBcv: Number((i === 0 ? baseEur : baseEur * factorUsd).toFixed(4)),
      usdtBinance: Number((i === 0 ? baseUsdt : baseUsdt * factorUsdt).toFixed(4))
    });
  }
  return list;
}

function getNativeRatesPlugin() {
  try {
    return globalThis.Capacitor?.Plugins?.VzlaDolarRates || null;
  } catch {
    return null;
  }
}

function isNativeCapacitor() {
  try {
    return Boolean(globalThis.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

function isLocalDevHost() {
  try {
    if (typeof window === 'undefined' || !window.location?.protocol?.startsWith('http')) return false;
    const host = window.location.hostname || '';
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.')
    );
  } catch {
    return false;
  }
}

function createFetchJson(fetchImpl) {
  return async (url, options = {}, ms = 6500) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      const response = await fetchImpl(url, {
        cache: 'no-store',
        ...options,
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * Obtiene la tasa Binance USDT (P2P) en tiempo real con cascada anti-CORS:
 *  1) Plugin nativo Android `VzlaDolarRates.fetchBinanceP2P` (sin bloqueo CORS en WebView)
 *  2) Proxy local `/api/rates` (solo en modo servidor web local)
 *  3) CriptoYa Binance P2P (`https://criptoya.com/api/binancep2p/usdt/ves/1`, CORS habilitado)
 *  4) USDT.com.ve (`https://www.usdt.com.ve/api/v1/rates/current`, CORS habilitado)
 *  5) Binance P2P directo (cuando el entorno permite POST sin CORS)
 *  6) Respaldo DolarAPI paralelo
 */
export async function fetchLiveUsdtRate(fetchImpl = globalThis.fetch) {
  // 1) Plugin nativo Android (consulta directa a Binance P2P sin CORS)
  const nativeRates = getNativeRatesPlugin();
  if (nativeRates && typeof nativeRates.fetchBinanceP2P === 'function') {
    try {
      const res = await nativeRates.fetchBinanceP2P();
      const price = Number(res?.price);
      if (Number.isFinite(price) && price > 0) {
        return { usdtBinance: Number(price.toFixed(4)), source: res?.source || 'Binance P2P en vivo' };
      }
    } catch {
      // Continuar con fuentes públicas con CORS
    }
  }

  if (typeof fetchImpl !== 'function') {
    return { usdtBinance: null, source: null };
  }

  const withTimeout = createFetchJson(fetchImpl);

  // 2) Proxy local (solo servidor web local, evita 404 innecesarios en GitHub Pages)
  if (!isNativeCapacitor() && isLocalDevHost()) {
    try {
      const localData = await withTimeout('/api/rates', {}, 2500);
      if (localData && Number(localData.usdtBinance) > 0) {
        return { usdtBinance: Number(localData.usdtBinance), source: 'Binance P2P (Proxy local)' };
      }
    } catch {
      // Continuar con fuentes públicas
    }
  }

  // 3) CriptoYa Binance P2P (CORS: *, tiempo real)
  try {
    const cripto = await withTimeout('https://criptoya.com/api/binancep2p/usdt/ves/1', {}, 6000);
    const ask = Number(cripto?.ask || cripto?.totalAsk);
    const bid = Number(cripto?.bid || cripto?.totalBid);
    const chosen = Number.isFinite(ask) && ask > 0 ? ask : (Number.isFinite(bid) && bid > 0 ? bid : null);
    if (chosen) {
      return { usdtBinance: Number(chosen.toFixed(4)), source: 'Binance P2P (CriptoYa)' };
    }
  } catch {
    // Continuar con siguiente fuente
  }

  // 4) USDT.com.ve (CORS: *, tiempo real Binance P2P)
  try {
    const usdtVe = await withTimeout('https://www.usdt.com.ve/api/v1/rates/current', {}, 6000);
    const buyRate = Number(usdtVe?.data?.binance?.buy_rate || usdtVe?.data?.best?.buy_rate);
    if (Number.isFinite(buyRate) && buyRate > 0) {
      return { usdtBinance: Number(buyRate.toFixed(4)), source: 'Binance P2P (USDT.ve)' };
    }
  } catch {
    // Continuar con siguiente fuente
  }

  // 5) Binance P2P directo (entornos sin restricción CORS)
  try {
    const p2p = await withTimeout(
      'https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fiat: 'VES',
          page: 1,
          rows: 6,
          tradeType: 'BUY',
          asset: 'USDT',
          payTypes: [],
          publisherType: 'merchant'
        })
      },
      5000
    );
    const prices = (p2p?.data || [])
      .map((item) => Number.parseFloat(item?.adv?.price))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (prices.length >= 2) {
      const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
      return { usdtBinance: Number(avg.toFixed(4)), source: 'Binance P2P en vivo' };
    }
  } catch {
    // Continuar al respaldo final
  }

  // 6) Último respaldo: DolarAPI paralelo
  try {
    const dolares = await withTimeout('https://ve.dolarapi.com/v1/dolares', {}, 6000);
    if (Array.isArray(dolares)) {
      const paralelo = dolares.find((d) => d.fuente === 'paralelo' || /paralelo|binance|usdt/i.test(d.nombre || ''));
      if (paralelo && Number(paralelo.promedio) > 0) {
        return { usdtBinance: Number(paralelo.promedio), source: 'USDT Ref (DolarAPI)' };
      }
    }
  } catch {
    // Sin conexión
  }

  return { usdtBinance: null, source: null };
}

/**
 * Obtiene las tasas oficiales BCV (USD y EUR), tanto vigentes como próxima tasa
 * publicada por el BCV con fecha valor futura, con caché desactivada.
 */
export async function fetchLiveBcvRates(
  previousRates = DEFAULT_RATES,
  fetchImpl = globalThis.fetch,
  now = new Date()
) {
  const todayVe = getVenezuelaDateKey(now);
  const prevNextStillValid =
    (Number(previousRates?.nextUsdBcv) > 0 || Number(previousRates?.nextEurBcv) > 0) &&
    (!previousRates?.nextEffectiveDate || previousRates.nextEffectiveDate > todayVe);

  let usdBcv = null;
  let eurBcv = null;
  let nextUsdBcv = null;
  let nextEurBcv = null;
  let nextEffectiveDate = null;
  let checkedNext = false;
  const sources = [];

  // 1) Plugin nativo Android (consulta directa sin bloqueo CORS a rates.dolarvzla.com / DolarAPI)
  const nativeRates = getNativeRatesPlugin();
  if (nativeRates && typeof nativeRates.fetchBcvRates === 'function') {
    try {
      const res = await nativeRates.fetchBcvRates();
      const entries = [];
      if (res?.previous) entries.push(res.previous);
      if (res?.current) entries.push(res.current);
      if (entries.length > 0) {
        const resolved = resolveBcvCurrentAndNext(entries, todayVe);
        if (resolved.usdBcv) usdBcv = resolved.usdBcv;
        if (resolved.eurBcv) eurBcv = resolved.eurBcv;
        if (resolved.nextUsdBcv || resolved.nextEurBcv) {
          nextUsdBcv = resolved.nextUsdBcv;
          nextEurBcv = resolved.nextEurBcv;
          nextEffectiveDate = resolved.nextEffectiveDate;
        }
        checkedNext = true;
        if (usdBcv || eurBcv || nextUsdBcv || nextEurBcv) {
          sources.push(res?.source || 'BCV en vivo');
        }
      }
    } catch {
      // Continuar con fuentes públicas con CORS
    }
  }

  if (typeof fetchImpl === 'function') {
    const withTimeout = createFetchJson(fetchImpl);

    // 2) Proxy local (solo servidor web local, evita 404 innecesarios en GitHub Pages)
    if ((!usdBcv || !checkedNext) && !isNativeCapacitor() && isLocalDevHost()) {
      try {
        const localData = await withTimeout('/api/rates', {}, 2500);
        if (
          localData &&
          (Number(localData.usdBcv) > 0 ||
            Number(localData.eurBcv) > 0 ||
            Number(localData.nextUsdBcv) > 0 ||
            Number(localData.nextEurBcv) > 0)
        ) {
          if (!usdBcv && Number(localData.usdBcv) > 0) usdBcv = Number(localData.usdBcv);
          if (!eurBcv && Number(localData.eurBcv) > 0) eurBcv = Number(localData.eurBcv);
          if (!nextUsdBcv && Number(localData.nextUsdBcv) > 0) {
            nextUsdBcv = Number(localData.nextUsdBcv);
            if (!nextEffectiveDate) nextEffectiveDate = localData.nextEffectiveDate || null;
          }
          if (!nextEurBcv && Number(localData.nextEurBcv) > 0) {
            nextEurBcv = Number(localData.nextEurBcv);
            if (!nextEffectiveDate) nextEffectiveDate = localData.nextEffectiveDate || null;
          }
          if (localData.nextChecked) checkedNext = true;
          sources.push('BCV (Proxy local)');
        }
      } catch {
        // Continuar
      }
    }

    // 3) Históricos DolarAPI Venezuela (CORS: *, incluye tasa vigente + próxima tasa publicada)
    if (!usdBcv || !eurBcv || !checkedNext) {
      try {
        const [usdHist, eurHist] = await Promise.all([
          withTimeout('https://ve.dolarapi.com/v1/historicos/dolares/oficial', {}, 6500).catch(() => null),
          withTimeout('https://ve.dolarapi.com/v1/historicos/euros/oficial', {}, 6500).catch(() => null)
        ]);

        const entries = [];
        if (Array.isArray(usdHist)) {
          for (const item of usdHist.slice(-10)) {
            if (item?.fecha && Number(item?.promedio) > 0) {
              entries.push({ date: item.fecha, usd: Number(item.promedio) });
            }
          }
        }
        if (Array.isArray(eurHist)) {
          for (const item of eurHist.slice(-10)) {
            if (item?.fecha && Number(item?.promedio) > 0) {
              entries.push({ date: item.fecha, eur: Number(item.promedio) });
            }
          }
        }

        if (entries.length > 0) {
          const resolved = resolveBcvCurrentAndNext(entries, todayVe);
          if (!usdBcv && resolved.usdBcv) usdBcv = resolved.usdBcv;
          if (!eurBcv && resolved.eurBcv) eurBcv = resolved.eurBcv;
          if (!nextUsdBcv && resolved.nextUsdBcv) {
            nextUsdBcv = resolved.nextUsdBcv;
            if (!nextEffectiveDate) nextEffectiveDate = resolved.nextEffectiveDate;
          }
          if (!nextEurBcv && resolved.nextEurBcv) {
            nextEurBcv = resolved.nextEurBcv;
            if (!nextEffectiveDate) nextEffectiveDate = resolved.nextEffectiveDate;
          }
          checkedNext = true;
          if (resolved.usdBcv || resolved.eurBcv || resolved.nextUsdBcv || resolved.nextEurBcv) {
            sources.push('BCV (DolarAPI)');
          }
        }
      } catch {
        // Continuar a respaldos simples
      }
    }

    // 4) Respaldo DolarAPI / USDT.com.ve para tasa vigente USD
    if (!usdBcv) {
      try {
        const dolares = await withTimeout('https://ve.dolarapi.com/v1/dolares', {}, 6500);
        if (Array.isArray(dolares)) {
          const oficial = dolares.find((d) => d.fuente === 'oficial' || /oficial|bcv/i.test(d.nombre || ''));
          if (oficial && Number(oficial.promedio) > 0) {
            usdBcv = Number(oficial.promedio);
            sources.push('BCV (DolarAPI)');
          }
        }
      } catch {
        try {
          const usdtVe = await withTimeout('https://www.usdt.com.ve/api/v1/rates/current', {}, 6000);
          const bcvRate = Number(usdtVe?.data?.bcv?.rate);
          if (Number.isFinite(bcvRate) && bcvRate > 0) {
            usdBcv = Number(bcvRate.toFixed(4));
            sources.push('BCV (USDT.ve)');
          }
        } catch {
          // Continuar
        }
      }
    }

    // 5) Respaldo Euro BCV vía DolarAPI o cruce EUR/USD
    if (!eurBcv) {
      try {
        const euroData = await withTimeout('https://ve.dolarapi.com/v1/euros/oficial', {}, 6500);
        if (euroData && Number(euroData.promedio) > 0) {
          eurBcv = Number(euroData.promedio);
          sources.push('Euro BCV');
        }
      } catch {
        try {
          const fx = await withTimeout('https://open.er-api.com/v6/latest/EUR', {}, 6500);
          const eurToUsd = Number(fx?.rates?.USD);
          if (eurToUsd > 0 && (usdBcv || previousRates.usdBcv) > 0) {
            const baseUsd = usdBcv || previousRates.usdBcv;
            eurBcv = Number((baseUsd * eurToUsd).toFixed(4));
            sources.push('Euro BCV (cruce EUR/USD)');
          }
        } catch {
          // Mantener caché previo
        }
      }
    }
  }

  // Si no se pudo consultar si existe próxima tasa (sin conexión/respaldo simple), conservar solo si aún es futura
  if (!nextUsdBcv && !nextEurBcv && !checkedNext && prevNextStillValid) {
    nextUsdBcv = Number(previousRates.nextUsdBcv) > 0 ? Number(previousRates.nextUsdBcv) : null;
    nextEurBcv = Number(previousRates.nextEurBcv) > 0 ? Number(previousRates.nextEurBcv) : null;
    nextEffectiveDate = previousRates.nextEffectiveDate || null;
  }

  // Si hay próximo USD pero faltó próximo EUR, estimar proporcionalmente para consistencia
  if (nextUsdBcv && !nextEurBcv) {
    const baseUsd = usdBcv || previousRates.usdBcv;
    const baseEur = eurBcv || previousRates.eurBcv;
    if (baseUsd > 0 && baseEur > 0) {
      nextEurBcv = Number(((baseEur / baseUsd) * nextUsdBcv).toFixed(4));
    }
  }

  return { usdBcv, eurBcv, nextUsdBcv, nextEurBcv, nextEffectiveDate, sources };
}

/**
 * Sincroniza tasas reales desde fuentes públicas.
 * @param {object} previousRates Estado previo en caché
 * @param {Function} fetchImpl Implementación de fetch (inyectable para tests)
 * @param {{ scope?: 'all' | 'usdt' | 'bcv', now?: Date }} options Alcance de la sincronización
 */
export async function fetchLiveRates(
  previousRates = DEFAULT_RATES,
  fetchImpl = globalThis.fetch,
  options = {}
) {
  const scope = options?.scope || 'all';
  const now = options?.now instanceof Date ? options.now : new Date();
  const nowIso = now.toISOString();

  let usdBcv = null;
  let eurBcv = null;
  let usdtBinance = null;
  let nextUsdBcv = previousRates.nextUsdBcv ?? null;
  let nextEurBcv = previousRates.nextEurBcv ?? null;
  let nextEffectiveDate = previousRates.nextEffectiveDate ?? null;
  const sources = [];

  const tasks = [];

  if (scope === 'all' || scope === 'bcv') {
    tasks.push(
      fetchLiveBcvRates(previousRates, fetchImpl, now).then((bcv) => {
        usdBcv = bcv.usdBcv;
        eurBcv = bcv.eurBcv;
        nextUsdBcv = bcv.nextUsdBcv;
        nextEurBcv = bcv.nextEurBcv;
        nextEffectiveDate = bcv.nextEffectiveDate;
        sources.push(...bcv.sources);
      })
    );
  }

  if (scope === 'all' || scope === 'usdt') {
    tasks.push(
      fetchLiveUsdtRate(fetchImpl).then((usdt) => {
        if (usdt.usdtBinance) {
          usdtBinance = usdt.usdtBinance;
          if (usdt.source) sources.push(usdt.source);
        }
      })
    );
  }

  await Promise.all(tasks);

  const hasBcvLive = Boolean(usdBcv || eurBcv || nextUsdBcv || nextEurBcv);
  const hasUsdtLive = Boolean(usdtBinance);
  const hasAnyLive = hasBcvLive || hasUsdtLive;

  return {
    usdBcv: usdBcv || previousRates.usdBcv,
    eurBcv: eurBcv || previousRates.eurBcv,
    usdtBinance: usdtBinance || previousRates.usdtBinance,
    nextUsdBcv,
    nextEurBcv,
    nextEffectiveDate,
    source: hasAnyLive ? [...new Set(sources)].join(' · ') : (previousRates.isLive ? previousRates.source : 'Caché offline'),
    isLive: hasAnyLive ? true : Boolean(previousRates.isLive && scope !== 'all'),
    isManualOverride: false,
    updatedAt: hasAnyLive ? nowIso : previousRates.updatedAt,
    usdtUpdatedAt: hasUsdtLive ? nowIso : (previousRates.usdtUpdatedAt || null),
    bcvUpdatedAt: hasBcvLive ? nowIso : (previousRates.bcvUpdatedAt || null)
  };
}
