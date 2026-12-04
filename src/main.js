import {
  CURRENCIES,
  parseAmount,
  formatAmountInput,
  convertAll,
  calculateSpread,
  calculateBcvNextChange,
  formatNumber,
  formatRate,
  getSecondaryEquivalents,
  buildShareSummary
} from './core/calculator.js';
import {
  USDT_REFRESH_INTERVAL_MS,
  getMsUntilNextHour,
  shouldRefreshUsdt,
  shouldRefreshBcv,
  loadCachedRates,
  saveCachedRates,
  fetchLiveRates
} from './core/rates.js';
import { loadSavedTheme, applyTheme } from './core/themes.js';
import {
  loadSavedTextSize,
  applyTextSize,
  getTextSizeMeta
} from './core/textSize.js';
import {
  evaluateCalculatorExpression,
  formatCalcNumber,
  formatResultForConverter
} from './core/stdcalc.js';
import {
  VE_BANKS,
  loadProfiles,
  addProfile,
  updateProfile,
  setDefaultProfile,
  getDefaultProfile,
  deleteProfile,
  splitDocId,
  buildDocId,
  formatPagoMovilText,
  buildPagoMovilShareOptions
} from './core/profiles.js';

const IOS_BANNER_DISMISSED_KEY = 'vzladolar_ios_banner_dismissed_v1';

const state = {
  theme: 'gris-negro',
  textSize: 'normal',
  activeTab: 'calc',
  selectedCurrency: 'USD_BCV',
  reverseToCurrency: false,
  bcvMode: 'current',
  includeIva: false,
  includeIgtf: false,
  rates: loadCachedRates(),
  profiles: loadProfiles(),
  editingProfileId: null,
  pendingWhatsappProfileId: null,
  stdCalc: {
    expression: '',
    lastExpression: '',
    justEvaluated: false
  }
};

const $ = (id) => document.getElementById(id);

let toastTimer = null;
let usdtIntervalTimer = null;
let bcvHourlyTimer = null;
let isSyncing = false;
let lastAmountInputValue = '';
let swRegistration = null;

function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

async function copyText(text, successMsg = 'Copiado al portapapeles') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(successMsg);
  }
}

/* ==================== GUÍA DE INSTALACIÓN IPHONE / SAFARI ==================== */
function isIosDevice() {
  const ua = navigator.userAgent || '';
  const isClassicIos = /iPhone|iPad|iPod/i.test(ua);
  const isIpadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadOs;
}

function isStandalonePwa() {
  return Boolean(
    window.navigator.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)')?.matches
  );
}

function initIosInstallBanner() {
  const banner = $('iosInstallBanner');
  if (!banner) return;
  let dismissed = false;
  try {
    dismissed = localStorage.getItem(IOS_BANNER_DISMISSED_KEY) === '1';
  } catch {
    dismissed = false;
  }
  banner.hidden = !(isIosDevice() && !isStandalonePwa() && !dismissed);
}

/* ==================== NAVEGACIÓN (TAPS + SWIPE HORIZONTAL) ==================== */
const TAB_ORDER = ['calc', 'calculator', 'profiles', 'settings'];

function switchTab(target, direction = null) {
  if (!TAB_ORDER.includes(target)) return;
  const prevIdx = TAB_ORDER.indexOf(state.activeTab);
  const nextIdx = TAB_ORDER.indexOf(target);
  const animDir = direction || (nextIdx > prevIdx ? 'right' : nextIdx < prevIdx ? 'left' : null);

  state.activeTab = target;
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === target));
  document.querySelectorAll('.tab-panel').forEach((p) => {
    const isTarget = p.id === `panel-${target}`;
    p.classList.toggle('active', isTarget);
    p.classList.remove('slide-from-right', 'slide-from-left');
    if (isTarget && animDir) {
      void p.offsetWidth;
      p.classList.add(animDir === 'right' ? 'slide-from-right' : 'slide-from-left');
    }
  });
  if (target === 'profiles') renderProfiles();
  if (target === 'calculator') renderStdCalcMode();
}

function bindSwipeNavigation() {
  const main = document.querySelector('.main-content');
  if (!main) return;

  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let tracking = false;

  main.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      const target = e.target;
      if (target && target.closest('input, textarea, select')) {
        tracking = false;
        return;
      }
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      startTime = Date.now();
      tracking = true;
    },
    { passive: true }
  );

  main.addEventListener(
    'touchend',
    (e) => {
      if (!tracking || e.changedTouches.length !== 1) return;
      tracking = false;

      const touch = e.changedTouches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      const elapsed = Date.now() - startTime;

      if (elapsed > 650) return;
      if (Math.abs(dx) < 58 || Math.abs(dx) < Math.abs(dy) * 1.4) return;

      const currentIdx = TAB_ORDER.indexOf(state.activeTab);
      if (dx < 0 && currentIdx < TAB_ORDER.length - 1) {
        switchTab(TAB_ORDER[currentIdx + 1], 'right');
      } else if (dx > 0 && currentIdx > 0) {
        switchTab(TAB_ORDER[currentIdx - 1], 'left');
      }
    },
    { passive: true }
  );

  main.addEventListener(
    'touchcancel',
    () => {
      tracking = false;
    },
    { passive: true }
  );
}

/* ==================== TEMAS Y TAMAÑO DE TEXTO ==================== */
function setAppTheme(themeId) {
  state.theme = applyTheme(themeId);
  document.querySelectorAll('[data-theme-opt]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeOpt === state.theme);
  });
  const appleStatusBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (appleStatusBar) {
    appleStatusBar.setAttribute(
      'content',
      state.theme === 'negro-verde' ? 'black' : 'default'
    );
  }
}

