const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const read = (file) => readFileSync(join(__dirname, '..', file), 'utf8');

// Run the page, renderer and calendar together with offline browser doubles.
function control(value = '') {
  const listeners = {};
  return {
    value,
    clientWidth: 270,
    querySelectorAll: () => [],
    getContext: () => new Proxy({}, { get: () => () => {} }),
    style: {},
    classList: { toggle() {} },
    setAttribute(key, next) {
      this[key] = next;
    },
    addEventListener(key, handler) {
      listeners[key] = handler;
    },
    removeEventListener(key) {
      delete listeners[key];
    },
    fire(key, event = { preventDefault() {} }) {
      return listeners[key]?.(event);
    },
    focus() {},
  };
}

async function page(file = 'index.html') {
  const html = read(file);
  const inputs = Object.fromEntries(
    Array.from(html.matchAll(/\bid="([^"]+)"/g), (m) => [m[1], control()])
  );
  const tabs = ['dark', 'light'].map((theme) => ({ ...control(), dataset: { theme } }));
  const system = control();
  const requests = [];
  const scans = [];
  const frames = new Map();
  let frameId = 0;
  if (inputs['output-branch']) inputs['output-branch'].value = 'output';
  const context = vm.createContext({
    AbortController,
    requestAnimationFrame(fn) {
      frames.set(++frameId, fn);
      return frameId;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    document: {
      getElementById: (id) => (id.startsWith('gri-') ? (inputs[id] ??= control()) : inputs[id]),
      querySelector: (selector) => inputs[selector.slice(1)],
      documentElement: control(),
      querySelectorAll: () => tabs,
    },
    matchMedia: () => system,
    navigator: {
      clipboard: {
        writeText: (text) => {
          context.copied = text;
        },
      },
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (url === 'https://api.github.com/graphql') {
        const weeks = [{ contributionDays: [{ date: '2026-11-08', contributionCount: 42 }] }];
        return {
          ok: options.headers.Authorization === 'bearer mock-token',
          status: 401,
          json: async () => ({
            data: { user: { contributionsCollection: { contributionCalendar: { weeks } } } },
          }),
        };
      }
      return {
        ok: !url.includes('/missing?'),
        status: 404,
        json: async () => ({
          contributions: [
            { date: '2025-01-01', count: 1, level: 1 },
            { date: '2025-12-31', count: 998, level: 4 },
          ],
        }),
      };
    },
  });
  context.window = context;
  const sources = Array.from(html.matchAll(/<script src="([^"]+)"/g), (m) => m[1]);
  assert.deepEqual(sources, ['packages/core/gri-core.js', 'demo-core.js']);
  for (const src of sources) vm.runInContext(read(src), context);
  const initialize = context.GRI.init;
  context.GRI.init = async (options) => {
    const scanner = await initialize(options);
    scans.push(scanner);
    return scanner;
  };
  await vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  assert.equal(requests.length, 0);
  assert.equal(scans.length, 1);
  function advance(timestamp) {
    assert.equal(frames.size, 1, 'only one animation should run');
    const [fn] = frames.values();
    frames.clear();
    fn(timestamp);
  }
  return { inputs, tabs, system, requests, scans, context, advance, frames };
}

test('standalone scanners reconstruct the GRI phantom and the previews preserve their saved data', async () => {
  for (const theme of ['dark', 'light']) {
    const suffix = theme === 'light' ? '_light' : '';
    const demo = await page('github_resonance_imaging_scanner' + suffix + '.html');
    const [sample] = demo.scans;
    assert.equal(sample.options.theme, theme);
    assert.equal(sample.options.watermark, false);
    assert.equal(sample.options.phantom, true);
    assert.deepEqual(sample.data.counts, demo.context.GRI.calendar.phantom().counts);
    assert.equal(sample.data.dates[0][0], '2025-06-01');
    assert.equal(sample.data.dates.at(-1).at(-1), '2026-05-30');
    assert.equal(sample.scan.protocol.sequence, 'fse');

    const preview = await page('preview-' + theme + '.html');
    const [saved] = preview.scans;
    assert.equal(saved.options.theme, theme);
    assert.equal(saved.options.watermark, false);
    assert.equal(saved.data.dates[0][0], '2025-09-07');
    assert.equal(saved.data.dates.at(-1)[2], '2026-09-01');
    assert.ok(
      saved.data.dates
        .at(-1)
        .slice(3)
        .every((date) => !date)
    );
    assert.equal(
      saved.data.counts.flat().reduce((a, b) => a + b),
      590
    );
  }
});

test('a public username replaces the looping GRI phantom and switching themes keeps the same scan', async () => {
  const { inputs, system, tabs, requests, scans, advance, frames } = await page();
  assert.equal(scans[0].options.watermark, false);
  assert.equal(scans[0].options.phantom, true);
  assert.equal(scans[0].running, true);
  assert.deepEqual(structuredClone(scans[0].data.counts), require('..').calendar.phantom().counts);
  const sample = scans[0];
  assert.equal(sample.rows, 1);
  const partial = Array.from(sample.frame.magnitude);
  const mask = require('..').calendar.griMask(52).flat();
  assert.equal(sample.frame.lines, 48);
  assert.ok(
    Math.min(...partial.filter((_, i) => mask[i])) > Math.max(...partial.filter((_, i) => !mask[i]))
  );
  assert.match(sample.el('dates').innerHTML, /Jun/);
  assert.match(sample.el('key').innerHTML, /Less.*More/);
  advance(0);
  advance(150);
  assert.equal(sample.frame.lines, 49);
  advance(500);
  assert.equal(sample.frame.lines, 52);
  const final = Array.from(sample.frame.magnitude);
  assert.notDeepEqual(partial, final);
  const weakestLetter = Math.min(...final.filter((_, i) => mask[i]));
  const strongestBackground = Math.max(...final.filter((_, i) => !mask[i]));
  assert.ok(weakestLetter > strongestBackground && strongestBackground > 0);
  assert.ok(sample.data.counts.flat().some((v, i) => !mask[i] && v > 0));
  advance(3500);
  assert.equal(sample.frame.lines, 5);
  sample.rescan();
  assert.equal(sample.frame.lines, 0);
  system.fire('change', { matches: true });
  assert.equal(scans[0].options.theme, 'light');
  scans[0].setOrder('linear');
  inputs['username-input'].value = 'octocat';
  await inputs['load-user'].fire('submit');
  assert.equal(requests[0].url, 'https://github-contributions-api.jogruber.de/v4/octocat?y=last');
  assert.ok(!requests[0].options.headers?.Authorization);
  assert.equal(scans[0].destroyed, true);
  assert.equal(scans[1].options.theme, 'light');
  assert.equal(scans[1].options.order, 'linear');
  assert.equal(scans[1].options.watermark, false);
  assert.equal(scans[1].options.phantom, false);
  assert.equal(scans[1].frame.lines, 0);
  assert.equal(scans[1].options.username, 'octocat');
  assert.match(inputs['data-source'].textContent, /@octocat/);
  advance(0);
  advance(3000);
  assert.equal(scans[1].signal.textContent, '999');
  assert.equal(scans[1].frame.lines, 26);
  assert.ok(scans[1].frame.energy > 0 && scans[1].frame.energy < 1);
  tabs[0].fire('click');
  system.fire('change', { matches: true });
  assert.equal(scans[1].options.theme, 'dark');
  assert.equal(scans.length, 2);
  assert.equal(requests.length, 1);
  assert.equal(scans[1].data.counts.length, 53);
  assert.equal(scans[1].data.counts.at(-1)[3], 998);
  advance(7100);
  assert.equal(scans[1].signal.textContent, '999');
  assert.equal(scans[1].energy.textContent, '100.0%');
  scans[1].play.fire('click');
  assert.equal(frames.size, 0);
  scans[1].el('rescan').fire('click');
  assert.equal(scans[1].signal.textContent, '999');
  assert.equal(scans[1].energy.textContent, '0.0%');
  assert.equal(frames.size, 1);
});

test('invalid names and failed requests keep the last good scan and restore the controls', async () => {
  const { inputs, requests, scans } = await page();
  for (const user of ['octocat', 'invalid name', 'missing']) {
    inputs['username-input'].value = user;
    await inputs['load-user'].fire('submit');
  }
  assert.equal(requests.length, 2);
  assert.equal(scans.length, 2);
  assert.ok(!scans[1].destroyed);
  assert.equal(inputs.load.disabled, false);
  assert.equal(inputs['username-input'].readOnly, false);
  assert.match(inputs['data-source'].textContent, /@octocat/);
  assert.match(inputs['status-msg'].textContent, /missing.*404/);
});

test('the optional token loads GraphQL data directly, even when the next lookup fails', async () => {
  const { inputs, requests, scans, advance, tabs } = await page();
  inputs['username-input'].value = 'octocat';
  inputs['token-input'].value = 'mock-token';
  await inputs['load-user'].fire('submit');
  assert.equal(inputs['token-input'].value, '');
  assert.match(inputs['data-source'].textContent, /GraphQL.*octocat/);
  assert.equal(scans[1].options.token, undefined);
  tabs[1].fire('click');
  advance(0);
  advance(7100);
  assert.equal(scans[1].signal.textContent, '42');
  assert.equal(scans[1].frame.lines, 1);
  inputs['token-input'].value = 'invalid';
  await inputs['load-user'].fire('submit');
  assert.equal(inputs['token-input'].value, '');
  assert.match(inputs['status-msg'].textContent, /401/);
  assert.equal(scans.length, 2);
  assert.equal(requests.length, 2);
  assert.ok(requests.every((r) => r.url === 'https://api.github.com/graphql'));
});

test('README code follows the username and output branch without making any request', async () => {
  const { inputs, context, requests } = await page();
  assert.equal(inputs.copy.disabled, true);
  inputs['username-input'].value = 'test-user';
  inputs['username-input'].fire('input');
  assert.equal(inputs.copy.disabled, false);
  assert.match(inputs['embed-code'].textContent, /test-user\/test-user\/output\/gri-dark.svg/);
  inputs['output-branch'].value = 'gri-output';
  inputs['output-branch'].fire('input');
  await inputs.copy.fire('click');
  assert.ok(
    context.copied.includes(
      'raw.githubusercontent.com/test-user/test-user/gri-output/gri-light.svg'
    )
  );
  inputs['output-branch'].value = '../not-a-branch';
  inputs['output-branch'].fire('input');
  assert.equal(inputs.copy.disabled, true);
  assert.equal(requests.length, 0);
});

test('sequence controls preserve acquisition progress and update timing, echo train and model', async () => {
  const { inputs, scans } = await page();
  const s = scans[0];
  const edit = (name, value, kind = 'input') => {
    const el = s.el(name);
    el.value = String(value);
    el.fire(kind);
  };
  assert.equal(s.scan.protocol.sequence, 'fse');
  assert.equal(s.scan.effectiveTE, 22);
  assert.equal(s.scan.shots, 13);
  s.seek(26);
  edit('order', 'linear', 'change');
  assert.equal(s.scan.effectiveTE, 66);
  assert.equal(s.frame.lines, 26);
  assert.match(s.el('shot').innerHTML, /2 \/ 4/);
  const before = s.scan;
  edit('tr', 50);
  assert.match(s.el('validation').textContent, /last echo/);
  assert.equal(s.scan, before);
  edit('tr', 2300);
  edit('etl', 8);
  assert.equal(s.el('validation').textContent, '');
  assert.equal(s.scan.shots, 7);
  assert.equal(s.scan.durationMs, 16100);
  assert.equal(s.frame.lines, 26);
  edit('sequence', 'gre', 'change');
  assert.equal(s.el('field-etl').hidden, true);
  assert.equal(s.el('field-t2prime').hidden, false);
  assert.equal(s.scan.protocol.etl, 1);
  assert.match(s.el('summary').textContent, /T2\* 36 ms/);
  edit('flip', 0);
  assert.equal(s.frame.energy, 0);
  s.el('reset').fire('click');
  assert.equal(s.scan.protocol.flip, 22);
  assert.ok(s.frame.energy > 0);
  edit('sequence', 'ideal', 'change');
  assert.equal(s.el('physics').hidden, true);
  assert.equal(s.frame.lines, 26);
  edit('sequence', 'se', 'change');
  edit('t2', 70);
  edit('map', 'activity', 'change');
  edit('order', 'interleaved', 'change');
  inputs['username-input'].value = 'octocat';
  await inputs['load-user'].fire('submit');
  assert.equal(scans[1].scan.protocol.sequence, 'se');
  assert.equal(scans[1].scan.protocol.t2, 70);
  assert.equal(scans[1].scan.protocol.map, 'activity');
  assert.equal(scans[1].options.order, 'interleaved');
});
