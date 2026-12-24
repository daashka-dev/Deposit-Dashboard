// Browser-only test suite (D3). Imports the same modules the app uses.
// Numbering follows CALCULATION_RULES.md "Minimum tests".

import { computeOffer, matchTerm, resolveConvention, isValidInflation } from '../js/calc.js';
import { TERM_CHIPS } from '../js/config.js';
import { evaluateDataset, freshness, netReturnOf, resolveBankSelection, resolveSelection } from '../js/ranking.js';
import { addDays, addMonthsClamp, diffDays, makeDate, parseISODate, resolveStartDate, toISO } from '../js/dates.js';
import { formatMNT, formatPercentFromFraction, parseAmountInput, roundHalfAwayFromZero } from '../js/format.js';
import { validateDataset } from '../js/data.js';
import { termCandidates } from '../js/calc.js';
import {
  prepareGrowthSeries, prepareRankingChart, prepareRateMatrix,
} from '../js/chartdata.js';
import { renderFeatured, renderMatrix, renderNonRanked, renderRanking } from '../js/ui.js';
import { growthTicks } from '../js/charts.js';
import { BANK_LOGOS, bankLogo, bankLogoUrl, bankMonogram } from '../js/banklogos.js';
import {
  BOM, RANKING_HEADERS, csvBlob, csvField, csvFileName, matrixCSV, matrixHeaders, rankingCSV, toCSV,
} from '../js/csvexport.js';
import { parserSelfTest } from '../js/csv.js';
import { checkSheetsTable, evidenceCounts, evidenceFor, loadSheetsData, rateValue, recordsFromText, researcherCounts } from '../js/sheets.js';
import { buildResearchDataset, isMappedTerm } from '../js/sheetsdataset.js';
import { benchmarkRows, benchmarkSummary } from '../js/benchmark.js';
import { COMPARE_TERMS, REAL_ZERO_TOLERANCE, TERM_COMPARE_HEADERS, classifyReal, termCompareRows, termComparison } from '../js/termcompare.js';
import { renderTermCompare } from '../js/ui.js';
import { REAL_BAR_PX, REAL_ROW_PX, realAxis, renderRealCharts } from '../js/charts.js';
import { INFLATION_PRESETS } from '../js/config.js';
import { formatDateTimeUB, ulaanbaatarISO } from '../js/dates.js';
import { freshnessLevel } from '../js/freshness.js';
import { applyConditions, conditionRows, conditionalQuestions, declineAll, exceedsInsurance, loadConditions } from '../js/conditions.js';
import { buildInsight } from '../js/insight.js';
import { addBank, comparisonModel, comparisonRows, removeBank, replaceBank } from '../js/compare.js';
import { renderComparison } from '../js/compareui.js';
import { renderConditionQuestions, renderDemoBanner, renderHeader, renderInsight } from '../js/ui.js';

// ---------------------------------------------------------------- harness

const results = [];
function test(name, fn) {
  try { fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, message: e.message }); }
}
function eq(actual, expected, label = '') {
  if (actual !== expected) throw new Error(`${label} хүлээсэн ${JSON.stringify(expected)}, гарсан ${JSON.stringify(actual)}`);
}
function close(actual, expected, tol, label = '') {
  if (!(Math.abs(actual - expected) <= tol)) throw new Error(`${label} хүлээсэн ≈${expected} (±${tol}), гарсан ${actual}`);
}
function ok(cond, label) { if (!cond) throw new Error(label); }
function throws(fn, label) {
  try { fn(); } catch { return; }
  throw new Error(`${label}: алдаа шидэх ёстой байсан`);
}

// ---------------------------------------------------------------- fixtures

const SRC = 'https://example.test/official';
const D = (iso) => parseISODate(iso);
const TODAY = D('2026-11-11');

function rate(value, unit, annual, extra = {}) {
  return { source_term_value: value, source_term_unit: unit, annual_percent: annual, verification_status: 'verified', observed_at: '2026-11-10', ...extra };
}
function product(overrides = {}) {
  return {
    id: 'p', bank_id: 'b', name: 'Test product', currency: 'MNT', interest_type: 'simple', channel: 'any',
    customer_restriction: null, min_principal_mnt: null, max_principal_mnt: null,
    day_count_convention: 'month_fraction', day_count_source_url: SRC,
    payout_frequency: 'at_maturity', payment_schedule_rule: null,
    source_url: SRC, verification_status: 'verified', exclusion_reason: null,
    rates: [rate(12, 'months', 14)],
    ...overrides,
  };
}
function offerFor(prod, { principal, months, start = '2026-01-01', q = 0 }) {
  const match = matchTerm(prod.rates, months, principal);
  if (match.status !== 'ok') throw new Error(`match: ${match.status}`);
  return computeOffer({ principal, match, product: prod, startDate: D(start), q });
}
function dataset(products, { mode = 'verified', banks } = {}) {
  return {
    schema_version: 1, dataset_status: mode,
    banks: banks ?? [...new Set(products.map((p) => p.bank_id))].map((id) => ({ id, name: `Банк ${id}` })),
    products,
  };
}
const inputs = (o = {}) => ({ principal: 22_000_000, months: 12, startDate: D('2026-01-01'), inflation: 0.129, today: TODAY, ...o });

// ---------------------------------------------------------------- tests

test('1. 22 сая / 12 сар / 14% / 10% татвар / 12.9% инфляци', () => {
  const o = offerFor(product(), { principal: 22_000_000, months: 12, q: 0.129 });
  close(o.grossInterest, 3_080_000, 1e-6, 'gross');
  close(o.tax, 308_000, 1e-6, 'tax');
  close(o.totalNetInterest, 2_772_000, 1e-6, 'net');
  close(o.amountPaidAtMaturity, 24_772_000, 1e-6, 'maturity');
  close(o.todayValue, 21_941_541.19, 0.01, 'today value');
  close(o.realGainLoss, -58_458.81, 0.01, 'real gain');
  close(o.realReturn, -0.0026572, 1e-6, 'real return');
  eq(formatMNT(o.todayValue), '21,941,541 ₮', 'display today');
  eq(formatMNT(o.realGainLoss), '−58,459 ₮', 'display gain');
  eq(formatPercentFromFraction(o.realReturn), '−0.27%', 'display %');
});

test('2. 10 сая / 6 сар / 12% сарын хувь', () => {
  const o = offerFor(product({ rates: [rate(6, 'months', 12)] }), { principal: 10_000_000, months: 6 });
  close(o.grossInterest, 600_000, 1e-6, 'gross');
  close(o.tax, 60_000, 1e-6, 'tax');
  close(o.totalNetInterest, 540_000, 1e-6, 'net');
});

test('3. Инфляци цэвэр өгөөжөөс их бол бодит өгөөж сөрөг', () => {
  const o = offerFor(product({ rates: [rate(12, 'months', 5)] }), { principal: 10_000_000, months: 12, q: 0.10 });
  ok(o.realReturn < 0 && o.realGainLoss < 0, 'бодит өгөөж сөрөг байх ёстой');
});

test('4. Зарлагдаагүй 9 сарыг interpolation хийхгүй', () => {
  const p = product({ rates: [rate(6, 'months', 10), rate(12, 'months', 12)] });
  eq(matchTerm(p.rates, 9, 1_000_000).status, 'no_term');
  const r = evaluateDataset(dataset([p]), inputs({ months: 9 }));
  eq(r.ranked.length, 0, 'ranked');
  eq(r.nonRanked[0].category, 'no_product', 'category');
});

test('5. Доод дүн оруулсан дүнгээс их бол хасна', () => {
  const r = evaluateDataset(dataset([product({ min_principal_mnt: 50_000_000 })]), inputs());
  eq(r.ranked.length, 0);
  eq(r.nonRanked[0].category, 'conditions');
});

test('6. 365 өдөр ба 12 сар, өндөр жил', () => {
  const act365 = { day_count_convention: 'ACT/365' };
  const days = offerFor(product({ ...act365, rates: [rate(365, 'days', 10)] }), { principal: 1_000_000, months: 12, start: '2028-01-01' });
  eq(toISO(days.maturityDate), '2028-12-31', '365d maturity');
  eq(days.eligibleDays, 365);
  close(days.grossInterest, 100_000, 1e-6, '365d gross');
  const months = offerFor(product({ ...act365, rates: [rate(12, 'months', 10)] }), { principal: 1_000_000, months: 12, start: '2028-01-01' });
  eq(toISO(months.maturityDate), '2029-01-01', '12m maturity');
  eq(months.eligibleDays, 366);
  close(months.grossInterest, 100_000 * 366 / 365, 1e-6, '12m ACT/365 gross');
  const actAct = offerFor(product({ day_count_convention: 'ACT/ACT', rates: [rate(12, 'months', 10)] }), { principal: 1_000_000, months: 12, start: '2028-01-01' });
  close(actAct.grossInterest, 100_000, 1e-6, 'ACT/ACT gross');
  const nonLeap = offerFor(product({ ...act365, rates: [rate(12, 'months', 10)] }), { principal: 1_000_000, months: 12, start: '2026-01-01' });
  eq(nonLeap.eligibleDays, 365, 'non-leap days');
});

test('7. Инфляци өөрчлөгдөхөд бодит үзүүлэлт өөрчлөгдөнө, эрэмбийн нөхцөл өөрчлөгдөхгүй', () => {
  const ds = dataset([product({ bank_id: 'a' }), product({ id: 'p2', bank_id: 'b', min_principal_mnt: 50_000_000 })]);
  const lo = evaluateDataset(ds, inputs({ inflation: 0.05 }));
  const hi = evaluateDataset(ds, inputs({ inflation: 0.20 }));
  eq(lo.ranked.map((e) => e.bank.id).join(), hi.ranked.map((e) => e.bank.id).join(), 'ranked set');
  ok(lo.ranked[0].offer.realReturn > hi.ranked[0].offer.realReturn, 'real return changes');
});

test('8. Verified горимд эх сурвалжгүй эсвэл demo санал эрэмбэд орохгүй', () => {
  const ds = dataset([
    product({ bank_id: 'a', verification_status: 'demo' }),
    product({ id: 'p2', bank_id: 'b', source_url: null }),
    product({ id: 'p3', bank_id: 'c' }),
  ]);
  const r = evaluateDataset(ds, inputs());
  eq(r.ranked.map((e) => e.bank.id).join(), 'c');
  eq(r.nonRanked.length, 2);
});

test('9. Сонгосон банк шаардлага хангахаа больвол #1 руу шилжинэ', () => {
  const ds = dataset([product({ bank_id: 'a', rates: [rate(12, 'months', 15)] }),
    product({ id: 'p2', bank_id: 'b', rates: [rate(12, 'months', 12)], min_principal_mnt: 30_000_000 })]);
  const big = evaluateDataset(ds, inputs({ principal: 40_000_000 }));
  eq(resolveSelection('b', big.ranked), 'b', 'still eligible');
  const small = evaluateDataset(ds, inputs({ principal: 10_000_000 }));
  eq(resolveSelection('b', small.ranked), 'a', 'reset to #1');
  eq(resolveSelection('b', []), null, 'empty');
});

test('10. D1: 365 өдөр → 12 сар mapped; 12 сар exact; хоёулаа бол exact', () => {
  eq(matchTerm([rate(365, 'days', 12)], 12, 1).match_type, 'mapped');
  eq(matchTerm([rate(12, 'months', 12)], 12, 1).match_type, 'exact');
  const both = matchTerm([rate(365, 'days', 13), rate(12, 'months', 12)], 12, 1);
  eq(both.match_type, 'exact', 'exact wins');
  eq(both.rate.annual_percent, 12);
});

test('11. D1: ойролцоо хугацаа руу шилжихгүй; интервал', () => {
  const only60 = [rate(60, 'days', 8)];
  eq(matchTerm(only60, 1, 1).status, 'no_term', 'chip 1');
  eq(matchTerm(only60, 3, 1).status, 'no_term', 'chip 3');
  const iv = [rate(null, 'day_interval', 9.5, { interval: { min: 91, max: 180 } })];
  eq(matchTerm(iv, 6, 1).match_type, 'mapped', 'interval inclusive');
  const ivExcl = [rate(null, 'day_interval', 9.5, { interval: { min: 91, max: 180, max_inclusive: false } })];
  eq(matchTerm(ivExcl, 6, 1).status, 'no_term', 'interval exclusive');
});

test('12. D2: demo горимд demo санал эрэмбэлэгдэнэ, verified-тэй холилдохгүй', () => {
  const ds = dataset([product({ bank_id: 'a', verification_status: 'demo', rates: [rate(12, 'months', 14, { verification_status: 'demo' })] }),
    product({ id: 'p2', bank_id: 'b' })], { mode: 'demo' });
  const r = evaluateDataset(ds, inputs());
  eq(r.ranked.map((e) => e.bank.id).join(), 'a');
  ok(r.ranked[0].flags.demo, 'demo flag');
  eq(r.nonRanked[0].bank.id, 'b');
});

test('13. D4: эхлэх огноо', () => {
  const fb = resolveStartDate('', '2026-11-11');
  ok(fb.fallback && toISO(fb.date) === '2026-11-11', 'empty → today');
  ok(resolveStartDate('2026-02-30', '2026-11-11').fallback, 'invalid → today');
  const given = resolveStartDate('2027-03-01', '2026-11-11');
  ok(!given.fallback && toISO(given.date) === '2027-03-01', 'valid date');
  const ds = dataset([product({ bank_id: 'a' }), product({ id: 'p2', bank_id: 'b', rates: [rate(365, 'days', 13)] })]);
  const r1 = evaluateDataset(ds, inputs({ startDate: D('2026-01-01') }));
  const r2 = evaluateDataset(ds, inputs({ startDate: D('2027-06-15') }));
  eq(r1.ranked.map((e) => e.bank.id).sort().join(), r2.ranked.map((e) => e.bank.id).sort().join(), 'membership');
  ok(r1.ranked[0].offer.maturityDate.getTime() !== r2.ranked[0].offer.maturityDate.getTime(), 'maturity changes');
});

test('14. D5: тодорхойгүй арга → ACT/365 жишээ; баталгаатай ACT/366', () => {
  eq(resolveConvention({ day_count_convention: 'unknown' }).calc_status, 'illustrative');
  eq(resolveConvention({ day_count_convention: 'ACT/366', day_count_source_url: null }).calc_status, 'illustrative', 'no source');
  const p = product({ day_count_convention: 'ACT/366', rates: [rate(365, 'days', 10)] });
  const o = offerFor(p, { principal: 1_000_000, months: 12 });
  eq(o.calc_status, 'bank_convention');
  close(o.grossInterest, 1_000_000 * 0.1 * 365 / 366, 1e-6, 'ACT/366');
  const u = offerFor(product({ day_count_convention: 'unknown', rates: [rate(365, 'days', 10)] }), { principal: 1_000_000, months: 12 });
  eq(u.calc_status, 'illustrative');
  eq(u.convention, 'ACT/365');
});

test('15. D6: сар бүр хүү олгох', () => {
  const p = product({ payout_frequency: 'monthly', rates: [rate(12, 'months', 12)] });
  const o = offerFor(p, { principal: 12_000_000, months: 12 });
  eq(o.payments.length, 12, 'payments');
  o.payments.forEach((x) => close(x.net, 108_000, 1e-6, 'net per month'));
  close(o.interimNetInterest, 1_188_000, 1e-6, 'interim');
  close(o.finalNetInterest, 108_000, 1e-6, 'final');
  close(o.totalNetInterest, 1_296_000, 1e-6, 'total net');
  close(o.amountPaidAtMaturity, 12_108_000, 1e-6, 'paid at maturity');
  close(o.totalNominalProceeds, 13_296_000, 1e-6, 'nominal proceeds');
});

test('16. D6/D7: q=0 үед тэнцүү; q>0 үед сар бүрийнх өндөр', () => {
  const monthly = product({ payout_frequency: 'monthly' });
  const atMat = product();
  const m0 = offerFor(monthly, { principal: 12_000_000, months: 12, q: 0 });
  const a0 = offerFor(atMat, { principal: 12_000_000, months: 12, q: 0 });
  close(m0.todayValue, a0.todayValue, 1e-6, 'q=0');
  const m1 = offerFor(monthly, { principal: 12_000_000, months: 12, q: 0.1 });
  const a1 = offerFor(atMat, { principal: 12_000_000, months: 12, q: 0.1 });
  ok(m1.todayValue > a1.todayValue, 'monthly higher with inflation');
});

test('17. D7: 18 сар T=1.5; 545 өдөр T=545/365', () => {
  eq(offerFor(product({ rates: [rate(18, 'months', 12)] }), { principal: 1e6, months: 18 }).T, 1.5);
  const d = offerFor(product({ day_count_convention: 'ACT/365', rates: [rate(545, 'days', 12)] }), { principal: 1e6, months: 18 });
  close(d.T, 545 / 365, 1e-12, 'days T');
});

test('18. D8: дефляци ба буруу инфляци', () => {
  const o = offerFor(product({ rates: [rate(12, 'months', 12)] }), { principal: 10_000_000, months: 12, q: -0.02 });
  close(o.amountPaidAtMaturity, 11_080_000, 1e-6, 'maturity');
  close(o.todayValue, 11_306_122.45, 0.01, 'today');
  close(o.realGainLoss, 1_306_122.45, 0.01, 'gain');
  eq(formatPercentFromFraction(o.realReturn), '13.06%');
  ok(!isValidInflation(-1) && !isValidInflation(NaN) && !isValidInflation(Infinity), 'invalid domain');
  throws(() => offerFor(product(), { principal: 1e6, months: 12, q: -1 }), 'q = -100%');
});

test('19. D10: бүхэлчлэлийн хил', () => {
  const cases = [[0.5, 1], [1.5, 2], [2.5, 3], [-0.5, -1], [-2.5, -3], [1_234_567.5, 1_234_568],
    [0.49999999999999994, 0], [21_941_541.19, 21_941_541], [-58_458.81, -58_459], [-0.4, 0]];
  for (const [x, want] of cases) eq(roundHalfAwayFromZero(x), want, `round(${x})`);
  eq(formatPercentFromFraction(-0.002657), '−0.27%', 'percent');
  eq(formatPercentFromFraction(0.00125), '0.13%', 'percent half');
  eq(formatMNT(-0.4), '0 ₮', 'no negative zero');
});

test('20. D10: ±1 ₮ зөрүү, дотоод утга бүхэлчлэгдэхгүй', () => {
  const o = offerFor(product({ rates: [rate(12, 'months', 10)] }), { principal: 1_000_005, months: 12 });
  eq(formatMNT(o.grossInterest), '100,001 ₮', 'gross');
  eq(formatMNT(o.tax), '10,000 ₮', 'tax');
  eq(formatMNT(o.totalNetInterest), '90,000 ₮', 'net');
  ok(!Number.isInteger(o.grossInterest), 'internal unrounded');
});

test('21. D9: тусгай бүлгийн бүтээгдэхүүн хасагдана', () => {
  const r = evaluateDataset(dataset([product({ customer_restriction: 'Тэтгэвэр авагч' })]), inputs());
  eq(r.ranked.length, 0);
  ok(r.nonRanked[0].reasons[0].includes('Тусгай бүлэгт зориулсан'), 'reason text');
});

test('22. D11: 30 хоногийн босго', () => {
  ok(freshness(toISO(addDays(TODAY, -31)), TODAY).stale, '31 days stale');
  ok(!freshness(toISO(addDays(TODAY, -30)), TODAY).stale, '30 days fresh');
  const u = freshness(null, TODAY);
  ok(u.stale && u.unknown, 'unknown');
});

