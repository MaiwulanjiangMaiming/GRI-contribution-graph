const test = require('node:test');
const assert = require('node:assert/strict');
const { getGithubContributions } = require('../packages/core/github-api');
const { GRIScanner } = require('../packages/core/gri');
const { generateSVGGRI } = require('../packages/core/svg-generator');

test('legacy Node helpers keep the last partial week and sum counts instead of color levels', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({
      contributions: [
        { date: '2025-11-09', count: 0, level: 0 },
        { date: '2026-11-08', count: 42, level: 4 },
      ],
    }),
  }));
  const { grid, kmag, counts, weeks } = await getGithubContributions('octocat');
  const scanner = new GRIScanner({ gridData: grid, kmagData: kmag, counts });
  assert.equal(weeks, 53);
  assert.equal(scanner.getTotalSignal(), 42);
  scanner.tick(0);
  assert.equal(scanner.tick(7000).pe, 53);
  const svg = generateSVGGRI(grid, 'dark', 'A & B');
  assert.match(svg, /data-w="52" data-d="0"/);
  assert.match(svg, /A &amp; B/);
});

test('the original browser helper can still generate its seeded demo by itself', () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const standalone = {};
  vm.runInNewContext(
    fs.readFileSync(require.resolve('../packages/core/github-api'), 'utf8'),
    standalone
  );
  const data = standalone.generateFakeData(123);
  assert.equal(data.grid.length, 52);
  assert.equal(data.kmag.length, data.grid.length);
  const scan = require('../packages/core/gri-core').mri.createScan(data.grid);
  data.kmag.flat().forEach((v, i) => assert.ok(Math.abs(v - scan.kMagnitude[i]) < 1e-10));
  assert.deepEqual(data, standalone.generateFakeData(123));
});

test('browser adapters extend the same GRI object and keep the original SVG helper', () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const context = vm.createContext({});
  function load(name) {
    vm.runInContext(fs.readFileSync(require.resolve('../packages/core/' + name), 'utf8'), context);
  }
  load('gri-core');
  const core = context.GRI;
  load('gri');
  load('svg-generator');
  assert.equal(context.GRI, core);
  assert.equal(context.generateSVGGRI, core.generateSVGGRI);
  const source = core.calendar.sample(123);
  const scanner = new core.GRIScanner({ seed: 123 });
  assert.deepEqual(scanner.getGridData(), source.grid);
  assert.deepEqual(scanner.getKSpaceData(), source.kmag);
  assert.equal(
    scanner.getTotalSignal(),
    source.counts.flat().reduce((s, n) => s + n)
  );
  const opts = { order: 'linear', animated: false };
  assert.equal(
    context.generateSVGGRI(source, 'light', 'user', opts),
    core.generateSVG(source, 'light', 'user', opts)
  );
});

test('bare canvases share the true reconstruction, centered spectrum and complex samples', () => {
  const { GRIRenderer } = require('../packages/core/gri');
  const { mri, THEMES, CONFIG } = require('../packages/core/gri-core');
  const counts = Array.from({ length: 3 }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => (w === 2 && d === 1 ? 9 : 0))
  );
  const grid = counts.map((col) => col.map((n) => (n ? 4 : 0)));
  const bogus = counts.map((col) => col.map(() => 1));
  let completed = 0;
  const scanner = new GRIScanner({
    counts,
    gridData: grid,
    kmagData: bogus,
    onComplete: () => completed++,
  });
  assert.equal(new GRIScanner({ gridData: grid }).getTotalSignal(), 4);
  assert.equal(scanner.getTotalSignal(), 9);
  assert.deepEqual(scanner.getKSpaceData().flat(), Array.from(mri.createScan(counts).kMagnitude));
  const pixels = [],
    trace = [];
  function canvas(colors) {
    return {
      style: {},
      getContext: () => ({
        setTransform() {},
        clearRect() {},
        fillText() {},
        fillRect() {
          colors.push(this.fillStyle);
        },
        beginPath() {},
        moveTo(x, y) {
          trace.push(y);
        },
        lineTo(x, y) {
          trace.push(y);
        },
        stroke() {},
      }),
    };
  }
  const k = [];
  const renderer = new GRIRenderer(scanner, {
    main: canvas(pixels),
    kspace: canvas(k),
    echo: canvas([]),
  });
  scanner.tick(0);
  const state = scanner.tick(2000);
  assert.equal(state.pe, 1);
  renderer.render(state);
  assert.equal(pixels.length, 21);
  assert.equal(pixels[1], pixels[15]);
  assert.equal(pixels[1], mri.pixelColor(scanner.scan, state.frame, 0, 1, THEMES.dark));
  assert.equal(k[1], THEMES.dark.unacq);
  assert.equal(k[8], mri.kColor(scanner.scan.kMagnitude[8]));
  const { re, im } = mri.readout(scanner.scan, 1);
  assert.deepEqual(
    trace,
    [...re, ...im].map((value) => CONFIG.EH / 2 - value * (CONFIG.EH / 2 - 8))
  );
  scanner.pause();
  assert.equal(scanner.tick(5000).pe, 1);
  assert.equal(scanner.toggle(), true);
  scanner.tick(7000);
  assert.equal(scanner.tick(11000).mode, 'DONE');
  scanner.tick(11500);
  assert.equal(completed, 1);
  scanner.reset();
  assert.equal(scanner.getState().pe, 0);
});
