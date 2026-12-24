// Eligibility, per-bank best offer and ranking (CALCULATION_RULES.md
// "Eligibility and ranking"). Pure functions; no DOM access.

import { FRESHNESS_DAYS } from './config.js';
import { amountBonusPercent, computeOffer, matchTerm, resolvePayout, sourceTermLabel } from './calc.js';
import { diffDays, parseObservedDate } from './dates.js';
import { formatPercentFromFraction } from './format.js';

export const CATEGORY = Object.freeze({
  // P2-D (approved): eligibility failure / missing verification / unavailable term.
  CONDITIONS: 'conditions',    // «Шаардлага хангахгүй» — product type, customer group, amount
  MISSING: 'missing',          // «Баталгаажаагүй / мэдээлэл дутуу»
  NO_PRODUCT: 'no_product',    // «Энэ хугацаанд санал зарлаагүй»
});

const EXCLUSION_TEXT = {
  compound_interest: 'Нийлмэл хүүтэй бүтээгдэхүүн — хамрах хүрээнд ороогүй',
  restricted_customer_group: 'Тусгай бүлэгт зориулсан бүтээгдэхүүн',
  non_mnt: 'Төгрөгийн бус бүтээгдэхүүн',
  not_fixed_term: 'Хугацаатай хадгаламж биш',
};

/** D11 — stale when older than FRESHNESS_DAYS, or when the observation date is unknown. */
export function freshness(observedAt, today) {
  const observed = parseObservedDate(observedAt);
  if (!observed) return { stale: true, unknown: true, ageDays: null };
  const ageDays = diffDays(observed, today);
  return { stale: ageDays > FRESHNESS_DAYS, unknown: false, ageDays };
}

const fail = (category, reason) => ({ ok: false, category, reason });
const withNote = (text, note) => (note ? `${text}: ${note}` : text);