function setAppTextSize(sizeId) {
  state.textSize = applyTextSize(sizeId);
  const meta = getTextSizeMeta(state.textSize);
  const badge = $('textSizeBadge');
  if (badge) {
    badge.textContent = `${meta.label} · ${meta.percent}`;
  }
  document.querySelectorAll('[data-text-size-opt]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.textSizeOpt === state.textSize);
  });
}

/* ==================== TASAS Y CONVERSOR ==================== */
function formatShortDateVe(isoDate) {
  if (typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return '';
  const [, mm, dd] = isoDate.slice(0, 10).split('-');
  return `${dd}/${mm}`;
}

function buildTrendChartSvg(direction) {
  if (direction === 'up') {
    return '<svg class="trend-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"></polyline><polyline points="16 7 22 7 22 13"></polyline></svg>';
  }
  if (direction === 'down') {
    return '<svg class="trend-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="22 17 13.5 8.5 8.5 13.5 2 7"></polyline><polyline points="16 17 22 17 22 11"></polyline></svg>';
  }
  return '<svg class="trend-icon" viewBox="0 0 24 24" aria-hidden="true"><line x1="3" y1="12" x2="21" y2="12"></line><polyline points="17 8 21 12 17 16"></polyline></svg>';
}

function renderBcvNextRow(currency, priceId, trendId) {
  const priceEl = $(priceId);
  const trendEl = $(trendId);
  if (!priceEl || !trendEl) return null;

  const info = calculateBcvNextChange(state.rates, currency);
  if (!info.hasNext) {
    priceEl.textContent = '--';
    trendEl.hidden = true;
    trendEl.className = 'chip-bcv-trend';
    trendEl.innerHTML = '';
    return info;
  }

  const sign = info.direction === 'up' ? '+' : '';
  const pctText = `${sign}${formatNumber(info.changePercent, 2)}%`;

  priceEl.textContent = `Bs ${formatRate(info.nextRate)}`;
  trendEl.className = `chip-bcv-trend trend-${info.direction}`;
  trendEl.innerHTML = `${buildTrendChartSvg(info.direction)}<span>${pctText}</span>`;
  trendEl.hidden = false;
  return info;
}

function renderBcvNextCard() {
  const card = $('bcvNextCard');
  const toggle = $('toggleBcvNext');
  const usdInfo = renderBcvNextRow('USD_BCV', 'bcvNextUsdPrice', 'bcvNextUsdTrend');
  const eurInfo = renderBcvNextRow('EUR_BCV', 'bcvNextEurPrice', 'bcvNextEurTrend');
  const hasAnyNext = Boolean(usdInfo?.hasNext || eurInfo?.hasNext);
  const isActive = state.bcvMode === 'next' && hasAnyNext;

  card?.classList.toggle('active', isActive);
  if (toggle) {
    toggle.classList.toggle('active', isActive);
    toggle.setAttribute('aria-checked', isActive ? 'true' : 'false');
    const shortDate = formatShortDateVe(state.rates.nextEffectiveDate);
    toggle.title = !hasAnyNext
      ? 'Aún no hay próximas tasas BCV publicadas'
      : isActive
        ? 'Volver a las tasas BCV vigentes'
        : shortDate
          ? `Activar próximas tasas BCV (${shortDate})`
          : 'Activar próximas tasas BCV';
  }
}

function renderRatesHeader() {
  const r = state.rates;
  const hasAnyNext = Number(r.nextUsdBcv) > 0 || Number(r.nextEurBcv) > 0;
  if (state.bcvMode === 'next' && !hasAnyNext) {
    state.bcvMode = 'current';
  }

  const useNextUsd = state.bcvMode === 'next' && Number(r.nextUsdBcv) > 0;
  const useNextEur = state.bcvMode === 'next' && Number(r.nextEurBcv) > 0;
  const shownUsd = useNextUsd ? r.nextUsdBcv : r.usdBcv;
  const shownEur = useNextEur ? r.nextEurBcv : r.eurBcv;

  $('rateUsdBcv').textContent = formatRate(shownUsd);
  $('rateEurBcv').textContent = formatRate(shownEur);
  $('rateUsdtBinance').textContent = formatRate(r.usdtBinance);

  const shortNextDate = formatShortDateVe(r.nextEffectiveDate);
  const usdUnit = $('rateUsdUnit');
  const eurUnit = $('rateEurUnit');
  if (usdUnit) {
    usdUnit.textContent = useNextUsd
      ? (shortNextDate ? `Próx. ${shortNextDate}` : 'Próx. · Bs / USD')
      : 'Bs / USD';
  }
  if (eurUnit) {
    eurUnit.textContent = useNextEur
      ? (shortNextDate ? `Próx. ${shortNextDate}` : 'Próx. · Bs / EUR')
      : 'Bs / EUR';
  }
  document
    .querySelector('.rate-card[data-select-currency="USD_BCV"]')
    ?.classList.toggle('next-active', useNextUsd);
  document
    .querySelector('.rate-card[data-select-currency="EUR_BCV"]')
    ?.classList.toggle('next-active', useNextEur);

  const spread = calculateSpread(r, state.bcvMode);
  const signUsd = spread.usdtDiffBs >= 0 ? '+' : '';
  $('spreadDiffBs').textContent = `${signUsd}Bs ${formatNumber(spread.usdtDiffBs, 2)}`;
  $('spreadPercentBadge').textContent = `${signUsd}${formatNumber(spread.usdtGapPercent, 2)}%`;

  const signEur = spread.usdtEurDiffBs >= 0 ? '+' : '';
  $('spreadEurDiffBs').textContent = `${signEur}Bs ${formatNumber(spread.usdtEurDiffBs, 2)}`;
  $('spreadEurPercentBadge').textContent = `${signEur}${formatNumber(spread.usdtEurGapPercent, 2)}%`;

  const syncDot = $('syncDot');
  const syncText = $('syncStatusText');
  syncDot.classList.toggle('offline', !r.isLive);

  const timeStr = r.updatedAt
    ? new Date(r.updatedAt).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })
    : '--:--';
  syncText.textContent = r.isManualOverride
    ? `Manual · ${timeStr}`
    : `${r.isLive ? 'Ult. Act.' : 'Offline'} · ${timeStr}`;

  renderBcvNextCard();

  $('manualUsd').value = formatRate(r.usdBcv);
  $('manualEur').value = formatRate(r.eurBcv);
  $('manualUsdt').value = formatRate(r.usdtBinance);
  $('manualNextUsd').value = r.nextUsdBcv ? formatRate(r.nextUsdBcv) : '';
  if ($('manualNextEur')) {
    $('manualNextEur').value = r.nextEurBcv ? formatRate(r.nextEurBcv) : '';
  }
}