// ---------------------------------------------------------------- extra

test('Нэмэлт: нийлмэл хүүтэй бүтээгдэхүүн хасагдана', () => {
  const r = evaluateDataset(dataset([product({ interest_type: 'compound' })]), inputs());
  eq(r.nonRanked[0].category, 'conditions', 'P2-D: шаардлага хангахгүй');
});

test('Нэмэлт: дүн 0 үед хуурамч ялагчгүй', () => {
  const r = evaluateDataset(dataset([product()]), inputs({ principal: 0 }));
  eq(r.ranked.length, 0);
  throws(() => offerFor(product(), { principal: 0, months: 12 }), 'P = 0');
});

test('Нэмэлт: дүн оруулах талбарын задлал', () => {
  eq(parseAmountInput('22,000,000').value, 22_000_000);
  eq(parseAmountInput('22 000 000 ₮').value, 22_000_000);
  eq(parseAmountInput('abc').error, 'invalid');
  eq(parseAmountInput('-5').error, 'invalid');
  eq(parseAmountInput('').error, 'empty');
});

test('Нэмэлт: сарын сүүл (түр дүрэм)', () => {
  eq(toISO(addMonthsClamp(makeDate(2026, 1, 31), 1)), '2026-02-28');
  eq(toISO(addMonthsClamp(makeDate(2028, 1, 31), 1)), '2028-02-29');
  eq(toISO(addMonthsClamp(makeDate(2026, 11, 30), 3)), '2027-02-28');
});

test('Нэмэлт: dataset бүтцийн шалгалт', () => {
  eq(validateDataset(dataset([product()])).length, 0, 'valid');
  ok(validateDataset({ schema_version: 2 }).length > 0, 'invalid');
});

// ---------------------------------------------------------------- Phase 2 engine extensions

const monIv = (min, max, annual, minIncl = true, extra = {}) => ({
  source_term_unit: 'month_interval', interval: { min, max, min_inclusive: minIncl, max_inclusive: true },
  annual_percent: annual, verification_status: 'verified', observed_at: '2026-11-10', ...extra,
});
const M_RATES = [monIv(1, 2, 8.0), monIv(2, 3, 8.5, false), monIv(11, 12, 12.0, false), monIv(12, 18, 12.5, false)];

test('P2-1. Сарын интервал: (2,3] → 3 сар; [1,2] → 1 сар; 12 нь (12,18]-д орохгүй', () => {
  const m3 = matchTerm(M_RATES, 3, 1e6);
  eq(m3.rate.annual_percent, 8.5, '3 сар'); eq(m3.match_type, 'month_range', 'type'); eq(m3.term_basis, 'months', 'basis');
  eq(matchTerm(M_RATES, 1, 1e6).rate.annual_percent, 8.0, '1 сар');
  eq(matchTerm(M_RATES, 12, 1e6).rate.annual_percent, 12.0, '12 сар');
  eq(matchTerm(M_RATES, 18, 1e6).rate.annual_percent, 12.5, '18 сар');
  eq(matchTerm(M_RATES, 24, 1e6).status, 'no_term', '24 сар интервалаас гадуур');
  eq(matchTerm(M_RATES, 6, 1e6).status, 'no_term', 'зарлаагүй 6 сар');
});

test('P2-2. Яг сарын хүү интервалаас түрүүлнэ; интервал нь өдөр рүү хөрвөхгүй (T = m/12)', () => {
  const rates = [rate(12, 'months', 11), monIv(10, 12, 13)];
  eq(matchTerm(rates, 12, 1e6).rate.annual_percent, 11, 'exact first');
  const p = product({ rates: [monIv(3, 6, 11)], day_count_convention: 'unknown', day_count_source_url: null });
  const o = offerFor(p, { principal: 10_000_000, months: 6 });
  eq(o.T, 0.5, 'T'); eq(toISO(o.maturityDate), '2026-07-01', 'maturity');
});

const BONUS = [
  { min_amount_mnt: 20_000_000, max_amount_mnt: 49_999_999, bonus_percent: 0.15 },
  { min_amount_mnt: 50_000_000, max_amount_mnt: 99_999_999, bonus_percent: 0.30 },
  { min_amount_mnt: 100_000_000, max_amount_mnt: null, bonus_percent: 0.5 },
];

test('P2-3. Дүнгийн шатлалын нэмэгдэл: хил дээрх утгууд', () => {
  const p = product({ amount_bonus_tiers: BONUS });
  const R = (principal) => evaluateDataset(dataset([p]), inputs({ principal })).ranked[0].offer.annualPercent;
  eq(R(19_999_999), 14, '< 20 сая');
  close(R(20_000_000), 14.15, 1e-12, '20 сая');
  close(R(49_999_999), 14.15, 1e-12, '49,999,999');
  close(R(50_000_000), 14.30, 1e-12, '50 сая');
  close(R(100_000_000), 14.5, 1e-12, '100 сая');
});

test('P2-4. Нэмэгдэлтэй тооцоо: 22 сая × 14.15% × 12/12; туг ба үндсэн хүү хадгалагдана', () => {
  const r = evaluateDataset(dataset([product({ amount_bonus_tiers: BONUS })]), inputs());
  const e = r.ranked[0];
  close(e.offer.grossInterest, 22_000_000 * 0.1415, 1e-6, 'gross');
  eq(e.offer.baseAnnualPercent, 14, 'base'); eq(e.offer.bonusPercent, 0.15, 'bonus');
  ok(e.flags.amountBonus, 'amountBonus flag');
  const plain = evaluateDataset(dataset([product()]), inputs()).ranked[0];
  ok(!plain.flags.amountBonus && plain.offer.bonusPercent === 0, 'нэмэгдэлгүй');
});

test('P2-5. Хугацааны түвшний needs_verification: эрэмбэд орохгүй, шалтгаан тайлбартай', () => {
  const p = product({ rates: [rate(1, 'months', 10.5, { verification_status: 'needs_verification', status_note: '«10.50% хүртэл»' }), monIv(3, 6, 11)] });
  const r1 = evaluateDataset(dataset([p]), inputs({ months: 1 }));
  eq(r1.ranked.length, 0, 'ranked');
  ok(r1.nonRanked[0].reasons[0].includes('«10.50% хүртэл»'), 'note shown');
  eq(evaluateDataset(dataset([p]), inputs({ months: 3 })).ranked.length, 1, '3 сар эрэмбэлэгдэнэ');
});

test('P2-6. Шалгалт: интервалын хүүд interval.min заавал', () => {
  const bad = product({ rates: [{ source_term_unit: 'month_interval', annual_percent: 10 }] });
  ok(validateDataset(dataset([bad])).length > 0, 'missing interval rejected');
  eq(validateDataset(dataset([product({ rates: [monIv(3, 6, 11)], amount_bonus_tiers: BONUS })])).length, 0, 'valid');
  ok(validateDataset(dataset([product({ amount_bonus_tiers: [{ bonus_percent: 'x' }] })])).length > 0, 'bad tiers');
});

// ---------------------------------------------------------------- Phase 3: charts, matrix, selection

function twoBankDataset() {
  return dataset([
    product({ id: 'pa', bank_id: 'a', rates: [rate(3, 'months', 9), rate(12, 'months', 14)] }),
    product({ id: 'pb', bank_id: 'b', min_principal_mnt: 20_000_000, rates: [rate(365, 'days', 15), rate(30, 'days', 8)] }),
    product({ id: 'pc', bank_id: 'c', verification_status: 'needs_verification', rates: [rate(12, 'months', 20)] }),
    product({ id: 'pd', bank_id: 'd', verification_status: 'excluded', exclusion_reason: 'compound_interest', interest_type: 'compound', rates: [rate(12, 'months', 18)] }),
  ], { banks: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: `Банк ${id}` })) });
}

test('P3-1. Эрэмбийн график (D17): цэвэр өгөөжөөр, эхний 5, инфляцаас үл хамаарна, #1 ба сонгосон банк', () => {
  const ds = twoBankDataset();
  const loss = evaluateDataset(ds, inputs({ inflation: 0.20 }));
  const items = prepareRankingChart(loss, 'a');
  eq(items.map((i) => i.bankId).join(','), loss.ranked.map((e) => e.bank.id).join(','), 'эрэмбийн дараалал');
  eq(items.length, 2, 'зөвхөн эрэмбэлэгдсэн банк (c, d, e орохгүй)');
  ok(items.every((i) => i.sign === 'positive' && i.netReturnPercent > 0), 'цэвэр өгөөж эерэг (20% инфляцид ч)');
  eq(items.filter((i) => i.isTop).length, 1, 'нэг #1');
  eq(items[0].bankId, 'b', '#1 = b (15%)');
  eq(items.find((i) => i.isSelected).bankId, 'a', 'сонгосон банк a; #1 өөрчлөгдөхгүй');
  const low = prepareRankingChart(evaluateDataset(ds, inputs({ inflation: 0.02 })), null);
  eq(JSON.stringify(low.map((i) => [i.bankId, i.netReturnPercent])), JSON.stringify(items.map((i) => [i.bankId, i.netReturnPercent])), 'инфляц өөрчлөгдөхөд баганы утга ижил');
  const e0 = loss.ranked[0];
  close(items[0].netReturnPercent, e0.offer.totalNetInterest / e0.offer.principal * 100, 1e-12, 'бүхэлчлэлгүй утга = цэвэр хүү ÷ үндсэн');
  eq(prepareRankingChart(loss, null, { limit: 1 }).length, 1, 'limit');
});

/** Ranked entry of one bank at every month chip (null = not ranked at that term). */
const atEveryChip = (ds, bankId, extra = {}) => TERM_CHIPS.map((months) => (
  evaluateDataset(ds, inputs({ ...extra, months })).ranked.find((e) => e.bank.id === bankId) ?? null));

test('P3-2. Бүх хугацааны товч: зарлаагүй хугацаа эрэмбэд орохгүй (интерполяцгүй), ≈ тааруулсан тэмдэг, баталгаажаагүй/хассан банк орохгүй', () => {
  const ds = twoBankDataset();
  eq(atEveryChip(ds, 'a').map((e) => (e ? e.offer.annualPercent : null)).join(','), ',9,,,14,,', 'a: 3, 12 сар л');
  const b = atEveryChip(ds, 'b');
  eq(b[4].match.match_type, 'mapped', 'b 12 сар = 365 өдөр → mapped');
  eq(b[4].sourceTerm, '365 өдөр', 'анхны нэгж хадгалагдана');
  eq(b[4].match.termDays, 365, 'D1 өдөр');
  eq(b[1], null, 'b 3 сар (90 өдөр) зарлаагүй → null');
  for (const id of ['c', 'd', 'e']) ok(atEveryChip(ds, id).every((e) => e === null), `${id}: баталгаажаагүй, хассан, мэдээлэлгүй банк орохгүй`);
  ok(atEveryChip(ds, 'b', { principal: 1_000_000 }).every((e) => e === null), 'доод дүнгээс бага бол b орохгүй');
});

test('P3-4. Өсөлтийн график (хугацааны эцэст): үндсэн дүн тогтмол, загварчилсан хуримтлал, эцсийн утга самбартай тэнцүү', () => {
  const ds = dataset([product({ rates: [rate(12, 'months', 14)] })]);
  const entry = evaluateDataset(ds, inputs({ startDate: D('2026-01-31'), inflation: 0.129 })).ranked[0];
  const g = prepareGrowthSeries(entry);
  const o = entry.offer;
  ok(g.points.every((p) => p.principal === 22_000_000), 'үндсэн дүн тогтмол');
  ok(g.points.slice(0, -1).every((p) => p.paidCumulative === 0), 'эцсээс өмнө олгосон хүү 0');
  ok(g.points.slice(1, -1).every((p) => p.modelled && p.accruedUnpaid > 0), 'завсрын цэг = загварчилсан');
  eq(g.interimPayments, 0, 'завсрын олголтгүй');
  eq(g.final.paidCumulative, o.totalNetInterest, 'эцэст авсан хүү = нийт цэвэр хүү');
  eq(g.final.nominal, o.totalNominalProceeds, 'эцсийн нэрлэсэн = Нийт нэрлэсэн орлого');
  close(g.final.purchasingPower, o.todayValue, 1e-6, 'эцсийн худалдан авах чадвар = самбар');
  ok(g.points.every((p, i) => i === 0 || p.nominal >= g.points[i - 1].nominal), 'нэрлэсэн утга буурахгүй');
  eq(g.points[1].date.toISOString().slice(0, 10), '2026-02-28', 'сарын сүүлийн дүрэм (D15)');
});

test('P3-5. Өсөлтийн график (сар бүр): олгосон хүү тусдаа, үндсэн дүнд нэмэгдэхгүй, нийлмэлгүй', () => {
  const prod = product({ payout_frequency: 'monthly', rates: [rate(12, 'months', 12)] });
  const ds = dataset([prod]);
  const entry = evaluateDataset(ds, inputs({ principal: 12_000_000, inflation: 0.05 })).ranked[0];
  const g = prepareGrowthSeries(entry);
  eq(g.interimPayments, 11, '11 завсрын олголт + эцсийн 1');
  ok(g.points.every((p) => p.principal === 12_000_000), 'үндсэн дүн тогтмол 12 сая');
  const payments = g.points.filter((p) => p.isPayment);
  eq(payments.length, 12, '12 олголтын цэг');
  payments.forEach((p, i) => close(p.paidCumulative, 108_000 * (i + 1), 1e-6, `олголт ${i + 1}`));
  ok(payments.every((p) => p.accruedUnpaid === 0), 'олголтын өдөр хуримтлал 0');
  close(g.final.nominal, 13_296_000, 1e-6, 'нийт нэрлэсэн = P + Σ цэвэр хүү (нийлмэлгүй)');
  close(g.final.purchasingPower, entry.offer.todayValue, 1e-6, 'урсгал бүрийг өөрийн огноогоор');
  ok(g.points.every((p) => p.nominal <= 12_000_000 + p.paidCumulative + 108_000 + 1e-6), 'хүү дахин хадгаламжид орохгүй');
});

test('P3-6. Хүүгийн хүснэгт: бүх банк, анхны нэгж, ≈ зөвхөн D1 сард, төлөв ялгагдана', () => {
  const ds = twoBankDataset();
  ds.products[0].rates.push(rate(60, 'days', 7.5));
  ds.products[0].rates[0].verification_status = 'needs_verification';
  const m = prepareRateMatrix(ds);
  eq(m.months.length, 24, '1–24 сар');
  eq(new Set(m.rows.map((r) => r.bank.id)).size, 5, 'бүх банк (бүтээгдэхүүнгүй e орно)');
  const a = m.rows.find((r) => r.bank.id === 'a');
  eq(a.cells[2].state, 'unverified', 'a 3 сар баталгаажаагүй');
  eq(a.cells[11].state, 'verified', 'a 12 сар баталгаажсан');
  eq(a.state, 'partial', 'мөр: хэсэгчлэн');
  eq(a.cells[1].state, 'absent', '60 өдөр → 2 сар руу хөрвөхгүй');
  eq(a.otherTerms.map((t) => t.label).join(), '60 өдөр', '60 өдөр анхны нэгжээр');
  const b = m.rows.find((r) => r.bank.id === 'b');
  eq(`${b.cells[11].matchType}|${b.cells[11].sourceTerm}|${b.cells[11].minPercent}`, 'mapped|365 өдөр|15', 'b 12 сар ≈ 365 өдөр');
  eq(b.cells[0].matchType, 'mapped', '30 өдөр → 1 сар (D1)');
  eq(b.cells[12].state, 'absent', '13 сар D1 хүснэгтэд байхгүй');
  eq(m.rows.find((r) => r.bank.id === 'c').cells[11].state, 'unverified', 'c needs_verification');
  eq(m.rows.find((r) => r.bank.id === 'd').cells[11].state, 'excluded', 'd хасагдсан');
  ok(m.rows.find((r) => r.bank.id === 'e').cells.every((c) => c.state === 'absent'), 'e мэдээлэлгүй');
  eq(termCandidates([rate(60, 'days', 7)], 2), null, 'termCandidates: 2 сар ≠ 60 өдөр');
});

test('P3-7. Сонгосон банк: сонголт → өсөлтийн график тухайн банкных; шаардлага хангахаа больвол #1 руу шилжинэ', () => {
  const ds = twoBankDataset();
  let r = evaluateDataset(ds, inputs({ principal: 22_000_000 }));
  let sel = resolveSelection('a', r.ranked);
  let entry = r.ranked.find((e) => e.bank.id === sel);
  eq(prepareGrowthSeries(entry).final.nominal, entry.offer.totalNominalProceeds, 'a-ийн өсөлт');
  eq(prepareRankingChart(r, sel).find((i) => i.isSelected).bankId, 'a', 'графикт a сонгогдсон');
  eq(prepareRankingChart(r, sel)[0].isTop && prepareRankingChart(r, sel)[0].bankId, 'b', '#1 b хэвээр');
  sel = resolveSelection('b', r.ranked);
  r = evaluateDataset(ds, inputs({ principal: 5_000_000 }));
  sel = resolveSelection(sel, r.ranked);
  eq(sel, 'a', 'b доод дүнгээс бага → a (#1)');
  entry = r.ranked.find((e) => e.bank.id === sel);
  eq(prepareGrowthSeries(entry).points[0].principal, 5_000_000, 'өсөлт шинэ дүнгээр');
  const none = evaluateDataset(ds, inputs({ principal: 0 }));
  eq(resolveSelection(sel, none.ranked), null, 'санал алга → хоосон төлөв');
  eq(prepareRankingChart(none, null).length, 0, 'хоосон график');
});

test('P3-8. Хүснэгтийн DOM: бүх банк, ≈ тэмдэг, «саналгүй» текст, зөвхөн https холбоос', () => {
  const ds = twoBankDataset();
  ds.products[1].source_url = 'javascript:alert(1)';
  const box = document.createElement('section');
  renderMatrix(box, prepareRateMatrix(ds), { months: 12 });
  eq(box.querySelectorAll('tbody tr').length, 5, '5 мөр');
  ok(box.querySelector('th.is-current')?.textContent.startsWith('12'), 'сонгосон хугацааны багана');
  ok([...box.querySelectorAll('.mx-tag')].some((t) => t.textContent === '≈ 365 өдөр'), '≈ тэмдэг текстээр');
  ok([...box.querySelectorAll('.sr-only')].some((t) => t.textContent === 'саналгүй'), 'хоосон нүд уншигдана');
  ok([...box.querySelectorAll('a')].every((a) => a.protocol === 'https:' || a.protocol === 'http:'), 'аюултай холбоос үүсэхгүй');
  ok(box.textContent.includes('Хасагдсан — нийлмэл хүүтэй'), 'хассан шалтгаан');
});


// ---------------------------------------------------------------- CSV export (Phase 4A)

/** Minimal RFC 4180 parser for the tests (handles quotes, "" and CRLF). */
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 1; }
    else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}
function csvTable(text) {
  const [headers, ...rows] = parseCSV(text.replace(/^﻿/, ''));
  const get = (row, h) => {
    const i = headers.indexOf(h);
    if (i < 0) throw new Error(`багана алга: ${h}`);
    return row[i];
  };
  return { headers, rows, get };
}
const shownMNT = (v) => String(roundHalfAwayFromZero(v));
const shownPct = (f) => String(Number(formatPercentFromFraction(f).replace('%', '').replace('−', '-')));