export function evaluateProduct(product, ctx) {
  const { mode, principal, months, startDate, inflation, today } = ctx;

  if (product.verification_status === 'excluded') {
    return fail(CATEGORY.CONDITIONS, withNote(EXCLUSION_TEXT[product.exclusion_reason] ?? 'Хамрах хүрээнээс хассан', product.status_note));
  }
  if (product.interest_type !== 'simple') return fail(CATEGORY.CONDITIONS, EXCLUSION_TEXT.compound_interest);
  if (product.currency !== 'MNT') return fail(CATEGORY.CONDITIONS, EXCLUSION_TEXT.non_mnt);
  if (product.customer_restriction) {
    return fail(CATEGORY.CONDITIONS, `${EXCLUSION_TEXT.restricted_customer_group} (${product.customer_restriction})`);
  }
  if (product.verification_status === 'needs_verification') {
    return fail(CATEGORY.MISSING, withNote('Мэдээллийг албан эх сурвалжаас бүрэн баталгаажуулаагүй', product.status_note));
  }
  if (product.verification_status !== mode) {
    return fail(CATEGORY.MISSING, mode === 'demo'
      ? 'DEMO горимд зөвхөн демо өгөгдөл эрэмбэлэгдэнэ'
      : mode === 'research'
        ? 'Судалгааны горимд зөвхөн Google Sheets-ийн хүү эрэмбэлэгдэнэ'
        : 'Баталгаажаагүй (демо) өгөгдөл — эрэмбэд оруулахгүй');
  }
  if (!product.source_url) return fail(CATEGORY.MISSING, 'Албан эх сурвалжийн холбоос байхгүй');

  if (!(Number.isFinite(principal) && principal > 0)) return fail(CATEGORY.CONDITIONS, 'Хадгаламжийн дүн оруулаагүй');
  if (product.min_principal_mnt != null && principal < product.min_principal_mnt) {
    return fail(CATEGORY.CONDITIONS, `Доод дүн ${product.min_principal_mnt.toLocaleString('en-US')} ₮-өөс бага`);
  }
  if (product.max_principal_mnt != null && principal > product.max_principal_mnt) {
    return fail(CATEGORY.CONDITIONS, `Дээд дүн ${product.max_principal_mnt.toLocaleString('en-US')} ₮-өөс их`);
  }

  const match = matchTerm(product.rates, months, principal);
  if (match.status === 'no_term') {
    return fail(CATEGORY.NO_PRODUCT, mode === 'research'
      ? `${months} сарын хүү Google Sheets-д бүртгэгдээгүй`
      : `${months} сарын хугацаанд санал зарлаагүй`);
  }
  // Checked after the term match (Phase 4B): a product whose unsupported payout only
  // applies to other terms must not move the bank into «Шаардлага хангахгүй».
  if (!resolvePayout(product).supported) return fail(CATEGORY.CONDITIONS, 'Хүү олгох хэлбэрийг одоогоор дэмжээгүй');
  if (match.status === 'amount_out_of_tier') return fail(CATEGORY.CONDITIONS, 'Дүн нь хүүгийн шатлалд багтахгүй');

  const rate = match.rate;
  if (rate.verification_status && rate.verification_status !== mode) {
    return fail(CATEGORY.MISSING, withNote(`${months} сарын хүүг баталгаажуулаагүй`, rate.status_note));
  }
  const sourceUrl = rate.source_url ?? product.source_url;
  const observedAt = rate.observed_at ?? product.verified_at ?? null;

  const bonusPercent = amountBonusPercent(product, principal);
  const offer = computeOffer({ principal, match, product, startDate, q: inflation, bonusPercent });
  const fresh = freshness(observedAt, today);

  return {
    ok: true,
    product,
    rate,
    match,
    offer,
    sourceUrl,
    observedAt,
    sourceTerm: sourceTermLabel(rate),
    // D18: per-cell source evidence (PASS / PARTIAL / NOT VERIFIED) of a Sheets rate, if any.
    evidence: rate.evidence ?? null,
    // D24: conditional (bonus) rate and the user's answer, if any.
    conditional: rate.conditional ?? null,
    flags: {
      demo: mode === 'demo',
      research: mode === 'research',
      mapped: match.match_type === 'mapped',
      monthRange: match.match_type === 'month_range',
      amountBonus: bonusPercent > 0,
      illustrative: offer.calc_status === 'illustrative',
      payoutAssumed: offer.payoutAssumed,
      scheduleIllustrative: offer.scheduleIllustrative,
      stale: fresh.stale,
      observedUnknown: fresh.unknown,
    },
  };
}

/**
 * D17 (2026-11-24): net return after tax for the whole term, as a fraction of
 * the principal — Net Interest / Principal, full precision. It comes from the
 * existing engine (offer.totalNetInterest = gross − tax), never annual × 0.9.
 * It does not depend on the inflation scenario.
 */
export function netReturnOf(offer) {
  return offer.principal > 0 ? offer.totalNetInterest / offer.principal : NaN;
}

/** Net returns this close (fraction) differ only by floating-point noise: genuinely equal. */
export const TIE_EPSILON = 1e-12;

/**
 * D17: ranking (and the per-bank best product, D14 P2-C) is by net return after
 * tax, descending. Inflation is deliberately not part of the order, so the
 * optional inflation scenario never changes the ranking.
 */
export function compareEntries(a, b) {
  return (netReturnOf(b.offer) - netReturnOf(a.offer))
    || (b.offer.totalNetInterest - a.offer.totalNetInterest)
    || a.bank.name.localeCompare(b.bank.name, 'mn');
}

// P2-D: a bank is listed once, under the first category that applies to any of
// its products (an unverified term outranks «term not offered»).
const CATEGORY_PRIORITY = [CATEGORY.CONDITIONS, CATEGORY.MISSING, CATEGORY.NO_PRODUCT];

/**
 * Evaluates every bank. Returns ranked entries (one per bank, best eligible
 * offer) and non-ranked banks with reasons. Every bank appears exactly once.
 */