function getActiveFromCurrency() {
  return state.reverseToCurrency ? 'VES' : state.selectedCurrency;
}

function getCurrentConversion() {
  return convertAll($('amountInput').value, getActiveFromCurrency(), state.rates, {
    bcvMode: state.bcvMode,
    includeIva: state.includeIva,
    includeIgtf: state.includeIgtf
  });
}

function getPrimaryConvertedOutput(conv) {
  if (!state.reverseToCurrency) {
    return {
      label: 'Conversión a Bolívares (Bs)',
      display: `Bs ${formatNumber(conv.VES, 2)}`,
      copyValue: formatNumber(conv.VES, 2),
      unitLabel: 'Bs'
    };
  }
  const meta = CURRENCIES[state.selectedCurrency];
  const val = conv[state.selectedCurrency];
  const formatted = formatNumber(val, 2);
  const display =
    state.selectedCurrency === 'USDT_BINANCE'
      ? `${formatted} USDT`
      : `${meta.symbol}${formatted}`;
  return {
    label: `Conversión a ${meta.label}`,
    display,
    copyValue: formatted,
    unitLabel: meta.short
  };
}

function renderCalculator() {
  const conv = getCurrentConversion();
  const selMeta = CURRENCIES[state.selectedCurrency];
  const rateByCurr = {
    USD_BCV: conv.rates.usdBcv,
    EUR_BCV: conv.rates.eurBcv,
    USDT_BINANCE: conv.rates.usdtBinance
  };

  if (state.reverseToCurrency) {
    $('inputDirectionLabel').textContent = 'Monto en Bolívares (Bs)';
    $('btnFlipDirection').textContent = `⇅ Invertir a ${selMeta.short}`;
    $('inputPrefix').textContent = 'Bs';
  } else {
    $('inputDirectionLabel').textContent = `Monto en ${selMeta.label}`;
    $('btnFlipDirection').textContent = '⇅ Invertir a Bs';
    $('inputPrefix').textContent = selMeta.symbol;
  }

  const output = getPrimaryConvertedOutput(conv);
  const usingNextOnSelected =
    state.bcvMode === 'next' &&
    ((state.selectedCurrency === 'USD_BCV' && Number(state.rates.nextUsdBcv) > 0) ||
      (state.selectedCurrency === 'EUR_BCV' && Number(state.rates.nextEurBcv) > 0));
  $('outputCurrencyLabel').textContent = output.label;
  $('outputRateRef').textContent = `${usingNextOnSelected ? 'Tasa próx.' : 'Tasa'}: Bs ${formatRate(rateByCurr[state.selectedCurrency])}`;
  $('primaryResultVal').textContent = output.display;

  const equivRow = $('secondaryEquivRow');
  if (equivRow) {
    const equivs = getSecondaryEquivalents(conv, state.selectedCurrency);
    equivRow.innerHTML = equivs
      .map(
        (eq) =>
          `<button type="button" class="equiv-pill" data-copy-equiv="${escapeHtml(eq.copyValue)}" data-equiv-display="${escapeHtml(eq.display)}" title="Toca para copiar ${escapeHtml(eq.display)}"><span>${eq.label}:</span><strong>${escapeHtml(eq.display)}</strong></button>`
      )
      .join('');
  }

  const taxBox = $('taxBreakdown');
  if (conv.ivaVes > 0 || conv.igtfVes > 0) {
    const parts = [`Base: Bs ${formatNumber(conv.baseVes, 2)}`];
    if (conv.ivaVes > 0) parts.push(`IVA 16%: Bs ${formatNumber(conv.ivaVes, 2)}`);
    if (conv.igtfVes > 0) parts.push(`IGTF 3%: Bs ${formatNumber(conv.igtfVes, 2)}`);
    taxBox.textContent = parts.join(' · ');
    taxBox.hidden = false;
  } else {
    taxBox.hidden = true;
  }

  document.querySelectorAll('.rate-card').forEach((card) => {
    card.classList.toggle('selected', card.dataset.selectCurrency === state.selectedCurrency);
  });

  renderStdCalcMode();
}

/* ==================== CALCULADORA COMPLETA (PESTAÑA 2) ==================== */
const CALC_OPERATORS = new Set(['+', '−', '×', '÷']);