test('CSV-1. Талбарын кодчилол: BOM, CRLF, ишлэл, томьёоны халдлагаас хамгаалалт', () => {
  eq(toCSV(['a', 'b'], [[1, 'x']]), '﻿a,b\r\n1,x\r\n', 'BOM + CRLF');
  eq(BOM, '﻿', 'BOM тэмдэгт');
  eq(csvField('a,b'), '"a,b"', 'таслал');
  eq(csvField('say "hi"'), '"say ""hi"""', 'давхар ишлэл');
  eq(csvField('мөр\nшилжилт'), '"мөр\nшилжилт"', 'мөр шилжилт');
  eq(csvField('=SUM(A1)'), "'=SUM(A1)", 'томьёо =');
  eq(csvField('@cmd'), "'@cmd", 'томьёо @');
  eq(csvField('-cmd'), "'-cmd", 'томьёо -');
  eq(csvField('-0.71'), '-0.71', 'сөрөг тоо хэвээр');
  eq(csvField(-0.71), '-0.71', 'тоон утга');
  eq(`${csvField(null)}|${csvField(NaN)}|${csvField(true)}|${csvField(false)}`, '||тийм|үгүй', 'хоосон, NaN, логик');
  eq(csvField('ХААН банк'), 'ХААН банк', 'кирилл ишлэлгүй');
  const back = parseCSV(toCSV(['h'], [['a,"b"\r\nc']]).slice(1));
  eq(back[1][0], 'a,"b"\r\nc', 'буцааж уншихад ижил');
});

test('CSV-2. Эрэмбийн CSV: дэлгэцийн тооцоотой яг ижил, банк бүр нэг удаа, эх сурвалж/огноо/төлөв', () => {
  const ds = twoBankDataset();
  const inp = inputs();
  const result = evaluateDataset(ds, inp);
  const order = result.ranked.map((e) => e.bank.id).join();
  const t = csvTable(rankingCSV(result, inp));
  eq(result.ranked.map((e) => e.bank.id).join(), order, 'экспорт эрэмбийг өөрчлөхгүй');
  eq(t.headers.join('|'), RANKING_HEADERS.join('|'), 'гарчиг');
  eq(t.rows.length, 5, '5 банк');
  ok(t.rows.every((r) => r.length === RANKING_HEADERS.length), 'мөр бүр ижил баганатай');
  eq(t.rows.map((r) => t.get(r, 'Банкны ID')).join(), 'b,a,c,d,e', 'эрэмбэлэгдсэн → эрэмбэд ороогүй');
  result.ranked.forEach((e, i) => {
    const r = t.rows[i];
    const o = e.offer;
    eq(t.get(r, 'Эрэмбэ'), String(e.rank), `${e.bank.id} эрэмбэ`);
    eq(t.get(r, 'Хүү татвараас өмнө (₮)'), shownMNT(o.grossInterest), `${e.bank.id} gross`);
    eq(t.get(r, 'Хүүгийн татвар 10% (₮)'), shownMNT(o.tax), `${e.bank.id} tax`);
    eq(t.get(r, 'Нийт цэвэр хүү (₮)'), shownMNT(o.totalNetInterest), `${e.bank.id} net`);
    eq(t.get(r, 'Нийт нэрлэсэн орлого (₮)'), shownMNT(o.totalNominalProceeds), `${e.bank.id} proceeds`);
    eq(t.get(r, 'Өнөөгийн худалдан авах чадвар (₮)'), shownMNT(o.todayValue), `${e.bank.id} today value`);
    eq(t.get(r, 'Бодит ашиг / алдагдал (₮)'), shownMNT(o.realGainLoss), `${e.bank.id} real gain`);
    eq(t.get(r, 'Бодит өгөөж, хугацааны нийт (%)'), shownPct(o.realReturn), `${e.bank.id} real %`);
    eq(t.get(r, 'Эх сурвалж (URL)'), SRC, `${e.bank.id} url`);
    eq(t.get(r, 'Ажигласан огноо'), '2026-11-10', `${e.bank.id} огноо`);
    eq(t.get(r, 'Баталгаажуулалтын төлөв'), 'verified (баталгаажсан)', `${e.bank.id} төлөв`);
  });
  const b = t.rows[0];
  ok(t.get(b, 'Хугацаа тааруулалт').startsWith('≈ тааруулсан'), 'b ≈ тааруулсан');
  ok(t.get(b, 'Тэмдэглэгээ').includes('365 өдөр → 12 сар'), 'b тэмдэглэгээ');
  eq(t.get(b, 'Банкны зарласан хугацаа'), '365 өдөр', 'b зарласан хугацаа анхны нэгжээр');
  eq(t.get(b, 'Хугацааны явцад авах хүү (₮)'), '0', 'хугацааны эцэст олгох → явцад 0');
  eq(t.get(t.rows[2], 'Эрэмбийн төлөв'), 'Баталгаажаагүй / мэдээлэл дутуу', 'c');
  eq(t.get(t.rows[3], 'Эрэмбийн төлөв'), 'Шаардлага хангахгүй', 'd');
  ok(t.get(t.rows[3], 'Шалтгаан').includes('Нийлмэл'), 'd шалтгаан');
  eq(t.get(t.rows[3], 'Нийт цэвэр хүү (₮)'), '', 'эрэмбэд ороогүй банкинд зохиомол тоо байхгүй');
  eq(t.get(t.rows[4], 'Банк'), 'Банк e', 'бүтээгдэхүүнгүй банк орно');
  ok(t.rows.every((r) => t.get(r, 'Хадгаламжийн дүн (₮)') === '22000000' && t.get(r, 'Сонгосон хугацаа (сар)') === '12'
    && t.get(r, 'Инфляцийн сценари (%)') === '12.9' && t.get(r, 'Эхлэх огноо') === '2026-01-01'), 'сценарийн багана');

  const evil = twoBankDataset();
  evil.banks[0].name = '=HYPERLINK("http://x")';
  ok(rankingCSV(evaluateDataset(evil, inp), inp).includes(`"'=HYPERLINK(""http://x"")"`), 'томьёо идэвхжихгүй');

  const demo = dataset([product({ verification_status: 'demo', rates: [rate(12, 'months', 14, { verification_status: 'demo' })] })], { mode: 'demo' });
  const dt = csvTable(rankingCSV(evaluateDataset(demo, inp), inp));
  ok(dt.rows.every((r) => dt.get(r, 'Өгөгдлийн горим') === 'DEMO') && dt.get(dt.rows[0], 'Эрэмбийн төлөв') === 'Эрэмбэлэгдсэн (DEMO)', 'DEMO мөр бүрт');
  eq(csvFileName('ranking', { mode: 'demo', months: 12, today: TODAY }), 'DEMO_deposit-ranking_12m_2026-11-11.csv', 'DEMO файлын нэр');
  eq(csvFileName('matrix', { mode: 'verified', today: TODAY }), 'deposit-rate-matrix_1-24m_2026-11-11.csv', 'хүснэгтийн файлын нэр');
});

test('CSV-3. Хүүгийн хүснэгтийн CSV: 1–24 сар, нүд бүрийн төлөв, ≈ ба саналгүй текстээр, анхны нэгж', () => {
  const ds = twoBankDataset();
  ds.products[0].rates.push(rate(60, 'days', 7.5));
  ds.products[0].verified_at = '2026-09-01';
  const m = prepareRateMatrix(ds);
  const t = csvTable(matrixCSV(m, TODAY));
  eq(t.headers.length, 9 + 48 + 6, 'баганын тоо');
  eq(t.headers.join('|'), matrixHeaders(m.months).join('|'), 'гарчиг');
  eq(t.rows.length, 5, '5 мөр');
  ok(t.rows.every((r) => r.length === t.headers.length), 'мөр бүр ижил баганатай');
  const row = (id) => t.rows.find((r) => t.get(r, 'Банкны ID') === id);
  eq(t.get(row('a'), '12 сар хүү (%)'), '14', 'a 12 сар');
  ok(t.get(row('a'), '12 сар төлөв').startsWith('баталгаажсан; зарласан: 12 сар'), 'a 12 сар төлөв');
  eq(t.get(row('a'), '2 сар хүү (%)'), '', '60 өдөр → 2 сар руу хөрвөхгүй');
  eq(t.get(row('a'), '2 сар төлөв'), 'саналгүй', 'саналгүй текстээр');
  eq(t.get(row('a'), 'Бусад зарласан хугацаа (анхны нэгжээр)'), '60 өдөр: 7.50%', '60 өдөр анхны нэгжээр');
  eq(`${t.get(row('a'), 'Шалгасан огноо')}|${t.get(row('a'), 'Хуучирсан (>30 хоног)')}`, '2026-09-01|тийм', 'D11 хуучирсан');
  eq(t.get(row('b'), '12 сар хүү (%)'), '15', 'b 12 сар');
  ok(t.get(row('b'), '12 сар төлөв').includes('≈ тааруулсан: банк «365 өдөр» (D1: 12 сар = 365 өдөр)'), 'b ≈');
  eq(t.get(row('b'), '13 сар төлөв'), 'саналгүй', '13 сар D1-д байхгүй');
  ok(t.get(row('c'), '12 сар төлөв').startsWith('баталгаажаагүй'), 'c баталгаажаагүй');
  eq(`${t.get(row('d'), 'Мөрийн төлөв')}|${t.get(row('d'), 'Хассан шалтгаан')}`, 'Хасагдсан|нийлмэл хүүтэй', 'd хассан');
  ok(t.get(row('d'), '12 сар төлөв').startsWith('хасагдсан'), 'd нүд хасагдсан');
  eq(t.get(row('e'), 'Бүтээгдэхүүн'), 'Бүтээгдэхүүн оруулаагүй', 'e');
  eq(t.get(row('a'), 'Эх сурвалж (URL)'), SRC, 'эх сурвалж');
});


// ---------------------------------------------------------------- Phase 4B

test('D16-1. month_fraction: завсрын хуримтлал сараар (k/m); төлбөр ба эцсийн дүн өөрчлөгдөхгүй', () => {
  const ds = dataset([product({ rates: [rate(12, 'months', 14)] })]);
  const entry = evaluateDataset(ds, inputs({ startDate: D('2026-01-31'), inflation: 0.129 })).ranked[0];
  const o = entry.offer;
  eq(o.convention, 'month_fraction', 'арга');
  const g = prepareGrowthSeries(entry);
  const at = (k) => g.points.find((p) => p.date.getTime() === addMonthsClamp(D('2026-01-31'), k).getTime());
  close(at(1).accruedUnpaid, 2_772_000 / 12, 1e-6, '1 сар = 231,000 (өдрөөр бол 2,772,000×28/365 биш)');
  close(at(6).accruedUnpaid, 1_386_000, 1e-6, '6 сар = хагас');
  close(at(11).accruedUnpaid, 2_772_000 * 11 / 12, 1e-6, '11 сар');
  ok(g.points.slice(1, -1).every((p) => p.modelled && p.paidCumulative === 0), 'загварчилсан, олгоогүй');
  eq(o.payments.length, 1, 'нэг олголт');
  close(o.totalNetInterest, 2_772_000, 1e-6, 'эцсийн цэвэр хүү хэвээр');
  eq(g.final.nominal, o.totalNominalProceeds, 'эцсийн нэрлэсэн');
  close(g.final.purchasingPower, o.todayValue, 1e-6, 'эцсийн худалдан авах чадвар');

  const monthly = dataset([product({ payout_frequency: 'monthly', rates: [rate(12, 'months', 12)] })]);
  const em = evaluateDataset(monthly, inputs({ principal: 12_000_000, inflation: 0.05 })).ranked[0];
  const gm = prepareGrowthSeries(em);
  ok(gm.points.every((p) => p.accruedUnpaid === 0), 'сар бүр олгох: сарын цэгт хуримтлал 0');
  gm.points.filter((p) => p.isPayment).forEach((p, i) => close(p.paidCumulative, 108_000 * (i + 1), 1e-6, `олголт ${i + 1}`));
});

test('D16-2. ACT/365: завсрын хуримтлал хоногоор (өмнөхтэй ижил) — өдрөөр ба сараар зарласан хугацаа', () => {
  const dayProd = product({ day_count_convention: 'unknown', rates: [rate(365, 'days', 14)] });
  const e1 = evaluateDataset(dataset([dayProd]), inputs({ startDate: D('2026-11-11'), inflation: 0.134 })).ranked[0];
  eq(`${e1.offer.convention}|${e1.offer.calc_status}`, 'ACT/365|illustrative', 'жишээ ACT/365');
  const g1 = prepareGrowthSeries(e1);
  const p1 = g1.points.find((p) => toISO(p.date) === '2026-12-11');
  close(p1.accruedUnpaid, 2_772_000 * 30 / 365, 1e-6, '30 хоног');
  eq(g1.final.nominal, e1.offer.totalNominalProceeds, 'эцсийн дүн');

  const monthProd = product({ day_count_convention: 'unknown', rates: [rate(6, 'months', 9.8)] });
  const e2 = evaluateDataset(dataset([monthProd]), inputs({ months: 6, startDate: D('2026-11-11'), inflation: 0.134 })).ranked[0];
  const g2 = prepareGrowthSeries(e2);
  eq(e2.offer.eligibleDays, 181, '181 хоног');
  const p2 = g2.points.find((p) => toISO(p.date) === '2027-02-11');
  close(p2.accruedUnpaid, e2.offer.totalNetInterest * 92 / 181, 1e-6, 'ACT/365: 92/181 хоног (сараар биш)');
  close(g2.final.purchasingPower, e2.offer.todayValue, 1e-6, 'эцсийн утга');
});

test('D16-3. 30/360 ба ACT/366: тухайн аргын жилийн хувиар', () => {
  const p360 = product({ day_count_convention: '30/360', rates: [rate(12, 'months', 12)] });
  const e = evaluateDataset(dataset([p360]), inputs({ principal: 12_000_000, startDate: D('2026-01-15'), inflation: 0 })).ranked[0];
  eq(e.offer.convention, '30/360', 'арга');
  const g = prepareGrowthSeries(e);
  const feb = g.points.find((p) => toISO(p.date) === '2026-02-15');
  close(feb.accruedUnpaid, e.offer.totalNetInterest / 12, 1e-6, '30/360: 1 сар = 1/12');
  eq(g.final.nominal, e.offer.totalNominalProceeds, 'эцсийн дүн');
  const p366 = product({ day_count_convention: 'ACT/366', rates: [rate(12, 'months', 12)] });
  const e6 = evaluateDataset(dataset([p366]), inputs({ principal: 12_000_000, startDate: D('2026-01-15'), inflation: 0 })).ranked[0];
  const g6 = prepareGrowthSeries(e6);
  const f6 = g6.points.find((p) => toISO(p.date) === '2026-02-15');
  close(f6.accruedUnpaid, e6.offer.totalNetInterest * 31 / 365, 1e-6, 'ACT/366: хоногийн харьцаа');
});

// ---------------------------------------------------------------- bank logos

test('LOGO-1. Лого банкны ID-аар холбогдоно (нэрээр биш); мэдэгдээгүй ID → текст орлуулга', () => {
  const khan = bankLogo({ id: 'khan', name: 'ХААН банк' }, { size: 40, eager: true });
  const img = khan.querySelector('img');
  ok(img && img.getAttribute('src').endsWith('/assets/banks/khan.svg'), 'khan.svg');
  eq(img.alt, 'Лого: ХААН банк', 'alt текст');
  eq(`${img.width}x${img.height}|${img.loading}`, '40x40|eager', 'хэмжээ, ачаалалт');
  ok(khan.classList.contains('bank-logo--40'), '40px анги');
  const lazy = bankLogo({ id: 'golomt', name: 'Голомт банк' }, { size: 24 }).querySelector('img');
  eq(lazy.loading, 'lazy', 'жижиг лого lazy');
  const sameName = bankLogo({ id: 'unknown-id', name: 'ХААН банк' }, { size: 24 });
  ok(!sameName.querySelector('img') && sameName.classList.contains('bank-logo--fallback'), 'ижил нэртэй ч өөр ID → лого авахгүй');
  eq(sameName.textContent, 'Х', 'монограм');
  eq(bankLogoUrl('toString'), null, 'прототипийн нэр лого болохгүй');
  eq(bankMonogram('Худалдаа хөгжлийн банк'), 'ХХ', 'монограм 2 үсэг');
  eq(bankMonogram('ХасБанк'), 'Х', 'монограм 1 үг');
  eq(bankMonogram('М банк'), 'М', '«банк» үгийг алгасна');
});

test('LOGO-2. Хүснэгт ба эрэмбэд ороогүй хэсэгт мөр бүр зөв банкны логотой', () => {
  const ds = twoBankDataset();
  const box = document.createElement('section');
  renderMatrix(box, prepareRateMatrix(ds), { months: 12 });
  const rows = [...box.querySelectorAll('tbody tr')];
  ok(rows.every((tr) => tr.querySelector('th.mx-bank .bank-logo--20')), 'хүснэгт: 20px лого');
  ok(rows.every((tr, i) => tr.querySelector('.bank-logo').dataset.bankId === prepareRateMatrix(ds).rows[i].bank.id), 'мөрийн банк = логоны ID');
  const nr = document.createElement('section');
  renderNonRanked(nr, evaluateDataset(ds, inputs()));
  const items = [...nr.querySelectorAll('li')];
  ok(items.length === 3 && items.every((li) => li.querySelector('.bank-logo--24')), 'эрэмбэд ороогүй: 24px лого');
});

async function logoAssetCheck() {
  const name = 'LOGO-3. 12 банк бүгд хадгалагдсан албан логотой; файл бүр ачаалагдаж, зураг болж уншигдана; эвдэрвэл текст орлуулга';
  try {
    const data = await fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json());
    eq(data.banks.filter((b) => BANK_LOGOS[b.id]).length, 12, '12 банк логотой');
    eq(Object.keys(BANK_LOGOS).filter((id) => !data.banks.some((b) => b.id === id)).length, 0, 'илүү лого байхгүй');
    for (const b of data.banks) {
      const url = bankLogoUrl(b.id);
      ok(new URL(url).origin === location.origin, `${b.id}: дотоод файл`);
      const img = new Image();
      // load/error events (img.decode() can stall in a background tab)
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error(`${b.id}: зураг уншигдсангүй`));
        img.src = url;
      });
      ok(img.naturalWidth >= 32 && img.naturalHeight >= 32, `${b.id}: хамгийн багадаа 32px`);
    }
    const box = bankLogo({ id: 'khan', name: 'ХААН банк' }, { size: 24, eager: true });
    const failed = new Promise((resolve) => box.querySelector('img').addEventListener('error', () => setTimeout(resolve, 0)));
    box.querySelector('img').src = new URL('../assets/banks/__missing__.png', location.href).href;
    await failed;
    ok(!box.querySelector('img') && box.textContent === 'Х' && box.title === 'ХААН банк', 'эвдэрсэн зураг → монограм');
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: e.message });
  }
}

// ---------------------------------------------------------------- verified dataset check (async)

