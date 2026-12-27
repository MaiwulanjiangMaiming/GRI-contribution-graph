'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const GRI = require('../packages/core/gri-core');
const { calendar } = GRI;

test('count snapshots align to Sunday in UTC, keep leap days and clip inclusive ranges', () => {
  const rows = [[2, 0, 4, 7, 8, 99, 99]];
  const data = calendar.fromCounts({ start: '2024-02-28', end: '2024-03-03', counts: rows });
  assert.deepEqual(data.dates[0], [
    '',
    '',
    '',
    '2024-02-28',
    '2024-02-29',
    '2024-03-01',
    '2024-03-02',
  ]);
  assert.deepEqual(data.dates[1], ['2024-03-03', '', '', '', '', '', '']);
  assert.deepEqual(data.counts[1], [8, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(data.kmag.flat(), Array.from(GRI.mri.createScan(data.counts).kMagnitude));
  assert.equal(data.kmag[1][3], 1);
  assert.deepEqual(calendar.monthLabels(data.dates), [{ week: 0, label: 'Mar' }]);
  assert.deepEqual(calendar.normalize(data), data);
  assert.equal(rows[0][5], 99);
});

test('GraphQL and public API adapters support unsorted and partial weeks with one intensity scale', () => {
  const source = [
    { date: '2026-06-01', count: 2, level: 4 },
    { date: '2026-05-30', count: 1, level: 3 },
  ];
  const data = calendar.fromDays(source);
  const graphql = calendar.fromWeeks([
    {
      contributionDays: [
        { date: source[1].date, contributionCount: 1, contributionLevel: 'THIRD_QUARTILE' },
      ],
    },
    {
      contributionDays: [
        { date: source[0].date, contributionCount: 2, contributionLevel: 'FOURTH_QUARTILE' },
      ],
    },
  ]);
  assert.deepEqual(graphql, data);
  assert.equal(data.grid[0][6], 3);
  assert.equal(data.grid[1][1], 4);
  assert.deepEqual(data.kmag.flat(), Array.from(GRI.mri.createScan(data.counts).kMagnitude));
  assert.equal(data.kmag[1][3], 1);
  assert.equal(data.dates[1][0], '');
  assert.deepEqual(calendar.monthLabels(data.dates), [{ week: 1, label: 'Jun' }]);
  assert.throws(() => calendar.fromDays([]), /No contribution days/);
  assert.throws(() => calendar.fromDays([{ date: '2026-02-29', count: 0 }]), /date/);
  assert.throws(() => calendar.fromDays([{ date: '2026-02-28', count: -1 }]), /count/);
});

test('standalone SVG preserves the last day and all zero counts, with per-render watermarks', () => {
  const data = calendar.fromCounts({
    start: '2025-11-09',
    end: '2026-11-08',
    counts: Array.from({ length: 53 }, () => Array(7).fill(0)),
  });
  const snapshot = structuredClone(data);
  const user = 'A & <image>';
  const normal = GRI.generateSVG(data, 'light', user);
  const marked = GRI.generateSVG(data, 'light', user, { watermark: true });
  assert.notEqual(marked, normal);
  assert.equal(normal.includes(GRI.THEMES.light.gri[4]), false);
  assert.equal(marked.split('fill="' + GRI.THEMES.light.gri[4] + '"').length - 1, 49);
  for (const svg of [normal, marked]) {
    assert.match(svg, /A &amp; &lt;image&gt;/);
    assert.equal(svg.match(/0 contributions on /g).length, 365);
    assert.match(svg, /0 contributions on 2026-11-08/);
  }
  assert.equal(GRI.generateSVG(data, 'light', user), normal);
  assert.deepEqual(data, snapshot);
});

// Exercise the UMD browser entry point. Drive its animation clock explicitly and
// substitute only the host APIs so no browser install or network is needed.
function browser({ fetch, width = 620, reduceMotion = false } = {}) {
  const elements = new Map();
  const frames = new Map();
  let nextFrame = 0;
  function element(id) {
    const listeners = new Map();
    const paint = [];
    const rectangles = [];
    const ctx = {
      setTransform() {},
      clearRect() {
        paint.length = 0;
        rectangles.length = 0;
      },
      beginPath() {},
      moveTo() {},
      lineTo() {},
      arcTo() {},
      closePath() {},
      stroke() {},
      fill() {
        paint.push(this.fillStyle);
      },
      fillText() {
        assert.fail('Chart labels should be native text at every scale');
      },
      fillRect(x, y) {
        rectangles.push({ x, y, color: this.fillStyle });
      },
      strokeRect() {},
      save() {},
      restore() {},
      setLineDash() {},
    };
    return {
      id,
      style: {},
      paint,
      rectangles,
      clientWidth: width,
      querySelectorAll: () => [],
      offsetWidth: 190,
      offsetHeight: 22,
      getBoundingClientRect() {
        return {
          left: 0,
          top: 0,
          width: this.clientWidth,
          height: (this.height * this.clientWidth) / this.width,
        };
      },
      getContext: () => ctx,
      setAttribute(k, v) {
        this[k] = v;
      },
      addEventListener(k, fn) {
        listeners.set(k, fn);
      },
      removeEventListener(k) {
        listeners.delete(k);
      },
      emit(k, e = {}) {
        listeners.get(k)?.(e);
      },
    };
  }
  const container = {
    set innerHTML(value) {
      elements.clear();
      for (const [, id] of value.matchAll(/id="([^"]+)"/g)) elements.set(id, element(id));
    },
    querySelector: (s) => elements.get(s.slice(1)),
  };
  const context = vm.createContext({
    fetch: fetch ?? (() => assert.fail('Unexpected request')),
    AbortController,
    DOMException,
    document: { querySelector: (s) => (s === '#scanner' ? container : null) },
    devicePixelRatio: 2,
    matchMedia: (query) => ({ matches: reduceMotion && query.includes('reduced-motion') }),
    requestAnimationFrame(fn) {
      frames.set(++nextFrame, fn);
      return nextFrame;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
  });
  context.window = context;
  vm.runInContext(readFileSync(require.resolve('../packages/core/gri-core'), 'utf8'), context);
  return {
    GRI: context.GRI,
    container,
    frames,
    frame(t) {
      assert.equal(frames.size, 1);
      const [[id, fn]] = frames;
      frames.delete(id);
      fn(t);
    },
  };
}

test('default init waits for GraphQL, advances with scan speed and cleans up on destroy', async () => {
  let calls = 0;
  const page = browser({
    fetch: async (url, opts) => {
      calls++;
      assert.equal(url, 'https://api.github.com/graphql');
      assert.equal(opts.headers.Authorization, 'bearer abc');
      assert.equal(JSON.parse(opts.body).variables.login, 'octocat');
      const weeks = [{ contributionDays: [{ date: '2026-05-30', contributionCount: 8 }] }];
      return {
        ok: true,
        json: async () => ({
          data: { user: { contributionsCollection: { contributionCalendar: { weeks } } } },
        }),
      };
    },
  });
  const pending = page.GRI.init({
    container: '#scanner',
    username: 'octocat',
    token: 'abc',
    speed: 'fast',
  });
  assert.equal(page.frames.size, 0);
  const scanner = await pending;
  assert.equal(calls, 1);
  assert.equal(scanner.running, true);
  assert.equal(scanner.play['aria-label'], 'Pause');
  page.frame(20500);
  page.frame(23499);
  assert.equal(scanner.signal.textContent, '8');
  assert.equal(scanner.frame.lines, 0);
  assert.equal(scanner.energy.textContent, '0.0%');
  page.frame(23500);
  assert.equal(scanner.status.textContent, 'SCAN COMPLETE');
  assert.equal(scanner.signal.textContent, '8');
  assert.equal(scanner.energy.textContent, '100.0%');
  scanner.play.emit('click');
  assert.equal(page.frames.size, 0);
  assert.equal(scanner.play['aria-label'], 'Play');
  scanner.setTheme('light');
  assert.equal(scanner.status.textContent, 'SCAN COMPLETE');
  scanner.play.emit('click');
  page.frame(90000);
  page.frame(90900);
  assert.equal(scanner.status.textContent, 'ACQUIRING');
  scanner.el('rescan').emit('click');
  assert.equal(scanner.signal.textContent, '8');
  assert.equal(scanner.frame.lines, 0);
  assert.equal(scanner.energy.textContent, '0.0%');
  scanner.destroy();
  scanner.play.emit('click');
  assert.equal(page.frames.size, 0);
});

test('manual and mobile rendering retains data, paints the watermark and maps pointer/keyboard input', async () => {
  const page = browser({ width: 280, reduceMotion: true });
  const data = calendar.sample();
  const original = structuredClone(data);
  const scanner = await page.GRI.init({
    container: page.container,
    data,
    username: '<tag>',
    watermark: true,
    showKSpace: false,
    showEcho: false,
  });
  assert.deepEqual(data, original);
  assert.equal(
    scanner.total,
    data.counts.flat().reduce((a, b) => a + b)
  );
  assert.equal(scanner.signal.textContent, String(scanner.total));
  assert.equal(scanner.rows, 2);
  function assertWatermark(columns) {
    const painted = scanner.canvas.paint.map((c) => c === GRI.THEMES.dark.gri[4]);
    assert.deepEqual(painted.slice(0, columns * 7), calendar.griMask(columns).flat());
    assert.equal(painted.slice(columns * 7).some(Boolean), false);
    assert.equal(painted.filter(Boolean).length, 49);
  }
  assertWatermark(26);
  scanner.panel.clientWidth = 650;
  scanner.resize();
  assertWatermark(52);
  scanner.panel.clientWidth = 280;
  scanner.resize();
  assertWatermark(26);
  assert.match(scanner.el('params').innerHTML, /&lt;tag&gt;/);
  assert.equal(scanner.running, false);
  assert.equal(page.frames.size, 0);
  const factor = 280 / scanner.width;
  scanner.canvas.emit('pointerdown', {
    clientX: 30 * factor,
    clientY: (scanner.rowHeight + scanner.top + 4) * factor,
    pointerType: 'touch',
  });
  assert.ok(scanner.tip.textContent.endsWith(data.dates[26][0]));
  scanner.canvas.emit('keydown', { key: 'ArrowRight', preventDefault() {} });
  assert.ok(scanner.tip.textContent.endsWith(data.dates[27][0]));
  scanner.canvas.emit('keydown', { key: 'Escape' });
  assert.equal(scanner.tip.hidden, true);
  scanner.start();
  scanner.start();
  assert.equal(page.frames.size, 1);
  const replacement = await page.GRI.init({ container: '#scanner', data, autoPlay: false });
  assert.equal(scanner.destroyed, true);
  assert.equal(page.frames.size, 0);
  assert.equal(replacement.canvas.paint.includes(GRI.THEMES.dark.gri[4]), false);
  replacement.destroy();
});

test('aborted requests and API errors cannot overwrite a newer scanner or insert HTML', async () => {
  let release;
  const page = browser({
    fetch: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  await assert.rejects(page.GRI.init({ container: '#missing' }), /container/);
  const pending = page.GRI.init({ container: '#scanner', username: 'octocat' });
  const replacement = await page.GRI.init({
    container: '#scanner',
    data: calendar.sample(),
    autoPlay: false,
  });
  release({ ok: true, json: async () => ({ contributions: [{ date: '2025-01-01', count: 4 }] }) });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(replacement.destroyed, false);
  const bad = page.GRI.init({ container: '#scanner', username: 'octocat', token: 'abc' });
  release({ ok: true, json: async () => ({ errors: [{ message: '<tag>' }] }) });
  await assert.rejects(bad, /<tag>/);
  assert.match(page.container.textContent, /<tag>/);
  assert.equal(page.frames.size, 0);
});

test('compact SVG colors follow every global reconstruction and use the complete frame as fallback', () => {
  const input = calendar.fromCounts({
    start: '2026-01-04',
    counts: [
      [6, 0, 1, 0, 0, 4, 0],
      [1, 1, 1, 1, 1, 1, 1],
      [2, 1, 0, 0, 6, 0, 0],
    ],
  });
  for (const order of ['centric', 'linear']) {
    const scan = GRI.mri.createScan(input.counts, order);
    const svg = GRI.generateSVG(input, 'dark', 'Example', { order });
    const still = GRI.generateSVG(input, 'dark', 'Example', { order, animated: false });
    assert.doesNotMatch(still, /<animate/);
    assert.doesNotMatch(svg, /animateTransform|attributeName="opacity"/);
    const cells = [...svg.matchAll(/<rect x="[^"]+"[^>]* fill="([^"]+)">([\s\S]*?)<\/rect>/g)];
    assert.equal(cells.length, 21);
    cells.forEach(([, finalColor, animation], i) => {
      const colors = Array.from({ length: 4 }, (_, n) =>
        GRI.mri.pixelColor(scan, scan.frame(n), Math.floor(i / 7), i % 7, GRI.THEMES.dark)
      );
      assert.equal(finalColor, colors.at(-1));
      const expected = colors.filter((value, i) => !i || value !== colors[i - 1]);
      assert.deepEqual(animation.match(/values="([^"]+)"/)[1].split(';'), expected);
    });
  }
});

test('transport changes true frequency masks, image pixels and the measured complex readout in sync', async () => {
  const page = browser();
  const scanner = await page.GRI.init({
    container: '#scanner',
    data: calendar.sample(),
    watermark: true,
  });
  const { slider, orderSelect, previous, next } = scanner;
  assert.equal(scanner.frame.lines, 0);
  assert.equal(scanner.frame.energy, 0);
  assert.equal(scanner.rmse.textContent, scanner.frame.error.toPrecision(3));
  assert.equal(previous.disabled, true);
  slider.emit('pointerdown');
  assert.equal(page.frames.size, 0, 'dragging freezes the clock before the thumb moves');
  slider.value = '1';
  slider.emit('input');
  assert.equal(scanner.running, false);
  assert.equal(page.frames.size, 0);
  assert.equal(scanner.status.textContent, 'PAUSED');
  assert.equal(scanner.frame.lines, 1);
  assert.equal(scanner.frame.acquired[26], 1);
  assert.equal(scanner.peIndex.textContent, 'PE 0');
  const first = Array.from(scanner.canvas.paint);
  for (let w = 0; w < 52; w++) {
    for (let d = 0; d < 7; d++) {
      const color = GRI.mri.pixelColor(scanner.scan, scanner.frame, w, d, GRI.THEMES.dark);
      assert.equal(first[w * 7 + d], color);
      assert.equal(first[w * 7 + d], first[d]); // DC column contributes equally to every week.
    }
  }
  const spectrum = scanner.kCanvas.rectangles;
  assert.equal(spectrum.length, 52 * 7);
  const center = 26 * 7 + 3;
  assert.equal(spectrum[center].color, GRI.mri.kColor(1));
  assert.equal(spectrum[center - 7].color, GRI.THEMES.dark.unacq);
  assert.equal(scanner.canvas.paint.includes(GRI.THEMES.dark.gri[4]), false);
  scanner.showDate(0);
  assert.match(scanner.tip.textContent, /^\d+ contributions? on 2025-06-01$/);
  next.emit('click');
  assert.equal(scanner.frame.lines, 2);
  assert.match(scanner.tip.textContent, /^\d+ contributions? on 2025-06-01$/);
  const readout = GRI.mri.readout(scanner.scan, 2);
  const points = scanner.readout.rectangles;
  assert.equal(points.length, 14);
  for (const [i, sample] of [...readout.re, ...readout.im].entries()) {
    assert.ok(
      Math.abs(
        points[i].y + 1.7 - (scanner.traceHeight / 2 - ((scanner.traceHeight - 12) / 2) * sample)
      ) < 1e-10
    );
  }
  previous.emit('click');
  assert.deepEqual(scanner.canvas.paint, first);
  orderSelect.value = 'linear';
  orderSelect.emit('change');
  assert.equal(scanner.frame.lines, 1);
  assert.equal(scanner.frame.acquired[0], 1);
  assert.equal(scanner.peIndex.textContent, 'PE -26');
  assert.notDeepEqual(scanner.canvas.paint, first);
  assert.equal(scanner.energy.textContent, (scanner.frame.energy * 100).toFixed(1) + '%');
  assert.equal(scanner.signal.textContent, String(scanner.scan.total));
  assert.throws(() => scanner.seek(53), /integer/);
  assert.throws(() => scanner.setOrder('unknown'), /centric/);
  scanner.seek(52);
  assert.equal(scanner.next.disabled, true);
  assert.equal(scanner.rmse.textContent, '0');
  assert.equal(scanner.energy.textContent, '100.0%');
  assert.equal(scanner.canvas.paint.filter((c) => c === GRI.THEMES.dark.gri[4]).length, 49);
  scanner.seek(13);
  scanner.start();
  page.frame(10000);
  page.frame(11500);
  assert.equal(scanner.frame.lines, 26);
  assert.equal(scanner.scan.order[0], 0);
  scanner.destroy();
});

test('pinned settings compare the same acquired lines, including ideal FFT', async () => {
  const page = browser();
  const s = await page.GRI.init({
    container: '#scanner',
    data: calendar.phantom(),
    phantom: true,
    protocol: { sequence: 'fse' },
  });
  s.seek(17);
  const a = Array.from(s.frame.magnitude);
  s.el('pin').emit('click');
  s.el('dial-t2').value = '24';
  s.el('dial-t2').emit('input');
  assert.equal(s.scan.protocol.t2, 24);
  assert.notDeepEqual(Array.from(s.frame.magnitude), a);
  s.setProtocol({ sequence: 'ideal' });
  s.el('swap').emit('click');
  assert.deepEqual(Array.from(s.frame.magnitude), a);
  assert.equal(s.frame.lines, 17);
  s.el('swap').emit('click');
  assert.equal(s.scan.protocol.sequence, 'ideal');
  s.setData(calendar.sample());
  assert.equal(s.options.phantom, false);
  assert.equal(s.el('unit').textContent, 'contributions');
  assert.equal(s.pinned, null);
  assert.match(s.el('dates').innerHTML, /Jun/);
});

test('retina plots resize within a breakpoint while labels remain native text', async () => {
  const page = browser({ width: 740 });
  const scanner = await page.GRI.init({ container: '#scanner', data: calendar.sample() });
  scanner.seek(22);
  const { canvas, kCanvas, readout, panel } = scanner;
  assert.equal(canvas.width, 1480);
  assert.match(scanner.el('dates').innerHTML, />Jun</);
  assert.match(scanner.el('dates').innerHTML, />Wed</);
  panel.clientWidth = canvas.clientWidth = 820;
  kCanvas.clientWidth = readout.clientWidth = 385;
  scanner.resize();
  assert.equal(canvas.width, 1640);
  assert.equal(kCanvas.width, 770);
  assert.equal(readout.width, 770);
  assert.equal(readout.height, 2 * scanner.traceHeight);
  assert.equal(scanner.frame.lines, 22);
  assert.equal(scanner.rows, 1);
  assert.ok(!scanner.el('dates').innerHTML.includes('NaN'));
});

test('calendar tooltips report exact integer counts across partial and complete RF scans', async () => {
  const page = browser();
  const data = calendar.fromDays(
    [0, 1, 22].map((count, day) => ({ date: '2025-06-0' + (day + 1), count }))
  );
  const scanner = await page.GRI.init({
    container: page.container,
    data,
    protocol: { sequence: 'fse' },
  });
  for (const sequence of ['fse', 'se', 'gre', 'ideal']) {
    scanner.setProtocol({ sequence });
    for (const n of [0, 1]) {
      scanner.seek(n);
      for (const [index, count] of [0, 1, 22].entries()) {
        scanner.showDate(index);
        assert.equal(
          scanner.tip.textContent,
          `${count} contribution${count === 1 ? '' : 's'} on 2025-06-0${index + 1}`
        );
      }
      assert.equal(scanner.signal.textContent, '23');
    }
  }
  assert.throws(
    () => calendar.fromDays([{ date: '2025-06-01', count: 1.5 }]),
    /Invalid contribution count/
  );
});