function renderStdCalcMode() {
  const badge = $('stdCalcModeBadge');
  const btnBs = $('btnCalcModeBs');
  const btnDivisa = $('btnCalcModeDivisa');
  if (!badge || !btnBs || !btnDivisa) return;

  const selMeta = CURRENCIES[state.selectedCurrency] || CURRENCIES.USD_BCV;
  const divisaLabel = `${selMeta.label} (${selMeta.symbol})`;
  btnDivisa.textContent = `En ${selMeta.symbol} (${selMeta.label})`;

  if (state.reverseToCurrency) {
    badge.textContent = 'Bolívares (Bs)';
    btnBs.classList.add('active');
    btnDivisa.classList.remove('active');
  } else {
    badge.textContent = divisaLabel;
    btnBs.classList.remove('active');
    btnDivisa.classList.add('active');
  }
}

function renderStdCalc() {
  const exprEl = $('stdCalcExpr');
  const mainEl = $('stdCalcDisplay');
  const previewEl = $('stdCalcPreview');
  if (!exprEl || !mainEl || !previewEl) return;

  const expr = state.stdCalc.expression;
  exprEl.textContent = state.stdCalc.lastExpression;
  mainEl.textContent = expr || '0';

  const hasOperator = /[+−×÷%()]/.test(expr);
  if (expr && hasOperator) {
    const evaluated = evaluateCalculatorExpression(expr);
    previewEl.textContent = evaluated.ok ? `= ${formatCalcNumber(evaluated.value)}` : '';
  } else {
    previewEl.textContent = '';
  }
}

function appendStdCalcToken(val) {
  let expr = state.stdCalc.expression;

  if (state.stdCalc.justEvaluated) {
    if (CALC_OPERATORS.has(val) || val === '%') {
      state.stdCalc.justEvaluated = false;
    } else {
      expr = '';
      state.stdCalc.lastExpression = '';
      state.stdCalc.justEvaluated = false;
    }
  }

  const last = expr.slice(-1);

  if (CALC_OPERATORS.has(val)) {
    if (!expr) {
      if (val === '−') {
        state.stdCalc.expression = '−';
      }
      renderStdCalc();
      return;
    }
    if (CALC_OPERATORS.has(last)) {
      state.stdCalc.expression = expr.slice(0, -1) + val;
      renderStdCalc();
      return;
    }
    if (last === '(' && val !== '−') {
      return;
    }
    state.stdCalc.expression = expr + val;
    renderStdCalc();
    return;
  }

  if (val === ',') {
    const lastSegment = expr.split(/[+−×÷()%]/).pop() || '';
    if (lastSegment.includes(',')) return;
    if (!last || CALC_OPERATORS.has(last) || last === '(') {
      state.stdCalc.expression = expr + '0,';
    } else if (last === ')' || last === '%') {
      state.stdCalc.expression = expr + '×0,';
    } else {
      state.stdCalc.expression = expr + ',';
    }
    renderStdCalc();
    return;
  }

  if (val === '%') {
    if (!expr || CALC_OPERATORS.has(last) || last === '(' || last === '%') return;
    state.stdCalc.expression = expr + '%';
    renderStdCalc();
    return;
  }

  if (val === '00' && (!expr || CALC_OPERATORS.has(last) || last === '(')) {
    state.stdCalc.expression = expr + '0';
  } else {
    state.stdCalc.expression = expr + val;
  }
  renderStdCalc();
}

function handleStdCalcAction(action) {
  let expr = state.stdCalc.expression;

  if (action === 'clear') {
    state.stdCalc.expression = '';
    state.stdCalc.lastExpression = '';
    state.stdCalc.justEvaluated = false;
    renderStdCalc();
    return;
  }

  if (action === 'backspace') {
    if (state.stdCalc.justEvaluated) {
      state.stdCalc.justEvaluated = false;
    }
    state.stdCalc.expression = expr.slice(0, -1);
    renderStdCalc();
    return;
  }

  if (action === 'paren-open') {
    if (state.stdCalc.justEvaluated) {
      expr = '';
      state.stdCalc.lastExpression = '';
      state.stdCalc.justEvaluated = false;
    }
    state.stdCalc.expression = expr + '(';
    renderStdCalc();
    return;
  }

  if (action === 'paren-close') {
    const opens = (expr.match(/\(/g) || []).length;
    const closes = (expr.match(/\)/g) || []).length;
    const last = expr.slice(-1);
    if (opens > closes && expr && !CALC_OPERATORS.has(last) && last !== '(') {
      state.stdCalc.expression = expr + ')';
      renderStdCalc();
    }
    return;
  }

  if (action === 'toggle-sign') {
    if (!expr) {
      state.stdCalc.expression = '−';
      renderStdCalc();
      return;
    }
    state.stdCalc.justEvaluated = false;
    const match = expr.match(/(.*?)([0-9,]+)$/);
    if (match) {
      const prefix = match[1];
      const num = match[2];
      if (prefix.endsWith('(−')) {
        state.stdCalc.expression = `${prefix.slice(0, -2)}${num}`;
      } else if (prefix === '−') {
        state.stdCalc.expression = num;
      } else if (!prefix) {
        state.stdCalc.expression = `−${num}`;
      } else {
        state.stdCalc.expression = `${prefix}(−${num})`;
      }
      renderStdCalc();
    }
    return;
  }

  if (action === 'equals') {
    if (!expr) return;
    const evaluated = evaluateCalculatorExpression(expr);
    if (!evaluated.ok) {
      showToast(evaluated.error || 'Expresión inválida');
      return;
    }

    const resultVal = evaluated.value;
    const formattedForDisplay = formatCalcNumber(resultVal).replace(/\./g, '').replace('-', '−');
    state.stdCalc.lastExpression = `${expr} =`;
    state.stdCalc.expression = formattedForDisplay;
    state.stdCalc.justEvaluated = true;
    renderStdCalc();

    if (resultVal < 0) {
      showToast('Resultado negativo: no se envió al Conversor');
      return;
    }

    const converterAmount = formatResultForConverter(resultVal);
    $('amountInput').value = converterAmount;
    lastAmountInputValue = converterAmount;
    renderCalculator();
    switchTab('calc');
    const unitPrefix = state.reverseToCurrency
      ? 'Bs '
      : `${(CURRENCIES[state.selectedCurrency] || CURRENCIES.USD_BCV).symbol} `;
    showToast(`${unitPrefix}${converterAmount} enviado al Conversor`);
  }
}