async function verifiedDatasetCheck() {
  const name = 'P2-7. Баталгаажсан өгөгдөл: бүтэц, 12 банк, статус, эрэмбэ';
  try {
    const data = await fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json());
    eq(validateDataset(data).length, 0, 'valid');
    eq(data.dataset_status, 'verified', 'status');
    eq(data.banks.length, 12, 'banks');
    eq(data.inflation.kind, 'historical_observed', 'inflation kind');
    ok(data.products.every((p) => p.verification_status !== 'demo'), 'no demo product');
    ok(data.products.every((p) => p.source_url && p.verified_at), 'source + date on every product');
    ok(data.products.every((p) => p.rates.every((r) => r.observed_at)), 'observed_at on every rate');
    const today = D('2026-11-11');
    for (const months of [1, 3, 6, 9, 12, 18, 24]) {
      const r = evaluateDataset(data, inputs({ months, today, startDate: today, inflation: 0.134 }));
      eq(r.ranked.length + r.nonRanked.length, 12, `${months} сар: банк бүр нэг удаа`);
      ok(r.ranked.every((e) => e.product.verification_status === 'verified' && e.rate.verification_status === 'verified'), `${months} сар: зөвхөн verified`);
      ok(r.ranked.every((e) => e.flags.illustrative), `${months} сар: ACT/365 жишээ шошготой`);
    }
    const r12 = evaluateDataset(data, inputs({ today, startDate: today, inflation: 0.134 }));
    const nonIds = r12.nonRanked.map((n) => n.bank.id).sort().join(',');
    eq(nonIds, 'bogd,chinggis,nibank,transbank,xac', '12 сар: эрэмбэд ороогүй');
    const cat = (id) => r12.nonRanked.find((n) => n.bank.id === id).category;
    eq(`${cat('xac')},${cat('chinggis')},${cat('transbank')}`, 'conditions,conditions,conditions', 'P2-D: хасагдсан / улирлын олголт → шаардлага хангахгүй');
    eq(`${cat('bogd')},${cat('nibank')}`, 'missing,missing', 'P2-D: баталгаажаагүй');
    const tdb = r12.ranked.find((e) => e.bank.id === 'tdb');
    eq(tdb.product.channel, 'online', 'ХХБ онлайн санал сонгогдсон');
    const m = r12.ranked.find((e) => e.bank.id === 'mbank');
    close(m.offer.annualPercent, 12.15, 1e-12, 'М банк 22 сая: 12.0 + 0.15');
    const r6 = evaluateDataset(data, inputs({ months: 6, today, startDate: today, inflation: 0.134 }));
    eq(r6.ranked.find((e) => e.bank.id === 'transbank').offer.annualPercent, 11, 'Тээвэр 6 сар 11.00%');
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: e.message });
  }
  await verifiedPhase3Check();
}

async function verifiedPhase3Check() {
  const name = 'P3-9. Баталгаажсан өгөгдөл: хүүгийн хүснэгт ба бүх хугацааны эрэмбэ (12 банк, төлөв, анхны нэгж, улирлын хүү эрэмбэгүй)';
  try {
    const data = await fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json());
    const m = prepareRateMatrix(data);
    eq(new Set(m.rows.map((r) => r.bank.id)).size, 12, '12 банк');
    eq(m.rows.length, 14, '14 мөр (ХХБ, Тээвэр 2 бүтээгдэхүүн)');
    const row = (pid) => m.rows.find((r) => r.product?.id === pid);
    const khan = row('khan-ordinary');
    eq(`${khan.cells[11].state}|${khan.cells[11].matchType}|${khan.cells[11].sourceTerm}|${khan.cells[11].minPercent}`, 'verified|mapped|365 өдөр|12', 'ХААН 12 сар ≈ 365 өдөр');
    eq(khan.cells[8].matchType, 'exact', 'ХААН 9 сар яг');
    eq(khan.cells[1].state, 'absent', 'ХААН 2 сар — 60 өдрийг сар руу хөрвүүлэхгүй');
    ok(khan.otherTerms.some((t) => t.label === '60 өдөр' && t.percent === 7.8), 'ХААН 60 өдөр анхны нэгжээр');
    eq(row('state-ordinary').cells[11].sourceTerm, '365–539 өдөр', 'Төрийн 12 сар интервал');
    eq(row('tdb-ordinary-branch').otherTerms.map((t) => t.label).join(), '36 сар', 'ХХБ 36 сар хүснэгтээс гадуур');
    eq(row('mbank-ordinary').cells[2].matchType, 'month_range', 'М банк 3 сар интервал');
    eq(row('mbank-ordinary').cells[2].minPercent, 8.5, 'М банк 3 сар үндсэн 8.5% (нэмэгдэлгүй)');
    ok(row('transbank-ordinary-long').cells.slice(11).every((c) => c.state === 'verified'), 'Тээвэр 12–24 сар баталгаажсан (улирлын олголт, эрэмбэгүй)');
    eq(row('transbank-ordinary-short').cells[0].state, 'unverified', 'Тээвэр 1 сар баталгаажаагүй');
    eq(row('nibank-ordinary').cells[11].state, 'unverified', 'ҮХОБ 12 сар баталгаажаагүй');
    eq(row('nibank-ordinary').cells[3].state, 'verified', 'ҮХОБ 4 сар баталгаажсан');
    eq(row('xac-term').state, 'excluded', 'ХасБанк хасагдсан');
    eq(row('chinggis-foreign').cells[0].state, 'excluded', 'Чингис хаан хасагдсан');
    eq(row('bogd-term').cells[11].state, 'unverified', 'Богд баталгаажаагүй');

    const on = { today: D('2026-11-11'), startDate: D('2026-11-11'), inflation: 0.134 };
    const never = data.banks.filter((b) => atEveryChip(data, b.id, on).every((e) => e === null));
    eq(never.map((b) => b.id).sort().join(','), 'bogd,chinggis,xac', 'аль ч хугацаанд эрэмбэд ороогүй банк');
    const tb = atEveryChip(data, 'transbank', on).map((e) => (e ? e.offer.annualPercent : null));
    eq(tb.join(','), ',11,11,11.5,,,', 'Тээвэр: 1 сар (баталгаажаагүй), 12–24 сар (улирал) эрэмбэгүй');
    ok(atEveryChip(data, 'nibank', on).slice(4).every((e) => e === null), 'ҮХОБ 12–24 сар эрэмбэгүй');
    eq(atEveryChip(data, 'arig', on).map((e) => (e ? e.match.match_type : null)).join(','), 'mapped,mapped,mapped,mapped,mapped,mapped,mapped', 'Ариг бүх чип ≈ (30–749 хоног)');
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: e.message });
  }
}

// ---------------------------------------------------------------- demo dataset check (async)

async function demoDatasetCheck() {
  try {
    const data = await fetch('../data/deposits.demo.json', { cache: 'no-store' }).then((r) => r.json());
    eq(validateDataset(data).length, 0, 'demo dataset valid');
    eq(data.banks.length, 12, 'banks');
    const r = evaluateDataset(data, inputs());
    eq(r.ranked.length + r.nonRanked.length, 12, 'every bank appears once');
    results.push({ name: 'Нэмэлт: demo өгөгдөл зөв, 12 банк бүгд харагдана', ok: true });
  } catch (e) {
    results.push({ name: 'Нэмэлт: demo өгөгдөл зөв, 12 банк бүгд харагдана', ok: false, message: e.message });
  }
}

async function csvAsyncCheck() {
  const name = 'CSV-4. Файл UTF-8 BOM байтаар (EF BB BF) эхэлж, монгол текст эвдрэлгүй; баталгаажсан өгөгдлийн хоёр экспорт';
  try {
    const ds = twoBankDataset();
    const text = rankingCSV(evaluateDataset(ds, inputs()), inputs());
    const bytes = new Uint8Array(await csvBlob(text).arrayBuffer());
    eq([...bytes.slice(0, 3)].map((x) => x.toString(16)).join(' '), 'ef bb bf', 'BOM байт');
    eq(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), text, 'UTF-8 буцааж задлахад ижил');

    const data = await fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json());
    const today = D('2026-11-11');
    const inp = inputs({ today, startDate: today, inflation: 0.134 });
    const result = evaluateDataset(data, inp);
    const t = csvTable(rankingCSV(result, inp));
    eq(t.rows.length, 12, '12 банк');
    eq(new Set(t.rows.map((r) => t.get(r, 'Банкны ID'))).size, 12, 'давхардалгүй');
    eq(t.rows.filter((r) => t.get(r, 'Эрэмбэ') !== '').length, result.ranked.length, 'эрэмбэлэгдсэн тоо');
    eq(t.get(t.rows[0], 'Банкны ID'), result.ranked[0].bank.id, '#1 ижил');
    const mb = t.rows.find((r) => t.get(r, 'Банкны ID') === 'mbank');
    eq(`${t.get(mb, 'Үндсэн хүү (%)')}|${t.get(mb, 'Дүнгийн нэмэгдэл (%)')}|${t.get(mb, 'Жилийн нэрлэсэн хүү (%)')}`, '12|0.15|12.15', 'М банк нэмэгдэл');
    const ranked = t.rows.filter((r) => t.get(r, 'Эрэмбэ') !== '');
    ok(ranked.every((r) => /^https:\/\//.test(t.get(r, 'Эх сурвалж (URL)'))), 'эрэмбэлэгдсэн бүр https эх сурвалжтай');
    ok(ranked.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(t.get(r, 'Ажигласан огноо'))), 'огноо ISO');
    ok(ranked.every((r) => t.get(r, 'Тооцооны арга') === 'ACT/365 (жишээ тооцоо)'), 'жишээ тооцооны шошго');
    ok(t.rows.filter((r) => t.get(r, 'Эрэмбэ') === '').every((r) => t.get(r, 'Шалтгаан') !== '' && t.get(r, 'Эх сурвалж (URL)') !== ''), 'эрэмбэд ороогүй бүр шалтгаан, холбоостой');
    const mt = csvTable(matrixCSV(prepareRateMatrix(data), today));
    eq(mt.rows.length, 14, '14 мөр');
    const khan = mt.rows.find((r) => mt.get(r, 'Бүтээгдэхүүний ID') === 'khan-ordinary');
    ok(mt.get(khan, '12 сар хүү (%)') === '12' && mt.get(khan, '12 сар төлөв').includes('≈'), 'ХААН 12 сар ≈ 365 өдөр');
    const tl = mt.rows.find((r) => mt.get(r, 'Бүтээгдэхүүний ID') === 'transbank-ordinary-long');
    ok(mt.get(tl, '12 сар төлөв').startsWith('баталгаажсан'), 'Тээвэр 12 сар баталгаажсан');
    const nb = mt.rows.find((r) => mt.get(r, 'Бүтээгдэхүүний ID') === 'nibank-ordinary');
    ok(mt.get(nb, '12 сар төлөв').startsWith('баталгаажаагүй'), 'ҮХОБ 12 сар баталгаажаагүй');
    ok(mt.rows.every((r) => mt.get(r, 'Эх сурвалж (URL)').startsWith('https://')), 'мөр бүр эх сурвалжтай');
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: e.message });
  }
}

async function phase4bDataCheck() {
  const name = 'P4B-1. 4B шатны засвар: Ариг 30–749 хоног ба доод дүн, Тээвэр 12–24 сар улирлын (эрэмбэгүй), ХХБ 24 сар онлайн баталгаажаагүй';
  try {
    const data = await fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json());
    eq(validateDataset(data).length, 0, 'valid');
    const today = D('2026-11-11');
    const run = (months, principal = 22_000_000) => evaluateDataset(data, inputs({ months, principal, today, startDate: today, inflation: 0.134 }));
    const arig = data.products.find((p) => p.id === 'arig-ordinary');
    eq(`${arig.rates.length}|${arig.min_principal_mnt}`, '13|10000', 'Ариг 13 интервал, доод 10,000');
    const a1 = run(1).ranked.find((e) => e.bank.id === 'arig');
    eq(`${a1.offer.annualPercent}|${a1.sourceTerm}|${a1.flags.mapped}`, '9|30–59 өдөр|true', 'Ариг 1 сар ≈ 30–59 хоног 9.0%');
    eq(run(24).ranked.find((e) => e.bank.id === 'arig').offer.annualPercent, 14.4, 'Ариг 24 сар ≈ 720–749 хоног 14.4%');
    ok(!run(12, 9_999).ranked.some((e) => e.bank.id === 'arig'), 'Ариг 10,000-аас бага дүн эрэмбэгүй');
    const t12 = run(12).nonRanked.find((n) => n.bank.id === 'transbank');
    ok(t12.category === 'conditions' && t12.reasons.some((r) => r.includes('дэмжээгүй')), 'Тээвэр 12 сар: улирлын олголт → шаардлага хангахгүй');
    eq(run(1).nonRanked.find((n) => n.bank.id === 'transbank').category, 'missing', 'Тээвэр 1 сар: «хүртэл» хүү → баталгаажаагүй (улирлын бүтээгдэхүүн 1 сард хамаарахгүй)');
    eq(run(3).ranked.find((e) => e.bank.id === 'transbank').offer.annualPercent, 11, 'Тээвэр 3 сар эрэмбэлэгдэнэ');
    const tdb24 = run(24).ranked.find((e) => e.bank.id === 'tdb');
    eq(`${tdb24.product.channel}|${tdb24.offer.annualPercent}`, 'branch|12.6', 'ХХБ 24 сар: онлайн 12.70% баталгаажаагүй → салбар 12.60%');
    eq(run(12).ranked.find((e) => e.bank.id === 'tdb').offer.annualPercent, 12.3, 'ХХБ 12 сар онлайн хэвээр');
    ok(['bogd-term', 'nibank-ordinary'].every((id) => data.products.find((p) => p.id === id).verification_status !== 'verified'
      || data.products.find((p) => p.id === id).rates.some((r) => r.verification_status === 'needs_verification')), 'Богд, ҮХОБ баталгаажаагүй хэвээр');
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: e.message });
  }
}

// ---------------------------------------------------------------- week 4 experiment (course guide)

// Course formula: net = P × r/100 × 0.9. The engine (ACT/365 illustrative,
// D5) must give the same whole-tugrik value for a 12-month term starting
// 2026-11-16 (365 days, no 29 Feb), whether the term is month- or day-based.
test('4-р долоо хоног: 10 сая × 14% × 12 сар = 1 260 000 ₮ (сараар, 2026-11-16)', () => {
  const prod = product({ day_count_convention: 'unknown', day_count_source_url: null });
  const o = offerFor(prod, { principal: 10_000_000, months: 12, start: '2026-11-16' });
  eq(o.eligibleDays, 365, 'хоног');
  eq(roundHalfAwayFromZero(o.totalNetInterest), 1_260_000, 'цэвэр хүү');
  eq(roundHalfAwayFromZero(o.totalNetInterest), roundHalfAwayFromZero(10_000_000 * 14 / 100 * 0.9), 'томьёотой');
});
test('4-р долоо хоног: 365 хоногоор тааруулсан 14% → 1 260 000 ₮', () => {
  const prod = product({ day_count_convention: 'unknown', day_count_source_url: null, rates: [rate(365, 'days', 14)] });
  const o = offerFor(prod, { principal: 10_000_000, months: 12, start: '2026-11-16' });
  eq(roundHalfAwayFromZero(o.totalNetInterest), 1_260_000, 'цэвэр хүү');
});
test('4-р долоо хоног: 29-р сарыг дамнасан 12 сар (366 хоног) томьёоноос зөрнө', () => {
  const prod = product({ day_count_convention: 'unknown', day_count_source_url: null });
  const o = offerFor(prod, { principal: 10_000_000, months: 12, start: '2027-03-01' });
  eq(o.eligibleDays, 366, 'хоног');
  eq(roundHalfAwayFromZero(o.totalNetInterest), 1_263_452, 'ACT/365 × 366 хоног');
});

// ---------------------------------------------------------------- UI redesign / D17 (2026-11-24)

test('D17-1. Эрэмбэ = татварын дараах цэвэр өгөөж (цэвэр хүү ÷ үндсэн), инфляцаас үл хамаарна', () => {
  // a: 14% at maturity; b: 13.9% monthly payout. With high inflation b has the higher real return
  // (earlier cash flows), but a has the higher net return → a ranks first under D17.
  const ds = dataset([
    product({ id: 'pa', bank_id: 'a', rates: [rate(12, 'months', 14)] }),
    product({ id: 'pb', bank_id: 'b', payout_frequency: 'monthly', rates: [rate(12, 'months', 13.9)] }),
  ]);
  const hi = evaluateDataset(ds, inputs({ inflation: 0.25 }));
  const lo = evaluateDataset(ds, inputs({ inflation: -0.02 }));
  const a = hi.ranked.find((e) => e.bank.id === 'a');
  const b = hi.ranked.find((e) => e.bank.id === 'b');
  ok(b.offer.realReturn > a.offer.realReturn, 'хяналт: b-ийн бодит өгөөж өндөр');
  eq(hi.ranked.map((e) => e.bank.id).join(), 'a,b', 'цэвэр өгөөжөөр a #1');
  eq(lo.ranked.map((e) => e.bank.id).join(), 'a,b', 'инфляц өөр ч дараалал ижил');
  close(a.netReturn, a.offer.totalNetInterest / a.offer.principal, 1e-15, 'netReturn = цэвэр хүү ÷ үндсэн');
  eq(a.displayNetReturn, formatPercentFromFraction(a.netReturn), 'дэлгэцийн утга');
  eq(netReturnOf(a.offer), a.netReturn, 'netReturnOf');
});

test('D17-2. Банк доторх хамгийн ашигтай бүтээгдэхүүнийг цэвэр өгөөжөөр сонгоно (P2-C)', () => {
  const ds = dataset([
    product({ id: 'p1', bank_id: 'a', rates: [rate(12, 'months', 13)] }),
    product({ id: 'p2', bank_id: 'a', payout_frequency: 'monthly', rates: [rate(12, 'months', 12.95)] }),
  ]);
  eq(evaluateDataset(ds, inputs({ inflation: 0.30 })).ranked[0].product.id, 'p1', 'өндөр инфляцид ч p1');
});

test('UI-1. Онцлох карт: №1 шошго, татварын дараах цэвэр өгөөж, инфляц сонголтоор', () => {
  const ds = twoBankDataset();
  const r = evaluateDataset(ds, inputs());
  const box = document.createElement('section');
  renderFeatured(box, r.ranked[0], { inflationEnabled: false, principalValid: true });
  // Wording changed by the UX specification 3.1 (2026-12-23).
  ok(box.querySelector('.feat-ribbon').textContent.includes('Хамгийн өндөр цэвэр өгөөжтэй банк'), '#1 шошго');
  ok(box.querySelector('.feat-qualify').textContent.includes('Харьцуулалтад хамрагдсан банкуудаас'), '#1 хамрах хүрээ');
  ok(!box.querySelector('.feat-infl'), 'инфляц унтраалттай үед бодит үзүүлэлт харагдахгүй');
  ok([...box.querySelectorAll('.kpi__label')].map((k) => k.textContent).join('|') === 'Жилийн хүү|Татварын дараах цэвэр өгөөж', 'KPI');
  ok(box.textContent.includes(r.ranked[0].displayNetReturn), 'цэвэр өгөөж');
  ok(box.textContent.includes(formatMNT(r.ranked[0].offer.totalNominalProceeds)), 'эцсийн дүн');
  ok(!box.textContent.includes('Бодит өгөөж'), '«бодит өгөөж» гэж нэрлэхгүй');
  ok(box.querySelector('details.feat-more') && !box.querySelector('details.feat-more').open, 'нөхцөл ба эх сурвалж эвхэгдсэн');
  ok(box.querySelector('.feat-more a[href^="https:"]'), 'эх сурвалжийн холбоос хадгалагдсан');
  renderFeatured(box, r.ranked[0], { inflationEnabled: true, principalValid: true });
  const infl = box.querySelector('.feat-infl');
  ok(infl && infl.textContent.includes('Өнөөгийн худалдан авах чадвар') && infl.textContent.includes(formatMNT(r.ranked[0].offer.todayValue)), 'асаавал бодит үзүүлэлт');
  renderFeatured(box, r.ranked[1], { inflationEnabled: false, principalValid: true });
  ok(box.querySelector('.feat-ribbon').textContent.includes('эрэмбэ №2') && !box.querySelector('.feat-qualify'), '№2 банк #1 шошгогүй');
  eq(box.querySelector('#featured-title').textContent, r.ranked[1].bank.name, 'банкны нэр холилдохгүй');
});

