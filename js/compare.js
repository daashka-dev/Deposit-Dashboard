// D26 — bank-to-bank comparison (2–3 banks). Selection rules and row values only; every figure
// is read from the evaluated ranking entry, so it always matches the card, table and charts.

import { conditionRows } from './conditions.js';
import { formatMNT, formatPercent } from './format.js';

export const COMPARE_MAX = 3;
export const COMPARE_MIN = 2;

/** Adds a ranked bank; duplicates, unavailable banks and a 4th bank are refused. */
export function addBank(ids, bankId, ranked) {
  if (ids.includes(bankId)) return { ids, error: 'duplicate' };
  if (!ranked.some((e) => e.bank.id === bankId)) return { ids, error: 'unavailable' };
  if (ids.length >= COMPARE_MAX) return { ids, error: 'full' };
  return { ids: [...ids, bankId], error: null };
}

export function replaceBank(ids, oldId, newId, ranked) {
  if (oldId === newId) return { ids, error: null };
  if (ids.includes(newId)) return { ids, error: 'duplicate' };
  if (!ranked.some((e) => e.bank.id === newId)) return { ids, error: 'unavailable' };
  return { ids: ids.map((id) => (id === oldId ? newId : id)), error: null };
}

export const removeBank = (ids, bankId) => ids.filter((id) => id !== bankId);

/** Selected banks split into comparable entries and banks without an offer for this scenario. */
export function comparisonModel(result, ids) {
  const slots = ids.map((id) => {
    const entry = result.ranked.find((e) => e.bank.id === id) ?? null;
    const missing = entry ? null : result.nonRanked.find((n) => n.bank.id === id) ?? null;
    return { id, entry, bank: entry?.bank ?? missing?.bank ?? null, reason: missing?.reasons[0] ?? null };
  }).filter((s) => s.bank);
  const entries = slots.filter((s) => s.entry).map((s) => s.entry);
  const nets = entries.map((e) => e.offer.totalNetInterest);
  const ready = entries.length >= COMPARE_MIN;
  const best = ready ? Math.max(...nets) : null;
  const worst = ready ? Math.min(...nets) : null;
  return {
    slots, entries, ready,
    difference: ready ? best - worst : null,
    highest: ready ? entries.filter((e) => e.offer.totalNetInterest === best) : [],
    lowest: ready ? entries.filter((e) => e.offer.totalNetInterest === worst) : [],
  };
}

/** Table rows: { label, group, values[] } with one value per slot (null = bank unavailable). */
export function comparisonRows(model, { inflationEnabled, conditions, statusOf }) {
  const row = (label, get, extra = {}) => ({ label, ...extra, values: model.slots.map((s) => (s.entry ? get(s.entry) : null)) });
  const signed = (text, v) => ({ text: `${v > 0 ? '▲ ' : v < 0 ? '▼ ' : ''}${text}`, tone: v > 0 ? 'positive' : v < 0 ? 'negative' : 'zero' });
  const conds = new Map(model.entries.map((e) => [e.bank.id, new Map(conditionRows(e, conditions).map((r) => [r.key, r]))]));
  const condRow = (key, label) => row(label, (e) => {
    const r = conds.get(e.bank.id).get(key);
    return { text: r.value, tone: r.kind === 'unknown' ? 'unknown' : null };
  }, { group: 'conditions' });
  return [
    row('Бүтээгдэхүүн', (e) => ({ text: e.product.name })),
    row('Банкны зарласан жилийн хүү', (e) => ({ text: `${formatPercent(e.offer.annualPercent)}${e.conditional && e.conditional.status !== 'declined' ? ' (болзолт)' : ''}` })),
    row('Хүүгийн нийт орлого', (e) => ({ text: formatMNT(e.offer.grossInterest) })),
    row('Хүүгийн орлогын татвар', (e) => ({ text: formatMNT(-e.offer.tax) })),
    row('Цэвэр хүүгийн орлого', (e) => ({ text: formatMNT(e.offer.totalNetInterest) }), { strong: true }),
    row('Хугацааны эцсийн нийт мөнгө', (e) => ({ text: formatMNT(e.offer.totalNominalProceeds) }), { strong: true }),
    row('Нийт цэвэр өгөөж', (e) => ({ text: e.displayNetReturn })),
    ...(inflationEnabled ? [
      row('Инфляц тооцсон бодит өгөөж', (e) => signed(e.displayRealReturn, e.offer.realReturn)),
      row('Худалдан авах чадварын өөрчлөлт', (e) => signed(formatMNT(e.offer.realGainLoss, { signed: true }), e.offer.realGainLoss)),
    ] : []),
    condRow('min', 'Хадгаламж нээх доод дүн'),
    condRow('payout', 'Хүү олгох хугацаа'),
    condRow('bonus', 'Нэмэгдэл хүүгийн нөхцөл'),
    condRow('early', 'Хугацаанаас өмнө цуцлах'),
    row('Хүүг нягталсан төлөв', (e) => ({ text: statusOf(e) }), { group: 'conditions' }),
  ];
}
