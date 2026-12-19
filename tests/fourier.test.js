'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { calendar, mri } = require('../packages/core/gri-core');

function matrix(width, height, at) {
  return Array.from({ length: width }, (_, x) =>
    Array.from({ length: height }, (_, y) => at(x, y))
  );
}

function complex(columns) {
  const width = columns.length,
    height = columns[0].length;
  return {
    width,
    height,
    re: Float64Array.from(columns.flat()),
    im: new Float64Array(width * height),
  };
}

// Independent direct summation over all input locations for every output bin.
// No FFT, shift or masking helper from the library is used by this reference.
function dft({ width, height, re, im }, inverse = false) {
  const out = complex(matrix(width, height, () => 0));
  const scale = inverse ? 1 / (width * height) : 1;
  for (let u = 0; u < width; u++) {
    for (let v = 0; v < height; v++) {
      let real = 0,
        imag = 0;
      for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) {
          const j = x * height + y;
          const phase = (inverse ? 2 : -2) * Math.PI * ((u * x) / width + (v * y) / height);
          const c = Math.cos(phase),
            s = Math.sin(phase);
          real += re[j] * c - im[j] * s;
          imag += re[j] * s + im[j] * c;
        }
      }
      out.re[u * height + v] = real * scale;
      out.im[u * height + v] = imag * scale;
    }
  }
  return out;
}

function near(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) <= 1e-9 + 1e-11 * Math.abs(expected),
    `${label}: got ${actual}, expected ${expected}`
  );
}

function sameField(actual, expected) {
  assert.equal(actual.width, expected.width);
  assert.equal(actual.height, expected.height);
  for (const part of ['re', 'im']) {
    assert.ok(actual[part] instanceof Float64Array);
    assert.equal(actual[part].length, expected[part].length);
    expected[part].forEach((v, i) => near(actual[part][i], v, `${part}[${i}]`));
  }
}

function energy({ re, im }) {
  return re.reduce((sum, a, i) => sum + a ** 2 + im[i] ** 2, 0);
}

test('complex 2D transforms agree with direct sums in both directions and preserve input', () => {
  const z = complex(matrix(4, 5, (x, y) => x - y));
  z.im = z.im.map((_, i) => Math.cos(i) + i / 3);
  const original = structuredClone(z);
  sameField(mri.fft2d(z), dft(original));
  sameField(mri.ifft2d(z), dft(original, true));
  sameField(mri.ifft2d(mri.fft2d(z)), original);
  assert.deepEqual(z, original);
});

test('invalid dimensions, non-finite inputs and out-of-range lines are rejected', () => {
  assert.throws(() => mri.fft2d([]), RangeError);
  assert.throws(() => mri.fft2d([[1], [1, 2]]), RangeError);
  assert.throws(() => mri.fft2d([[NaN]]), TypeError);
  assert.throws(() => mri.ifft2d({ width: 1, height: 1, re: [1], im: [] }), RangeError);
  const scan = mri.createScan([[0], [1]]);
  for (const n of [-1, 0.5, 3]) {
    assert.throws(() => scan.frame(n), RangeError);
    assert.throws(() => mri.readout(scan, n), RangeError);
  }
});

test('fftshift and ifftshift separately place both complex components on even and odd axes', () => {
  const z = complex(matrix(5, 4, (x, y) => 4 * x + y));
  z.im = z.im.map((_, i) => -i - 0.5);
  const original = structuredClone(z);
  for (const [shift, sourceX] of [
    [mri.fftshift, [3, 4, 0, 1, 2]],
    [mri.ifftshift, [2, 3, 4, 0, 1]],
  ]) {
    const out = shift(z);
    const sourceY = [2, 3, 0, 1];
    for (const part of ['re', 'im']) {
      const expected = sourceX.flatMap((x) => sourceY.map((y) => original[part][4 * x + y]));
      assert.deepEqual(Array.from(out[part]), expected);
    }
  }
  assert.deepEqual(mri.ifftshift(mri.fftshift(z)), original);
  assert.deepEqual(z, original);
});

for (const [year, weeks, days] of [
  [2025, 53, 365],
  [2000, 54, 366],
]) {
  test(`${weeks} × 7 calendar matches the DFT, Hermitian symmetry, Parseval and full recovery`, () => {
    const data = calendar.fromDays(
      Array.from({ length: days }, (_, i) => ({
        date: new Date(Date.UTC(year, 0, i + 1)).toISOString().slice(0, 10),
        count: ((11 * i + i * i) % 37) + 1,
      }))
    );
    const before = structuredClone(data);
    const input = complex(data.counts);
    assert.equal(input.width, weeks);
    const k = mri.fft2d(data.counts);
    sameField(k, dft(input));
    near(energy(k) / (weeks * 7), energy(input), 'Parseval');
    for (let x = 0; x < weeks; x++) {
      for (let y = 0; y < 7; y++) {
        const i = 7 * x + y;
        const j = 7 * ((weeks - x) % weeks) + ((7 - y) % 7);
        near(k.re[i], k.re[j], 'conjugate real');
        near(k.im[i], -k.im[j], 'conjugate imaginary');
      }
    }
    sameField(mri.ifft2d(k), input);
    const scan = mri.createScan(data.counts);
    assert.equal(
      scan.total,
      input.re.reduce((a, b) => a + b, 0)
    );
    assert.equal(scan.peak, Math.max(...input.re));
    near(k.re[0], scan.total, 'DC sum');
    sameField(scan.frame(weeks).image, input);
    assert.deepEqual(data, before);
  });
}