test('UI-2. Эрэмбийн хүснэгт: 8 багана, эхний 3 мөрийн өнгө, медальгүй, сонгосон мөр', () => {
  const ds = dataset(['a', 'b', 'c', 'd'].map((id, i) => product({ id: `p${id}`, bank_id: id, rates: [rate(12, 'months', 14 - i)] })));
  const r = evaluateDataset(ds, inputs());
  const head = document.createElement('div');
  const body = document.createElement('div');
  let picked = null;
  renderRanking({ head, body }, r, { months: 12, principal: 22_000_000, selectedBankId: 'c' }, (id) => { picked = id; });
  const ths = [...body.querySelectorAll('thead th')].map((t) => t.textContent);
  eq(ths.join('|'), '№|Банкны нэр|Жилийн хүү|Хүүгийн нийт орлого|Суутгах татвар (10%)|Цэвэр хүүгийн орлого|Эцэст авах мөнгө|Цэвэр өгөөж', 'гарчиг');
  const rows = [...body.querySelectorAll('tbody tr')];
  eq(rows.length, 4, 'бүх эрэмбэлэгдсэн банк');
  ok(rows[0].classList.contains('rank-row--1') && rows[1].classList.contains('rank-row--2') && rows[2].classList.contains('rank-row--3') && !/rank-row--/.test(rows[3].className), 'эрэмбийн өнгө');
  ok(!body.querySelector('.medal'), 'медальгүй');
  ok(rows[2].classList.contains('is-selected') && rows[2].classList.contains('rank-row--3'), 'сонгосон мөр эрэмбийн өнгөө хадгална');
  eq(rows[0].querySelector('td:last-child').textContent, r.ranked[0].displayNetReturn, 'цэвэр өгөөж');
  ok(rows[0].textContent.includes(formatMNT(r.ranked[0].offer.totalNominalProceeds)), 'бүтэн ₮ (сая биш)');
  rows[3].click();
  eq(picked, 'd', 'мөр дарж сонгоно');
  ok(rows.every((tr) => tr.querySelector('button.bank-select')), 'гарын товчлуураар сонгох боломж');
  ok(head.querySelector('h2').textContent.includes('цэвэр өгөөжийн эрэмбэ (4 банк)'), 'гарчиг тоотой');
});

test('UI-3. CSV: инфляц унтраалттай үед «тооцоогүй», бодит баганууд хоосон; цэвэр өгөөж дэлгэцтэй ижил', () => {
  const ds = twoBankDataset();
  const inp = inputs();
  const r = evaluateDataset(ds, inp);
  const parse = (csv) => csv.replace(BOM, '').split('\r\n').filter(Boolean).map((l) => l.split(','));
  const off = parse(rankingCSV(r, { ...inp, inflationEnabled: false }));
  const col = (name) => RANKING_HEADERS.indexOf(name);
  eq(off[1][col('Инфляцийн сценари (%)')], 'тооцоогүй', 'сценари');
  eq(off[1][col('Бодит өгөөж, хугацааны нийт (%)')], '', 'бодит өгөөж хоосон');
  eq(off[1][col('Өнөөгийн худалдан авах чадвар (₮)')], '', 'худалдан авах чадвар хоосон');
  eq(Number(off[1][col('Цэвэр өгөөж, татварын дараа, хугацааны нийт (%)')]), Number(r.ranked[0].displayNetReturn.replace('%', '')), 'цэвэр өгөөж (дэлгэцийн бүхэлчлэлтэй)');
  const on = parse(rankingCSV(r, inp));
  ok(on[1][col('Бодит өгөөж, хугацааны нийт (%)')] !== '', 'асаалттай үед бодит өгөөж');
  eq(off.length, on.length, 'мөрийн тоо ижил');
});

// Real data: 1 / 22 / 100 сая ₮ × бүх хугацаа.
async function redesignDataCheck() {
  const name = 'D17-3. Баталгаажсан өгөгдөл: 1/22/100 сая ₮ × 7 хугацаа — татвар, цэвэр хүү, эцсийн дүн, цэвэр өгөөж, эрэмбэ инфляцаас үл хамаарна';
  try {
    const data = await fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json());
    const today = D('2026-11-11');
    for (const principal of [1_000_000, 22_000_000, 100_000_000]) {
      for (const months of [1, 3, 6, 9, 12, 18, 24]) {
        const tag = `${principal / 1e6} сая/${months} сар`;
        const r = evaluateDataset(data, inputs({ principal, months, today, startDate: today, inflation: 0.134 }));
        const r2 = evaluateDataset(data, inputs({ principal, months, today, startDate: today, inflation: 0.02 }));
        eq(r.ranked.map((e) => e.bank.id).join(), r2.ranked.map((e) => e.bank.id).join(), `${tag}: инфляц эрэмбэд нөлөөлөхгүй`);
        eq(r.ranked.length + r.nonRanked.length, 12, `${tag}: 12 банк`);
        ok(r.ranked.every((e) => e.product.verification_status === 'verified'), `${tag}: зөвхөн баталгаажсан`);
        r.ranked.forEach((e, i) => {
          const o = e.offer;
          close(o.tax, o.grossInterest * 0.10, 1e-6, `${tag} ${e.bank.id}: татвар 10%`);
          close(o.totalNetInterest, o.grossInterest - o.tax, 1e-6, `${tag} ${e.bank.id}: цэвэр = нийт − татвар`);
          close(o.totalNominalProceeds, principal + o.totalNetInterest, 1e-6, `${tag} ${e.bank.id}: эцсийн дүн`);
          close(e.netReturn, o.totalNetInterest / principal, 1e-15, `${tag} ${e.bank.id}: цэвэр өгөөж`);
          if (i > 0) ok(r.ranked[i - 1].netReturn >= e.netReturn, `${tag}: буурах дараалал`);
        });
        const chart = prepareRankingChart(r, null, { limit: 5 });
        eq(chart.length, Math.min(5, r.ranked.length), `${tag}: эхний 5 багана`);
      }
    }
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: e.message });
  }
}

test('POLISH-1. Өсөлтийн графикийн тэнхлэг: жигд хуваарь, бодит сарын ойн огноо, эцэст хугацааны төгсгөл', () => {
  const ds = dataset(['a'].map((id) => product({ id: 'pa', bank_id: id, rates: [1, 3, 6, 9, 12, 18, 24].map((m) => rate(m, 'months', 12)) })));
  const want = { 1: 'Эхлэл,7 хоног,14 хоног,21 хоног,1 сар', 3: 'Эхлэл,1 сар,2 сар,3 сар', 6: 'Эхлэл,2 сар,4 сар,6 сар', 9: 'Эхлэл,3 сар,6 сар,9 сар',
    12: 'Эхлэл,3 сар,6 сар,9 сар,12 сар', 18: 'Эхлэл,3 сар,6 сар,9 сар,12 сар,15 сар,18 сар', 24: 'Эхлэл,6 сар,12 сар,18 сар,24 сар' };
  for (const months of [1, 3, 6, 9, 12, 18, 24]) {
    const e = evaluateDataset(ds, inputs({ months, startDate: D('2026-01-31') })).ranked[0];
    const g = prepareGrowthSeries(e);
    const ticks = growthTicks(e, g.final.days);
    eq(ticks.map((t) => t.label).join(','), want[months], `${months} сар: шошго`);
    eq(ticks[ticks.length - 1].days, g.final.days, `${months} сар: эцсийн хуваарь = хугацааны төгсгөл`);
    for (const t of ticks.filter((x) => /сар$/.test(x.label) && x.days > 0 && x.days < g.final.days)) {
      const k = Number(t.label.split(' ')[0]);
      eq(t.days, diffDays(D('2026-01-31'), addMonthsClamp(D('2026-01-31'), k)), `${months} сар: ${k} сарын огноо бодит`);
      ok(g.points.some((p) => p.days === t.days), `${months} сар: ${k} сард графикийн цэг байна`);
    }
  }
  const mapped = evaluateDataset(dataset([product({ id: 'pm', bank_id: 'm', rates: [rate(545, 'days', 12)] })]), inputs({ months: 18, startDate: D('2026-01-15') })).ranked[0];
  const mg = prepareGrowthSeries(mapped);
  eq(growthTicks(mapped, mg.final.days).pop().label, '545 хоног', 'өдрөөр зарласан 545 хоног нь «18 сар» гэж нэрлэгдэхгүй');
});

// ---------------------------------------------------------------- D18 — Google Sheets research data

const D18_HEAD = 'bank_id,bank,channel,m3,m6,m12,m24,source,checked,note,net12';

test('D18-1. CSV parser: хашилттай таслал, "", CRLF+BOM, хоосон талбар хадгалагдана', () => {
  eq(parserSelfTest().length, 0, 'parser өөрийн тест');
  const { head, records } = recordsFromText(`﻿${D18_HEAD}\r\nx,X банк,any,9,,12,,https://x.test/,2026-11-24,"a, ""b""",1080000`);
  eq(head.length, 11, 'багана');
  eq(records[0].m6, '', 'хоосон нүд хоосон хэвээр (0 биш)');
  eq(records[0].note, 'a, "b"', 'хашилттай note');
  eq(rateValue(records[0].m6), null, 'хоосон хүү → null');
  eq(rateValue('12.5'), 12.5, 'тоон хүү');
  eq(rateValue('12,5'), null, 'таслалтай бичлэг тоо биш');
});

test('D18-2. 13 CSV шалгалт: зөв хүснэгт PASS, хоосон хүүг 0 гэж тоолохгүй, буруу утга FAIL', () => {
  const row = (id, m24 = '12') => `${id},${id} банк,any,9,10,12,${m24},https://${id}.test/,2026-11-24,"тэмдэглэл, таслал",1080000`;
  const ids = 'a b c d e f g h i j k l'.split(' ');
  const good = recordsFromText([D18_HEAD, ...ids.map((id, i) => row(id, i < 2 ? '' : '12'))].join('\n'));
  const res = checkSheetsTable(good);
  eq(res.checks.length, 13, '13 шалгалт');
  eq(res.checks.filter((c) => c.pass === true).length, 13, 'бүгд PASS');
  eq(res.numeric, 46, '46 тоон'); eq(res.empty.length, 2, '2 хоосон');
  close(res.completeness, 46 / 48, 1e-12, 'бүрдэлт');
  const bad = recordsFromText([D18_HEAD, ...ids.map((id, i) => row(i === 0 ? 'a' : id, i === 3 ? 'n/a' : '12'))].join('\n').replace(',b банк', ',b банк'));
  bad.records[1].bank_id = 'a';
  const r2 = checkSheetsTable(bad);
  ok(r2.checks.some((c) => c.pass === false && c.name.startsWith('Тоон бус')), 'тоон бус утга FAIL');
  ok(r2.checks.some((c) => c.pass === false && c.name.startsWith('bank_id')), 'давхардал FAIL');
});

test('D18-3. Багшийн жишиг: net12 = 10 сая × m12/100 × 0.9, зөрүүг бүхэл ₮-өөр; зөрүү/дутуу үед PASS биш', () => {
  const recs = [
    { bank_id: 'a', bank: 'A', m12: '14.2', net12: '1278000' },
    { bank_id: 'b', bank: 'B', m12: '12.2', net12: '1098001' },
  ];
  const rows = benchmarkRows(recs);
  close(rows[0].net, 1_278_000, 1e-6, 'a цэвэр'); eq(rows[0].diff, 0, 'a зөрүү'); eq(rows[0].pass, true, 'a PASS');
  eq(rows[1].diff, -1, 'b зөрүү −1 ₮'); eq(rows[1].pass, false, 'b FAIL');
  eq(benchmarkSummary(rows, 2).pass, false, 'зөрүүтэй бол нийт FAIL');
  eq(benchmarkSummary(rows.slice(0, 1), 2).pass, null, 'дутуу банктай бол NOT VERIFIED');
  eq(benchmarkSummary(rows.slice(0, 1), 1).pass, true, 'бүгд 0 ₮ бол PASS');
});

test('D18-4. Эх сурвалжийн нотолгоо: утга snapshot-оос өөр бол NOT VERIFIED; хоосон → EMPTY', () => {
  const recs = [{ bank_id: 'a', m3: '9', m6: '10', m12: '', m24: '12' }];
  const sc = [
    { bank_id: 'a', term: 'm3', v2_rate_percent: '9', result: 'PASS', evidence: 'ok' },
    { bank_id: 'a', term: 'm6', v2_rate_percent: '9.5', result: 'PASS', evidence: 'old' },
  ];
  const cells = evidenceFor(recs, sc);
  eq(cells.map((c) => c.result).join(), 'PASS,NOT VERIFIED,EMPTY,NOT VERIFIED', 'нүд бүр');
  const counts = evidenceCounts(cells);
  eq(counts.PASS, 1, 'PASS'); eq(counts['NOT VERIFIED'], 2, 'NOT VERIFIED'); eq(counts.EMPTY, 1, 'EMPTY');
  eq(evidenceFor(recs, null).filter((c) => c.result === 'PASS').length, 0, 'source_check алга → PASS байхгүй');
});

test('D19-1. Судлаачийн нягталт автомат нотолгооноос тусдаа; snapshot-оос өөрчлөгдвөл дахин нягтлах', () => {
  const recs = [{ bank_id: 'a', m3: '9', m6: '10', m12: '', m24: '12' }];
  const sc = [
    { bank_id: 'a', term: 'm3', v2_rate_percent: '9', result: 'NOT VERIFIED', evidence: 'raw-д алга',
      researcher_status: 'VERIFIED_BY_RESEARCHER', researcher_checked: '2026-11-24', researcher_method: 'гараар' },
    { bank_id: 'a', term: 'm6', v2_rate_percent: '9.5', result: 'PARTIAL', evidence: 'old',
      researcher_status: 'VERIFIED_BY_RESEARCHER', researcher_checked: '2026-11-25', researcher_method: 'гараар' },
    { bank_id: 'a', term: 'm24', v2_rate_percent: '12', result: 'PASS', evidence: 'ok', researcher_status: 'NEEDS_RECHECK' },
  ];
  const cells = evidenceFor(recs, sc);
  eq(cells.map((c) => c.researcher).join(), 'VERIFIED,RECHECK,EMPTY,RECHECK', 'судлаачийн төлөв');
  eq(cells.map((c) => c.result).join(), 'NOT VERIFIED,NOT VERIFIED,EMPTY,PASS', 'автомат үр дүн өөрчлөгдөөгүй (зохиомол PASS байхгүй)');
  ok(cells[1].researcherNote.includes('дахин нягтлах'), 'өөрчлөгдсөн утгын тайлбар');
  const rc = researcherCounts(cells);
  eq(`${rc.VERIFIED},${rc.RECHECK},${rc.EMPTY}`, '1,2,1', 'тоо');
  eq(`${rc.from}|${rc.to}`, '2026-11-24|2026-11-24', 'зөвхөн хүчинтэй нягталтын огноо');
  eq(rc.recheck.join(), 'a.m6,a.m24', 'дахин нягтлах жагсаалт');
  const none = researcherCounts(evidenceFor(recs, null));
  eq(`${none.VERIFIED},${none.RECHECK}`, '0,3', 'source_check алга → нягталсан гэж үзэхгүй');
});

test('D18-5. Sheets → dataset: хуучин хүү холилдохгүй, нөхцөлийг ижил URL-аар холбоно, ≈ тааруулсан өдөр', () => {
  const catalog = {
    tax: {}, inflation: {},
    banks: [{ id: 'a', name: 'A' }, { id: 'x', name: 'X' }, { id: 'z', name: 'Z' }],
    products: [
      product({ id: 'a-old', bank_id: 'a', min_principal_mnt: 50000, payout_frequency: 'at_maturity', source_url: 'https://a.test/p/',
        amount_bonus_tiers: [{ min_amount_mnt: 0, bonus_percent: 1 }], rates: [rate(3, 'months', 1), rate(12, 'months', 1)] }),
      product({ id: 'x-old', bank_id: 'x', verification_status: 'excluded', exclusion_reason: 'compound_interest', rates: [] }),
    ],
  };
  const sheets = { source: 'live', url: 'u', error: null, records: [
    { bank_id: 'a', bank: 'A', channel: 'online', m3: '9', m6: '10', m12: '12', m24: '', source: 'https://a.test/p', checked: '2026-11-24', note: 'm12 ≈ тааруулсан (365 хоног)' },
    { bank_id: 'x', bank: 'X', channel: 'any', m3: '9', m6: '', m12: '11', m24: '', source: 'https://x.test/', checked: '2026-11-25', note: '' },
  ] };
  const ds = buildResearchDataset(catalog, sheets);
  eq(validateDataset(ds).length, 0, 'бүтэц хүчинтэй');
  eq(ds.dataset_status, 'research', 'горим'); eq(ds.snapshot_at, '2026-11-25', 'хамгийн сүүлийн checked');
  const aProducts = ds.products.filter((p) => p.bank_id === 'a');
  eq(aProducts.length, 2, 'a: холбогдсон (m3, m12) ба ерөнхий (m6) бүтээгдэхүүн');
  const linked = aProducts.find((p) => p.conditions_from === 'a-old');
  eq(linked.min_principal_mnt, 50000, 'доод дүн холбосон бүтээгдэхүүнээс');
  eq(linked.amount_bonus_tiers, undefined, 'нэмэгдлийн шатлал хуулагдахгүй');
  eq(linked.rates.map((r) => r.annual_percent).join(), '9,12', 'зөвхөн Sheets-ийн хүү');
  const m12 = linked.rates.find((r) => r.sheets_term === 'm12');
  eq(`${m12.source_term_unit}:${m12.source_term_value}`, 'days:365', 'note-ийн ≈ тааруулсан → D1 өдөр');
  const generic = aProducts.find((p) => p.conditions_from == null);
  eq(generic.payout_frequency, 'unknown', 'холбоогүй бол олголт тодорхойгүй');
  eq(generic.min_principal_mnt, null, 'холбоогүй бол доод дүн тодорхойгүй');
  const x = ds.products.find((p) => p.bank_id === 'x');
  eq(x.verification_status, 'excluded', 'хасагдсан банк хасагдсан хэвээр');
  eq(ds.products.some((p) => p.bank_id === 'z'), false, 'Sheets-д мөргүй банк бүтээгдэхүүнгүй');
  eq(isMappedTerm('m12 ≈ тааруулсан', 'm12') && !isMappedTerm('m12 ≈ тааруулсан', 'm3'), true, 'тааруулсан хугацаа танигдана');
});