/* ==================== PERFILES PAGO MÓVIL ==================== */
const WHATSAPP_ICON_SVG =
  '<svg class="action-svg-icon action-svg-fill" viewBox="0 0 24 24" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.79 14.07c-.24.68-1.41 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.38-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.01-2.42.26-.29.58-.36.77-.36.19 0 .39.01.56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.15.07.14.12.31.02.5-.1.2-.15.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.59.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.3 2.33 1.44.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.2-.29.39-.24.66-.14.27.1 1.69.8 1.98.94.29.14.48.22.55.34.07.12.07.69-.17 1.37z"></path></svg>';

function initBankSelect() {
  const select = $('pmBank');
  select.innerHTML = VE_BANKS.map((b) => `<option value="${b.code}">${b.code} - ${b.name}</option>`).join('');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function exitProfileEditMode() {
  state.editingProfileId = null;
  $('profileForm')?.reset();
  if ($('pmDocPrefix')) $('pmDocPrefix').value = 'V';
  if ($('profileFormTitle')) $('profileFormTitle').textContent = 'Mis Datos de Pago Móvil';
  if ($('btnSaveProfile')) $('btnSaveProfile').textContent = 'Guardar Perfil de Pago Móvil';
}

function startProfileEditMode(profile) {
  if (!profile) return;
  const parsedDoc = splitDocId(profile.docId);
  state.editingProfileId = profile.id;
  $('pmAlias').value = profile.alias || '';
  $('pmBank').value = profile.bankCode || '0102';
  $('pmPhone').value = profile.phone || '';
  if ($('pmDocPrefix')) $('pmDocPrefix').value = parsedDoc.prefix;
  $('pmDoc').value = parsedDoc.number;
  $('pmHolder').value = profile.holder || '';
  if ($('profileFormTitle')) $('profileFormTitle').textContent = 'Editar Perfil de Pago Móvil';
  if ($('btnSaveProfile')) $('btnSaveProfile').textContent = 'Guardar cambios';
  $('profileFormCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('pmAlias')?.focus();
}

function openPmWhatsappModal(profile) {
  if (!profile) return;
  const convVes = getCurrentConversion().VES;
  const opts = buildPagoMovilShareOptions(profile, convVes, (v) => formatNumber(v, 2));

  if (!opts.hasAmount) {
    window.open(`https://wa.me/?text=${encodeURIComponent(opts.textOnly)}`, '_blank', 'noopener');
    return;
  }

  state.pendingWhatsappProfileId = profile.id;
  if ($('pmWaModalSubtitle')) {
    $('pmWaModalSubtitle').textContent = `${profile.alias} · ¿Incluir el monto del conversor?`;
  }
  if ($('pmWaPreviewBox')) {
    $('pmWaPreviewBox').textContent = opts.textOnly;
  }
  if ($('btnSendPmWaWithAmount')) {
    $('btnSendPmWaWithAmount').textContent = `Enviar con Bs ${opts.formattedBs}`;
  }
  $('pmWhatsappModal')?.classList.add('open');
}

function closePmWhatsappModal() {
  state.pendingWhatsappProfileId = null;
  $('pmWhatsappModal')?.classList.remove('open');
}

function renderProfiles() {
  const container = $('profileList');
  if (state.profiles.length === 0) {
    container.innerHTML = '<div class="empty-state">Aún no tienes perfiles guardados. Agrega el tuyo arriba para copiar tus datos en 1 toque.</div>';
    return;
  }

  const currentBs = formatNumber(getCurrentConversion().VES, 2);
  container.innerHTML = state.profiles
    .map(
      (p) => `
      <div class="profile-item${p.isDefault ? ' is-default' : ''}" data-profile-id="${p.id}">
        <div class="profile-head">
          <div class="profile-head-left">
            <button
              type="button"
              class="btn-star-default${p.isDefault ? ' active' : ''}"
              data-default-profile="${p.id}"
              title="${p.isDefault ? 'Perfil predeterminado para WhatsApp' : 'Marcar como predeterminado'}"
              aria-label="${p.isDefault ? 'Perfil predeterminado' : 'Marcar como perfil predeterminado'}"
            >${p.isDefault ? '★' : '☆'}</button>
            <strong>${escapeHtml(p.alias)}</strong>
            ${p.isDefault ? '<span class="profile-default-badge">Predeterminado</span>' : ''}
          </div>
          <div class="profile-head-actions">
            <button type="button" class="btn btn-outline btn-sm" data-edit-profile="${p.id}">Editar</button>
            <button type="button" class="btn btn-outline btn-sm" data-delete-profile="${p.id}">Eliminar</button>
          </div>
        </div>
        <div class="profile-meta">${p.bankCode} · ${escapeHtml(p.bankName)}</div>
        <div class="profile-meta">Tel: ${escapeHtml(p.phone)} · Doc: ${escapeHtml(p.docId)} ${p.holder ? `· ${escapeHtml(p.holder)}` : ''}</div>
        <div class="profile-actions-row">
          <button type="button" class="btn btn-primary btn-sm" data-copy-profile="${p.id}">Copiar + Bs ${currentBs}</button>
          <button type="button" class="btn btn-outline btn-sm" data-copy-profile-only="${p.id}">Solo datos</button>
          <button
            type="button"
            class="btn btn-outline btn-whatsapp-icon btn-profile-wa"
            data-whatsapp-profile="${p.id}"
            title="Enviar datos + Bs ${currentBs} por WhatsApp"
            aria-label="Enviar Pago Móvil por WhatsApp"
          >${WHATSAPP_ICON_SVG}</button>
        </div>
      </div>
    `
    )
    .join('');
}

/* ==================== SINCRONIZACIÓN DE TASAS ==================== */
async function syncRates(showFeedback = false, scope = 'all') {
  if (isSyncing) return;
  isSyncing = true;
  const btn = $('btnRefreshRates');
  btn.disabled = true;
  btn.textContent = '…';
  try {
    const updated = await fetchLiveRates(state.rates, globalThis.fetch, { scope });
    state.rates = updated;
    saveCachedRates(updated);
    renderRatesHeader();
    renderCalculator();
    renderProfiles();
    if (showFeedback) {
      showToast(updated.isLive ? `Tasas actualizadas (${updated.source})` : 'Sin conexión: usando caché offline');
    }
  } finally {
    isSyncing = false;
    btn.disabled = false;
    btn.textContent = '↻';
  }
}

function scheduleBcvHourlyRefresh() {
  clearTimeout(bcvHourlyTimer);
  const delay = getMsUntilNextHour(new Date()) + 1000;
  bcvHourlyTimer = setTimeout(async () => {
    if (!state.rates.isManualOverride) {
      await syncRates(false, 'bcv');
    }
    scheduleBcvHourlyRefresh();
  }, delay);
}

function startRateSchedulers() {
  clearInterval(usdtIntervalTimer);
  usdtIntervalTimer = setInterval(() => {
    if (!state.rates.isManualOverride) {
      syncRates(false, 'usdt');
    }
  }, USDT_REFRESH_INTERVAL_MS);

  scheduleBcvHourlyRefresh();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || state.rates.isManualOverride) return;
    const now = new Date();
    const needUsdt = shouldRefreshUsdt(state.rates, now);
    const needBcv = shouldRefreshBcv(state.rates, now);
    if (needUsdt && needBcv) {
      syncRates(false, 'all');
    } else if (needUsdt) {
      syncRates(false, 'usdt');
    } else if (needBcv) {
      syncRates(false, 'bcv');
    }
    scheduleBcvHourlyRefresh();
  });
}

