// App wiring: state, input handling and re-render. Calculation lives in
// calc.js/ranking.js, rendering in ui.js.

import {
  AMOUNT_SLIDER, CONDITIONS_URL, DATA_URL, DEFAULTS, FALLBACK_CSV_URL, INFLATION_PRESETS, INFLATION_SLIDER, SHEETS_CSV_URL, SOURCE_CHECK_URL, TERM_CHIPS,
} from './config.js';
import { isValidInflation } from './calc.js';
// D23: «today» is the calendar date in Mongolia on every device.
import { formatDateMN, parseISODate, resolveStartDate, toISO, ulaanbaatarISO as todayISO } from './dates.js';
import { formatMNT, formatPercent, parseAmountInput, parsePercentInput } from './format.js';
import { loadDataset, validateDataset } from './data.js';
import {
  SHEETS_EXPECTED, evidenceCounts, evidenceFor, loadOptionalCSV, loadSheetsData, researcherCounts,
} from './sheets.js';
import { buildResearchDataset } from './sheetsdataset.js';
import { BENCHMARK, benchmarkRows, benchmarkSummary } from './benchmark.js';
import { evaluateDataset, resolveBankSelection } from './ranking.js';
import {
  el, renderDemoBanner, renderFeatured, renderFooterMeta, renderHeader, renderMethodology, renderNonRanked, renderRanking,
  renderConditionQuestions, renderInsight, renderTermCompare,
} from './ui.js';
import { applyConditions, conditionalQuestions, declineAll, loadConditions } from './conditions.js';
import { buildInsight } from './insight.js';
import { COMPARE_MAX, addBank, comparisonModel, removeBank, replaceBank } from './compare.js';
import { renderComparison } from './compareui.js';
import { TERM_COMPARE_HEADERS, termCompareRows, termComparison } from './termcompare.js';
import { prepareGrowthSeries, prepareRankingChart } from './chartdata.js';
import {
  renderGrowthChart, renderNetTermCharts, renderRankingChart, renderRealCharts, showError, showLoading,
} from './charts.js';
import { csvFileName, downloadCSV, rankingCSV, toCSV } from './csvexport.js';

const $ = (id) => document.getElementById(id);

const chartBoxes = () => [$('ranking-chart-box'), $('growth-chart-box')];

/** Visual only: teal fill of a range track up to the thumb (CSS var --fill). */
function syncRangeFill(slider) {
  const min = Number(slider.min);
  const max = Number(slider.max);
  const v = Number(slider.value);
  const pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
  slider.style.setProperty('--fill', `${Math.min(100, Math.max(0, pct))}%`);
}

/** Visual only: place the ₮ sign right after the typed amount, as in the approved mock-up. */
const measureCtx = document.createElement('canvas').getContext('2d');
function syncAmountUnit() {
  const input = $('amount-input');
  const unit = $('amount-unit');
  const cs = getComputedStyle(input);
  measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const textW = measureCtx.measureText(input.value).width;
  const left = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth) + textW + 8;
  unit.hidden = input.value.trim() === '';
  unit.style.left = `${Math.min(left, input.offsetWidth - 64)}px`;
}

const state = {
  dataset: null, // evaluated dataset: base + official conditions + conditionChoices
  baseDataset: null,
  conditions: null, // data/product_conditions.json (null when it cannot be read)
  conditionChoices: {}, // D24: conditional rate id → 'yes' | 'no' | 'unknown'
  compareIds: [], // D26: 2–3 banks compared side by side
  compareMessage: '',
  principal: DEFAULTS.principal,
  principalValid: true,
  months: DEFAULTS.months,
  inflationPercent: 0, // last valid scenario value; kept even while inflation is switched off
  inflationEnabled: false, // separate UI state (default off); never stored as 0%
  startDateISO: todayISO(),
  selectedBankId: null,
  selectionManual: false, // I-05: true only after the user clicks a ranked bank
  droppedBankId: null, // I-05: manual pick that left the ranking (D15 notice)
  barsAll: false, // net-income bar chart: top 5 (default) or every ranked bank
};