async function d18DataCheck() {
  const name = 'D18-6. Бодит өгөгдөл (локал нөөц CSV + deposits.json): 12 банк, 46/2, 12/12 тулгалт 0 ₮, хасалт ба хүлээлгэсэн хүү, 1/9/18 сар хоосон';
  try {
    const catalog = await fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json());
    const sheets = await loadSheetsData({ sheetsUrl: '', fallbackUrl: '../data/clean/rates_clean.csv' });
    eq(sheets.source, 'fallback', 'холбоосгүй үед fallback');
    eq(sheets.head.length, 11, '11 багана'); eq(sheets.records.length, 12, '12 банк');
    eq(sheets.numeric, 46, '46 тоон'); eq(sheets.empty.join(), 'golomt.m24,bogd.m24', '2 хоосон');
    eq(sheets.checks.filter((c) => c.pass === true).length, 13, '13/13 CSV шалгалт');
    const bench = benchmarkSummary(benchmarkRows(sheets.records), 12);
    eq(bench.matched, 12, '12/12'); eq(bench.maxDiff, 0, 'max 0 ₮');
    const ds = buildResearchDataset(catalog, sheets);
    eq(validateDataset(ds).length, 0, 'dataset хүчинтэй');
    const run = (months, principal = 10_000_000) => evaluateDataset(ds, inputs({ months, principal, today: D('2026-11-25'), startDate: D('2026-11-25') }));
    const r12 = run(12);
    eq(r12.mode, 'research', 'горим research');
    eq(r12.ranked.length + r12.nonRanked.length, 12, '12 банк нэг удаа');
    const nr = new Map(r12.nonRanked.map((n) => [n.bank.id, n]));
    eq(nr.get('xac')?.category, 'conditions', 'ХасБанк хасагдсан (нийлмэл)');
    eq(nr.get('chinggis')?.category, 'conditions', 'Чингис хасагдсан (тусгай бүлэг)');
    eq(nr.get('transbank')?.category, 'conditions', 'Тээвэр 12 сар: улирлын олголт дэмжээгүй');
    eq(nr.get('transbank').reasons.length, 1, 'Тээвэр: «Sheets-д алга» гэх шалтгаан давхардахгүй');
    eq(nr.get('bogd')?.category, 'missing', 'Богд 12 сар: шаталсан хүү хүлээлгэсэн');
    ok(r12.ranked.every((e) => e.flags.research && e.product.verification_status === 'research'), 'зөвхөн судалгааны хүү эрэмбэлэгдэнэ');
    ok(r12.ranked.every((e) => e.offer.bonusPercent === 0), 'дүнгийн нэмэгдэл тооцохгүй (Sheets-д дахин нягтлаагүй)');
    eq(r12.ranked[0].bank.id, 'capitron', '12 сарын №1');
    ok(r12.ranked.find((e) => e.bank.id === 'khan').flags.mapped, 'ХААН 12 сар ≈ тааруулсан');
    for (const m of [1, 9, 18]) eq(run(m).ranked.length, 0, `${m} сар: эрэмбэ хоосон (хуучин хүүгээр нөхөхгүй)`);
    eq(run(3).ranked.some((e) => e.bank.id === 'transbank'), true, 'Тээвэр 3 сар эрэмбэлэгдэнэ');
    eq(run(3).ranked.some((e) => e.bank.id === 'bogd'), true, 'Богд 3 сар эрэмбэлэгдэнэ');
    eq(run(12).ranked.map((e) => e.bank.id).join(), evaluateDataset(ds, inputs({ months: 12, principal: 10_000_000, today: D('2026-11-25'), startDate: D('2026-11-25'), inflation: 0.2 })).ranked.map((e) => e.bank.id).join(), 'инфляц эрэмбэд нөлөөлөхгүй');
    const matrix = prepareRateMatrix(ds);
    eq(matrix.mode, 'research', 'хүснэгтийн горим');
    ok(matrix.rows.find((r) => r.bank.id === 'golomt').cells.find((c) => c.months === 24).state === 'absent', 'хоосон m24 → «—», 0 биш');
    eq(csvFileName('ranking', { mode: 'research', months: 12, today: D('2026-11-25') }).startsWith('RESEARCH_'), true, 'CSV файлын нэр');
    const bad = await loadSheetsData({ sheetsUrl: 'https://example.com/not-sheets.csv', fallbackUrl: '../data/clean/rates_clean.csv' });
    eq(bad.source, 'fallback', 'Sheets биш холбоос → fallback'); ok(bad.error, 'fallback шалтгаан бичигдэнэ');
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: e.message });
  }
}

// ---------------------------------------------------------------- Week 5 final UI: term comparison (W5)

function w5Dataset() {
  const p = (bank, r, extra = {}) => product({ id: `${bank}-p`, bank_id: bank, rates: [3, 6, 12, 24].map((m) => rate(m, 'months', r)), ...extra });
  return dataset([
    p('a', 14),
    p('b', 12),
    p('c', 12), // tie with b
    product({ id: 'd-p', bank_id: 'd', rates: [3, 6, 12].map((m) => rate(m, 'months', 13)) }), // no 24 m rate (never 0 %)
    p('e', 20, { interest_type: 'compound' }), // excluded
  ]);
}
const w5Inputs = (o = {}) => inputs({ principal: 10_000_000, startDate: D('2026-01-01'), inflation: 0.134, ...o });

test('W5-1. 3/6/12/24 сар: MAX, MIN, зөрүү, тэнцүү банк бүгд', () => {
  const m = termComparison(w5Dataset(), w5Inputs());
  eq(m.rows.map((r) => r.months).join(), COMPARE_TERMS.join(), '4 хугацаа');
  const r12 = m.rows[2];
  eq(r12.max.banks.map((b) => b.bank.id).join(), 'a', '12 сар MAX');
  close(r12.max.net, 10_000_000 * 0.14 * 0.9, 1e-6, 'MAX = 1 260 000');
  eq(r12.min.banks.map((b) => b.bank.id).sort().join(), 'b,c', 'тэнцүү MIN хоёулаа');
  close(r12.min.net, 1_080_000, 1e-6, 'MIN');
  close(r12.diff, 180_000, 1e-6, 'MAX − MIN');
  close(r12.diffPercent, (180_000 / 1_080_000) * 100, 1e-9, 'зөрүү %');
  close(m.rows[0].diff, 10_000_000 * 0.02 * 0.25 * 0.9, 1e-6, '3 сарын зөрүү');
  ok(m.rows.every((r) => !r.max.banks.some((b) => b.bank.id === 'e')), 'нийлмэл хүүтэй банк хамрагдахгүй');
});

test('W5-2. Дутуу хүү: 0% гэж тооцохгүй; хамрагдсан + хамрагдаагүй = нийт; хоосон хугацаа', () => {
  const m = termComparison(w5Dataset(), w5Inputs());
  eq(m.rows[3].covered, 3, '24 сар: d хамрагдахгүй'); eq(m.rows[3].notCovered, 2, '24 сар: d, e хамрагдаагүй');
  close(m.rows[3].min.net, 10_000_000 * 0.12 * 2 * 0.9, 1e-6, 'MIN нь 0 биш, b/c');
  ok(m.rows.every((r) => r.covered + r.notCovered === 5), 'хамрагдсан + хамрагдаагүй = 5');
  const none = termComparison(dataset([product({ rates: [rate(12, 'months', 10)] })]), w5Inputs());
  eq(none.rows[0].empty, true, '3 сар санал алга → empty');
  eq(none.rows[2].empty, false, '12 сар байгаа');
});

test('W5-3. Бодит өгөөжийн ангилал: бүхэлчлэхээс өмнө, |r| < 0.005 н.х. = тэг; эерэг+тэг+сөрөг = хамрагдсан', () => {
  eq(classifyReal(REAL_ZERO_TOLERANCE * 0.8), 'zero', 'хүлцлийн дотор');
  eq(classifyReal(-REAL_ZERO_TOLERANCE * 1.2), 'negative', 'хүлцлээс гадна (бүхэлчилбэл −0.01%)');
  eq(classifyReal(0.0049), 'positive', '0.49% эерэг');
  eq(classifyReal(NaN), null, 'тоо биш');
  // 10 % rate → 9 % after tax over 12 months; q = 9 % ⇒ real ≈ 0 (zero class).
  const zeroDs = dataset([product({ rates: [rate(12, 'months', 10)] })]);
  eq(termComparison(zeroDs, w5Inputs({ inflation: 0.09 })).rows[2].real.zero, 1, 'бодит 0 → тэг');
  for (const q of [0.05, 0.10, 0.134, 0.15]) {
    const m = termComparison(w5Dataset(), w5Inputs({ inflation: q }));
    m.rows.forEach((r) => eq(r.real.positive + r.real.zero + r.real.negative, r.covered, `q=${q}, ${r.months} сар`));
  }
  const r12 = (q) => termComparison(w5Dataset(), w5Inputs({ inflation: q })).rows[2].real;
  eq(r12(0.05).positive, 4, '5%: 12 сар бүгд эерэг');
  eq(r12(0.15).negative, 4, '15%: 12 сар бүгд сөрөг');
  const at134 = r12(0.134);
  eq(`${at134.positive}/${at134.negative}`, '0/4', '13.4%: 12.6% хүртэлх цэвэр өгөөж бүгд сөрөг');
  const at10 = r12(0.10);
  eq(`${at10.positive}/${at10.negative}`, '4/0', '10%: бүгд эерэг (цэвэр ≥ 10.8%)');
});

test('W5-4. Дүн ба эхлэх огноо өөрчлөгдөхөд дахин тооцогдоно; тооцоолуурын оролтыг өөрчлөхгүй', () => {
  const base = termComparison(w5Dataset(), w5Inputs());
  const double = termComparison(w5Dataset(), w5Inputs({ principal: 20_000_000 }));
  close(double.rows[2].max.net, base.rows[2].max.net * 2, 1e-6, '20 сая = 2 дахин');
  const act = dataset([product({ day_count_convention: 'unknown', day_count_source_url: null, rates: [rate(6, 'months', 12)] })]);
  const jan = termComparison(act, w5Inputs({ startDate: D('2026-01-01') })).rows[1];
  const jul = termComparison(act, w5Inputs({ startDate: D('2026-07-01') })).rows[1];
  eq(jan.max.banks[0].days, 181, '1-р сараас 181 хоног');
  eq(jul.max.banks[0].days, 184, '7-р сараас 184 хоног');
  ok(jul.max.net > jan.max.net, 'ACT/365: эхлэх огноо үр дүнг өөрчилнө');
  eq(jan.methods.join(), 'ACT/365', 'арга ACT/365');
  eq(jan.illustrative, true, 'жишээ тооцоо');
  const inp = w5Inputs({ months: 9 });
  termComparison(w5Dataset(), inp);
  eq(inp.months, 9, 'тооцоолуурын хугацаа өөрчлөгдөхгүй');
});

test('W5-5. CSV экспорт: BOM, 17 багана, 4 мөр, бүрэн нарийвчлал, инфляц унтраалттай үед тоо хоосон', () => {
  const m = termComparison(w5Dataset(), w5Inputs());
  const on = toCSV(TERM_COMPARE_HEADERS, termCompareRows(m, { inflationEnabled: true, startISO: '2026-01-01' }));
  ok(on.startsWith(BOM), 'BOM');
  const lines = on.slice(1).trim().split(/\r?\n/);
  eq(lines.length, 5, 'толгой + 4 мөр');
  eq(lines[0].split(',').length, 17, '17 багана');
  ok(lines[3].startsWith('12,4,1,'), '12 сарын мөр');
  ok(lines[3].includes('1260000'), 'MAX бүхэл');
  ok(lines[3].includes('Банк b; Банк c'), 'тэнцүү банкны нэр');
  const off = termCompareRows(m, { inflationEnabled: false, startISO: '2026-01-01' });
  eq(off[2].slice(-4).every((v) => v == null), true, 'инфляц унтраалттай → хоосон');
  const none = termCompareRows(termComparison(dataset([product({ rates: [rate(12, 'months', 10)] })]), w5Inputs()), { inflationEnabled: false, startISO: '2026-01-01' });
  eq(none[0][3], 'Харьцуулах санал байхгүй', 'хоосон хугацаа');
});

test('W5-6. DOM: 4 мөр, сонгосон хугацаа тодорсон, тэнцүү MIN 2 банк, MAX оюу; инфляц унтраахад хэсэг нуугдана', () => {
  const m = termComparison(w5Dataset(), w5Inputs());
  const box = document.createElement('div');
  renderTermCompare(box, m, { selectedMonths: 12, startText: '2026.01.01', onExport: () => {} });
  const rows = box.querySelectorAll('tbody tr');
  eq(rows.length, 4, '4 мөр');
  ok(rows[2].classList.contains('is-selected') && !rows[0].classList.contains('is-selected'), '12 сар тодорсон');
  eq(rows[2].querySelectorAll('.tc-side--min li').length, 2, 'тэнцүү MIN 2 банк');
  ok(rows[2].querySelector('.tc-side--max .tc-amount').textContent.includes('1,260,000'), 'MAX дүн');
  ok(!box.querySelector('.tc-side--min .is-negative'), 'MIN улаан биш');
  ok(!/\b(false|undefined|NaN)\b/.test(box.textContent), 'илүүц текстгүй');
  // Week 5 final: the summary cards became four real-gain charts (renderRealCharts, see W6-3).
  const rs = document.createElement('div');
  document.body.append(rs);
  renderRealCharts(rs, m, { enabled: true, startText: '2026.01.01' });
  eq(rs.hidden, false, 'асаалттай');
  eq(rs.querySelectorAll('.rs-card').length, 4, '4 карт');
  ok(rs.querySelector('.rg-val.is-negative'), 'сөрөг утга');
  renderRealCharts(rs, m, { enabled: false });
  eq(rs.hidden, true, 'унтраалттай → hidden');
  eq(rs.childElementCount, 0, 'хоосон зай үлдэхгүй');
  rs.remove();
});

async function w5DataCheck() {
  const name = 'W5-7. Бодит өгөгдөл (локал нөөц CSV, 10 сая, 2026-11-25, ACT/365): MAX/MIN/зөрүү, 10/10/8/7 банк, 13.4%-д бүгд сөрөг, 5%-д бүгд эерэг';
  try {
    const catalog = await fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json());
    const sheets = await loadSheetsData({ sheetsUrl: '', fallbackUrl: '../data/clean/rates_clean.csv' });
    const ds = buildResearchDataset(catalog, sheets);
    const inp = (q) => inputs({ principal: 10_000_000, months: 12, startDate: D('2026-11-25'), today: D('2026-11-25'), inflation: q });
    const snapshot = () => evaluateDataset(ds, inp(0.134)).ranked.map((e) => `${e.bank.id}:${e.offer.totalNetInterest}`).join();
    const before = snapshot();
    const m = termComparison(ds, inp(0.134));
    eq(m.rows.map((r) => r.covered).join(), '10,10,8,7', 'хамрагдсан');
    ok(m.rows.every((r) => r.covered + r.notCovered === 12), '12 банк');
    const r12 = m.rows[2];
    eq(r12.max.banks.map((b) => b.bank.id).join(), 'capitron', '12 сар MAX');
    close(r12.max.net, 1_278_000, 1e-6, '1 278 000 ₮');
    eq(r12.min.banks.map((b) => b.bank.id).join(), 'nibank', '12 сар MIN');
    close(r12.min.net, 1_080_000, 1e-6, '1 080 000 ₮');
    close(r12.diff, 198_000, 1e-6, 'зөрүү 198 000 ₮');
    eq(m.rows[1].min.banks.map((b) => b.bank.id).sort().join(), 'khan,state', '6 сар: тэнцүү MIN (ХААН, Төрийн)');
    eq(m.rows[0].max.banks[0].bank.id, 'transbank', '3 сар MAX Тээвэр');
    ok(m.rows.every((r) => r.real.negative === r.covered), '13.4%: бүгд сөрөг');
    ok(termComparison(ds, inp(0.05)).rows.every((r) => r.real.positive === r.covered), '5%: бүгд эерэг');
    eq(snapshot(), before, 'үндсэн эрэмбэ өөрчлөгдөхгүй');
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: e.message });
  }
}

// ---------------------------------------------------------------- Week 5 final: real money gain charts (W6)

const W6_QS = [0, 0.05, 0.075, 0.10, 0.134, 0.15];
function w6Host() {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-10000px;top:0;width:1200px';
  document.body.append(host);
  return host;
}
const chartCount = () => Object.keys(window.Chart?.instances ?? {}).length;

test('W6-1. Бодит мөнгөн өгөөж = хөдөлгүүрийн realGainLoss = todayValue − үндсэн дүн = дүн × realReturn; эрэмбэ ихээс бага', () => {
  for (const q of W6_QS) {
    const inp = w5Inputs({ inflation: q });
    const m = termComparison(w5Dataset(), inp);
    m.rows.forEach((r) => {
      const ranked = evaluateDataset(w5Dataset(), { ...inp, months: r.months }).ranked;
      eq(r.realEntries.length, r.covered, `${r.months} сар: мөрийн тоо`);
      r.realEntries.forEach((it, i) => {
        const o = ranked.find((e) => e.bank.id === it.bank.id).offer;
        eq(it.realGain, o.realGainLoss, 'хөдөлгүүрийн бэлэн утга');
        close(it.realGain, o.todayValue - inp.principal, 1e-6, 'todayValue − P');
        close(it.realGain, inp.principal * o.realReturn, 1e-6, 'P × realReturn');
        if (i > 0) ok(r.realEntries[i - 1].realGain >= it.realGain, 'ихээс бага');
        if (it.cls !== 'zero') eq(Math.sign(it.realGain), it.cls === 'positive' ? 1 : -1, 'ангиллын тэмдэг = мөнгөн утгын тэмдэг');
      });
      if (q === 0) r.realEntries.forEach((it) => close(it.realGain, ranked.find((e) => e.bank.id === it.bank.id).offer.totalNetInterest, 1e-6, 'q=0 → цэвэр хүү'));
    });
  }
});

test('W6-2. Ангилал: эерэг + сөрөг + тэг = хамрагдсан; хамрагдсан + хамрагдаагүй = нийт; холимог тохиолдол', () => {
  for (const q of W6_QS) {
    termComparison(w5Dataset(), w5Inputs({ inflation: q })).rows.forEach((r) => {
      eq(r.real.positive + r.real.negative + r.real.zero, r.covered, `q=${q} ${r.months} сар`);
      eq(r.covered + r.notCovered, 5, 'нийт 5');
      eq(r.realEntries.filter((it) => it.cls === 'negative').length, r.real.negative, 'тоо = графикийн мөр');
    });
  }
  const mixed = termComparison(w5Dataset(), w5Inputs({ inflation: 0.115 })).rows[2];
  eq(mixed.realEntries.map((it) => `${it.bank.id}:${it.cls}`).join(), 'a:positive,d:positive,b:negative,c:negative', '11.5%: холимог');
  eq(realAxis([-5, -20]).max, 0, 'бүгд сөрөг → эерэг тал хоосон биш');
  eq(realAxis([5, 20]).min, 0, 'бүгд эерэг → 0-ээс эхэлнэ');
  const ax = realAxis([-68_500, 125_000]);
  ok(ax.min <= -68_500 && ax.max >= 125_000 && ax.min < 0 && ax.max > 0, 'холимог → 0 дотор');
  ok(Number.isInteger(Math.round(ax.min / ax.step)) && Math.abs(ax.min / ax.step - Math.round(ax.min / ax.step)) < 1e-9, '0 нь хуваарийн цэг');
  eq(formatMNT(125_000, { signed: true }), '+125,000 ₮', 'эерэг формат');
  eq(formatMNT(-68_500, { signed: true }), '−68,500 ₮', 'сөрөг формат');
  eq(formatMNT(0, { signed: true }), '0 ₮', 'тэг формат');
});

