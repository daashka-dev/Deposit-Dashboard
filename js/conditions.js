// D24 — product conditions read from the official bank pages (data/product_conditions.json) and
// conditional (bonus) rates. Pure functions, no DOM. Rates and conditions are never guessed: a
// standard rate is used only when it was published on an official page.

import { formatMNT, formatPercent } from './format.js';

export const UNKNOWN_TEXT = 'Мэдээлэл баталгаажаагүй';
export const ASK_BANK_TEXT = 'Банкнаас лавлах';
export const CHOICES = Object.freeze({ UNKNOWN: 'unknown', YES: 'yes', NO: 'no' });

export async function loadConditions(url, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(url, { cache: 'no-store' });
    if (!r.ok) return null;
    const data = await r.json();
    return data?.schema_version === 1 && data.banks ? data : null;
  } catch {
    return null; // optional file: every condition is then shown as unverified
  }
}

function applyToRate(rate, cond, choice) {
  const published = cond?.rates?.[rate.sheets_term];
  if (published == null) return rate;
  const standard = cond.standard?.[rate.sheets_term];
  // The researcher's table has moved on: the recorded standard rate no longer belongs to it.
  const current = published === rate.annual_percent;
  const info = {
    id: cond.id, requirement: cond.requirement, conditionalPercent: rate.annual_percent,
    standardPercent: current && Number.isFinite(standard) ? standard : null, standardLabel: cond.standard_label,
  };
  if (choice === CHOICES.YES) return { ...rate, conditional: { ...info, status: 'confirmed' } };
  if (choice !== CHOICES.NO) return { ...rate, conditional: { ...info, status: 'unconfirmed' } };
  if (info.standardPercent == null) {
    return {
      ...rate, verification_status: 'needs_verification',
      status_note: `болзолт хүүгийн шаардлагыг хангахгүй гэж сонгосон, стандарт хүү баталгаажаагүй`,
      conditional: { ...info, status: 'declined' },
    };
  }
  return {
    ...rate,
    annual_percent: info.standardPercent,
    source_url: cond.standard_source_url,
    observed_at: cond.standard_checked,
    evidence: { result: null, researcher: 'OFFICIAL_PAGE', researcherNote: `банкны албан хуудаснаас ${cond.standard_checked}-нд уншсан стандарт хүү (${cond.standard_label}); судлаач гараар нягтлаагүй` },
    conditional: { ...info, status: 'declined' },
  };
}

/**
 * Research dataset + verified conditions + the user's answers → dataset for evaluateDataset.
 * Fills only values that are still unknown (minimum amount, payout, generic product name) and
 * marks conditional rates. `choices[id]`: 'yes' | 'no' | 'unknown' (default). The input dataset
 * is never modified.
 */
export function applyConditions(dataset, conditions, choices = {}) {
  if (!conditions || dataset.dataset_status !== 'research') return dataset;
  const products = dataset.products.map((p) => {
    const c = conditions.banks[p.bank_id];
    if (!c || p.verification_status === 'excluded') return p;
    const cond = c.conditional;
    return {
      ...p,
      name: p.conditions_from == null && c.product_name ? c.product_name : p.name,
      min_principal_mnt: p.min_principal_mnt ?? c.min_principal_mnt ?? null,
      payout_frequency: p.payout_frequency === 'unknown' && c.payout ? c.payout : p.payout_frequency,
      rates: cond ? p.rates.map((r) => applyToRate(r, cond, choices[cond.id])) : p.rates,
    };
  });
  return { ...dataset, products };
}

/** Conditional products that have a rate for `months` (the questions shown in the left panel). */
export function conditionalQuestions(dataset, conditions, months) {
  if (!conditions || dataset.dataset_status !== 'research') return [];
  return dataset.banks
    .map((bank) => ({ bank, cond: conditions.banks[bank.id]?.conditional }))
    .filter(({ bank, cond }) => cond?.rates?.[`m${months}`] != null
      && dataset.products.some((p) => p.bank_id === bank.id && p.rates.some((r) => r.sheets_term === `m${months}`)))
    .map(({ bank, cond }) => ({
      bank, id: cond.id, question: cond.question,
      conditionalPercent: cond.rates[`m${months}`], standardPercent: cond.standard?.[`m${months}`] ?? null,
    }));
}