/* ==================== ACTUALIZACIÓN WEB (SERVICE WORKER) ==================== */
async function handleCheckWebUpdate() {
  const btn = $('btnCheckWebUpdate');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Verificando versión...';
  }
  try {
    if (swRegistration) {
      await swRegistration.update();
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    showToast('Actualizando VzlaDolar...');
    setTimeout(() => window.location.reload(), 450);
  } catch {
    showToast('No se pudo verificar sin conexión');
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Actualizar versión web';
    }
  }
}

/* ==================== EVENTOS ==================== */
function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  bindSwipeNavigation();

  $('btnDismissIosBanner')?.addEventListener('click', () => {
    const banner = $('iosInstallBanner');
    if (banner) banner.hidden = true;
    try {
      localStorage.setItem(IOS_BANNER_DISMISSED_KEY, '1');
    } catch {
      // Ignorar
    }
  });

  document.querySelectorAll('[data-theme-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAppTheme(btn.dataset.themeOpt);
      showToast(`Tema activado: ${btn.title || btn.textContent.trim()}`);
    });
  });

  document.querySelectorAll('[data-text-size-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAppTextSize(btn.dataset.textSizeOpt);
      const meta = getTextSizeMeta(state.textSize);
      showToast(`Tamaño de texto: ${meta.label} (${meta.percent})`);
    });
  });

  $('btnRefreshRates').addEventListener('click', () => syncRates(true, 'all'));

  document.querySelectorAll('.rate-card').forEach((card) => {
    card.addEventListener('click', () => {
      state.selectedCurrency = card.dataset.selectCurrency;
      renderCalculator();
    });
  });

  $('btnFlipDirection').addEventListener('click', () => {
    state.reverseToCurrency = !state.reverseToCurrency;
    renderCalculator();
  });

  $('btnClearAmount').addEventListener('click', () => {
    $('amountInput').value = '';
    lastAmountInputValue = '';
    $('amountInput').focus();
    renderCalculator();
  });

  $('toggleBcvNext')?.addEventListener('click', async () => {
    let hasNext = Number(state.rates.nextUsdBcv) > 0 || Number(state.rates.nextEurBcv) > 0;
    if (!hasNext && !state.rates.isManualOverride && !isSyncing) {
      await syncRates(false, 'bcv');
      hasNext = Number(state.rates.nextUsdBcv) > 0 || Number(state.rates.nextEurBcv) > 0;
    }
    if (!hasNext) {
      showToast('El BCV aún no publica las próximas tasas; puedes cargarlas manualmente en Ajustes.');
      return;
    }

    const turningOn = state.bcvMode !== 'next';
    state.bcvMode = turningOn ? 'next' : 'current';
    if (turningOn && state.selectedCurrency === 'USDT_BINANCE') {
      state.selectedCurrency = Number(state.rates.nextUsdBcv) > 0 ? 'USD_BCV' : 'EUR_BCV';
    }

    renderRatesHeader();
    renderCalculator();
    renderProfiles();

    const shortDate = formatShortDateVe(state.rates.nextEffectiveDate);
    showToast(
      turningOn
        ? (shortDate ? `Usando Próximas Tasas BCV (${shortDate})` : 'Usando Próximas Tasas BCV')
        : 'Usando Tasas BCV vigentes'
    );
  });

  $('chipIva').addEventListener('click', () => {
    state.includeIva = !state.includeIva;
    $('chipIva').classList.toggle('active', state.includeIva);
    renderCalculator();
  });

  $('chipIgtf').addEventListener('click', () => {
    state.includeIgtf = !state.includeIgtf;
    $('chipIgtf').classList.toggle('active', state.includeIgtf);
    renderCalculator();
  });

  const amountInput = $('amountInput');
  const initialFormatted = formatAmountInput(amountInput.value, amountInput.value.length, '');
  amountInput.value = initialFormatted.value;
  lastAmountInputValue = initialFormatted.value;

  amountInput.addEventListener('input', () => {
    const { value, cursor } = formatAmountInput(
      amountInput.value,
      amountInput.selectionStart,
      lastAmountInputValue
    );
    if (amountInput.value !== value) {
      amountInput.value = value;
      if (document.activeElement === amountInput && typeof amountInput.setSelectionRange === 'function') {
        try {
          amountInput.setSelectionRange(cursor, cursor);
        } catch {
          // Ignorar
        }
      }
    }
    lastAmountInputValue = value;
    renderCalculator();
  });

  $('btnCopyConversion').addEventListener('click', () => {
    const conv = getCurrentConversion();
    const out = getPrimaryConvertedOutput(conv);
    copyText(out.copyValue, `Copiado: ${out.display}`);
  });

  $('secondaryEquivRow')?.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-copy-equiv]');
    if (!pill) return;
    copyText(pill.dataset.copyEquiv, `Copiado: ${pill.dataset.equivDisplay || pill.dataset.copyEquiv}`);
  });

  $('btnShareWhatsapp').addEventListener('click', () => {
    const conv = getCurrentConversion();
    const summary = buildShareSummary({
      amount: $('amountInput').value,
      fromCurrency: getActiveFromCurrency(),
      conversion: conv,
      rateState: state.rates,
      bcvMode: state.bcvMode,
      profile: getDefaultProfile(state.profiles)
    });
    const url = `https://wa.me/?text=${encodeURIComponent(summary)}`;
    window.open(url, '_blank', 'noopener');
  });

  const handlePadClick = (e) => {
    const btn = e.target.closest('button[data-calc-val], button[data-calc-action]');
    if (!btn) return;
    if (btn.dataset.calcVal) {
      appendStdCalcToken(btn.dataset.calcVal);
    } else if (btn.dataset.calcAction) {
      handleStdCalcAction(btn.dataset.calcAction);
    }
  };
  $('stdCalcPad')?.addEventListener('click', handlePadClick);
  $('stdCalcExtraPad')?.addEventListener('click', handlePadClick);

  $('btnCalcModeBs')?.addEventListener('click', () => {
    state.reverseToCurrency = true;
    renderCalculator();
    showToast('Operación configurada en Bolívares (Bs)');
  });
  $('btnCalcModeDivisa')?.addEventListener('click', () => {
    state.reverseToCurrency = false;
    renderCalculator();
    const selMeta = CURRENCIES[state.selectedCurrency] || CURRENCIES.USD_BCV;
    showToast(`Operación configurada en ${selMeta.label} (${selMeta.symbol})`);
  });

  document.addEventListener('keydown', (e) => {
    if ($('pmWhatsappModal')?.classList.contains('open')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePmWhatsappModal();
      }
      return;
    }
    if (state.activeTab !== 'calculator') return;
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      appendStdCalcToken(e.key);
    } else if (e.key === ',' || e.key === '.') {
      e.preventDefault();
      appendStdCalcToken(',');
    } else if (e.key === '+') {
      e.preventDefault();
      appendStdCalcToken('+');
    } else if (e.key === '-') {
      e.preventDefault();
      appendStdCalcToken('−');
    } else if (e.key === '*') {
      e.preventDefault();
      appendStdCalcToken('×');
    } else if (e.key === '/') {
      e.preventDefault();
      appendStdCalcToken('÷');
    } else if (e.key === '%') {
      e.preventDefault();
      appendStdCalcToken('%');
    } else if (e.key === '(') {
      e.preventDefault();
      handleStdCalcAction('paren-open');
    } else if (e.key === ')') {
      e.preventDefault();
      handleStdCalcAction('paren-close');
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      handleStdCalcAction('backspace');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleStdCalcAction('clear');
    } else if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault();
      handleStdCalcAction('equals');
    }
  });

  $('pmDoc')?.addEventListener('input', (e) => {
    const digitsOnly = e.target.value.replace(/\D/g, '');
    if (e.target.value !== digitsOnly) {
      e.target.value = digitsOnly;
    }
  });

  $('profileForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const docDigits = $('pmDoc').value.replace(/\D/g, '');
    if (!docDigits) {
      showToast('Ingresa el número de Cédula o RIF');
      $('pmDoc')?.focus();
      return;
    }
    const payload = {
      alias: $('pmAlias').value,
      bankCode: $('pmBank').value,
      phone: $('pmPhone').value,
      docId: buildDocId($('pmDocPrefix')?.value || 'V', docDigits),
      holder: $('pmHolder').value
    };
    if (state.editingProfileId) {
      const result = updateProfile(state.editingProfileId, payload);
      state.profiles = result.profiles;
      exitProfileEditMode();
      renderProfiles();
      showToast('Perfil de Pago Móvil actualizado');
    } else {
      const result = addProfile(payload);
      state.profiles = result.profiles;
      e.target.reset();
      if ($('pmDocPrefix')) $('pmDocPrefix').value = 'V';
      renderProfiles();
      showToast('Perfil de Pago Móvil guardado');
    }
  });

  $('profileList').addEventListener('click', (e) => {
    const starBtn = e.target.closest('[data-default-profile]');
    if (starBtn) {
      state.profiles = setDefaultProfile(starBtn.dataset.defaultProfile);
      renderProfiles();
      showToast('Perfil marcado como predeterminado ★');
      return;
    }
    const editBtn = e.target.closest('[data-edit-profile]');
    if (editBtn) {
      const p = state.profiles.find((x) => x.id === editBtn.dataset.editProfile);
      if (p) startProfileEditMode(p);
      return;
    }
    const delBtn = e.target.closest('[data-delete-profile]');
    if (delBtn) {
      if (state.editingProfileId === delBtn.dataset.deleteProfile) {
        exitProfileEditMode();
      }
      state.profiles = deleteProfile(delBtn.dataset.deleteProfile);
      renderProfiles();
      showToast('Perfil eliminado');
      return;
    }
    const waBtn = e.target.closest('[data-whatsapp-profile]');
    if (waBtn) {
      const p = state.profiles.find((x) => x.id === waBtn.dataset.whatsappProfile);
      if (p) openPmWhatsappModal(p);
      return;
    }
    const copyWithAmt = e.target.closest('[data-copy-profile]');
    if (copyWithAmt) {
      const p = state.profiles.find((x) => x.id === copyWithAmt.dataset.copyProfile);
      if (p) {
        const bs = formatNumber(getCurrentConversion().VES, 2);
        copyText(formatPagoMovilText(p, bs), `Datos + Bs ${bs} copiados`);
      }
      return;
    }
    const copyOnly = e.target.closest('[data-copy-profile-only]');
    if (copyOnly) {
      const p = state.profiles.find((x) => x.id === copyOnly.dataset.copyProfileOnly);
      if (p) copyText(formatPagoMovilText(p), 'Datos de Pago Móvil copiados');
    }
  });

  $('manualRatesForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const usd = parseAmount($('manualUsd').value);
    const eur = parseAmount($('manualEur').value);
    const usdt = parseAmount($('manualUsdt').value);
    const nextUsd = parseAmount($('manualNextUsd').value);
    const nextEur = $('manualNextEur') ? parseAmount($('manualNextEur').value) : 0;

    if (usd <= 0 || eur <= 0 || usdt <= 0) {
      showToast('Ingresa valores válidos mayores a cero.');
      return;
    }

    const nowIso = new Date().toISOString();
    state.rates = {
      ...state.rates,
      usdBcv: usd,
      eurBcv: eur,
      usdtBinance: usdt,
      nextUsdBcv: nextUsd > 0 ? nextUsd : null,
      nextEurBcv: nextEur > 0 ? nextEur : null,
      nextEffectiveDate: null,
      isManualOverride: true,
      isLive: false,
      source: 'Ajuste manual',
      updatedAt: nowIso,
      usdtUpdatedAt: nowIso,
      bcvUpdatedAt: nowIso
    };
    saveCachedRates(state.rates);
    renderRatesHeader();
    renderCalculator();
    showToast('Tasas aplicadas y guardadas offline');
  });

  $('btnClosePmWaModal')?.addEventListener('click', closePmWhatsappModal);
  $('pmWhatsappModal')?.addEventListener('click', (e) => {
    if (e.target === $('pmWhatsappModal')) closePmWhatsappModal();
  });
  $('btnSendPmWaWithAmount')?.addEventListener('click', () => {
    const p = state.profiles.find((x) => x.id === state.pendingWhatsappProfileId);
    if (!p) {
      closePmWhatsappModal();
      return;
    }
    const opts = buildPagoMovilShareOptions(p, getCurrentConversion().VES, (v) => formatNumber(v, 2));
    closePmWhatsappModal();
    window.open(`https://wa.me/?text=${encodeURIComponent(opts.textWithAmount)}`, '_blank', 'noopener');
  });
  $('btnSendPmWaOnly')?.addEventListener('click', () => {
    const p = state.profiles.find((x) => x.id === state.pendingWhatsappProfileId);
    if (!p) {
      closePmWhatsappModal();
      return;
    }
    const opts = buildPagoMovilShareOptions(p, 0);
    closePmWhatsappModal();
    window.open(`https://wa.me/?text=${encodeURIComponent(opts.textOnly)}`, '_blank', 'noopener');
  });

  $('btnRestoreLiveRates').addEventListener('click', () => syncRates(true, 'all'));
  $('btnCheckWebUpdate')?.addEventListener('click', handleCheckWebUpdate);
}

/* ==================== ARRANQUE INMEDIATO (<100ms offline-first) ==================== */
function boot() {
  setAppTheme(loadSavedTheme());
  setAppTextSize(loadSavedTextSize());
  initBankSelect();
  initIosInstallBanner();
  bindEvents();

  renderRatesHeader();
  renderCalculator();
  renderStdCalc();
  renderProfiles();

  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let swRefreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swRefreshing) return;
      swRefreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        swRegistration = reg;
        reg.update().catch(() => {});
      })
      .catch(() => {});
  }

  if (!state.rates.isManualOverride) {
    syncRates(false, 'all');
  }
  startRateSchedulers();
}

boot();