test('W6-3. DOM/Chart.js: 4 график, мөрийн тоо, эрэмбэ, өнгө, дүн; хоосон хугацаа; давхар instance үүсэхгүй; унтраахад нуугдана', () => {
  ok(typeof window.Chart === 'function', 'Chart.js ачаалагдсан');
  const host = w6Host();
  const before = chartCount();
  const ds = dataset([
    ...w5Dataset().products,
    product({ id: 'z-p', bank_id: 'z', rates: [rate(12, 'months', 10)] }),
  ]);
  const render = (q, principal = 10_000_000) => {
    const m = termComparison(ds, w5Inputs({ inflation: q, principal }));
    renderRealCharts(host, m, { enabled: true, startText: '2026.01.01' });
    return m;
  };
  try {
    const m = render(0.115);
    const cards = host.querySelectorAll('.rs-card');
    eq(cards.length, 4, '4 карт');
    eq([...cards].map((c) => c.querySelector('.rs-term').textContent).join('|'), '3 сарын бодит өгөөж|6 сарын бодит өгөөж|12 сарын бодит өгөөж|24 сарын бодит өгөөж', 'гарчиг');
    eq(host.querySelector('.rs-title').textContent, 'Инфляц тооцсон бодит өгөөжийн харьцуулалт', 'хэсгийн гарчиг');
    const sub = host.querySelector('.rs-sub').textContent;
    ok(sub.includes('10,000,000 ₮') && sub.includes('11.50%') && sub.includes('2026.01.01') && sub.includes('тооцооллын арга'), 'дэд гарчиг');
    eq(chartCount() - before, 4, '4 Chart instance');
    const c12 = cards[2];
    const r12 = m.rows[2];
    const chart = window.Chart.getChart(c12.querySelector('canvas'));
    eq(chart.data.datasets[0].data.join(), r12.realEntries.map((it) => it.realGain).join(), 'баганы утга = хөдөлгүүр');
    eq(chart.data.datasets[0].barThickness, REAL_BAR_PX, 'баганын зузаан');
    ok(REAL_BAR_PX >= 10 && REAL_BAR_PX <= 12 && REAL_ROW_PX >= 16 && REAL_ROW_PX <= 18, 'хэмжээс');
    eq(c12.querySelectorAll('.rg-name').length, r12.covered, 'мөрийн тоо = хамрагдсан');
    eq([...c12.querySelectorAll('.rg-name')].map((n) => n.title).join(), r12.realEntries.map((it) => it.bank.name).join(), 'нэр + tooltip, эрэмбэ');
    eq([...c12.querySelectorAll('.rg-val')].map((v) => v.textContent).join('|'), r12.realEntries.map((it) => formatMNT(it.realGain, { signed: true })).join('|'), 'дүн');
    const colours = chart.data.datasets[0].backgroundColor;
    r12.realEntries.forEach((it, i) => {
      const cls = c12.querySelectorAll('.rg-val')[i].className;
      ok(cls.includes(it.cls === 'positive' ? 'is-positive' : it.cls === 'negative' ? 'is-negative' : 'is-zero'), 'текстийн өнгө');
      eq(colours[i], it.cls === 'positive' ? '#34D399' : it.cls === 'negative' ? '#FB7185' : '#94A3B8', 'баганын өнгө');
    });
    ok(colours.includes('#34D399') && colours.includes('#FB7185'), '11.5%: ногоон ба улаан хоёулаа');
    eq(chart.options.scales.x.title.text, 'Бодит өгөөж (₮)', 'X тэнхлэг');
    ok(chart.options.scales.x.min < 0 && chart.options.scales.x.max > 0, 'холимог → 0 дунд');
    ok(chart.config.plugins.some((pl) => pl.id === 'realZeroLine'), '0 шугам үргэлж зурагдана');
    eq(realAxis([-541_699], 1).min, -600_000, 'нарийн график: тэнхлэг хэт урт биш');
    eq(c12.querySelector('.rs-counts').textContent, `Эерэг: ${r12.real.positive} · Сөрөг: ${r12.real.negative} · Хамрагдаагүй: ${r12.notCovered}`, 'тоон мөр, тэг нуугдсан');
    ok(cards[3].querySelector('.rs-counts').textContent.includes('Хамрагдаагүй: 3'), '24 сар: d, e, z хамрагдаагүй');
    ok(!/\b(false|undefined|NaN)\b/.test(host.textContent), 'илүүц текстгүй');

    // Inflation change: same instances, new values.
    const neg = render(0.15);
    eq(window.Chart.getChart(c12.querySelector('canvas')), chart, 'instance дахин ашиглагдсан');
    eq(chart.data.datasets[0].data.join(), neg.rows[2].realEntries.map((it) => it.realGain).join(), 'инфляц → шинэчлэгдсэн');
    eq(chart.options.scales.x.max, 0, '15%: бүгд сөрөг → max 0');
    // Principal change: money values double.
    const dbl = render(0.15, 20_000_000);
    neg.rows[2].realEntries.forEach((it, i) => close(dbl.rows[2].realEntries[i].realGain, it.realGain * 2, 1e-6, 'дүн × 2'));
    for (let i = 0; i < 5; i += 1) render(0.05 + i * 0.01);
    eq(chartCount() - before, 4, 'олон удаа шинэчлэхэд 4 instance хэвээр');
    eq(host.querySelectorAll('canvas').length, 4, 'canvas давхардахгүй');

    // A term with no eligible bank.
    const onlyTwelve = termComparison(dataset([product({ rates: [rate(12, 'months', 10)] })]), w5Inputs());
    renderRealCharts(host, onlyTwelve, { enabled: true, startText: '2026.01.01' });
    const c3 = host.querySelector('.rs-card[data-months="3"]');
    eq(c3.querySelector('.rs-empty').hidden, false, 'Харьцуулах санал байхгүй');
    eq(c3.querySelector('.rg').hidden, true, '0 ₮ мөр зурахгүй');
    eq(chartCount() - before, 1, 'хоосон хугацааны instance устсан');

    renderRealCharts(host, onlyTwelve, { enabled: false, startText: '' });
    eq(host.hidden, true, 'унтраалттай → hidden');
    eq(host.childElementCount, 0, 'хоосон зай үлдэхгүй');
    eq(chartCount() - before, 0, 'бүх instance устсан');
  } finally {
    renderRealCharts(host, termComparison(ds, w5Inputs()), { enabled: false });
    host.remove();
  }
});

async function w6DataCheck() {
  const name = 'W6-4. Бодит өгөгдөл (локал нөөц CSV, 10 сая, 2026-11-25): 6 инфляцын утгаар бодит дүн = хөдөлгүүр, ангиллын нийлбэр, q=0-д цэвэр хүү, 13.4%-д бүгд сөрөг; үндсэн эрэмбэ өөрчлөгдөхгүй';
  try {
    const catalog = await fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json());
    const sheets = await loadSheetsData({ sheetsUrl: '', fallbackUrl: '../data/clean/rates_clean.csv' });
    eq(sheets.source, 'fallback', 'нөөц эх үүсвэр');
    const ds = buildResearchDataset(catalog, sheets);
    const inp = (q) => inputs({ principal: 10_000_000, months: 12, startDate: D('2026-11-25'), today: D('2026-11-25'), inflation: q });
    const snapshot = () => evaluateDataset(ds, inp(0.134)).ranked.map((e) => `${e.bank.id}:${e.offer.totalNetInterest}`).join();
    const before = snapshot();
    for (const q of W6_QS) {
      termComparison(ds, inp(q)).rows.forEach((r) => {
        eq(r.real.positive + r.real.negative + r.real.zero, r.covered, `q=${q}`);
        eq(r.covered + r.notCovered, 12, '12 банк');
        const ranked = evaluateDataset(ds, { ...inp(q), months: r.months }).ranked;
        r.realEntries.forEach((it) => {
          const o = ranked.find((e) => e.bank.id === it.bank.id).offer;
          eq(it.realGain, o.realGainLoss, 'хөдөлгүүр');
          if (q === 0) close(it.realGain, o.totalNetInterest, 1e-6, 'q=0');
        });
      });
    }
    ok(termComparison(ds, inp(0.134)).rows.every((r) => r.realEntries.every((it) => it.realGain < 0)), '13.4%: бүгд сөрөг');
    ok(termComparison(ds, inp(0.05)).rows.every((r) => r.realEntries.every((it) => it.realGain > 0)), '5%: бүгд эерэг');
    eq(snapshot(), before, 'үндсэн эрэмбэ өөрчлөгдөхгүй');
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: e.message });
  }
}

// ---------------------------------------------------------------- report

// ---------------------------------------------------------------- Week 6 Step 7: I-05 selection
// twoBankDataset at 22 сая: 12 сар → b №1 (15%), a №2 (14%); 3 сар → зөвхөн a; 1 сар → зөвхөн b (30 өдөр ≈).

test('I05-1. Автомат сонголт: гараар сонгоогүй үед хугацаа/дүн солигдоход шинэ №1-ийг дагана', () => {
  const ds = twoBankDataset();
  let sel = resolveBankSelection({}, evaluateDataset(ds, inputs()).ranked);
  eq(JSON.stringify(sel), JSON.stringify({ bankId: 'b', manual: false, dropped: null }), '12 сар → b');
  sel = resolveBankSelection(sel, evaluateDataset(ds, inputs({ months: 3 })).ranked);
  eq(sel.bankId, 'a', '3 сар → шинэ №1 a'); eq(sel.manual, false, 'автомат хэвээр'); eq(sel.dropped, null, 'мэдэгдэлгүй');
  sel = resolveBankSelection(sel, evaluateDataset(ds, inputs()).ranked);
  eq(sel.bankId, 'b', '12 сар руу буцахад дахин b (өмнөх автомат сонголт «наалдахгүй»)');
  sel = resolveBankSelection(sel, evaluateDataset(ds, inputs({ principal: 5_000_000 })).ranked);
  eq(sel.bankId, 'a', 'дүн 5 сая → b доод дүнгүй → a №1');
});

test('I05-2. Гараар сонголт: эрэмбэд байгаа бол хугацаа/дүн солигдсон ч хадгалагдана; эрэмбэ өөрчлөгдөхгүй', () => {
  const ds = twoBankDataset();
  const r12 = evaluateDataset(ds, inputs());
  const order = r12.ranked.map((e) => e.bank.id).join(',');
  let sel = resolveBankSelection({ bankId: 'a', manual: true }, r12.ranked);
  eq(JSON.stringify(sel), JSON.stringify({ bankId: 'a', manual: true, dropped: null }), 'a (№2) хадгалагдана');
  sel = resolveBankSelection(sel, evaluateDataset(ds, inputs({ months: 3 })).ranked);
  eq(sel.bankId, 'a', '3 сар → a'); eq(sel.manual, true, 'гараар хэвээр');
  const again = evaluateDataset(ds, inputs());
  sel = resolveBankSelection(sel, again.ranked);
  eq(sel.bankId, 'a', '12 сар руу буцахад №1 (b) болж солигдохгүй');
  eq(again.ranked.map((e) => e.bank.id).join(','), order, 'эрэмбийн дараалал сонголтоос үл хамаарна');
  eq(again.ranked[0].bank.id, 'b', '№1 b хэвээр');
  sel = resolveBankSelection(sel, evaluateDataset(ds, inputs({ principal: 40_000_000 })).ranked);
  eq(sel.bankId, 'a', 'дүн солигдсон ч a');
});

test('I05-3. D15(1): гараар сонгосон банк эрэмбээс гарвал №1 (эсвэл хоосон төлөв), автомат руу шилжиж, шалтгаан нэрлэгдэнэ', () => {
  const ds = twoBankDataset();
  let sel = resolveBankSelection({ bankId: 'b', manual: true }, evaluateDataset(ds, inputs()).ranked);
  eq(sel.bankId, 'b', 'b гараар');
  sel = resolveBankSelection(sel, evaluateDataset(ds, inputs({ months: 3 })).ranked);
  eq(JSON.stringify(sel), JSON.stringify({ bankId: 'a', manual: false, dropped: 'b' }), '3 сар → b эрэмбэд алга → a, dropped b');
  sel = resolveBankSelection(sel, evaluateDataset(ds, inputs()).ranked);
  eq(JSON.stringify(sel), JSON.stringify({ bankId: 'b', manual: false, dropped: null }), 'дараа нь автомат: №1');
  const none = resolveBankSelection({ bankId: 'a', manual: true }, []);
  eq(JSON.stringify(none), JSON.stringify({ bankId: null, manual: false, dropped: 'a' }), 'санал алга → хоосон төлөв');
  eq(resolveBankSelection({ bankId: null, manual: true }, evaluateDataset(ds, inputs()).ranked).bankId, 'b', 'id-гүй гараар → №1');
});

test('I05-4. DOM: гараар сонгосон банкны тууз, «№1 банкийг харуулах», эрэмбээс гарсан банкны мэдэгдэл', () => {
  const ds = twoBankDataset();
  const r = evaluateDataset(ds, inputs());
  const box = document.createElement('section');
  let clicked = 0;
  renderFeatured(box, r.ranked[1], { inflationEnabled: false, principalValid: true }, { onFollowTop: () => { clicked += 1; } });
  ok(box.querySelector('.feat-ribbon--selected')?.textContent.includes('эрэмбэ №2'), 'сонгосон тууз №2');
  const btn = box.querySelector('.feat-follow-top');
  ok(btn && btn.tagName === 'BUTTON' && btn.type === 'button', '№1 руу буцах товч');
  btn.click(); eq(clicked, 1, 'товч дуудагдана');
  eq(box.querySelector('.feat-notice'), null, 'мэдэгдэлгүй');
  renderFeatured(box, r.ranked[0], { inflationEnabled: false, principalValid: true }, { droppedBankName: 'Банк <b>' });
  const n = box.querySelector('.feat-notice');
  ok(n && n.textContent.includes('«Банк <b>»') && n.querySelector('b') === null, 'мэдэгдэл, нэр текстээр (escape)');
  eq(n.getAttribute('role'), 'status', 'role=status');
  eq(box.querySelector('.feat-follow-top'), null, '№1 үед товчгүй');
  renderFeatured(box, r.ranked[0], { inflationEnabled: false, principalValid: true });
  eq(box.querySelector('.feat-notice'), null, 'анхдагч дуудалтад мэдэгдэлгүй');
});

// ---------------------------------------------------------------- UX improvement 3.1–3.8 (2026-12-23, D23–D26)

const condDataset = () => ({
  ...dataset([
    product({ id: 'pa', bank_id: 'a', name: 'Ерөнхий', payout_frequency: 'unknown', day_count_convention: null, verification_status: 'research',
      rates: [rate(12, 'months', 14.2, { sheets_term: 'm12', verification_status: 'research' }), rate(6, 'months', 11, { sheets_term: 'm6', verification_status: 'research' })] }),
    product({ id: 'pb', bank_id: 'b', verification_status: 'research', rates: [rate(12, 'months', 14, { sheets_term: 'm12', verification_status: 'research' })] }),
  ]), dataset_status: 'research',
});
const condFile = () => ({
  schema_version: 1,
  insurance: { limit_mnt: 20_000_000, text: 'Хязгаар', legal_basis: 'Хууль', source_url: SRC },
  banks: { a: {
    product_name: 'Онлайн', min_principal_mnt: 10_000, payout: 'at_maturity', verified_at: '2026-12-23',
    open_branch: { status: 'no', text: 'Боломжгүй' }, open_online: { status: 'yes', text: 'Боломжтой' },
    conditional: { id: 'a-online', question: 'Онлайн?', requirement: 'онлайнаар нээх', rates: { m12: 14.2, m6: 11 }, standard: { m12: 13.2 }, standard_label: 'салбар', standard_source_url: SRC, standard_checked: '2026-12-23' },
  } },
});

test('UX-1. Лавлагаа тооцоо: 22 сая, 12 сар, 14.2%, инфляц 13.4%', () => {
  const o = offerFor(product({ day_count_convention: null, rates: [rate(12, 'months', 14.2)] }), { principal: 22_000_000, months: 12, start: '2026-12-23', q: 0.134 });
  eq(o.eligibleDays, 365, 'хоног'); close(o.grossInterest, 3_124_000, 1e-6, 'нийт хүү'); close(o.tax, 312_400, 1e-6, 'татвар');
  close(o.totalNetInterest, 2_811_600, 1e-6, 'цэвэр'); close(o.totalNominalProceeds, 24_811_600, 1e-6, 'эцсийн');
  close(o.totalNetInterest / o.principal, 0.1278, 1e-12, 'цэвэр өгөөж');
  close(o.todayValue, 24_811_600 / 1.134, 1e-3, 'худалдан авах чадвар'); eq(Math.round(o.realGainLoss), -120_282, 'өөрчлөлт');
  close(o.realReturn, -0.005467, 1e-5, 'бодит');
});

test('UX-2. Эрэмбэ: яг тэнцүү → ижил байр (1,2,3,4,5,5,5,8); зөвхөн бүхэлчилсэн тэнцүү → тусдаа байр', () => {
  const r = evaluateDataset(dataset([14.2, 14, 12.5, 12.3, 12.2, 12.2, 12.2, 12].map((v, i) => product({ id: `p${i}`, bank_id: `b${i}`, rates: [rate(12, 'months', v)] }))), inputs());
  eq(r.ranked.map((e) => e.rank).join(), '1,2,3,4,5,5,5,8', 'байр');
  eq(r.ranked.filter((e) => e.tied).length, 3, 'тэнцсэн'); ok(r.ranked.every((e) => !e.tieHidden), 'яг тэнцүүг «бүхэлчилсэн» гэхгүй');
  const n = evaluateDataset(dataset([12.2001, 12.2].map((v, i) => product({ id: `p${i}`, bank_id: `b${i}`, rates: [rate(12, 'months', v)] }))), inputs());
  eq(n.ranked.map((e) => e.rank).join(), '1,2', 'тусдаа байр'); ok(n.ranked.every((e) => e.tieHidden && !e.tied), 'бүхэлчилсний дараа ижил');
});

test('UX-3. Шинэчлэлт: 0/7/8/30/31 хоног, хоосон, ирээдүйн огноо; Улаанбаатарын өдөр', () => {
  const at = (iso) => freshnessLevel(iso, D('2026-12-31'));
  eq(['2026-12-31', '2026-12-24', '2026-12-23', '2026-12-01', '2026-11-30'].map((d) => at(d).level).join(), 'fresh,fresh,recheck,recheck,overdue', 'босго');
  eq(at('2026-11-30').ageDays, 31, 'хоног');
  eq([null, '', 'x', '2027-01-01'].map((d) => at(d).level).join(), 'unknown,unknown,unknown,unknown', 'тодорхойгүй');
  eq(at('2026-12-01').label, 'Дахин нягтлах шаардлагатай', 'нэр');
  eq(ulaanbaatarISO(new Date('2026-12-31T15:59:00Z')), '2026-12-31', '23:59'); eq(ulaanbaatarISO(new Date('2026-12-31T16:00:00Z')), '2027-01-01', '00:00');
  eq(formatDateTimeUB(new Date('2026-12-31T16:05:00Z')), '2027.01.01 00:05', 'цаг');
});