const BARS_TOP = 5;

// ---------------------------------------------------------------- render

function render() {
  if (!state.dataset) return;
  const today = parseISODate(todayISO());
  const start = resolveStartDate(state.startDateISO, todayISO()).date;
  const inputs = {
    principal: state.principalValid ? state.principal : 0,
    months: state.months,
    startDate: start,
    // D17: the ranking, charts, net return and final amount do not depend on inflation, so the
    // engine always receives the last valid scenario; its real metrics are only shown when enabled.
    inflation: state.inflationPercent / 100,
    today,
  };
  const result = evaluateDataset(state.dataset, inputs);
  const sel = resolveBankSelection({ bankId: state.selectedBankId, manual: state.selectionManual }, result.ranked);
  state.selectedBankId = sel.bankId;
  state.selectionManual = sel.manual;
  if (sel.dropped) state.droppedBankId = sel.dropped;
  if (state.droppedBankId && result.ranked.some((e) => e.bank.id === state.droppedBankId)) state.droppedBankId = null;
  const selected = result.ranked.find((e) => e.bank.id === state.selectedBankId) ?? null;
  const dropped = state.droppedBankId
    && (result.nonRanked.find((n) => n.bank.id === state.droppedBankId)?.bank
      ?? state.dataset.banks.find((b) => b.id === state.droppedBankId));

  const select = (bankId, { focus = true } = {}) => {
    state.selectedBankId = bankId;
    state.selectionManual = true;
    state.droppedBankId = null;
    render();
    if (focus) $('featured').focus({ preventScroll: false });
  };

  syncRangeFill($('amount-slider'));
  syncRangeFill($('inflation-slider'));
  syncAmountUnit();
  $('bars-title').textContent = `Банкуудын цэвэр орлого (₮), ${state.months} сар`;
  $('bars-demo').hidden = result.mode === 'verified';
  $('bars-demo').textContent = result.mode === 'research' ? 'Судлаач нягталсан' : 'DEMO';
  $('bars-demo').classList.toggle('badge--demo', result.mode !== 'research');
  $('bars-demo').classList.toggle('badge--teal', result.mode === 'research');
  $('nonranked-count').textContent = `(${result.nonRanked.length})`;

  const top = result.ranked[0] ?? null;
  // Leader at standard rates, named next to an unconfirmed conditional #1 (same engine, same inputs).
  const standardTop = top?.conditional?.status === 'unconfirmed'
    ? evaluateDataset(applyConditions(state.baseDataset, state.conditions, declineAll(state.conditions)), inputs).ranked[0] ?? null : null;

  renderFeatured($('featured'), selected, state, {
    conditions: state.conditions,
    standardTop,
    tiedCount: result.ranked.filter((e) => e.rank === 1).length,
    onCompare: selected ? () => toggleCompare(selected.bank.id, result.ranked) : null,
    comparing: Boolean(selected) && state.compareIds.includes(selected.bank.id),
    droppedBankName: dropped?.name ?? null,
    onFollowTop: state.selectionManual && selected && selected.rank !== 1
      ? () => { state.selectionManual = false; render(); } : null,
  });
  renderInsight($('insight'), buildInsight(selected, { inflationEnabled: state.inflationEnabled, topEntry: top }));
  renderConditionQuestions($('condition-questions'), conditionalQuestions(state.baseDataset, state.conditions, state.months),
    state.conditionChoices, (id, value) => {
      state.conditionChoices[id] = value;
      state.dataset = applyConditions(state.baseDataset, state.conditions, state.conditionChoices);
      render();
    });
  renderCompareSection(result);
  // Phase 4A: the export uses exactly this evaluated result (what is on screen).
  const exportRanking = () => downloadCSV(
    csvFileName('ranking', { mode: result.mode, months: inputs.months, today }),
    rankingCSV(result, { ...inputs, inflationEnabled: state.inflationEnabled }),
  );
  renderRanking({ head: $('ranking-head'), body: $('ranking') }, result, state, select, {
    onExport: exportRanking, compareIds: state.compareIds, onCompare: (id) => toggleCompare(id, result.ranked),
  });
  const barsToggle = $('bars-all');
  // Banks sharing the 5th place are shown together, so a tie is never cut in half.
  const topCount = result.ranked.filter((e) => e.rank <= BARS_TOP).length;
  const canExpand = result.ranked.length > topCount;
  barsToggle.hidden = !canExpand;
  barsToggle.setAttribute('aria-pressed', state.barsAll && canExpand ? 'true' : 'false');
  barsToggle.textContent = state.barsAll && canExpand ? `Эхний ${topCount}` : `Бүх банк (${result.ranked.length})`;
  const barItems = prepareRankingChart(result, state.selectedBankId, { limit: state.barsAll ? Infinity : topCount });
  // More bars need more height; the top-5 view keeps the stylesheet height.
  $('ranking-chart-box').style.height = barItems.length > BARS_TOP ? `${barItems.length * 30 + 70}px` : '';
  renderRankingChart(
    { box: $('ranking-chart-box'), canvas: $('ranking-chart'), caption: $('ranking-chart-caption') },
    barItems,
    { onSelect: select, demo: result.mode === 'demo' ? 'DEMO өгөгдөл' : result.mode === 'research' ? 'Судлаачийн нягталсан мэдээлэл' : null },
  );
  renderNonRanked($('nonranked'), result, { conditions: state.conditions });

  renderGrowthChart(
    {
      box: $('growth-chart-box'), canvas: $('growth-chart'), titleEl: $('growth-title'),
      notesEl: $('growth-notes'), captionEl: $('growth-caption'), tableEl: $('growth-table'),
    },
    selected, selected ? prepareGrowthSeries(selected) : null,
    { showInflation: state.inflationEnabled },
  );

  // Week 5 final UI: 3/6/12/24-month comparison with the same inputs; the selected bank and term are untouched.
  const compare = termComparison(state.dataset, inputs);
  const startText = formatDateMN(start);
  const exportCompare = () => downloadCSV(
    `${result.mode === 'research' ? 'RESEARCH_' : result.mode === 'demo' ? 'DEMO_' : ''}deposit-term-comparison_3-6-12-24m_${toISO(today)}.csv`,
    toCSV(TERM_COMPARE_HEADERS, termCompareRows(compare, { inflationEnabled: state.inflationEnabled, startISO: toISO(start) })),
  );
  renderTermCompare($('term-compare'), compare, { selectedMonths: state.months, startText, onExport: exportCompare });
  renderNetTermCharts($('term-compare').querySelector('.tc-charts'), compare, { selectedMonths: state.months });
  renderRealCharts($('real-summary'), compare, { enabled: state.inflationEnabled, startText });
}

