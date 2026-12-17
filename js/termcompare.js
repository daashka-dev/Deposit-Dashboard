// Week 5 final UI (user-approved): term comparison (3/6/12/24 months) and the
// inflation / real-return summary. Pure functions, no DOM access. Every number
// comes from the existing engine (evaluateDataset → computeOffer) with the same
// principal, start date, tax, inflation and data as the main calculator; the
// selected bank and term are never changed. Nothing is hardcoded.

import { evaluateDataset } from './ranking.js';
import { TAX_RATE } from './config.js';

export const COMPARE_TERMS = Object.freeze([3, 6, 12, 24]);

/** Net incomes closer than this (₮) are treated as equal (ties are all shown). */
export const NET_TIE_TOLERANCE = 0.005;

/**
 * Real return classification (research method, README «Тооцооллын аргачлал»): the
 * full-precision annualized real return is «zero» when it would round to 0.00 %,
 * i.e. |r| < 0.005 percentage points = 0.00005 as a fraction.
 */
export const REAL_ZERO_TOLERANCE = 0.00005;

export function classifyReal(fraction) {
  if (!Number.isFinite(fraction)) return null;
  if (Math.abs(fraction) < REAL_ZERO_TOLERANCE) return 'zero';
  return fraction > 0 ? 'positive' : 'negative';
}

const METHOD_TEXT = { month_fraction: 'сар/12' };

/** One term: max / min net income (ties kept), difference and real-return counts. */
export function compareTerm(dataset, inputs, months) {
  const result = evaluateDataset(dataset, { ...inputs, months });
  const totalBanks = dataset.banks.length;
  const ranked = result.ranked;
  const base = {
    months, totalBanks, covered: ranked.length, notCovered: totalBanks - ranked.length,
    nonRanked: result.nonRanked, mode: result.mode,
  };
  if (ranked.length === 0) return { ...base, empty: true };

  const nets = ranked.map((e) => e.offer.totalNetInterest);
  const maxNet = Math.max(...nets);
  const minNet = Math.min(...nets);
  const pick = (v) => ranked
    .filter((e) => Math.abs(e.offer.totalNetInterest - v) < NET_TIE_TOLERANCE)
    .map((e) => ({ bank: e.bank, net: e.offer.totalNetInterest, rate: e.offer.annualPercent, days: e.offer.eligibleDays }));

  // Real money gain per bank (engine value: todayValue − principal, each cash flow
  // deflated at its own date), highest first. The class uses the research rule on
  // the same offer; for T > 0 its sign always equals the sign of realGain.
  const realEntries = ranked
    .map((e) => ({
      bank: e.bank,
      realGain: e.offer.realGainLoss,
      realReturn: e.offer.realReturn,
      realAnnualized: e.offer.realAnnualized,
      cls: classifyReal(e.offer.realAnnualized),
    }))
    .sort((a, b) => b.realGain - a.realGain);
  const real = { positive: 0, zero: 0, negative: 0 };
  realEntries.forEach((r) => { if (r.cls) real[r.cls] += 1; });

  // Week 7 chart: every covered bank's net income (engine value, no new maths),
  // highest first; stable sort keeps the engine ranking order for ties.
  const netEntries = ranked
    .map((e) => ({ bank: e.bank, net: e.offer.totalNetInterest }))
    .sort((a, b) => b.net - a.net);

  const methods = [...new Set(ranked.map((e) => METHOD_TEXT[e.offer.convention] ?? e.offer.convention))];
  return {
    ...base,
    empty: false,
    netEntries,
    max: { net: maxNet, banks: pick(maxNet) },
    min: { net: minNet, banks: pick(minNet) },
    diff: maxNet - minNet,
    diffPercent: minNet > 0 ? ((maxNet - minNet) / minNet) * 100 : null,
    real,
    realEntries,
    methods,
    illustrative: ranked.some((e) => e.flags.illustrative),
  };
}

/** All four terms with the calculator's inputs (`inputs.months` is ignored). */
export function termComparison(dataset, inputs, terms = COMPARE_TERMS) {
  const rows = terms.map((m) => compareTerm(dataset, inputs, m));
  const methods = [...new Set(rows.flatMap((r) => r.methods ?? []))];
  return {
    rows,
    principal: inputs.principal,
    startDate: inputs.startDate,
    inflation: inputs.inflation,
    taxRate: TAX_RATE,
    methods,
    illustrative: rows.some((r) => r.illustrative),
  };
}

export const TERM_COMPARE_HEADERS = Object.freeze([
  'Хугацаа (сар)', 'Хамрагдсан банк', 'Хамрагдаагүй банк',
  'Хамгийн өндөр цэвэр орлоготой банк', 'Хамгийн өндөр цэвэр орлого (₮)',
  'Хамгийн бага цэвэр орлоготой банк', 'Хамгийн бага цэвэр орлого (₮)',
  'Зөрүү (₮)', 'Зөрүү (%)',
  'Үндсэн дүн (₮)', 'Эхлэх огноо', 'Татвар (%)', 'Тооцооллын арга',
  'Инфляц (%)', 'Эерэг бодит өгөөж', 'Тэг бодит өгөөж', 'Сөрөг бодит өгөөж',
]);

/**
 * CSV rows: full-precision engine values (no display rounding). Inflation
 * counts are filled only when the inflation analysis is switched on.
 */
export function termCompareRows(model, { inflationEnabled, startISO }) {
  const names = (side) => side.banks.map((b) => b.bank.name).join('; ');
  return model.rows.map((r) => {
    const common = [model.principal, startISO, model.taxRate * 100];
    const infl = inflationEnabled ? [model.inflation * 100] : [null];
    if (r.empty) {
      return [r.months, r.covered, r.notCovered, 'Харьцуулах санал байхгүй', null, null, null, null, null,
        ...common, null, ...infl, null, null, null];
    }
    return [
      r.months, r.covered, r.notCovered,
      names(r.max), r.max.net, names(r.min), r.min.net,
      r.diff, r.diffPercent,
      ...common, r.methods.join('; '),
      ...infl,
      ...(inflationEnabled ? [r.real.positive, r.real.zero, r.real.negative] : [null, null, null]),
    ];
  });
}
