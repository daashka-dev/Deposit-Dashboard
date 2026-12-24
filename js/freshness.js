// D23 — how long ago the bank rates were last checked against the official pages.
// Pure functions. The level is an indicator of the age of the check, not a guarantee that a
// rate is still valid; loading the page never changes the check date.

import { FRESHNESS_LEVELS } from './config.js';
import { diffDays, parseObservedDate } from './dates.js';

export const FRESHNESS_TEXT = Object.freeze({
  fresh: 'Шинээр нягталсан',
  recheck: 'Дахин нягтлах шаардлагатай',
  overdue: 'Хугацаа хэтэрсэн мэдээлэл',
  unknown: 'Шалгасан огноо тодорхойгүй',
});

/** 0–7 days fresh, 8–30 recheck, > 30 overdue; missing, invalid or future date → unknown. */
export function freshnessLevel(observedAt, today, levels = FRESHNESS_LEVELS) {
  const observed = parseObservedDate(observedAt);
  const ageDays = observed ? diffDays(observed, today) : null;
  if (ageDays == null || ageDays < 0) return { level: 'unknown', ageDays: null, label: FRESHNESS_TEXT.unknown, ageText: '' };
  const level = ageDays <= levels.freshMaxDays ? 'fresh' : ageDays <= levels.recheckMaxDays ? 'recheck' : 'overdue';
  return { level, ageDays, label: FRESHNESS_TEXT[level], ageText: ageDays === 0 ? 'өнөөдөр' : `${ageDays} хоногийн өмнө` };
}
