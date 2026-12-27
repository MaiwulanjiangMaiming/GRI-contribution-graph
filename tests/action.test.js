'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { calendar, mri, THEMES } = require('../packages/core/gri-core');
const { generateSVG } = require('../packages/action/svg');
const { run, parseOutputs, generateHTML } = require('../packages/action');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gri-action-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function graphQLWeeks() {
  // A 365-day Sunday-to-Sunday range, with all activity on the final day.
  return Array.from({ length: 53 }, (_, w) => ({
    contributionDays: Array.from({ length: w === 52 ? 1 : 7 }, (_, d) => ({
      date: new Date(Date.UTC(2025, 10, 9 + 7 * w + d)).toISOString().slice(0, 10),
      weekday: d,
      contributionCount: w === 52 ? 42 : 0,
      contributionLevel: w === 52 ? 'FOURTH_QUARTILE' : 'NONE',
    })),
  }));
}

test('the Action defaults to dark/light SVGs and rejects unsupported outputs before fetching', async (t) => {
  assert.deepEqual(
    parseOutputs().map((out) => out.filename),
    ['dist/gri-dark.svg', 'dist/gri-light.svg']
  );
  assert.throws(() => parseOutputs('image.svg?theme=blue'), /Unsupported theme/);
  assert.throws(() => parseOutputs('image.html?speed=warp'), /Unsupported speed/);
  assert.equal(parseOutputs('scan.svg')[0].order, 'centric');
  assert.equal(parseOutputs('scan.png?order=linear')[0].order, 'linear');
  assert.throws(() => parseOutputs('image.html?order=warp'), /Unsupported order/);
  assert.throws(() => parseOutputs('image.png?watermark=yes'), /watermark/);
  const request = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected fetch'));
  await assert.rejects(
    run({ GITHUB_USER_NAME: 'example', GITHUB_TOKEN: 'mock', OUTPUTS: 'image.svg\nimage.pdf' }),
    /Unsupported output format/
  );
  assert.equal(request.mock.callCount(), 0);
});

test('one GraphQL request supplies all outputs, preserving the last week and isolating watermarks', async (t) => {
  const dir = tempDir(t);
  const request = t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({
      data: {
        user: { contributionsCollection: { contributionCalendar: { weeks: graphQLWeeks() } } },
      },
    }),
  }));
  await run({
    GITHUB_USER_NAME: 'example',
    GITHUB_TOKEN: 'mock-credential',
    OUTPUTS: ['wm.svg?watermark=1', 'plain.svg', 'scan.html?theme=light&speed=fast&order=linear']
      .map((out) => path.join(dir, out))
      .join('\r\n'),
  });
  assert.equal(request.mock.callCount(), 1);
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  const plain = read('plain.svg');
  const marked = read('wm.svg');
  assert.notEqual(marked, plain);
  assert.equal(plain.includes(THEMES.dark.gri[4]), false);
  assert.ok(marked.includes(THEMES.dark.gri[4]));
  const markedColors = [
    ...marked.matchAll(/attributeName="fill"[^>]+keyTimes="([^"]+)" values="([^"]+)"/g),
  ].filter(([, , colors]) => colors.includes(THEMES.dark.gri[4]));
  assert.equal(markedColors.length, 49);
  for (const [, times, colors] of markedColors) {
    assert.equal(times.split(';').at(-1), '0.7143');
    assert.equal(colors.split(';').indexOf(THEMES.dark.gri[4]), colors.split(';').length - 1);
  }
  for (const svg of [plain, marked]) {
    assert.equal((svg.match(/contributions on /g) || []).length, 365);
    assert.equal((svg.match(/Original: 0 contributions on /g) || []).length, 364);
    assert.match(svg, /42 contributions on 2026-11-08/);
    assert.match(svg, />42</);
    assert.match(svg, /53 \/ 53/);
    assert.match(svg, /53×7/);
    assert.match(svg, /@example/);
    assert.match(svg, /\|iFFT\|/);
    assert.equal((svg.match(/height="8.64"/g) || []).length, 53 * 7);
    assert.doesNotMatch(svg, /Re-scan|animateTransform|mock-credential|undefined|NaN/);
  }
  const html = read('scan.html');
  assert.match(html, /2026-11-08/);
  assert.match(html, /"speed":"fast"/);
  assert.match(html, /"order":"linear"/);
  assert.match(html, /"watermark":false/);
  assert.doesNotMatch(html, /mock-credential/);
});

test('a contribution on the last Sunday affects earlier Sundays as soon as the first PE line arrives', () => {
  const data = calendar.fromWeeks(graphQLWeeks());
  const svg = generateSVG(data, { speed: 'normal' });
  const scan = mri.createScan(data.counts);
  const [, times, values] = svg.match(
    /on 2025-11-09<\/title><animate attributeName="fill"[^>]+keyTimes="([^"]+)" values="([^"]+)"/
  );
  const changes = times.split(';').map(Number);
  const colors = values.split(';');
  assert.notEqual(colors[1], colors.at(-1));
  for (let n = 0; n <= scan.width; n++) {
    const time = Number(((n * 6) / (scan.width * 8.4)).toFixed(4));
    const color = colors[changes.findLastIndex((start) => start <= time)];
    assert.equal(color, mri.pixelColor(scan, scan.frame(n), 0, 0, THEMES.dark));
  }
  assert.doesNotMatch(svg, /attributeName="width"/);
  assert.match(svg, /dur="8\.4s"/);
  assert.match(generateSVG(data, { speed: 'fast' }), /dur="5\.4s"/);
  assert.match(generateSVG(data, { speed: 'slow' }), /dur="12\.4s"/);
  const final = generateSVG(data, { animated: false, username: 'A & B' });
  assert.doesNotMatch(final, /<animate|ACQUIRING|opacity="0"/);
  assert.match(final, /SCAN COMPLETE/);
  assert.match(final, /A &amp; B/);
  assert.match(final, />42</);
  assert.match(final, />100\.0%</);
  assert.match(final, /RMSE 0</);
  assert.equal((final.match(/contributions on /g) || []).length, 365);
});

