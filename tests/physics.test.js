'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mri, calendar } = require('..');

const near = (a, b, eps = 1e-11) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const closeVector = (a, b) => a.forEach((x, i) => near(x, b[i]));

test('RF rotates around the chosen transverse axis and conserves magnetization', () => {
  const m = [0, 0, 1];
  closeVector(mri.rotateRF(m, 90), [0, -1, 0]);
  closeVector(mri.rotateRF(m, 90, 90), [1, 0, 0]);
  closeVector(mri.rotateRF(m, 180), [0, 0, -1]);
  const v = mri.rotateRF([3, 4, 12], 37, 78);
  near(Math.hypot(...v), 13);
  closeVector(mri.rotateRF(v, -37, 78), [3, 4, 12]);
  assert.deepEqual(m, [0, 0, 1]);
});

test('T1 recovery and T2 decay are independent and an ideal 180° pulse refocuses static offsets', () => {
  closeVector(mri.relax([3, 4, -2], 100, 100, 50, 2), [
    3 * Math.exp(-2),
    4 * Math.exp(-2),
    2 - 4 / Math.E,
  ]);
  for (const hz of [-70, 0, 10, 67.5]) {
    const before = mri.relax([1, 0, 0], 23, 900, 82, 1, hz);
    const after = mri.relax(mri.rotateRF(before, 180), 23, 900, 82, 1, hz);
    near(after[0], Math.exp(-46 / 82));
    near(after[1], 0);
  }
});

test('spin echo includes inversion of longitudinal recovery at TE/2', () => {
  const t1 = 865,
    t2 = 75,
    te = 50,
    tr = 720;
  const p = { sequence: 'se', te, tr, t1, t2 };
  const s = mri.simulateShot(p);
  const z = 1 - 2 * Math.exp(-(tr - te / 2) / t1) + Math.exp(-tr / t1);
  near(s.startZ, z);
  near(s.trace.at(-1).mz, z);
  near(s.echoes[0].mx, z * Math.exp(-te / t2));
  near(s.echoes[0].my, 0);
  assert.deepEqual(
    s.pulses.map((v) => [v.time, v.angle]),
    [
      [0, 90],
      [25, 180],
    ]
  );
  const narrow = mri.simulateShot({ ...p, t2prime: 5 });
  near(narrow.echoes[0].mx, s.echoes[0].mx);
  assert.ok(narrow.trace.find((v) => v.time === 25).mx < s.trace.find((v) => v.time === 25).mx);
});

test('spoiled GRE agrees with its steady-state equation and uses T2*', () => {
  const p = { sequence: 'gre', flip: 33, tr: 27, te: 5, t1: 1100, t2: 112, t2prime: 47 };
  const angle = (p.flip * Math.PI) / 180;
  const e1 = Math.exp(-p.tr / p.t1);
  const z = (1 - e1) / (1 - e1 * Math.cos(angle));
  const star = 1 / (1 / p.t2 + 1 / p.t2prime);
  const shot = mri.simulateShot(p);
  near(shot.t2star, star);
  near(shot.startZ, z);
  near(shot.echoes[0].mx, z * Math.sin(angle) * Math.exp(-p.te / star));
  assert.equal(shot.pulses.length, 1);
  assert.ok(mri.simulateShot({ ...p, tr: 300 }).echoes[0].mx > shot.echoes[0].mx);
  assert.ok(mri.simulateShot({ ...p, t2: 20 }).echoes[0].mx < shot.echoes[0].mx);
});

test('zero excitation yields no measured signal and preserves raw counts', () => {
  for (const sequence of ['se', 'gre', 'fse']) {
    const s = mri.createScan(
      [
        [1, 2],
        [3, 4],
      ],
      'centric',
      { sequence, flip: 0 }
    );
    assert.equal(s.total, 10);
    assert.equal(s.peakK, 0);
    assert.equal(s.frame(2).energy, 0);
    assert.equal(s.frame(2).error, 0);
    assert.ok(s.frame(2).magnitude.every((x) => x === 0));
  }
});