export function evaluateDataset(dataset, inputs) {
  const mode = dataset.dataset_status;
  const ctx = { ...inputs, mode };
  const ranked = [];
  const nonRanked = [];

  for (const bank of dataset.banks) {
    const products = dataset.products.filter((p) => p.bank_id === bank.id);
    if (products.length === 0) {
      nonRanked.push({
        bank,
        category: CATEGORY.MISSING,
        reasons: [bank.research_note || 'Албан бүтээгдэхүүний мэдээлэл оруулаагүй'],
      });
      continue;
    }
    const results = products.map((p) => evaluateProduct(p, ctx));
    const eligible = results.filter((r) => r.ok).map((r) => ({ ...r, bank }));
    if (eligible.length > 0) {
      eligible.sort(compareEntries);
      ranked.push(eligible[0]);
    } else {
      const ordered = [...results].sort((a, b) => CATEGORY_PRIORITY.indexOf(a.category) - CATEGORY_PRIORITY.indexOf(b.category));
      const category = CATEGORY_PRIORITY.find((c) => results.some((r) => r.category === c));
      // D18: in research mode a bank split into several Sheets products (e.g. short / long terms)
      // must not also say «not in Sheets» when another of its products has the term.
      const shown = mode === 'research' && category !== CATEGORY.NO_PRODUCT
        ? ordered.filter((r) => r.category !== CATEGORY.NO_PRODUCT) : ordered;
      const reasons = [...new Set(shown.map((r) => `${r.reason}`))];
      nonRanked.push({ bank, category, reasons, products });
    }
  }

  ranked.sort(compareEntries);
  ranked.forEach((entry, i) => {
    entry.netReturn = netReturnOf(entry.offer);
    // Competition ranking (1, 2, 2, 4): only genuinely equal full-precision values share a rank.
    const prev = ranked[i - 1];
    const equal = i > 0 && Math.abs(prev.netReturn - entry.netReturn) <= TIE_EPSILON;
    entry.rank = equal ? prev.rank : i + 1;
    if (equal) { entry.tied = true; prev.tied = true; }
    entry.displayNetReturn = formatPercentFromFraction(entry.netReturn);
    entry.displayRealReturn = formatPercentFromFraction(entry.offer.realReturn, { signed: true });
  });
  // Values equal only after display rounding keep separate ranks and are marked (PROJECT_SPEC 6).
  for (let i = 1; i < ranked.length; i += 1) {
    if (ranked[i].rank !== ranked[i - 1].rank && ranked[i].displayNetReturn === ranked[i - 1].displayNetReturn) {
      ranked[i].tieHidden = true;
      ranked[i - 1].tieHidden = true;
    }
  }
  return { mode, ranked, nonRanked };
}

/**
 * Keeps the user's selection while it is still ranked; otherwise falls back to
 * #1, or null when nothing is ranked (approved rule D15).
 */
export function resolveSelection(selectedBankId, ranked) {
  if (selectedBankId && ranked.some((e) => e.bank.id === selectedBankId)) return selectedBankId;
  return ranked[0]?.bank.id ?? null;
}

/**
 * I-05: automatic vs manual selection. Without a manual pick the card follows the current #1;
 * a manual pick (click on a ranked bank) is kept across term/amount changes while it stays
 * ranked. If it drops out, D15(1) applies: the current #1 (or the empty state) is shown, the
 * selection returns to automatic and `dropped` names the bank so the UI can explain why.
 * Never changes the ranking itself.
 */
export function resolveBankSelection({ bankId = null, manual = false } = {}, ranked) {
  const top = ranked[0]?.bank.id ?? null;
  if (!manual || !bankId) return { bankId: top, manual: false, dropped: null };
  if (ranked.some((e) => e.bank.id === bankId)) return { bankId, manual: true, dropped: null };
  return { bankId: top, manual: false, dropped: bankId };
}