// ---------------------------------------------------------------- bank comparison (D26)

const COMPARE_ERRORS = {
  duplicate: 'Энэ банкийг аль хэдийн сонгосон байна.',
  unavailable: 'Энэ банк сонгосон хугацаа, дүнд харьцуулах саналгүй байна.',
  full: `Нэг дор ${COMPARE_MAX} хүртэл банк харьцуулна. Нэгийг нь хасаад дахин нэмнэ үү.`,
};

function setCompare({ ids, error = null }) {
  state.compareIds = ids;
  state.compareMessage = error ? COMPARE_ERRORS[error] : '';
  render();
}

function toggleCompare(bankId, ranked) {
  setCompare(state.compareIds.includes(bankId)
    ? { ids: removeBank(state.compareIds, bankId) } : addBank(state.compareIds, bankId, ranked));
}

function renderCompareSection(result) {
  const { ranked } = result;
  const box = $('compare-section');
  // The section is rebuilt on every render; keyboard focus returns to the same control.
  const active = box.contains(document.activeElement) ? document.activeElement : null;
  const focusBack = active && (active.id ? `#${active.id}` : active.dataset.slot ? '.cmp-select' : '.cmp-remove');
  renderComparison(box, comparisonModel(result, state.compareIds), {
    ranked, inflationEnabled: state.inflationEnabled, conditions: state.conditions, months: state.months, message: state.compareMessage,
    actions: {
      onAdd: (id) => setCompare(addBank(state.compareIds, id, ranked)),
      onReplace: (oldId, newId) => setCompare(replaceBank(state.compareIds, oldId, newId, ranked)),
      onRemove: (id) => setCompare({ ids: removeBank(state.compareIds, id) }),
      onClear: () => setCompare({ ids: [] }),
      onSuggest: () => setCompare({ ids: ranked.slice(0, 2).map((e) => e.bank.id) }),
    },
  });
  if (focusBack) (box.querySelector(focusBack) ?? box.querySelector('select, button'))?.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- amount

function setupAmount() {
  const input = $('amount-input');
  const slider = $('amount-slider');
  Object.assign(slider, { min: AMOUNT_SLIDER.min, max: AMOUNT_SLIDER.max, step: AMOUNT_SLIDER.step });
  $('amount-min-label').textContent = formatMNT(AMOUNT_SLIDER.min);
  $('amount-max-label').textContent = formatMNT(AMOUNT_SLIDER.max);

  const syncHint = () => {
    const hint = $('amount-hint');
    const over = state.principalValid && state.principal > AMOUNT_SLIDER.max;
    hint.hidden = !over;
    hint.textContent = over ? 'Гулсагчийн дээд хязгаараас их дүн — оруулсан дүнгээр тооцоолж байна.' : '';
  };
  const showError = (msg) => {
    $('amount-error').hidden = !msg;
    $('amount-error').textContent = msg ?? '';
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };
  // I-02: with no valid amount the thumb must not keep showing the last valid value.
  // It drops to the minimum and is dimmed; dragging it still enters a valid amount.
  const syncSliderState = () => {
    if (!state.principalValid) slider.value = String(AMOUNT_SLIDER.min);
    slider.classList.toggle('range--invalid', !state.principalValid);
    if (state.principalValid) slider.removeAttribute('aria-valuetext');
    else slider.setAttribute('aria-valuetext', 'Дүн оруулаагүй эсвэл буруу');
    syncRangeFill(slider);
  };

  input.value = formatMNT(state.principal).replace(' ₮', '');
  slider.value = String(Math.min(state.principal, AMOUNT_SLIDER.max));
  syncRangeFill(slider);
  syncHint();

  input.addEventListener('input', () => {
    const { value, error } = parseAmountInput(input.value);
    if (error) {
      state.principalValid = false;
      showError(error === 'empty' ? 'Хадгаламжийн дүнгээ оруулна уу.' : 'Зөвхөн эерэг бүхэл тоо (төгрөг) оруулна уу.');
    } else {
      state.principal = value;
      state.principalValid = value > 0;
      showError(value > 0 ? null : 'Дүн 0-ээс их байх ёстой.');
      slider.value = String(Math.min(value, AMOUNT_SLIDER.max)); // thumb caps; typed value kept
    }
    syncSliderState();
    syncHint();
    render();
  });
  input.addEventListener('blur', () => {
    if (state.principalValid) input.value = formatMNT(state.principal).replace(' ₮', '');
    syncAmountUnit();
  });
  input.addEventListener('input', syncAmountUnit); // also while the value is invalid (render skips)
  window.addEventListener('resize', syncAmountUnit);
  document.fonts?.ready.then(syncAmountUnit);
  syncAmountUnit();
  slider.addEventListener('input', () => {
    state.principal = Number(slider.value);
    state.principalValid = state.principal > 0;
    input.value = formatMNT(state.principal).replace(' ₮', '');
    showError(state.principalValid ? null : 'Дүн 0-ээс их байх ёстой.');
    syncSliderState();
    syncHint();
    render();
  });
}

// ---------------------------------------------------------------- term chips

function setupTerms() {
  const group = $('term-chips');
  const chips = TERM_CHIPS.map((m) => el('button', {
    type: 'button', class: 'chip', 'aria-pressed': m === state.months ? 'true' : 'false',
    onclick: () => {
      state.months = m;
      chips.forEach((c, i) => c.setAttribute('aria-pressed', TERM_CHIPS[i] === m ? 'true' : 'false'));
      render();
    },
  }, `${m} сар`));
  group.replaceChildren(...chips);
}

// ---------------------------------------------------------------- inflation

function setupInflation(dataset) {
  const slider = $('inflation-slider');
  const input = $('inflation-input');
  Object.assign(slider, { min: INFLATION_SLIDER.min, max: INFLATION_SLIDER.max, step: INFLATION_SLIDER.step });
  $('inflation-min-label').textContent = `${INFLATION_SLIDER.min}%`.replace('-', '−');
  $('inflation-max-label').textContent = `${INFLATION_SLIDER.max}%`;
  // Place the 0% tick at its true position on the configurable range (visual only).
  const zeroPct = ((0 - INFLATION_SLIDER.min) / (INFLATION_SLIDER.max - INFLATION_SLIDER.min)) * 100;
  $('inflation-zero-label').style.left = `${zeroPct}%`;
  $('inflation-zero-label').hidden = !(zeroPct > 0 && zeroPct < 100);

  const infl = dataset.inflation ?? {};
  const defaultPct = Number.isFinite(infl.annual_percent) ? infl.annual_percent : 0;
  state.inflationPercent = defaultPct;
  const official = infl.kind === 'historical_observed';
  $('inflation-note').textContent = official
    ? `Сүүлд нийтлэгдсэн: ${formatPercent(defaultPct, { decimals: 1 })} — ҮСХ, ${infl.observed_period ?? ''}, улсын хэмжээнд, өмнөх оны мөн үеэс. Ирээдүйн таамаглал биш.`
    : `Анхдагч утга: ${defaultPct}% — жишээ хувилбар, ҮСХ-ны албан мэдээлэл биш.`;

  const presets = [
    ...INFLATION_PRESETS.map((value) => ({ value, label: `${value}%` })),
    ...(official ? [{ value: defaultPct, label: `Сүүлд нийтлэгдсэн инфляц · ${defaultPct}%`, latest: true }] : []),
  ];
  const presetButtons = presets.map(({ value, label, latest }) => ({
    value,
    button: el('button', { type: 'button', class: `chip chip--small${latest ? ' chip--wide' : ''}`, 'aria-pressed': 'false', onclick: () => {
      state.inflationPercent = value;
      slider.value = String(value);
      input.value = String(value);
      showError(null);
      sync();
      render();
    } }, label),
  }));
  $('inflation-presets').replaceChildren(...presetButtons.map((p) => p.button));

  const sync = () => {
    const v = state.inflationPercent;
    $('inflation-deflation').hidden = !(v < 0);
    const outside = v < INFLATION_SLIDER.min || v > INFLATION_SLIDER.max;
    $('inflation-hint').hidden = !outside;
    presetButtons.forEach(({ button, value }) => button.setAttribute('aria-pressed', value === v ? 'true' : 'false'));
    $('inflation-hint').textContent = outside ? 'Гулсагчийн хүрээнээс гадуурх гараар оруулсан хувилбар.' : '';
  };
  const showError = (msg) => {
    $('inflation-error').hidden = !msg;
    $('inflation-error').textContent = msg ?? '';
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };

  slider.value = String(defaultPct);
  input.value = String(defaultPct);
  sync();

  // «Инфляц тооцох» (default off): hides the controls and every inflation result.
  const toggle = $('inflation-enabled');
  toggle.checked = state.inflationEnabled;
  $('inflation-controls').hidden = !state.inflationEnabled;
  toggle.addEventListener('change', () => {
    state.inflationEnabled = toggle.checked;
    $('inflation-controls').hidden = !toggle.checked;
    syncRangeFill(slider);
    render();
  });

  slider.addEventListener('input', () => {
    state.inflationPercent = Number(slider.value);
    input.value = slider.value;
    showError(null);
    sync();
    render();
  });
  input.addEventListener('input', () => {
    const { value, error } = parsePercentInput(input.value);
    if (error || !isValidInflation(value / 100)) {
      showError('−100%-аас их бодит тоо оруулна уу. Өмнөх хүчинтэй утгаар тооцоолж байна.');
      return; // never clamp silently; keep last valid value
    }
    showError(null);
    state.inflationPercent = value;
    slider.value = String(Math.min(Math.max(value, INFLATION_SLIDER.min), INFLATION_SLIDER.max));
    sync();
    render();
  });
}

// ---------------------------------------------------------------- start date (D4)

function setupStartDate() {
  const input = $('start-date');
  const note = $('start-date-note');
  const summary = $('advanced-summary');
  input.value = state.startDateISO;

  const apply = (value) => {
    const { date, fallback } = resolveStartDate(value, todayISO());
    state.startDateISO = fallback ? todayISO() : value;
    note.hidden = !fallback;
    note.textContent = fallback ? 'Огноо хоосон эсвэл буруу тул өнөөдрийн огноогоор тооцоолж байна.' : '';
    const isToday = state.startDateISO === todayISO();
    summary.textContent = isToday ? '' : `· эхлэх огноо ${formatDateMN(date)}`;
    render();
  };

  input.addEventListener('change', () => apply(input.value));
  $('start-date-today').addEventListener('click', () => {
    input.value = todayISO();
    apply(input.value);
  });
}

// ---------------------------------------------------------------- bar chart: top 5 / all ranked banks

function setupBarsToggle() {
  $('bars-all').addEventListener('click', () => { state.barsAll = !state.barsAll; render(); });
}

// ---------------------------------------------------------------- data (D18)

/** ?csv=<published Sheets CSV link> overrides the live source for a one-off test. */
function sheetsUrlFromPage() {
  const fromQuery = new URLSearchParams(window.location.search).get('csv');
  return (fromQuery ?? SHEETS_CSV_URL).trim();
}

/**
 * Rates: Google Sheets `clean` (live) or its local fallback copy — never deposits.json rates.
 * deposits.json is the catalogue (banks, logos, tax, inflation, product conditions).
 */
async function loadResearchData() {
  const [catalog, sheets, sourceCheck, conditions] = await Promise.all([
    loadDataset(DATA_URL),
    loadSheetsData({ sheetsUrl: sheetsUrlFromPage(), fallbackUrl: FALLBACK_CSV_URL }),
    loadOptionalCSV(SOURCE_CHECK_URL),
    loadConditions(CONDITIONS_URL),
  ]);
  const dataset = buildResearchDataset(catalog, sheets);
  const evidence = evidenceFor(sheets.records, sourceCheck);
  const byCell = new Map(evidence.map((c) => [`${c.bankId}.${c.term}`, c]));
  dataset.products.forEach((p) => p.rates.forEach((r) => {
    if (r.sheets_term) r.evidence = byCell.get(`${p.bank_id}.${r.sheets_term}`) ?? null;
  }));
  const researcher = researcherCounts(evidence);
  dataset.research.researcher = researcher; // D19: shown in the header and banner
  const errors = validateDataset(dataset);
  if (errors.length) throw new Error(`Sheets-ээс үүсгэсэн өгөгдөл шалгалтад тэнцсэнгүй: ${errors.join(' ')}`);

  const benchRows = benchmarkRows(sheets.records);
  const quality = {
    source: sheets.source, url: sheets.url, error: sheets.error,
    expected: SHEETS_EXPECTED, banks: sheets.records.length, columns: sheets.head.length,
    cells: sheets.cells, numeric: sheets.numeric, empty: sheets.empty, completeness: sheets.completeness,
    duplicates: sheets.duplicates, checks: sheets.checks,
    benchRows, bench: benchmarkSummary(benchRows, SHEETS_EXPECTED.banks),
    evidence, evidenceCounts: evidenceCounts(evidence), evidenceMissing: sourceCheck == null, researcher,
    dashboardStatus: benchmarkDashboardStatus(dataset),
  };
  if (!conditions) console.warn('Бүтээгдэхүүний нөхцөлийн файл уншигдсангүй:', CONDITIONS_URL);
  console.info('Өгөгдлийн эх үүсвэр:', sheets.source === 'live' ? 'Google Sheets (live)' : 'ЛОКАЛ НӨӨЦ (fallback)', sheets.url, sheets.error ?? '');
  console.info(`CSV: ${sheets.head.length} багана, ${sheets.records.length} банк, ${sheets.numeric} тоон, ${sheets.empty.length} хоосон`,
    `· шалгалт ${sheets.checks.filter((c) => c.pass === true).length}/${sheets.checks.length}`,
    `· тулгалт ${quality.bench.matched}/${quality.bench.banks}, max ${quality.bench.maxDiff} ₮`);
  window.__DASHBOARD_DATA__ = { dataset, quality }; // inspection aid for browser tests
  return { dataset, quality, conditions };
}

/** How the dashboard engine itself treats each bank at the benchmark scenario (12 сар, 10 сая ₮). */
function benchmarkDashboardStatus(dataset) {
  const res = evaluateDataset(dataset, {
    principal: BENCHMARK.principal, months: BENCHMARK.months,
    startDate: parseISODate(todayISO()), inflation: 0, today: parseISODate(todayISO()),
  });
  const map = new Map();
  res.ranked.forEach((e) => map.set(e.bank.id, `Эрэмбэ №${e.rank} · цэвэр хүү ${formatMNT(e.offer.totalNetInterest)}${e.flags.illustrative ? ' (ACT/365 жишээ)' : ''}`));
  res.nonRanked.forEach((n) => map.set(n.bank.id, `Эрэмбэд ороогүй: ${n.reasons[0] ?? ''}`));
  return map;
}

// ---------------------------------------------------------------- boot

async function init() {
  setupTerms();
  setupAmount();
  setupStartDate();
  showLoading(chartBoxes());
  try {
    const { dataset, quality, conditions } = await loadResearchData();
    state.baseDataset = dataset;
    state.conditions = conditions;
    state.dataset = applyConditions(dataset, conditions, state.conditionChoices);
    const today = parseISODate(todayISO());
    setupInflation(dataset);
    renderHeader($('header-meta'), dataset, { today });
    renderDemoBanner($('demo-banner'), dataset, { today, conditions });
    renderMethodology($('methodology'), dataset);
    renderFooterMeta($('site-footer-meta'), dataset);
    // Week 5 final UI: the data-quality panel is no longer shown; its checks still run (console,
    // window.__DASHBOARD_DATA__.quality) and renderQuality() stays available in ui.js.
    void quality;
    render();
    setupBarsToggle();
  } catch (err) {
    const box = $('load-error');
    box.hidden = false;
    box.textContent = err.message;
    const failed = (title) => el('div', { class: 'empty-state', role: 'alert' },
      el('strong', { text: 'Өгөгдөл ачаалж чадсангүй' }), `${title}: ${err.message}`);
    $('featured').replaceChildren(el('h2', { id: 'featured-title', class: 'panel__title', text: 'Сонгосон банк' }), failed('Тооцоо'));
    $('term-compare').replaceChildren(el('h2', { id: 'term-compare-title', text: 'Хадгаламжийн хугацааны нэгдсэн харьцуулалт' }), failed('Харьцуулалт'));
    showError(chartBoxes(), err.message);
  }
}

init();