test('an off-origin impulse has constant spectral amplitude with nontrivial phase', () => {
  const counts = matrix(5, 7, (x, y) => (x === 4 && y === 2 ? 23 : 0));
  const scan = mri.createScan(counts);
  assert.deepEqual(Array.from(scan.order), [2, 3, 1, 4, 0]);
  const { re, im } = scan.spectrum;
  assert.ok(im.some((v) => Math.abs(v) > 1));
  re.forEach((v, i) => {
    near(Math.hypot(v, im[i]), 23, 'impulse amplitude');
    near(scan.kMagnitude[i], 1, 'impulse display');
  });
  sameField(scan.frame(5).image, complex(counts));
});

test('one centric line recovers a constant image and zero-signal lines stay silent', () => {
  const counts = matrix(6, 7, () => 4);
  const scan = mri.createScan(counts);
  const dc = 3 * 7 + 3;
  scan.spectrum.re.forEach((v, i) => near(v, i === dc ? 168 : 0, 'centered DC'));
  sameField(scan.frame(1).image, complex(counts));
  near(scan.frame(1).energy, 1, 'DC energy');
  for (const n of [0, 2, 6]) {
    const { re, im } = mri.readout(scan, n);
    for (const value of [...re, ...im]) near(value, 0, 'silent readout');
  }
});

test('an empty contribution history has finite zero fields, readout, energy and error', () => {
  const counts = matrix(1, 7, () => 0);
  const scan = mri.createScan(counts);
  for (const n of [0, 1]) {
    const frame = scan.frame(n);
    sameField(frame.image, complex(counts));
    sameField(frame.kSpace, complex(counts));
    const { re, im } = mri.readout(scan, n);
    for (const value of [
      ...re,
      ...im,
      ...scan.kMagnitude,
      ...frame.magnitude,
      frame.error,
      frame.energy,
    ]) {
      near(value, 0, 'empty field');
    }
  }
});

// For each physical, unshifted Fourier coefficient, compute its screen location
// and place it in both reference arrays only if the scanner has read that line.
function mask(full, acquired) {
  const { width, height } = full;
  const raw = complex(matrix(width, height, () => 0));
  const centered = complex(matrix(width, height, () => 0));
  for (let x = 0; x < width; x++) {
    const u = (x + Math.floor(width / 2)) % width;
    if (!acquired[u]) continue;
    for (let y = 0; y < height; y++) {
      const v = (y + Math.floor(height / 2)) % height;
      for (const part of ['re', 'im']) {
        raw[part][x * height + y] = full[part][x * height + y];
        centered[part][u * height + v] = full[part][x * height + y];
      }
    }
  }
  return { raw, centered };
}

for (const [mode, order] of [
  ['centric', [3, 4, 2, 5, 1, 0]],
  ['linear', [0, 1, 2, 3, 4, 5]],
]) {
  test(`${mode} acquisition matches each zero-filled inverse DFT and complex readout`, () => {
    const counts = matrix(6, 7, (x, y) => (x * x + x * y + 2 * y) % 11);
    const input = complex(counts);
    const full = dft(input);
    const scan = mri.createScan(counts, mode);
    assert.deepEqual(Array.from(scan.order), order);
    const expectedK = mask(
      full,
      order.map(() => 1)
    ).centered;
    sameField(scan.spectrum, expectedK);
    const peak = full.re[0];
    expectedK.re.forEach((v, i) => {
      const magnitude = Math.hypot(v, expectedK.im[i]);
      near(scan.kMagnitude[i], Math.log1p(magnitude) / Math.log1p(peak), 'log magnitude');
    });

    for (let n = 0; n <= order.length; n++) {
      const frame = scan.frame(n);
      assert.equal(frame.lines, n);
      const acquired = Uint8Array.from({ length: 6 }, (_, x) => order.indexOf(x) < n);
      assert.deepEqual(frame.acquired, acquired);
      const { raw, centered } = mask(full, acquired);
      sameField(frame.kSpace, centered);
      const image = dft(raw, true);
      sameField(frame.image, image);
      near(frame.energy, energy(raw) / energy(full), 'acquired energy fraction');
      let sum = 0;
      image.re.forEach((v, i) => {
        near(frame.magnitude[i], Math.hypot(v, image.im[i]), 'image amplitude');
        sum += (v - input.re[i]) ** 2 + image.im[i] ** 2;
      });
      near(frame.error, Math.sqrt(sum / input.re.length), 'complex RMSE');
      if (n === 2) assert.ok(frame.image.im.some((v) => Math.abs(v) > 0.01));

      const line = mri.readout(scan, n);
      const first = n ? 7 * order[n - 1] : 0;
      const amplitudes = Array.from({ length: 7 }, (_, y) =>
        Math.hypot(centered.re[first + y], centered.im[first + y])
      );
      const max = Math.max(...amplitudes) || 1;
      for (const part of ['re', 'im']) {
        assert.equal(line[part].length, 7);
        for (let y = 0; y < 7; y++) near(line[part][y], centered[part][first + y] / max, 'readout');
      }
    }
    sameField(scan.spectrum, expectedK);
    sameField(scan.frame(0).kSpace, complex(matrix(6, 7, () => 0)));
  });
}
