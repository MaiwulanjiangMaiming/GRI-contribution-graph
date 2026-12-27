'use strict';

const { calendar, CONFIG, THEMES, mri } = require('../core/gri-core');

const escapeXML = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const fixed = (value) => Number(value.toFixed(4));
const signed = (n) => (n > 0 ? '+' + n : String(n));

// The last value is always the unanimated fallback. The same drawing also
// produces the static PNG without allocating intermediate reconstruction frames.
function generateSVG(
  { dates, counts },
  {
    username = 'user',
    theme = 'dark',
    speed = 'normal',
    order = 'centric',
    protocol,
    watermark = false,
    animated = true,
    phantom = false,
  } = {}
) {
  const C = THEMES[theme];
  const imag = C.im;
  const days = dates.flat().filter(Boolean);
  if (!days.length) throw new Error('Cannot render a calendar without dates');
  const scan = mri.createScan(counts, order, protocol);
  const { width: weeks, height: samples, total, shot, protocol: p } = scan;
  const height = shot ? 466 : 414;
  const frames = animated
    ? Array.from({ length: weeks + 1 }, (_, n) => scan.frame(n))
    : [scan.frame(weeks)];
  const mask = watermark && calendar.griMask(weeks);
  const scanMs = CONFIG.SPEEDS[speed];
  const duration = scanMs + CONFIG.DONE_DURATION;
  const time = (n) => fixed((n * scanMs) / (weeks * duration));

  function animate(attribute, times, values) {
    if (!animated || times.length < 2) return '';
    return `<animate attributeName="${attribute}" calcMode="discrete" keyTimes="${times.join(';')}" values="${values.join(';')}" dur="${duration / 1000}s" repeatCount="indefinite"/>`;
  }

  // One interval per distinct value avoids duplicating flat portions of the
  // trajectory, especially for sparse calendars and zero-valued coefficients.
  function changes(attribute, values) {
    const times = [],
      distinct = [];
    values.forEach((value, i) => {
      if (value === distinct.at(-1)) return;
      times.push(time(i));
      distinct.push(value);
    });
    return animate(attribute, times, distinct);
  }

  function visible(start, end, markup) {
    const final = end > weeks;
    if (!animated) return final ? markup : '';
    const times = [0],
      values = [start === 0 ? 1 : 0];
    if (start > 0) {
      times.push(time(start));
      values.push(1);
    }
    if (!final) {
      times.push(time(end));
      values.push(0);
    }
    return `<g opacity="${final ? 1 : 0}">${animate('opacity', times, values)}${markup}</g>`;
  }

  const text = (x, y, label, fill = C.text, size = 12, extra = '') =>
    `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" ${extra}>${label}</text>`;
  const serif = 'font-family="Newsreader,Georgia,serif" font-weight="600"';
  const mono = 'font-family="JetBrains Mono,Menlo,monospace"';
  const endAligned = mono + ' text-anchor="end" font-weight="500"';
  const subject = phantom ? 'GRI sample' : `@${escapeXML(username)}`;
  const units = phantom ? 'demo contributions' : 'contributions';

  const params = [
    ['Matrix', `${weeks}×${samples}`],
    ['FOV', `${days.length} d`],
    ['FFT', '2D'],
    ['Order', order],
    ['Readout', `${samples} samples`],
  ];
  const metadata = params
    .map(([key, value]) => `${key} <tspan fill="${C.text}" ${mono}>${value}</tspan>`)
    .join('   ·   ');

  const left = 65;
  const pitch = Math.min(10, 540 / weeks);
  const labels = calendar
    .monthLabels(dates)
    .map(({ week, label }) => text(fixed(left + week * pitch), 127, label, C.dim, 10));
  for (const [row, label] of [
    [1, 'Mon'],
    [3, 'Wed'],
    [5, 'Fri'],
  ]) {
    labels.push(text(41, 139.5 + row * 10, label, C.dim, 10));
  }

  // Every measured line changes the reconstruction across the entire image.
  // Calendar padding stays hidden in image space; the spectrum uses every bin.
  const cells = [];
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < samples; d++) {
      if (!dates[w][d]) continue;
      const count = counts[w][d];
      const tooltip = phantom
        ? `Sample: ${count} contribution${count === 1 ? '' : 's'} on ${dates[w][d]}`
        : `Original: ${count} contribution${count === 1 ? '' : 's'} on ${dates[w][d]}`;
      const colors = frames.map((frame) =>
        frame.lines === weeks && mask && mask[w][d]
          ? C.gri[4]
          : mri.pixelColor(scan, frame, w, d, C)
      );
      cells.push(
        `<rect x="${fixed(left + w * pitch)}" y="${132 + 10 * d}" width="${fixed(pitch * 0.8)}" height="8" rx="2" fill="${colors.at(-1)}"><title>${tooltip}</title>${changes('fill', colors)}</rect>`
      );
    }
  }

  // Columns use fftshift coordinates. Acquisition sequence controls only when
  // each column appears, never its position on the frequency axis.
  const kPitch = 152 / weeks;
  const kX = (w) => fixed(35 + w * kPitch);
  const spectrum = [];
  for (const [index, w] of scan.order.entries()) {
    const column = [];
    for (let d = 0; d < samples; d++) {
      const color = mri.kColor(scan.kMagnitude[w * samples + d]);
      column.push(
        `<rect x="${kX(w)}" y="${fixed(253 + (d * 64) / samples)}" width="${fixed(kPitch - 0.3)}" height="8.64" fill="${color}"/>`
      );
    }
    spectrum.push(visible(index + 1, weeks + 1, column.join('')));
  }
  const current = frames.map(({ lines }) => kX(scan.order[Math.max(0, lines - 1)]));
  const highlight = visible(
    1,
    weeks + 1,
    `<rect x="${current.at(-1)}" y="252" width="${fixed(kPitch)}" height="66" fill="none" stroke="${imag}" stroke-width="1.4">${changes('x', current)}</rect>`
  );

  // One shared amplitude scale per acquired line preserves relative Re/Im
  // amplitude. Circles show the seven discrete samples, lines guide the eye.
  const readouts = frames.map(({ lines }) => mri.readout(scan, lines));
  function trace(component, color) {
    const x = (d) => 220 + d * 29;
    const rows = readouts.map((line) => Array.from(line[component], (v) => fixed(285 - v * 28)));
    const points = rows.map((row) => row.map((y, d) => `${x(d)},${y}`).join(' '));
    const curve = `<polyline points="${points.at(-1)}" stroke="${color}" stroke-width="1.5" fill="none">${changes('points', points)}</polyline>`;
    const markers = rows.at(-1).map(
      (y, d) =>
        `<circle cx="${x(d)}" cy="${y}" r="2.2" fill="${color}">${changes(
          'cy',
          rows.map((row) => row[d])
        )}</circle>`
    );
    return curve + markers.join('');
  }
  const plots = visible(1, weeks + 1, trace('re', C.accent) + trace('im', imag));

  const dc = Math.floor(weeks / 2);
  const counters = frames.map(({ lines, energy, error, shotNumber, echoNumber }) => {
    const pe = lines ? signed(scan.order[lines - 1] - dc) : '—';
    const rmse = error < 1e-10 ? '0' : error.toPrecision(3);
    const energyColor = lines === weeks ? C.green : C.accent;
    return visible(
      lines,
      lines + 1,
      text(616, 107, `RMSE ${rmse}`, C.textSecondary, 11, endAligned) +
        text(280, 236, `PE ${pe}`, C.dim, 11, mono) +
        text(604, 253, `${lines} / ${weeks}`, C.text, 12, endAligned) +
        text(604, 290, `${(energy * 100).toFixed(1)}%`, energyColor, 12, endAligned) +
        (shot
          ? text(
              26,
              399,
              `Shot ${shotNumber}/${scan.shots} · Echo ${echoNumber}/${p.etl} · TE ${echoNumber ? fixed(shot.echoes[echoNumber - 1].time) + ' ms' : '—'}`,
              C.accent,
              11
            )
          : '')
    );
  });

  const range = phantom ? 'Synthetic signal' : `${days[0]} – ${days.at(-1)}`;
  let details = '';
  if (shot) {
    const contrast = p.sequence === 'gre' ? `T2* ${fixed(shot.t2star)}` : `${p.etl}×180°`;
    details =
      text(
        26,
        380,
        `${p.label} · ${p.flip}° RF · ${contrast} · TR ${p.tr} · T1/T2 ${p.t1}/${p.t2} ms · ${p.map}`,
        C.textSecondary,
        10
      ) +
      text(
        616,
        399,
        `Center TE ${fixed(scan.effectiveTE)} ms · ${fixed(scan.durationMs / 1000)} s`,
        C.text,
        11,
        endAligned
      ) +
      `<path d="M26 415H616" stroke="${C.border}"/>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 644 ${height}" width="644" height="${height}" role="img" font-family="Outfit,Helvetica,Arial,sans-serif">
  <title>GitHub Resonance Imaging · ${subject} · ${total} ${units}</title>
  <desc>${range}. Each k-space line acquired in ${order} order updates the calendar using a zero-filled inverse FFT. Energy is the fraction of spectral energy acquired. Both readout components share one scale per line.</desc>
  <rect width="644" height="${height}" fill="${C.bg}"/>
  ${text(26, 39, 'GitHub Resonance Imaging', C.text, 25, serif)}
  <circle cx="501" cy="33" r="3" fill="${C.accent}"/>
  ${visible(0, weeks, text(512, 37, 'ACQUIRING', C.accent, 11, mono))}
  ${visible(weeks, weeks + 1, text(512, 37, 'SCAN COMPLETE', C.green, 11, mono))}
  ${text(26, 65, metadata, C.dim, 12)}
  <path d="M26 81H616" stroke="${C.border}"/>
  ${text(26, 107, 'Reconstruction · |iFFT|', C.text, 16, serif)}
  ${labels.join('\n')}
  ${cells.join('\n')}
  ${text(26, 236, 'k-space · log(1+|K|)', C.text, 14, serif)}
  <rect x="35" y="253" width="152" height="64" fill="${C.unacq}"/>
  ${spectrum.join('\n')}
  ${highlight}
  ${text(35, 333, '−PE', C.dim, 11)}
  ${text(fixed(kX(dc) + kPitch / 2), 333, 'DC', C.dim, 11, 'text-anchor="middle"')}
  ${text(187, 333, '+PE', C.dim, 11, 'text-anchor="end"')}
  ${text(210, 236, 'Readout', C.text, 14, serif)}
  ${text(365, 236, 'Re', C.accent, 10)}
  ${text(389, 236, 'Im', imag, 10)}
  <path d="M307 253V317M220 285H394" fill="none" stroke="${C.echoAxis}" stroke-dasharray="3 3"/>
  ${text(220, 333, '-3', C.dim, 11)}
  ${text(307, 333, '0', C.dim, 11, 'text-anchor="middle"')}
  ${text(394, 333, '+3', C.dim, 11, 'text-anchor="end"')}
  ${plots}
  ${text(432, 253, 'PE lines', C.dim)}
  ${text(432, 290, 'Energy', C.dim)}
  ${text(432, 326, 'Contributions', C.dim)}
  ${text(604, 326, total, C.green, 12, endAligned)}
  <path d="M432 268H604M432 304H604" stroke="${C.border}"/>
  ${counters.join('\n')}
  <path d="M26 363H616" stroke="${C.border}"/>
  ${details}
  ${text(26, height - 24, subject, C.accent, 12, 'font-weight="600"')}
  ${text(616, height - 24, range, C.textSecondary, 11, 'text-anchor="end"')}
</svg>`;
}

module.exports = { generateSVG };