test('multi-echo acquisition assigns the correct complex Fourier line to every echo and short shot', () => {
  const counts = calendar.sample(91).counts.slice(0, 11);
  const full = mri.fftshift(mri.fft2d(counts));
  for (const order of ['centric', 'linear', 'interleaved']) {
    const s = mri.createScan(counts, order, { sequence: 'fse', etl: 4, te: 20, t2: 65, tr: 1200 });
    assert.equal(s.shots, 3);
    assert.equal(s.durationMs, 3600);
    assert.equal(s.effectiveTE, 20 * (1 + (s.order.indexOf(5) % 4)));
    assert.deepEqual(
      s.shot.pulses.map((p) => p.time),
      [0, 10, 30, 50, 70]
    );
    near(s.shot.startZ, s.shot.trace.at(-1).mz);
    assert.equal(s.frame(0).echoNumber, 0);
    if (order === 'interleaved') assert.deepEqual(s.order, [0, 2, 4, 6, 8, 10, 1, 3, 5, 7, 9]);
    const model = { width: 11, height: 7, re: new Float64Array(77), im: new Float64Array(77) };
    for (let i = 0; i < 11; i++) {
      const f = s.frame(i + 1),
        e = (i % 4) + 1;
      assert.equal(f.shotNumber, Math.floor(i / 4) + 1);
      assert.equal(f.echoNumber, e);
      const factor = s.shot.startZ * Math.exp((-e * 20) / 65);
      for (let j = 0; j < 7; j++) {
        const k = 7 * s.order[i] + j;
        for (const part of ['re', 'im']) {
          model[part][k] = full[part][k] * factor;
          near(f.kSpace[part][k], model[part][k]);
        }
      }
      const image = mri.ifft2d(mri.ifftshift(model));
      for (const part of ['re', 'im']) closeVector(f.image[part], image[part]);
    }
  }
});

test('synthetic classes change contrast before FFT and single-echo data do not depend on order', () => {
  const counts = [
    [1, 2, 7],
    [0, 8, 1],
  ];
  const p = { sequence: 'se', map: 'activity', tr: 800, te: 22, t1: 720, t2: 88 };
  const s = mri.createScan(counts, 'centric', p);
  const linear = mri.createScan(counts, 'linear', p);
  assert.deepEqual(linear.spectrum, s.spectrum);
  assert.notDeepEqual(linear.frame(1).kSpace, s.frame(1).kSpace);
  for (const [i, [a, b]] of [
    [0.65, 0.55],
    [1, 1],
    [1.45, 1.8],
  ].entries()) {
    const z = 1 - 2 * Math.exp(-789 / (720 * a)) + Math.exp(-800 / (720 * a));
    near(s.frame(2).magnitude[i], counts[0][i] * z * Math.exp(-22 / (88 * b)));
  }
  assert.ok(s.frame(2).error < 1e-10);
  assert.equal(s.total, 19);
});

test('bad sequence, map, timing, flip, echo train and relaxation values fail early', () => {
  for (const bad of [
    { sequence: 'foo' },
    { map: 'fake' },
    { te: 5, tr: 5 },
    { t1: 0 },
    { t2: -1 },
    { flip: 181 },
    { flip: NaN },
    { t2prime: Infinity },
    { sequence: 'se', etl: 2 },
    { sequence: 'fse', etl: 3.5 },
    { sequence: 'fse', etl: 4, te: 40, tr: 120 },
  ])
    assert.throws(() => mri.createScan([[2]], 'linear', bad), RangeError);
});

test('FSE echo decay remains visible at fixed k-space gain and in the raw readout peak', () => {
  const { counts } = calendar.phantom();
  const scans = [90, 24].map((t2) => mri.createScan(counts, 'centric', { sequence: 'fse', t2 }));
  const [reference, short] = scans;
  const n = 52;
  const bins = scans.map((s) => mri.readout(s, n));
  assert.ok(bins[0].peak > bins[1].peak);
  assert.equal(mri.readout(short, 0).peak, 0);
  for (const scan of scans) {
    const start = scan.order[n - 1] * scan.height;
    const values = Array.from({ length: scan.height }, (_, i) =>
      Math.hypot(scan.spectrum.re[start + i], scan.spectrum.im[start + i])
    );
    near(mri.readout(scan, n).peak, Math.max(...values));
    values.forEach((v, i) =>
      near(scan.kMagnitude[start + i], Math.log1p(v) / Math.log1p(scan.total))
    );
  }
  assert.ok(Math.max(...reference.kMagnitude) > Math.max(...short.kMagnitude));
});