/** Every condition declined — used only to name the leader at standard (unconditional) rates. */
export function declineAll(conditions) {
  return Object.fromEntries(Object.values(conditions?.banks ?? {}).filter((b) => b.conditional)
    .map((b) => [b.conditional.id, CHOICES.NO]));
}

const fact = (label, f) => {
  if (!f) return { label, value: UNKNOWN_TEXT, kind: 'unknown' };
  if (f.status === 'no') return { label, value: f.text || 'Боломжгүй', kind: 'no' };
  return { label, value: f.text, kind: 'known' };
};

/**
 * Rows of the «deposit conditions» list, shared by the result card and the bank comparison.
 * `kind`: known / no (the bank says the feature is not offered) / unknown (not on the page).
 */
export function conditionRows(entry, conditions) {
  const c = conditions?.banks?.[entry.bank.id] ?? {};
  const o = entry.offer;
  const min = entry.product.min_principal_mnt;
  const ins = conditions?.insurance;
  const payout = o.payoutAssumed
    ? { value: `${ASK_BANK_TEXT} — тооцоонд хугацааны эцэст гэж үзсэн`, kind: 'unknown' }
    : { value: o.payout === 'monthly' ? 'Сар бүр' : 'Хугацааны эцэст', kind: 'known' };
  const cond = entry.conditional;
  const bonus = cond
    ? { label: 'Нэмэгдэл хүү авах шаардлага', kind: 'known',
      value: `Шаардлага: ${cond.requirement}. ${formatPercent(cond.conditionalPercent)}${cond.standardPercent != null ? `, эс бөгөөс ${formatPercent(cond.standardPercent)}` : ''}` }
    : fact('Нэмэгдэл хүү авах шаардлага', c.bonus);
  return [
    { key: 'min', label: 'Хадгаламж нээх доод дүн', ...(min == null ? { value: UNKNOWN_TEXT, kind: 'unknown' } : min === 0 ? { value: 'Доод дүн шаардахгүй', kind: 'no' } : { value: formatMNT(min), kind: 'known' }) },
    { key: 'payout', label: 'Хүү олгох хугацаа', ...payout },
    { key: 'method', label: 'Хүү тооцох арга', ...(o.calc_status === 'bank_convention'
      ? { value: `${o.convention} (банкны зарласан)`, kind: 'known' }
      : { value: `${ASK_BANK_TEXT} — тооцоонд бодит хоногоор (ACT/365)`, kind: 'unknown' }) },
    { key: 'early', ...fact('Хугацаанаас өмнө цуцлах нөхцөл', c.early_withdrawal) },
    { key: 'add', ...fact('Нэмэлт орлого хийх боломж', c.additional_deposit) },
    { key: 'partial', ...fact('Хэсэгчлэн зарлага гаргах боломж', c.partial_withdrawal) },
    { key: 'online', ...fact('Цахимаар хадгаламж нээх боломж', c.open_online) },
    { key: 'branch', ...fact('Салбараар хадгаламж нээх боломж', c.open_branch) },
    { key: 'bonus', ...bonus },
    { key: 'insurance', label: 'Хадгаламжийн даатгалын хамрах хүрээ', ...(ins
      ? { value: `Нэг банкинд нийт ${formatMNT(ins.limit_mnt)} хүртэл`, kind: 'known' } : { value: UNKNOWN_TEXT, kind: 'unknown' }) },
  ];
}

/** True when principal + interest is above the legal compensation limit of one bank. */
export const exceedsInsurance = (offer, conditions) => Boolean(conditions?.insurance)
  && offer.totalNominalProceeds > conditions.insurance.limit_mnt;