test('the DC line of a constant calendar appears first only with centric acquisition', () => {
  const data = calendar.fromCounts({
    start: '2025-01-05',
    counts: Array.from({ length: 3 }, () => Array(7).fill(1)),
  });
  const centric = generateSVG(data, { order: 'centric' });
  const linear = generateSVG(data, { order: 'linear' });
  const energy = (svg) => [...svg.matchAll(/>([\d.]+)%<\/text>/g)].map((m) => Number(m[1]));
  assert.deepEqual(energy(centric), [0, 100, 100, 100]);
  assert.deepEqual(energy(linear), [0, 0, 100, 100]);
  const real = (svg) => svg.match(/attributeName="points"[^>]+keyTimes="([^"]+)" values="([^"]+)"/);
  assert.equal(real(centric)[1], '0;0.2381;0.4762');
  assert.equal(real(linear)[1], '0;0.4762;0.7143');
  assert.equal(
    real(centric)[2].split(';')[1],
    '220,285 249,285 278,285 307,257 336,285 365,285 394,285'
  );
  assert.equal((centric.match(/<polyline /g) || []).length, 2);
  assert.equal((centric.match(/r="2.2"/g) || []).length, 14);
  const zero = generateSVG(calendar.fromDays([{ date: '2025-01-05', count: 0 }]));
  assert.deepEqual(energy(zero), [0, 0]);
  assert.doesNotMatch(zero, /NaN|undefined|Infinity/);
});

test('standalone HTML passes its own speed, theme and data to the embedded renderer', () => {
  const data = calendar.fromWeeks(graphQLWeeks());
  for (const speed of ['slow', 'fast']) {
    const username = 'sample</script>';
    const html = generateHTML(data, {
      speed,
      order: 'linear',
      theme: 'light',
      username,
      watermark: true,
    });
    assert.equal((html.match(/data:font\/woff2;base64,/g) || []).length, 3);
    assert.match(html, /SIL OPEN FONT LICENSE/i);
    assert.doesNotMatch(html, /<script\b[^>]*\bsrc=/);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 2);
    const context = vm.createContext({});
    vm.runInContext(scripts[0][1], context);
    assert.equal(typeof context.GRI.init, 'function');
    let config;
    context.GRI.init = async (options) => {
      config = options;
    };
    vm.runInContext(scripts[1][1], context);
    assert.equal(config.username, username);
    assert.equal(config.speed, speed);
    assert.equal(config.order, 'linear');
    assert.equal(config.watermark, true);
    assert.equal(config.theme, 'light');
    assert.equal(Object.hasOwn(config.data, 'kmag'), false);
    assert.deepEqual(calendar.normalize(JSON.parse(JSON.stringify(config.data))), data);
  }
});

test('offline PNG export produces a full-size PNG and no external requests', async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'nested', 'sample.png');
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected fetch'));
  await run({ GITHUB_USER_NAME: 'example', OUTPUTS: file + '?theme=light' });
  const png = fs.readFileSync(file);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 644);
  assert.equal(png.readUInt32BE(20), 414);
  assert.ok(png.includes(Buffer.from('IDAT')));
  assert.ok(png.includes(Buffer.from('IEND')));
});

test('Action validates RF settings before fetching and preserves the protocol across export formats', async (t) => {
  const dir = tempDir(t);
  for (const invalid of [
    'sequence=bad',
    'sequence=gre&flip=181',
    'sequence=se&t2=0',
    'sequence=fse&etl=6&tr=40&te=10',
    'sequence=se&tr=NaN',
    'sequence=se&map=bad',
    'te=50',
  ])
    assert.throws(() => parseOutputs('bad.svg?' + invalid));
  const q = '?sequence=fse&tr=1000&te=14&etl=4&flip=75&t1=725&t2=60&order=interleaved&map=activity';
  const outputs = ['svg', 'png', 'html'].map((ext) => path.join(dir, 'scan.' + ext) + q);
  await run({ GITHUB_USER_NAME: 'demo', OUTPUTS: outputs.join('\n') });
  const read = (extension) => fs.readFileSync(path.join(dir, 'scan.' + extension));
  const svg = read('svg').toString();
  assert.match(svg, /Fast spin echo · 75° RF/);
  assert.match(svg, /Center TE 28 ms/);
  assert.match(svg, /Shot 13\/13 · Echo 4\/4 · TE 56 ms/);
  const p = parseOutputs(outputs[0])[0].protocol;
  const data = calendar.sample();
  const s = mri.createScan(data.counts, 'interleaved', p);
  const first = svg.match(/<rect [^>]*fill="(#[a-f0-9]+)"><title>Original:/);
  assert.equal(first[1], mri.pixelColor(s, s.frame(52), 0, 0, THEMES.dark));
  const html = read('html').toString();
  assert.ok(html.includes(JSON.stringify(p)));
  assert.equal(read('png').readUInt32BE(20), 466);
  assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
});