test('UX-4. Болзолт хүү: тодорхойгүй / хангана / хангахгүй; стандарт хүү байхгүй бол таамаглахгүй', () => {
  const ds = condDataset(); const before = JSON.stringify(ds); const c = condFile();
  const run = (choice, months = 12) => evaluateDataset(applyConditions(ds, c, choice ? { 'a-online': choice } : {}), inputs({ months }));
  const u = run().ranked[0]; eq(`${u.bank.id}:${u.conditional.status}`, 'a:unconfirmed', 'анхдагч');
  eq(u.product.name, 'Онлайн', 'нэр нөхөгдөнө'); eq(u.product.min_principal_mnt, 10_000, 'доод дүн'); eq(u.offer.payoutAssumed, false, 'олголт мэдэгдэнэ');
  eq(run('yes').ranked[0].conditional.status, 'confirmed', 'хангана');
  const no = run('no'); eq(no.ranked[0].bank.id, 'b', 'стандарт хүүгээр b тэргүүлнэ');
  const a = no.ranked.find((e) => e.bank.id === 'a'); close(a.offer.annualPercent, 13.2, 1e-9, 'нийтлэгдсэн стандарт'); eq(a.evidence.researcher, 'OFFICIAL_PAGE', 'судлаач нягталсан гэж тэмдэглэхгүй');
  ok(!run('no', 6).ranked.some((e) => e.bank.id === 'a'), 'стандарт хүүгүй бол эрэмбэд орохгүй');
  eq(run('no', 6).nonRanked.find((n) => n.bank.id === 'a').category, 'missing', 'шалтгаан: баталгаажаагүй');
  eq(JSON.stringify(ds), before, 'эх dataset өөрчлөгдөхгүй');
  eq(evaluateDataset(applyConditions(ds, null), inputs()).ranked[0].conditional, null, 'файлгүй үед ажиллана');
  eq(conditionalQuestions(ds, c, 12).length, 1, 'асуулт'); eq(conditionalQuestions(ds, c, 24).length, 0, '24 сард асуултгүй');
  eq(declineAll(c)['a-online'], 'no', 'бүгд хангахгүй');
  const moved = condDataset(); moved.products[0].rates[0].annual_percent = 15;
  eq(evaluateDataset(applyConditions(moved, c, { 'a-online': 'no' }), inputs()).ranked.some((e) => e.bank.id === 'a'), false, 'хүснэгтийн хүү өөрчлөгдвөл хуучин стандартыг ашиглахгүй');
  eq(evaluateDataset(applyConditions(ds, c), inputs({ principal: 9_999 })).ranked.some((e) => e.bank.id === 'a'), false, 'доод дүнгээс бага');
  eq(evaluateDataset(applyConditions(ds, c), inputs({ principal: 10_000 })).ranked.some((e) => e.bank.id === 'a'), true, 'доод дүнтэй тэнцүү');
});

test('UX-5. Нөхцөлийн жагсаалт: мэдэгдэж буй / санал болгодоггүй / баталгаажаагүй ялгаатай; даатгалын хязгаар', () => {
  const c = condFile(); const r = evaluateDataset(applyConditions(condDataset(), c), inputs());
  const rows = (id) => new Map(conditionRows(r.ranked.find((e) => e.bank.id === id), c).map((x) => [x.key, x]));
  const a = rows('a'); eq([a.get('online').kind, a.get('branch').kind, a.get('early').kind].join(), 'known,no,unknown', 'төрөл');
  eq(a.get('early').value, 'Мэдээлэл баталгаажаагүй', 'үл мэдэгдэх');
  const b = rows('b'); ok(b.get('min').kind === 'unknown' && b.get('online').kind === 'unknown', 'нөхцөлгүй банк');
  ok([...a.values(), ...b.values()].every((x) => x.label && x.value), 'хоосон мөргүй');
  eq(exceedsInsurance(r.ranked[0].offer, c), true, '22 сая > 20 сая');
  const small = evaluateDataset(applyConditions(condDataset(), c), inputs({ principal: 1_000_000 }));
  eq(exceedsInsurance(small.ranked[0].offer, c), false, '1 сая');
});

test('UX-6. Тайлбар: инфляц унтраалттай, эерэг, сөрөг, тэг; дүн хөдөлгүүртэй ижил', () => {
  const ds = twoBankDataset(); const at = (q, i = 0) => { const r = evaluateDataset(ds, inputs({ inflation: q })); return [r.ranked[i], r.ranked[0]]; };
  const [e, top] = at(0.1);
  eq(buildInsight(null), null, 'саналгүй'); eq(buildInsight(e, { topEntry: top }).tone, 'neutral', 'унтраалттай');
  const pos = buildInsight(e, { inflationEnabled: true, topEntry: top }); eq(pos.tone, 'positive', 'эерэг');
  ok(pos.lines.join(' ').includes(formatMNT(e.offer.todayValue)), 'өнөөгийн үнэ цэн');
  const [ne] = at(0.3); const neg = buildInsight(ne, { inflationEnabled: true }); eq(neg.tone, 'negative', 'сөрөг');
  ok(neg.lines.join(' ').includes('Банк таны үндсэн мөнгөнөөс хасна гэсэн үг биш'), 'үндсэн мөнгөний тайлбар');
  const [z] = at(netReturnOf(e.offer)); eq(buildInsight(z, { inflationEnabled: true }).tone, 'zero', 'тэг');
  const [second, first] = at(0, 1); ok(buildInsight(second, { topEntry: first }).lines.some((l) => l.includes(formatMNT(first.offer.totalNetInterest - second.offer.totalNetInterest))), '№1-тэй зөрүү');
  ok(!/хамгийн сайн|аюулгүй|баталгаатай/i.test([...pos.lines, ...neg.lines].join()), 'амлалтгүй');
});

test('UX-7. Банк харьцуулах: 2–3 банк, давхардал, 4 дэх, боломжгүй банк, солих, хасах, зөрүү', () => {
  const ds = dataset(['a', 'b', 'c', 'd'].map((id, i) => product({ id: `p${id}`, bank_id: id, rates: [rate(12, 'months', 14 - i)] })), { banks: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: `Банк ${id}` })) });
  const r = evaluateDataset(ds, inputs()); const add = (ids, id) => addBank(ids, id, r.ranked);
  let s = add([], 'a'); s = add(s.ids, 'c'); eq(s.ids.join(), 'a,c', 'хоёр банк');
  eq(add(s.ids, 'a').error, 'duplicate', 'давхардал'); eq(add(s.ids, 'e').error, 'unavailable', 'саналгүй');
  const two = comparisonModel(r, s.ids); close(two.difference, 22_000_000 * 0.02 * 0.9, 1e-6, 'зөрүү'); eq(two.highest[0].bank.id, 'a', 'өндөр');
  s = add(s.ids, 'b'); eq(comparisonModel(r, s.ids).entries.length, 3, 'гурван банк'); eq(add(s.ids, 'd').error, 'full', '4 дэх');
  eq(replaceBank(s.ids, 'c', 'd', r.ranked).ids.join(), 'a,d,b', 'солих'); eq(replaceBank(s.ids, 'c', 'a', r.ranked).error, 'duplicate', 'солихдоо давхардал');
  eq(removeBank(s.ids, 'a').join(), 'c,b', 'хасах'); eq(comparisonModel(r, ['a']).ready, false, 'нэг банк хангалтгүй');
  const gone = comparisonModel(r, ['a', 'e']); ok(gone.slots[1].entry === null && gone.slots[1].reason && !gone.ready, 'боломжгүй банк шалтгаантай');
  const rows = (infl) => comparisonRows(two, { inflationEnabled: infl, conditions: null, statusOf: () => 'x' }).map((x) => x.label);
  eq(rows(true).length - rows(false).length, 2, 'бодит мөрүүд зөвхөн инфляцтай'); ok(rows(false).includes('Хугацаанаас өмнө цуцлах'), 'нөхцөл');
});

test('UX-8. DOM: харьцуулах хэсэг хоосон/2/3 банк, үйлдэл, escape; эрэмбийн нэмэлт багана', () => {
  const ds = twoBankDataset(); ds.banks[0].name = 'Банк <b>a</b>';
  const r = evaluateDataset(ds, inputs({ inflation: 0.3 })); const box = document.createElement('section'); const log = [];
  const actions = Object.fromEntries(['onAdd', 'onReplace', 'onRemove', 'onClear', 'onSuggest'].map((k) => [k, (...a) => log.push(`${k}:${a.filter((x) => typeof x === 'string').join()}`)]));
  const draw = (ids, message = '') => renderComparison(box, comparisonModel(r, ids), { ranked: r.ranked, inflationEnabled: true, conditions: null, months: 12, actions, message });
  draw([]); ok(box.querySelector('.empty-state') && !box.querySelector('table'), 'хоосон'); box.querySelector('#cmp-suggest').click();
  draw(['a', 'b'], 'мэдэгдэл'); eq(box.querySelectorAll('thead th').length, 3, '2 банк'); eq(box.querySelector('b'), null, 'escape');
  ok(box.querySelector('.cmp-diff').textContent.includes('Цэвэр хүүгийн орлогын зөрүү: '), 'зөрүү'); eq(box.querySelector('[role=status]').textContent, 'мэдэгдэл', 'status');
  ok([...box.querySelectorAll('select, button')].every((n) => n.getAttribute('aria-label') || n.textContent.trim()), 'нэртэй удирдлага');
  box.querySelector('.cmp-remove').click(); box.querySelector('#cmp-clear').click(); eq(log.join('|'), 'onSuggest:|onRemove:a|onClear:', 'үйлдэл');
  draw(['a', 'c']); ok(box.textContent.includes('Харьцуулах боломжгүй'), 'боломжгүй банк');
  const head = document.createElement('div'); const body = document.createElement('div'); let toggled = null;
  renderRanking({ head, body }, r, { months: 12, principal: 22_000_000, selectedBankId: 'a', inflationEnabled: true }, () => {}, { compareIds: ['a'], onCompare: (id) => { toggled = id; } });
  eq(body.querySelectorAll('thead th').length, 10, '8 + бодит + харьцуулах'); ok(body.textContent.includes(r.ranked[0].displayRealReturn), 'бодит өгөөж');
  eq(body.querySelectorAll('.cmp-toggle[aria-pressed="true"]').length, 1, 'сонгосон'); body.querySelector('.cmp-toggle').click(); ok(toggled, 'товч');
});

test('UX-9. DOM: болзолт хүүгийн карт, асуулт; инфляцын 5/6 үзүүлэлт; тайлбар', () => {
  const c = condFile(); const ds = condDataset(); const r = evaluateDataset(applyConditions(ds, c), inputs({ inflation: 0.134 })); const box = document.createElement('section');
  renderFeatured(box, r.ranked[0], { inflationEnabled: true, principalValid: true, months: 12 }, { conditions: c, standardTop: r.ranked[1] });
  ok(box.querySelector('.feat-ribbon').textContent.includes('болзолт хүүгээр'), 'тууз'); ok(box.querySelector('.feat-condition').textContent.includes('онлайнаар нээх') && box.querySelector('.feat-condition').textContent.includes('Банк b'), 'шаардлага, стандарт тэргүүн');
  eq(box.querySelectorAll('.feat-infl__item').length, 5, '12 сар: 5 карт (T=1)'); eq(box.querySelectorAll('.cond__row').length, 10, 'нөхцөл'); ok(box.textContent.includes('Банкны албан ёсны мэдээлэл'), 'холбоос');
  const r6 = evaluateDataset(applyConditions(ds, c), inputs({ months: 6, inflation: 0.134 })); renderFeatured(box, r6.ranked[0], { inflationEnabled: true, principalValid: true, months: 6 });
  eq(box.querySelectorAll('.feat-infl__item').length, 6, '6 сар: жилчилсэн нэмэгдэнэ');
  const q = document.createElement('section'); let ans = null; renderConditionQuestions(q, conditionalQuestions(ds, c, 12), {}, (id, v) => { ans = `${id}:${v}`; });
  eq(q.querySelectorAll('fieldset input[type=radio]').length, 3, '3 сонголт'); eq(q.querySelector('input:checked').value, 'unknown', 'анхдагч'); document.body.append(q); q.querySelector('input[value=no]').click(); q.remove(); eq(ans, 'a-online:no', 'хариулт');
  const ins = document.createElement('section'); renderInsight(ins, buildInsight(r.ranked[0], { inflationEnabled: true })); ok(ins.className.includes('insight--negative') && !ins.hidden, 'тайлбар'); renderInsight(ins, null); eq(ins.hidden, true, 'нуугдана');
});

test('UX-10. Толгой ба өгөгдлийн тайлбар: live / fallback / алдаа, шалгасан ба татсан огноо тусдаа', () => {
  const base = { dataset_status: 'research', snapshot_at: '2026-11-25', banks: [{ id: 'a', name: 'Банк a' }], products: [], inflation: { annual_percent: 14, observed_period: '2026-11', published_at: '2026-12-08', source_url: SRC } };
  const mk = (research) => ({ ...base, research: { terms: [12], url: SRC, loadedAt: new Date('2026-12-23T02:00:00Z'), ...research } });
  const h = document.createElement('div'); const b = document.createElement('div'); const today = D('2026-12-23');
  renderHeader(h, mk({ source: 'live' }), { today }); renderDemoBanner(b, mk({ source: 'live' }), { today });
  ok(h.textContent.includes('Өгөгдлийн хүснэгттэй холбогдсон') && h.textContent.includes('28 хоногийн өмнө') && h.textContent.includes('Дахин нягтлах шаардлагатай'), 'live');
  ok(b.textContent.includes('2026.12.23 10:00') && b.textContent.includes('2026.12.08') && b.textContent.includes('2026-11'), 'огноонууд тусдаа');
  renderHeader(h, mk({ source: 'fallback', error: 'HTTP 404' }), { today }); renderDemoBanner(b, mk({ source: 'fallback', error: 'HTTP 404' }), { today });
  ok(h.textContent.includes('Нөөц өгөгдөл ашиглаж байна') && b.querySelector('.banner-fallback').textContent.includes('HTTP 404'), 'fallback');
  renderHeader(h, { ...mk({ source: 'live' }), snapshot_at: null }, { today }); ok(h.textContent.includes('Шалгасан огноо тодорхойгүй'), 'огноогүй');
});

test('UX-11. Инфляцын бэлэн утга бүр эрэмбийг өөрчлөхгүй; CSV болзол, бодит утга', () => {
  eq(INFLATION_PRESETS.join(), '0,8,12.9,13.4,15', 'утгууд'); const ds = twoBankDataset(); const order = (q) => evaluateDataset(ds, inputs({ inflation: q / 100 })).ranked.map((e) => e.bank.id + e.displayNetReturn).join();
  ok(INFLATION_PRESETS.every((q) => isValidInflation(q / 100) && order(q) === order(0)), 'эрэмбэ тогтмол');
  const zero = evaluateDataset(ds, inputs({ inflation: 0 })).ranked[0]; close(zero.offer.realReturn, zero.netReturn, 1e-12, '0% → бодит = цэвэр');
  const inp = inputs({ inflation: 0.134 }); const r = evaluateDataset(applyConditions(condDataset(), condFile()), inp); const csv = rankingCSV(r, { ...inp, inflationEnabled: true });
  ok(csv.includes('Болзолт хүүгийн нөхцөл') && csv.includes('онлайнаар нээх: хангах эсэх тодорхойгүй'), 'болзол'); ok(csv.includes(`${Math.round(r.ranked[0].offer.realGainLoss)}`), 'бодит дүн');
});

test('UX-12. Дүн ба огноо: 0, маш бага/их; өндөр жил, сарын төгсгөл', () => {
  const ds = twoBankDataset(); eq(evaluateDataset(ds, inputs({ principal: 0 })).ranked.length, 0, '0 ₮ эрэмбэгүй');
  for (const p of [1, 999, 1e12]) { const e = evaluateDataset(ds, inputs({ principal: p })).ranked[0]; close(e.offer.totalNominalProceeds, p + e.offer.totalNetInterest, p * 1e-12 + 1e-9, `${p}`); }
  const act = product({ day_count_convention: null, rates: [1, 12, 24].map((m) => rate(m, 'months', 12)) });
  eq(offerFor(act, { principal: 1e6, months: 12, start: '2027-12-23' }).eligibleDays, 366, 'өндөр жил'); eq(offerFor(act, { principal: 1e6, months: 1, start: '2027-01-31' }).eligibleDays, 28, '1/31 → 2/28');
});

async function uxDataCheck() {
  const name = 'UX-13. Бодит өгөгдөл: нөхцөлийн файл бүрэн, хүснэгтийн хүүтэй таарна, 12 сарын болзолт/стандарт тэргүүн, бүх хугацаа';
  try {
    const [catalog, c, sheets] = await Promise.all([fetch('../data/deposits.json', { cache: 'no-store' }).then((r) => r.json()), loadConditions('../data/product_conditions.json'), loadSheetsData({ sheetsUrl: '', fallbackUrl: '../data/clean/rates_clean.csv' })]);
    ok(c, 'файл уншигдсан'); eq(await loadConditions('../data/no-such-file.json'), null, 'байхгүй файл → null');
    const ds = buildResearchDataset(catalog, sheets); const day = D('2026-12-23');
    const run = (choices, months = 12, principal = 22_000_000) => evaluateDataset(applyConditions(ds, c, choices), inputs({ months, principal, today: day, startDate: day }));
    eq(Object.keys(c.banks).every((id) => ds.banks.some((b) => b.id === id)), true, 'банкны ID');
    for (const [id, b] of Object.entries(c.banks)) if (b.conditional) for (const [k, v] of Object.entries(b.conditional.rates)) ok(ds.products.some((p) => p.bank_id === id && p.rates.some((r) => r.sheets_term === k && r.annual_percent === v)), `${id}.${k} хүснэгттэй таарна`);
    eq(run({}).ranked.map((e) => e.rank).join(), '1,2,3,4,5,5,5,8', 'байр'); eq(run({}).ranked[0].conditional.status, 'unconfirmed', '№1 болзолт');
    eq(run(declineAll(c)).ranked[0].bank.id, 'arig', 'болзолгүй тэргүүн');
    for (const m of [1, 3, 6, 9, 12, 18, 24]) { const r = run({}, m); eq(r.ranked.length + r.nonRanked.length, 12, `${m} сар: 12 банк`); }
    eq(catalog.inflation.observed_period, '2026-11', 'инфляцын үе'); eq(catalog.inflation.annual_percent, 14, 'инфляц');
    results.push({ name, ok: true });
  } catch (e) { results.push({ name, ok: false, message: e.message }); }
}

function report() {
  const passed = results.filter((r) => r.ok).length;
  const summary = document.getElementById('summary');
  summary.textContent = `${passed} / ${results.length} тест амжилттай`;
  summary.className = passed === results.length ? 'pass' : 'fail';
  const list = document.getElementById('results');
  list.replaceChildren(...results.map((r) => {
    const li = document.createElement('li');
    li.className = r.ok ? 'pass' : 'fail';
    li.textContent = `${r.ok ? '✓' : '✗'} ${r.name}${r.ok ? '' : ` — ${r.message}`}`;
    return li;
  }));
  window.__TEST_RESULTS__ = { passed, total: results.length, failed: results.filter((r) => !r.ok) };
  document.title = `${passed}/${results.length} — Тест`;
}

demoDatasetCheck().then(verifiedDatasetCheck).then(logoAssetCheck).then(csvAsyncCheck).then(phase4bDataCheck).then(redesignDataCheck).then(d18DataCheck).then(w5DataCheck).then(w6DataCheck).then(uxDataCheck).then(report);
