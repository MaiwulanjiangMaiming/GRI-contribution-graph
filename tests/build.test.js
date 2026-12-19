const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('../build');
const { generateSVG } = require('../packages/action/svg');

function buildSite(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gri-site-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  build(dir);
  return dir;
}

test('build produces five working local entry points with no external scripts', (t) => {
  const dir = buildSite(t);
  const files = fs.readdirSync(dir);
  const pages = files.filter((file) => file.endsWith('.html'));
  assert.equal(pages.length, 5);
  assert.ok(pages.includes('index.html'));
  for (const page of pages) {
    const src = fs.readFileSync(path.join(dir, page), 'utf8');
    const scripts = [...src.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(scripts, ['gri-core.js', 'demo-core.js'], page);
    for (const script of scripts) assert.ok(files.includes(script));
    assert.doesNotMatch(src, /rock\/github-resonance-imaging/);
  }
  assert.deepEqual(
    fs.readFileSync(path.join(dir, 'gri-core.js')),
    fs.readFileSync(path.join(__dirname, '../packages/core/gri-core.js'))
  );
});

test('browser and Action agree on a leap year with two partial boundary weeks', async (t) => {
  const dir = buildSite(t);
  // 2000 starts on Saturday and ends on Sunday, so 366 days occupy 54 columns.
  const days = Array.from({ length: 366 }, (_, i) => ({
    date: new Date(Date.UTC(2000, 0, i + 1)).toISOString().slice(0, 10),
    count: i === 0 ? 3 : i === 365 ? 42 : 0,
  }));
  const browser = {
    self: {},
    fetch: async () => ({ ok: true, json: async () => ({ contributions: days }) }),
  };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'gri-core.js'), 'utf8'), browser);
  const web = await browser.self.GRI.fetchData('octocat');
  const weeks = Array.from({ length: 54 }, () => ({ contributionDays: [] }));
  days.forEach(({ date, count }, i) =>
    weeks[Math.floor((i + 6) / 7)].contributionDays.push({
      date,
      contributionCount: count,
      weekday: (i + 6) % 7,
    })
  );
  const action = require('..').calendar.fromWeeks(weeks);
  assert.deepEqual(JSON.parse(JSON.stringify(web)), action);
  assert.equal(action.counts.length, 54);
  assert.equal(action.dates[0][6], '2000-01-01');
  assert.equal(action.dates.at(-1)[0], '2000-12-31');
  assert.equal(
    action.counts.flat().reduce((sum, n) => sum + n),
    45
  );
  for (const animated of [true, false]) {
    const svg = generateSVG(action, { animated, watermark: true });
    assert.ok(svg.includes('2000-12-31'));
    assert.match(svg, />45</);
    assert.doesNotMatch(svg, /NaN|undefined/);
  }
});
