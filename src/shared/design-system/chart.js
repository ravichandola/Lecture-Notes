// Column charts for the admin console: plain HTML and CSS, no library. The console's CSP is style-src 'self', so no
// inline style attributes are written; positions and sizes are set through the CSSOM after render (sizeCharts).

const esc = value =>
  String(value).replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[ch]);
const number = value => new Intl.NumberFormat().format(value);
const shortDay = day =>
  new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'}).format(
    new Date(`${day}T00:00:00Z`),
  );
const longDay = day =>
  new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'}).format(
    new Date(`${day}T00:00:00Z`),
  );

/** A round top for the y axis: 0-10, 0-20, 0-50, 0-100 ... so the gridlines read easily. */
export function niceMax(value) {
  if (value <= 0) return 4;
  const base = 10 ** Math.floor(Math.log10(value));
  const n = value / base;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * base;
}

/**
 * days: [{ day: 'YYYY-MM-DD', ... }]. parts(day) -> [{ kind, n }], stacked bottom to top.
 * unit: [singular, plural] for tooltips. Every column is focusable and shows its breakdown on hover or focus.
 */
export function columnChart({days, parts, unit, label, selected = '', action = null, animate = false}) {
  const rows = days.map(day => {
    const list = parts(day).filter(part => part.n > 0);
    return {day: day.day, list, total: list.reduce((sum, part) => sum + part.n, 0)};
  });
  const max = niceMax(Math.max(0, ...rows.map(row => row.total)));
  const columns = rows
    .map(row => {
      const noun = row.total === 1 ? unit[0] : unit[1];
      const summary = row.total ? `${number(row.total)} ${noun}` : `No ${unit[1]}`;
      const breakdown = row.list
        .map(
          part =>
            `<span class="ns-tip-row"><i data-kind="${esc(part.kind)}"></i>${esc(part.kind)}<b>${number(part.n)}</b></span>`,
        )
        .join('');
      const segments = row.list
        .map(part => `<span class="ns-seg" data-kind="${esc(part.kind)}" data-grow="${part.n}"></span>`)
        .join('');
      const clickable = action ? ` data-action="${esc(action(row.day))}" role="button"` : '';
      const current = selected === row.day ? ' is-selected' : '';
      return `<li class="ns-col${current}" tabindex="0"${clickable} data-fill="${(row.total / max) * 100}" aria-label="${esc(`${longDay(row.day)}: ${summary}`)}"${selected === row.day ? ' aria-current="true"' : ''}>
      <div class="ns-stack">${segments}</div>
      <div class="ns-tip" aria-hidden="true"><strong>${esc(longDay(row.day))}</strong><span class="ns-tip-total">${esc(summary)}</span>${breakdown}</div>
    </li>`;
    })
    .join('');
  const ticks = rows
    .map(
      (row, i) =>
        `<li><span>${(days.length - 1 - i) % 7 === 0 ? (i === days.length - 1 ? 'Today' : shortDay(row.day)) : ''}</span></li>`,
    )
    .join('');
  return `<figure class="ns-chart${animate ? ' is-drawing' : ''}">
    <div class="ns-plot">
      <div class="ns-grid" aria-hidden="true"><i data-y="100"></i><i data-y="50"></i><i data-y="0"></i></div>
      <div class="ns-axis" aria-hidden="true"><span data-y="100">${number(max)}</span><span data-y="50">${number(max / 2)}</span><span data-y="0">0</span></div>
      <ol class="ns-cols" aria-label="${esc(label)}">${columns}</ol>
    </div>
    <ol class="ns-ticks" aria-hidden="true">${ticks}</ol>
  </figure>`;
}

/** Call once after the chart is in the page: sets bar heights, gridline positions and segment weights. */
export function sizeCharts(root = document) {
  root.querySelectorAll('[data-fill]').forEach((el, i) => {
    el.style.setProperty('--fill', `${el.dataset.fill}%`);
    el.style.setProperty('--i', String(i % 120));
  });
  root.querySelectorAll('[data-y]').forEach(el => el.style.setProperty('--y', `${el.dataset.y}%`));
  root.querySelectorAll('.ns-seg[data-grow]').forEach(seg => seg.style.setProperty('--grow', seg.dataset.grow));
}
