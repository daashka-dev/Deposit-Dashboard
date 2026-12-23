// D26 — rendering of «Банк хоорондын харьцуулалт». Values come from compare.js.

import { COMPARE_MAX, comparisonRows } from './compare.js';
import { formatMNT } from './format.js';
import { bankName, el, rateStatusText } from './ui.js';

const names = (entries) => entries.map((e) => e.bank.name).join(', ');

/**
 * @param actions {onAdd, onReplace, onRemove, onClear, onSuggest}
 * Slots of banks without an offer for this scenario stay visible with the reason and no numbers.
 */
export function renderComparison(container, model, { ranked, inflationEnabled, conditions, months, actions, message = '' }) {
  const taken = new Set(model.slots.map((s) => s.id));
  const options = (current) => ranked.filter((e) => e.bank.id === current || !taken.has(e.bank.id))
    .map((e) => el('option', { value: e.bank.id, selected: e.bank.id === current }, e.bank.name));

  const addSelect = model.slots.length < COMPARE_MAX && ranked.some((e) => !taken.has(e.bank.id)) && el('label', { class: 'cmp-add' },
    el('span', { text: 'Банк нэмэх' }),
    el('select', { class: 'text-input cmp-select', id: 'cmp-add', onchange: (e) => e.target.value && actions.onAdd(e.target.value) },
      el('option', { value: '', text: 'Сонгоно уу' }), options(null)));

  const head = el('div', { class: 'section__head' },
    el('h2', { id: 'compare-title', text: 'Банк хоорондын харьцуулалт' }),
    el('span', { class: 'section__sub', text: `2–${COMPARE_MAX} банк · ${months} сар` }),
    model.slots.length > 0 && el('button', { type: 'button', id: 'cmp-clear', class: 'btn btn--ghost btn--small section__action', onclick: actions.onClear }, 'Бүгдийг арилгах'));
  const status = el('p', { class: 'cmp-message', role: 'status', text: message });

  if (model.slots.length === 0) {
    container.replaceChildren(head, status, el('div', { class: 'empty-state' },
      el('strong', { text: ranked.length < 2 ? 'Энэ нөхцөлд харьцуулах хоёр банк алга' : 'Харьцуулах банкаа сонгоно уу' }),
      ranked.length < 2 ? 'Хугацаа эсвэл дүнгээ өөрчилж үзнэ үү.' : 'Доорх жагсаалтаас эсвэл эрэмбийн хүснэгтийн «+» товчоор 2–3 банк нэмнэ.',
      ranked.length >= 2 && el('div', { class: 'cmp-actions' }, addSelect,
        el('button', { type: 'button', id: 'cmp-suggest', class: 'btn btn--ghost', onclick: actions.onSuggest }, 'Эрэмбийн эхний 2 банк'))));
    return;
  }

  const slotHead = model.slots.map((s) => el('th', { scope: 'col', role: 'columnheader' },
    el('div', { class: 'cmp-bank' }, bankName(s.bank, 24, el('strong', { text: s.bank.name }))),
    el('div', { class: 'cmp-controls' },
      el('select', { class: 'text-input cmp-select', 'data-slot': s.id, 'aria-label': `${s.bank.name}-ыг өөр банкаар солих`, onchange: (e) => actions.onReplace(s.id, e.target.value) },
        !s.entry && el('option', { value: s.id, selected: true }, s.bank.name), options(s.id)),
      el('button', { type: 'button', class: 'cmp-remove', 'aria-label': `${s.bank.name}-ыг хасах`, title: 'Хасах', onclick: () => actions.onRemove(s.id) }, '×'))));

  const rows = model.entries.length === 0 ? [] : comparisonRows(model, { inflationEnabled, conditions, statusOf: rateStatusText });
  const best = new Set(model.highest.map((e) => e.bank.id));
  const table = el('table', { class: `cmp-table cmp-table--${model.slots.length}`, role: 'table' },
    el('caption', { class: 'sr-only', text: 'Сонгосон банкуудын хадгаламжийн харьцуулалт' }),
    el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' }, el('th', { scope: 'col', role: 'columnheader', class: 'cmp-label' }, 'Үзүүлэлт'), slotHead)),
    el('tbody', { role: 'rowgroup' },
      model.slots.some((s) => !s.entry) && el('tr', { role: 'row' }, el('th', { scope: 'row', role: 'rowheader', class: 'cmp-label' }, 'Боломжтой эсэх'),
        model.slots.map((s) => el('td', { role: 'cell', class: s.entry ? '' : 'is-warn-text' }, s.entry ? 'Боломжтой' : `Харьцуулах боломжгүй: ${s.reason ?? 'энэ нөхцөлд санал алга'}`))),
      rows.map((r) => el('tr', { role: 'row', class: `${r.strong ? 'cmp-strong' : ''}${r.group ? ' cmp-cond' : ''}`.trim() },
        el('th', { scope: 'row', role: 'rowheader', class: 'cmp-label' }, r.label),
        r.values.map((v, i) => el('td', { role: 'cell', class: v?.tone ? `is-${v.tone}` : '' }, v ? v.text : '—',
          r.label === 'Цэвэр хүүгийн орлого' && model.difference > 0 && best.has(model.slots[i].id) && el('span', { class: 'cmp-best', text: 'Хамгийн өндөр' })))))));

  const difference = model.ready
    ? el('p', { class: 'cmp-diff' }, el('strong', { text: `Цэвэр хүүгийн орлогын зөрүү: ${formatMNT(model.difference)}` }),
      model.difference > 0 ? ` — ${names(model.highest)} хамгийн өндөр, ${names(model.lowest)} хамгийн бага.` : ' — сонгосон банкуудын орлого тэнцүү.')
    : el('p', { class: 'cmp-diff', text: 'Зөрүүг харахын тулд энэ нөхцөлд боломжтой дор хаяж 2 банк сонгоно уу.' });

  container.replaceChildren(head, status, difference, table, addSelect || '');
}
