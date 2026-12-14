// 폼 필드 헬퍼 (인스펙터·브랜드 패널 공용)
import { h } from '../util.js';

export function row(label, input, help) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, help ? h('small', { class: 'help' }, help) : null);
}

export function rangeInput(value, { min, max, step }, onInput) {
  const out = h('output', {}, fmtNum(value, step));
  const inp = h('input', {
    type: 'range', min, max, step, value,
    oninput: (e) => {
      out.textContent = fmtNum(+e.target.value, step);
      onInput(+e.target.value);
    },
  });
  return h('div', { class: 'range' }, inp, out);
}

export function numberInput(value, { min, max, step = 0.01 }, onInput) {
  return h('input', { type: 'number', min, max, step, value: round(value, 3), onchange: (e) => onInput(+e.target.value) });
}

export function selectInput(value, options, onInput) {
  return h('select', { onchange: (e) => onInput(e.target.value) },
    options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
}

export function toggleInput(value, onInput) {
  return h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!value, onchange: (e) => onInput(e.target.checked) }), h('span'));
}

export function colorInput(value, onInput) {
  const hex = h('input', { type: 'text', class: 'hex', value, maxlength: 7 });
  const c = h('input', { type: 'color', value, list: 'brandPalette' });
  c.addEventListener('input', () => {
    hex.value = c.value;
    onInput(c.value);
  });
  hex.addEventListener('change', () => {
    if (/^#[0-9a-f]{6}$/i.test(hex.value)) {
      c.value = hex.value;
      onInput(hex.value);
    }
  });
  return h('div', { class: 'color' }, c, hex);
}

function round(v, d) {
  const k = Math.pow(10, d);
  return Math.round(v * k) / k;
}

function fmtNum(v, step) {
  const d = String(step).includes('.') ? String(step).split('.')[1].length : 0;
  return Number(v).toFixed(d);
}
