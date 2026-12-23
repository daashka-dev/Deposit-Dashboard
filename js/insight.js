// D25 — deterministic plain-language insight. Text only: every number comes from the evaluated
// offer (calc.js), nothing is recalculated and no external service is used.

import { formatMNT, formatPercent, formatPercentFromFraction } from './format.js';
import { classifyReal } from './termcompare.js';

/**
 * @returns {{tone:'positive'|'negative'|'zero'|'neutral', title:string, lines:string[]}|null}
 */
export function buildInsight(entry, { inflationEnabled = false, topEntry = null } = {}) {
  if (!entry) return null;
  const o = entry.offer;
  const nominal = `${entry.bank.name}: ${entry.match.months} сарын хугацаанд ${formatMNT(o.principal)} нь татварын дараа ${formatMNT(o.totalNetInterest)}-ийн цэвэр хүү олж, нийт ${formatMNT(o.totalNominalProceeds)} болно.`;
  const lines = [nominal];
  const gap = topEntry ? topEntry.offer.totalNetInterest - o.totalNetInterest : 0;
  if (topEntry && entry.rank > topEntry.rank) {
    lines.push(`Хамгийн өндөр цэвэр өгөөжтэй банктай (${topEntry.bank.name}) харьцуулахад цэвэр хүү ${formatMNT(gap)}-өөр бага.`);
  }
  if (entry.conditional && entry.conditional.status !== 'declined') {
    lines.push(`Энэ тооцоо болзолт хүүгээр хийгдсэн. Шаардлага: ${entry.conditional.requirement}.`);
  }
  if (!inflationEnabled) {
    lines.push('Мөнгөний бодит үнэ цэн хэрхэн өөрчлөгдөхийг харах бол «Инфляц тооцох»-ыг сонгоно уу.');
    return { tone: 'neutral', title: 'Таны хадгаламжийн мөнгөн дүн өснө.', lines };
  }

  const tone = classifyReal(o.realAnnualized); // same «zero» rule as the real-return charts
  const infl = `жилийн ${formatPercent(o.inflation * 100)}`;
  const today = `Хугацааны эцэст авах ${formatMNT(o.totalNominalProceeds)} нь өнөөгийн ${formatMNT(o.todayValue)}-тэй тэнцэх худалдан авах чадвартай.`;
  if (tone === 'zero') {
    return {
      tone,
      title: 'Сонгосон инфляцын түвшинд таны хадгаламжийн худалдан авах чадвар бараг өөрчлөгдөхгүй.',
      lines: [...lines, `Инфляц ${infl} гэж үзвэл: ${today}`],
    };
  }
  const amount = formatMNT(Math.abs(o.realGainLoss));
  const percent = formatPercentFromFraction(Math.abs(o.realReturn));
  if (tone === 'positive') {
    return {
      tone,
      title: 'Сонгосон инфляцын түвшинд таны хадгаламжийн худалдан авах чадвар өсөхөөр байна.',
      lines: [...lines, `Инфляц ${infl} гэж үзвэл: ${today} Энэ нь анхны мөнгөнөөс ${amount} (${percent})-өөр их.`],
    };
  }
  return {
    tone,
    title: 'Таны хадгаламжийн мөнгөн дүн өсөх боловч сонгосон инфляцын түвшинд худалдан авах чадвар буурахаар байна.',
    lines: [...lines,
      `Инфляц ${infl} гэж үзвэл: ${today} Энэ нь анхны мөнгөнөөс ${amount} (${percent})-өөр бага.`,
      'Банк таны үндсэн мөнгөнөөс хасна гэсэн үг биш: бараа, үйлчилгээний үнэ хүүнээс хурдан өснө гэж тооцсоных.'],
  };
}
