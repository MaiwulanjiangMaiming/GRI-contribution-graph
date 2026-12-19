/**
 * GRI Core - GitHub Resonance Imaging
 * UMD module for Canvas-based contribution graph rendering
 * @version 2.0.0
 */

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GRI = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ============================================================================
  // Configuration
  // ============================================================================
  const CONFIG = {
    WEEKS: 52,
    DAYS: 7,
    CELL: 11,
    GAP: 2,
    PAD: 20,
    LP: 40,
    TP: 30,
    MW: 596,
    MH: 93,
    KW: 168,
    KH: 96,
    EW: 196,
    EH: 96,
    P: 11,
    HTML_CELL: 9,
    SPEEDS: { slow: 10000, normal: 6000, fast: 3000 },
    SCAN_DURATION: 6000,
    DONE_DURATION: 2400,
  };

  const THEMES = {
    dark: {
      accent: '#45e0d8',
      dim: '#849caa',
      sig: ['#122a1e', '#1f5c3a', '#2f9c5b', '#46d07e', '#86f2b0'],
      gri: ['#1a3d38', '#2a7a6e', '#3db8a8', '#5ce8d8', '#a0f5ec'],
      unacq: '#0d141b',
      bg: '#0b0f14',
      panelBg: '#0f1620',
      border: '#1e2b38',
      text: '#cfeae4',
      textSecondary: '#9fc4bd',
      green: '#86f2b0',
      echoAxis: '#27414f',
      tooltipBg: '#161b22',
      tooltipBorder: '#30363d',
      canvasBg: '#080c11',
    },
    light: {
      accent: '#0891b2',
      dim: '#586b81',
      sig: ['#e2e8f0', '#99f6e4', '#5eead4', '#2dd4bf', '#14b8a6'],
      gri: ['#d1fae5', '#6ee7b7', '#34d399', '#10b981', '#059669'],
      unacq: '#f1f5f9',
      bg: '#ffffff',
      panelBg: '#f8fafc',
      border: '#e2e8f0',
      text: '#1e293b',
      textSecondary: '#64748b',
      green: '#047857',
      echoAxis: '#cbd5e1',
      tooltipBg: '#f6f8fa',
      tooltipBorder: '#d0d7de',
      canvasBg: '#f8fafc',
    },
  };

  // All inputs use UTC civil dates. Missing boundary days have no date and no signal.
  const DAY = 86400000;
  const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];

  function utcDay(date) {
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const time = Date.parse(date + 'T00:00:00Z');
      if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date) return time;
    }
    throw new Error('Expected a valid contribution date in YYYY-MM-DD format.');
  }

  function levelFor(count, level) {
    if (!count) return 0;
    const index = typeof level === 'string' ? LEVELS.indexOf(level) : level;
    if (Number.isInteger(index) && index >= 0 && index <= 4) return index;
    return count < 6 ? 1 : count < 11 ? 2 : count < 18 ? 3 : 4;
  }

  function matrix(weeks, value) {
    return Array.from({ length: weeks }, () => Array(7).fill(value));
  }

  // An inclusive year often spans 53 Sunday-based columns and can span 54.
  // Preserve the last partial week and zero-fill undated cells before the FFT.
  function fromDays(days) {
    if (!Array.isArray(days) || !days.length) throw new Error('No contribution days found.');
    let first = Infinity;
    let last = -Infinity;
    const rows = days.map((day) => {
      const date = day?.date;
      const time = utcDay(date);
      const count = day.count ?? day.contributionCount;
      if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid contribution count.');
      first = Math.min(first, time);
      last = Math.max(last, time);
      return { date, time, count, level: levelFor(count, day.level ?? day.contributionLevel) };
    });
    const sunday = first - new Date(first).getUTCDay() * DAY;
    const weeks = Math.floor((last - sunday) / (7 * DAY)) + 1;
    const counts = matrix(weeks, 0);
    const grid = matrix(weeks, 0);
    const dates = matrix(weeks, '');
    for (const { date, time, count, level } of rows) {
      const index = (time - sunday) / DAY;
      const w = Math.floor(index / 7);
      const d = index % 7;
      dates[w][d] = date;
      counts[w][d] = count;
      grid[w][d] = level;
    }
    // Preserve the original two-dimensional API without forcing an extra
    // transform on consumers that render directly from counts.
    let magnitudes;
    return {
      grid,
      counts,
      dates,
      get kmag() {
        if (!magnitudes) {
          const { kMagnitude } = createScan(counts);
          magnitudes = Array.from({ length: weeks }, (_, x) =>
            Array.from(kMagnitude.subarray(x * 7, (x + 1) * 7))
          );
        }
        return magnitudes;
      },
    };
  }

  function fromWeeks(weeks) {
    if (!Array.isArray(weeks)) throw new Error('Missing GitHub contribution calendar.');
    return fromDays(weeks.flatMap((week) => week.contributionDays || []));
  }

  // Packed previews start at counts[0][0]. Full snapshots carry explicit dates,
  // including empty placeholders before and after the selected range.
  function fromCounts({ counts, dates, grid, start, end }) {
    if (!Array.isArray(counts)) throw new Error('Missing contribution counts.');
    const first = start || !dates ? utcDay(start) : -Infinity;
    const last = end ? utcDay(end) : Infinity;
    if (last < first) throw new Error('End date precedes the start date.');
    const days = [];
    counts.forEach((week, w) => {
      if (!Array.isArray(week) || week.length > 7) throw new Error('Invalid contribution week.');
      week.forEach((count, d) => {
        const date = dates
          ? dates[w]?.[d]
          : new Date(first + (w * 7 + d) * DAY).toISOString().slice(0, 10);
        if (!date) return;
        const time = utcDay(date);
        if (time >= first && time <= last) days.push({ date, count, level: grid?.[w]?.[d] });
      });
    });
    return fromDays(days);
  }

  function normalize(data) {
    if (Array.isArray(data)) return fromDays(data);
    if (data?.weeks && Array.isArray(data.weeks)) return fromWeeks(data.weeks);
    if (data?.contributions) return fromDays(data.contributions);
    return fromCounts(data || {});
  }

  function monthLabels(dates) {
    const labels = [];
    let previous;
    dates.forEach((week, w) => {
      for (const date of week) {
        if (!date) continue;
        const key = date.slice(0, 7);
        if (key !== previous && Number(date.slice(8)) <= 7) {
          labels.push({ week: w, label: MONTHS[Number(date.slice(5, 7)) - 1] });
        }
        previous = key;
      }
    });
    return labels;
  }

  // The mask affects only paint colors. Never stamp letters into source counts.
  function griMask(weeks) {
    const mask = matrix(weeks, false);
    const letters = [
      ['01110', '10001', '10000', '10011', '10001', '10001', '01110'],
      ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
      ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
    ];
    const start = Math.floor((weeks - 17) / 2);
    if (start < 0) return mask;
    letters.forEach((rows, i) =>
      rows.forEach((row, d) => {
        for (let x = 0; x < row.length; x++) mask[start + i * 6 + x][d] = row[x] === '1';
      })
    );
    return mask;
  }

  // Fixed seed and Sunday-aligned dates keep the offline demo repeatable.
  // The decorative GRI letters are painted by the renderer, never added to counts.
  function sample(seed = 20260531) {
    function sampleDay() {
      seed = (seed + 0x6d2b79f5) | 0;
      const t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      if (r < 0.7) return 0;
      if (r < 0.9) return Math.floor(((r - 0.7) / 0.2) * 3) + 1;
      return Math.floor(((r - 0.9) / 0.1) * 5) + 4;
    }
    return fromCounts({
      start: '2025-06-01',
      end: '2026-05-30',
      counts: Array.from({ length: 52 }, () => Array.from({ length: 7 }, sampleDay)),
    });
  }

  const calendar = { sample, fromDays, fromWeeks, fromCounts, normalize, monthLabels, griMask };

  const QUERY = `query ($login: String!) {
    user(login: $login) {
      contributionsCollection {
        contributionCalendar {
          weeks { contributionDays { contributionCount contributionLevel weekday date } }
        }
      }
    }
  }`;

  async function fetchContributions(username, token, signal) {
    if (typeof username !== 'string' || !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(username)) {
      throw new Error('Enter a valid GitHub username.');
    }
    const url = token
      ? 'https://api.github.com/graphql'
      : `https://github-contributions-api.jogruber.de/v4/${encodeURIComponent(username)}?y=last`;
    const options = token
      ? {
          method: 'POST',
          headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: QUERY, variables: { login: username } }),
        }
      : {};
    if (signal) options.signal = signal;
    const response = await fetch(url, options);
    if (!response.ok) {
      throw new Error(`${token ? 'GitHub' : 'Public contributions'} API error: ${response.status}`);
    }
    const payload = await response.json();
    if (!token) return fromDays(payload.contributions);
    if (payload.errors?.length) throw new Error(payload.errors[0].message);
    if (!payload.data?.user) throw new Error(`GitHub user "${username}" not found.`);
    return fromWeeks(payload.data.user.contributionsCollection?.contributionCalendar?.weeks);
  }

  const DAY_LABELS = { 1: 'Mon', 3: 'Wed', 5: 'Fri' };
  const themeName = (theme) =>
    theme === 'light' ||
    (theme === 'auto' && globalThis.matchMedia?.('(prefers-color-scheme: light)').matches)
      ? 'light'
      : 'dark';

  function scanDuration(speed) {
    return Object.hasOwn(CONFIG.SPEEDS, speed) ? CONFIG.SPEEDS[speed] : CONFIG.SCAN_DURATION;
  }

  function escapeText(value) {
    return String(value)
      .replace(/[\u0000-\u001f]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // A complex image has two Float64Array planes. Week x, weekday y maps
  // to x * height + y, so one phase-encode line is contiguous in memory.
  function complexPlane(width, height) {
    const size = width * height;
    return { width, height, re: new Float64Array(size), im: new Float64Array(size) };
  }

  function readPlane(input) {
    const nested = Array.isArray(input);
    const width = nested ? input.length : input?.width;
    const height = nested ? input[0]?.length : input?.height;
    if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1)
      throw new RangeError('Expected a non-empty matrix.');
    const size = width * height;
    if (!nested && (input.re?.length !== size || input.im?.length !== size))
      throw new RangeError('Complex plane dimensions do not match its data.');
    const plane = complexPlane(width, height);
    if (nested) {
      for (let x = 0; x < width; x++) {
        const column = input[x];
        if (column?.length !== height)
          throw new RangeError('Matrix columns must have equal length.');
        plane.re.set(column, x * height);
      }
    } else {
      plane.re.set(input.re);
      plane.im.set(input.im);
    }
    if (!plane.re.every(Number.isFinite) || !plane.im.every(Number.isFinite))
      throw new TypeError('FFT inputs must be finite.');
    return plane;
  }

  // Iterative radix-2 FFT. Twiddle tables are shared by all passes of a plan.
  function radix2Plan(n) {
    const cos = new Float64Array(n / 2);
    const sin = new Float64Array(n / 2);
    for (let i = 0; i < cos.length; i++) {
      const angle = (-2 * Math.PI * i) / n;
      cos[i] = Math.cos(angle);
      sin[i] = Math.sin(angle);
    }
    return function transform(re, im, inverse = false) {
      for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        while (j & bit) {
          j ^= bit;
          bit >>= 1;
        }
        j ^= bit;
        if (i < j) {
          [re[i], re[j]] = [re[j], re[i]];
          [im[i], im[j]] = [im[j], im[i]];
        }
      }
      for (let span = 2; span <= n; span *= 2) {
        const half = span / 2;
        const step = n / span;
        for (let offset = 0; offset < n; offset += span) {
          for (let j = 0; j < half; j++) {
            const a = offset + j;
            const b = a + half;
            const c = cos[j * step];
            const s = (inverse ? -1 : 1) * sin[j * step];
            const tr = c * re[b] - s * im[b];
            const ti = s * re[b] + c * im[b];
            re[b] = re[a] - tr;
            im[b] = im[a] - ti;
            re[a] += tr;
            im[a] += ti;
          }
        }
      }
      if (inverse) {
        for (let i = 0; i < n; i++) {
          re[i] /= n;
          im[i] /= n;
        }
      }
    };
  }

  // Bluestein's chirp convolution gives an exact-length FFT for 7, 53, etc.
  // Only the convolution workspace is padded. The image and k-space stay W × H.
  function fftPlan(n) {
    if ((n & (n - 1)) === 0) return radix2Plan(n);
    const size = 2 ** Math.ceil(Math.log2(2 * n - 1));
    const fft = radix2Plan(size);
    const cos = new Float64Array(n);
    const sin = new Float64Array(n);
    const br = new Float64Array(size);
    const bi = new Float64Array(size);
    const ar = new Float64Array(size);
    const ai = new Float64Array(size);
    for (let j = 0; j < n; j++) {
      const phase = (Math.PI * ((j * j) % (2 * n))) / n;
      br[j] = cos[j] = Math.cos(phase);
      bi[j] = sin[j] = Math.sin(phase);
      if (j > 0) {
        br[size - j] = br[j];
        bi[size - j] = bi[j];
      }
    }
    fft(br, bi);
    return function transform(re, im) {
      ar.fill(0, n);
      ai.fill(0, n);
      for (let j = 0; j < n; j++) {
        ar[j] = re[j] * cos[j] + im[j] * sin[j];
        ai[j] = im[j] * cos[j] - re[j] * sin[j];
      }
      fft(ar, ai);
      for (let j = 0; j < size; j++) {
        const r = ar[j] * br[j] - ai[j] * bi[j];
        ai[j] = ar[j] * bi[j] + ai[j] * br[j];
        ar[j] = r;
      }
      fft(ar, ai, true);
      for (let j = 0; j < n; j++) {
        re[j] = ar[j] * cos[j] + ai[j] * sin[j];
        im[j] = ai[j] * cos[j] - ar[j] * sin[j];
      }
    };
  }

  function plan2d(width, height) {
    const across = fftPlan(width);
    const down = fftPlan(height);
    const rowRe = new Float64Array(width);
    const rowIm = new Float64Array(width);
    // Both passes use the forward transform. Inversion uses conj(FFT(conj(X))) / N.
    return (plane, inverse = false) => {
      const { re, im } = plane;
      if (inverse) for (let i = 0; i < im.length; i++) im[i] = -im[i];
      for (let x = 0; x < width; x++) {
        const start = x * height;
        down(re.subarray(start, start + height), im.subarray(start, start + height));
      }
      const scale = inverse ? 1 / (width * height) : 1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          rowRe[x] = re[x * height + y];
          rowIm[x] = im[x * height + y];
        }
        across(rowRe, rowIm);
        for (let x = 0; x < width; x++) {
          re[x * height + y] = rowRe[x] * scale;
          im[x * height + y] = rowIm[x] * (inverse ? -scale : scale);
        }
      }
      return plane;
    };
  }

  function transform2d(input, inverse) {
    const plane = readPlane(input);
    return plan2d(plane.width, plane.height)(plane, inverse);
  }

  function shiftPlane({ width, height, re, im }, inverse = false) {
    const out = complexPlane(width, height);
    const dx = inverse ? Math.ceil(width / 2) : Math.floor(width / 2);
    const dy = inverse ? Math.ceil(height / 2) : Math.floor(height / 2);
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        const i = x * height + y;
        const j = ((x + dx) % width) * height + ((y + dy) % height);
        out.re[j] = re[i];
        out.im[j] = im[i];
      }
    }
    return out;
  }

  // Rotating-frame Bloch model. Time is in ms, frequency in Hz, angles in degrees.
  // Ideal instantaneous pulses rotate around axes in the transverse plane.
  const presets = {
    ideal: { label: 'Ideal FFT' },
    se: { label: 'Spin echo', tr: 650, te: 16, flip: 90, etl: 1 },
    gre: { label: 'Spoiled GRE', tr: 40, te: 6, flip: 22, etl: 1 },
    fse: { label: 'Fast spin echo', tr: 1800, te: 22, flip: 90, etl: 4 },
  };
  const parameters = ['tr', 'te', 'flip', 'etl', 't1', 't2', 't2prime'];
  const orders = { centric: 'Centric', linear: 'Linear', interleaved: 'Interleaved' };

  function protocol(input = {}) {
    const sequence = input.sequence ?? 'ideal';
    if (typeof sequence !== 'string' || !Object.hasOwn(presets, sequence))
      throw new RangeError('Use ideal, se, gre or fse as the sequence.');
    const map = input.map ?? 'uniform';
    if (!['uniform', 'activity'].includes(map))
      throw new RangeError('Use uniform or activity relaxation.');
    const p = { sequence, map, t1: 900, t2: 90, t2prime: 60, ...presets.se, ...presets[sequence] };
    for (const key of parameters) {
      if (input[key] !== undefined) p[key] = input[key];
      if (!Number.isFinite(p[key])) throw new RangeError(key + ' must be finite.');
    }
    for (const key of ['tr', 'te', 't1', 't2', 't2prime'])
      if (p[key] <= 0) throw new RangeError(key.toUpperCase() + ' must be positive.');
    if (p.flip < 0 || p.flip > 180) throw new RangeError('Use a flip angle from 0° to 180°.');
    if (!Number.isInteger(p.etl) || p.etl < 1 || p.etl > 32 || (sequence !== 'fse' && p.etl !== 1))
      throw new RangeError('Use 1–32 echoes for FSE and one echo otherwise.');
    if (p.tr <= p.te * p.etl)
      throw new RangeError(`TR must exceed the last echo (${+(p.te * p.etl).toFixed(4)} ms).`);
    return p;
  }

  function rotateRF([x, y, z], angle, phase = 0) {
    if (![x, y, z, angle, phase].every(Number.isFinite)) throw new RangeError('Invalid RF input.');
    const rad = Math.PI / 180;
    const snap = (v) => (Math.abs(v) < 1e-15 ? 0 : v);
    const a = snap(Math.cos(phase * rad)),
      b = snap(Math.sin(phase * rad));
    const c = snap(Math.cos(angle * rad)),
      s = snap(Math.sin(angle * rad));
    const dot = (a * x + b * y) * (1 - c);
    return [x * c + b * z * s + a * dot, y * c - a * z * s + b * dot, z * c + (a * y - b * x) * s];
  }

  function relax([x, y, z], ms, t1, t2, m0 = 1, hz = 0) {
    if (![x, y, z, ms, t1, t2, m0, hz].every(Number.isFinite) || ms < 0 || t1 <= 0 || t2 <= 0)
      throw new RangeError('Invalid free precession interval or relaxation time.');
    const phase = (2 * Math.PI * hz * ms) / 1000;
    const c = Math.cos(phase),
      s = Math.sin(phase);
    const e2 = Math.exp(-ms / t2);
    return [(x * c - y * s) * e2, (x * s + y * c) * e2, z + (m0 - z) * -Math.expm1(-ms / t1)];
  }

  // One periodic shot, with perfect spoiling at TR. The transverse ensemble
  // is symmetric about resonance. Static Lorentzian dephasing follows the
  // signed time since rephasing, whereas irreversible T2 decay always continues.
  function simulateShot(input) {
    const p = protocol(input);
    if (p.sequence === 'ideal') return null;
    const { t1, t2, t2prime, flip, te, tr, etl } = p;
    const pulses = [{ time: 0, angle: flip, phase: 90 }];
    if (p.sequence !== 'gre') {
      for (let i = 0; i < etl; i++) pulses.push({ time: (i + 0.5) * te, angle: 180, phase: 0 });
    }
    // With Mxy spoiled before excitation, Mz(next) = a * Mz(now) + b.
    // Solve the fixed point directly, including inversion of recovering Mz
    // by every refocusing pulse. No dependence on the number of "warmups".
    let m = [0, 0, 0],
      time = 0;
    for (const pulse of pulses) {
      m = rotateRF(relax(m, pulse.time - time, t1, t2), pulse.angle, pulse.phase);
      time = pulse.time;
    }
    const b = relax(m, tr - time, t1, t2)[2];
    const slope = rotateRF([0, 0, 1], flip, 90)[2] * (-1) ** (pulses.length - 1);
    const startZ = b / (1 - slope + slope * -Math.expm1(-tr / t1));
    m = [0, 0, startZ];
    time = 0;
    let delay = 0;
    const trace = [],
      echoes = [];
    function sample(dt) {
      const [mx, my, mz] = relax(m, dt, t1, t2);
      const reversible = Math.exp(-Math.abs(delay + dt) / t2prime);
      const point = { time: time + dt, mx: mx * reversible, my: my * reversible, mz };
      trace.push(point);
      return point;
    }
    function advance(until, steps) {
      const dt = until - time;
      for (let j = 1; j < steps; j++) sample((dt * j) / steps);
      const end = sample(dt);
      m = relax(m, dt, t1, t2);
      delay += dt;
      time = until;
      return end;
    }
    sample(0);
    m = rotateRF(m, flip, 90);
    sample(0);
    for (let i = 0; i < etl; i++) {
      const pulse = pulses[i + 1];
      if (pulse) {
        advance(pulse.time, 16);
        m = rotateRF(m, pulse.angle, pulse.phase);
        delay = -delay;
        sample(0);
      }
      echoes.push(advance((i + 1) * te, 20));
    }
    advance(tr, 96);
    trace.push({ time: tr, mx: 0, my: 0, mz: m[2] });
    return { startZ, pulses, echoes, trace, t2star: 1 / (1 / t2 + 1 / t2prime) };
  }

  // Optional synthetic material classes. Counts define equilibrium magnetization
  // and are never overwritten by relaxation weighting.
  function material(count, map) {
    if (map === 'uniform') return 1;
    return count < 2 ? 0 : count < 5 ? 1 : 2;
  }

  function encode(source, fft, sequence, p) {
    const { width, height } = source;
    if (p.sequence === 'ideal')
      return {
        spectrum: shiftPlane(fft(readPlane(source))),
        target: source,
        shot: null,
        shots: 0,
        durationMs: 0,
        effectiveTE: null,
      };
    const shot = simulateShot(p);
    const tissue = (a, b) => simulateShot({ ...p, t1: p.t1 * a, t2: p.t2 * b });
    const materials =
      p.map === 'uniform' ? [shot, shot, shot] : [tissue(0.65, 0.55), shot, tissue(1.45, 1.8)];
    const spectrum = complexPlane(width, height);
    let target;
    // Each echo has its own spatial contrast. Only its assigned Fourier
    // columns enter the acquired dataset, including a final short shot.
    for (let e = 0; e < Math.min(width, p.etl); e++) {
      const weighted = complexPlane(width, height);
      for (let i = 0; i < source.re.length; i++) {
        const x = source.re[i],
          y = source.im[i];
        const { mx, my } = materials[material(Math.hypot(x, y), p.map)].echoes[e];
        weighted.re[i] = x * mx - y * my;
        weighted.im[i] = x * my + y * mx;
      }
      if (p.etl === 1) target = readPlane(weighted);
      const k = shiftPlane(fft(weighted));
      for (let i = e; i < width; i += p.etl) {
        const offset = sequence[i] * height;
        spectrum.re.set(k.re.subarray(offset, offset + height), offset);
        spectrum.im.set(k.im.subarray(offset, offset + height), offset);
      }
    }
    // FSE may mix different echo contrasts. Its fully sampled image is the
    // reference for undersampling error, distinct from the unweighted counts.
    target ??= fft(shiftPlane(spectrum, true), true);
    const shots = Math.ceil(width / p.etl);
    const center = sequence.indexOf(Math.floor(width / 2));
    return {
      spectrum,
      target,
      shot,
      shots,
      durationMs: shots * p.tr,
      effectiveTE: shot.echoes[center % p.etl].time,
    };
  }

  function lineOrder(width, order) {
    if (order === 'linear') return Array.from({ length: width }, (_, i) => i);
    if (order === 'interleaved') {
      const n = Math.ceil(width / 2);
      return Array.from({ length: width }, (_, i) => (i < n ? 2 * i : 2 * (i - n) + 1));
    }
    if (order !== 'centric')
      throw new RangeError('Use centric, linear or interleaved acquisition.');
    const center = Math.floor(width / 2);
    const lines = [center];
    for (let delta = 1; lines.length < width; delta++) {
      if (center + delta < width) lines.push(center + delta);
      if (center - delta >= 0) lines.push(center - delta);
    }
    return lines;
  }

  function createScan(counts, order = 'centric', settings = {}) {
    const p = protocol(settings);
    const source = readPlane(counts);
    const { width, height } = source;
    const sequence = lineOrder(width, order);
    const fft = plan2d(width, height);
    const encoding = encode(source, fft, sequence, p);
    const { spectrum, target, shot } = encoding;
    const kMagnitude = new Float64Array(width * height);
    const lineEnergy = new Float64Array(width);
    let peak = 0;
    let total = 0;
    let peakK = 0;
    for (let i = 0; i < kMagnitude.length; i++) {
      total += source.re[i];
      peak = Math.max(peak, Math.hypot(source.re[i], source.im[i]));
      const amplitude = Math.hypot(spectrum.re[i], spectrum.im[i]);
      peakK = Math.max(peakK, amplitude);
      kMagnitude[i] = Math.log1p(amplitude);
      lineEnergy[Math.floor(i / height)] += amplitude * amplitude;
    }
    const logPeak = Math.log1p(peakK) || 1;
    for (let i = 0; i < kMagnitude.length; i++) kMagnitude[i] /= logPeak;
    const energy = [0];
    for (const x of sequence) energy.push(energy.at(-1) + lineEnergy[x]);

    // Allow backwards scrubbing. Each distinct line count is reconstructed once.
    // The mask is in frequency coordinates, independent of missing calendar dates.
    const cache = new Map();
    function frame(lines) {
      if (!Number.isInteger(lines) || lines < 0 || lines > width)
        throw new RangeError('Invalid number of acquired lines.');
      if (cache.has(lines)) return cache.get(lines);
      const acquired = new Uint8Array(width);
      const kSpace = complexPlane(width, height);
      for (let i = 0; i < lines; i++) {
        const x = sequence[i];
        acquired[x] = 1;
        const start = x * height;
        kSpace.re.set(spectrum.re.subarray(start, start + height), start);
        kSpace.im.set(spectrum.im.subarray(start, start + height), start);
      }
      const image = fft(shiftPlane(kSpace, true), true);
      const magnitude = new Float64Array(width * height);
      let squaredError = 0;
      for (let i = 0; i < magnitude.length; i++) {
        magnitude[i] = Math.hypot(image.re[i], image.im[i]);
        squaredError += (image.re[i] - target.re[i]) ** 2 + (image.im[i] - target.im[i]) ** 2;
      }
      const result = {
        lines,
        shotNumber: shot ? Math.ceil(lines / p.etl) : 0,
        echoNumber: shot && lines ? 1 + ((lines - 1) % p.etl) : 0,
        acquired,
        kSpace,
        image,
        magnitude,
        error: Math.sqrt(squaredError / magnitude.length),
        energy: energy[width] ? energy[lines] / energy[width] : 0,
      };
      cache.set(lines, result);
      return result;
    }
    return {
      width,
      height,
      order: sequence,
      protocol: p,
      ...encoding,
      kMagnitude,
      total,
      peak,
      peakK,
      frame,
    };
  }

  // Use one gain for both components of the most recently read line. Never
  // amplify roundoff on mathematically empty lines into a visible waveform.
  function readout(scan, n) {
    const { height, order, spectrum } = scan;
    const re = new Float64Array(height);
    const im = new Float64Array(height);
    if (n === 0) return { re, im };
    if (!Number.isInteger(n) || n < 0 || n > scan.width)
      throw new RangeError('Invalid readout line.');
    const start = order[n - 1] * height;
    let max = 0;
    for (let i = start; i < start + height; i++) {
      max = Math.max(max, Math.hypot(spectrum.re[i], spectrum.im[i]));
    }
    if (max > scan.peakK * 1e-13) {
      for (let y = 0; y < height; y++) {
        re[y] = spectrum.re[start + y] / max;
        im[y] = spectrum.im[start + y] / max;
      }
    }
    return { re, im };
  }

  // Color transfer is strictly downstream of the complex-valued reconstruction.
  function ramp(stops, levels) {
    return Array.from({ length: levels + 1 }, (_, index) => {
      const p = (index * (stops.length - 1)) / levels;
      const k = Math.min(Math.floor(p), stops.length - 2);
      const from = parseInt(stops[k].slice(1), 16);
      const to = parseInt(stops[k + 1].slice(1), 16);
      return (
        '#' +
        [16, 8, 0]
          .map((shift) => {
            const a = (from >> shift) & 255;
            const b = (to >> shift) & 255;
            return Math.round(a + (b - a) * (p - k))
              .toString(16)
              .padStart(2, '0');
          })
          .join('')
      );
    });
  }
  const spectralColors = ramp(
    ['#101633', '#233970', '#2866ae', '#168dba', '#46dacc', '#edfff2'],
    128
  );
  const imageRamps = new WeakMap();
  const mri = {
    fft2d: (input) => transform2d(input, false),
    ifft2d: (input) => transform2d(input, true),
    fftshift: (input) => shiftPlane(readPlane(input)),
    ifftshift: (input) => shiftPlane(readPlane(input), true),
    protocol,
    simulateShot,
    rotateRF,
    relax,
    createScan,
    orders: Object.freeze(orders),
    readout,
    kColor: (v) => spectralColors[Math.round(128 * Math.min(1, Math.max(0, v)))],
    pixelColor(scan, frame, x, y, colors) {
      if (!frame.lines) return colors.unacq;
      if (!imageRamps.has(colors)) imageRamps.set(colors, ramp(colors.sig, 64));
      const value = frame.magnitude[x * scan.height + y];
      const level = Math.log1p(value) / (Math.log1p(scan.peak) || 1);
      return imageRamps.get(colors)[Math.round(64 * Math.min(1, level))];
    },
  };

  function cellLabel(data, w, d) {
    const count = data.counts[w][d];
    return `${count} contribution${count === 1 ? '' : 's'} on ${data.dates[w][d]}`;
  }

  function cellColor(scan, frame, mask, colors, w, d) {
    if (frame.lines === scan.width && mask?.[w]?.[d]) return colors.gri[4];
    return mri.pixelColor(scan, frame, w, d, colors);
  }

  // Compact image-only variant of the scanner. Each frame is one global
  // reconstruction. Compress identical consecutive colors in the SVG timeline.
  function generateSVG(input, theme = 'dark', username = 'user', options = {}) {
    const data = normalize(input);
    const scan = mri.createScan(data.counts, options.order ?? 'centric', options.protocol);
    const { CELL, GAP, PAD, LP, TP, DAYS } = CONFIG;
    const colors = THEMES[themeName(theme)];
    const weeks = scan.width;
    const mask = options.watermark ? griMask(weeks) : null;
    const pitch = CELL + GAP;
    const width = Math.max(340, LP + weeks * pitch + PAD);
    const height = TP + DAYS * pitch + PAD + 40;
    const duration = scanDuration(options.speed);
    const cycle = duration + CONFIG.DONE_DURATION;
    const frames =
      options.animated === false
        ? [scan.frame(weeks)]
        : Array.from({ length: weeks + 1 }, (_, n) => scan.frame(n));
    const times = frames.map(({ lines }) =>
      lines ? (((lines / weeks) * duration) / cycle).toFixed(7) : '0'
    );
    const title = `${escapeText(username)}'s GitHub Resonance Imaging`;
    const svg = [
      `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="ui-monospace,monospace" fill="${colors.dim}" font-size="10">
  <title>${title}</title>
  <desc>2D inverse FFT reconstruction of ${scan.total} contributions from ${weeks} k-space lines.</desc>
  <style>.cell-group:hover rect { stroke: ${colors.accent}; stroke-width: 1.5; }</style>
  <rect width="100%" height="100%" fill="${colors.bg}" rx="8"/>`,
    ];
    for (const { week, label } of monthLabels(data.dates)) {
      svg.push(`<text x="${LP + week * pitch}" y="${TP - 8}">${label}</text>`);
    }
    for (const [day, label] of Object.entries(DAY_LABELS)) {
      svg.push(
        `<text x="${LP - 8}" y="${TP + +day * pitch + CELL / 2 + 3}" text-anchor="end">${label}</text>`
      );
    }
    for (let w = 0; w < weeks; w++) {
      for (let d = 0; d < DAYS; d++) {
        if (!data.dates[w][d]) continue;
        const values = [],
          keyTimes = [];
        frames.forEach((frame, i) => {
          const fill = cellColor(scan, frame, mask, colors, w, d);
          if (fill !== values.at(-1)) {
            values.push(fill);
            keyTimes.push(times[i]);
          }
        });
        const anim =
          values.length > 1
            ? `<animate attributeName="fill" values="${values.join(';')}" keyTimes="${keyTimes.join(';')}" calcMode="discrete" dur="${cycle / 1000}s" repeatCount="indefinite"/>`
            : '';
        svg.push(
          `<g class="cell-group"><title>Original: ${cellLabel(data, w, d)}</title><rect x="${LP + w * pitch}" y="${TP + d * pitch}" width="${CELL}" height="${CELL}" rx="2" data-w="${w}" data-d="${d}" fill="${values.at(-1)}">${anim}</rect></g>`
        );
      }
    }
    svg.push(
      `<text x="${width / 2}" y="${height - 12}" text-anchor="middle">${title}</text></svg>`
    );
    return svg.join('\n');
  }

  // The element's CSS width can change independently of its backing bitmap.
  function setupCanvas(canvas, width, height) {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('A 2D canvas is required to display GRI.');
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    return context;
  }

  function roundRect(ctx, x, y, size) {
    ctx.beginPath();
    ctx.moveTo(x + 2, y);
    ctx.arcTo(x + size, y, x + size, y + size, 2);
    ctx.arcTo(x + size, y + size, x, y + size, 2);
    ctx.arcTo(x, y + size, x, y, 2);
    ctx.arcTo(x, y, x + size, y, 2);
    ctx.closePath();
    ctx.fill();
  }

  const CSS = `
    .gri-wrapper { width:100%; max-width:720px; margin:0 auto; container-type:inline-size; color:var(--gri-text); font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace; text-align:left }
    .gri-wrapper, .gri-wrapper * { box-sizing:border-box }
    .gri-wrapper .gri-card { background:var(--gri-bg); border:1px solid var(--gri-border); border-radius:16px; padding:20px 24px }
    .gri-wrapper .gri-title, .gri-wrapper .gri-header, .gri-wrapper .gri-status, .gri-wrapper .gri-actions, .gri-wrapper .gri-params, .gri-wrapper .gri-traces { display:flex; align-items:center; gap:10px; flex-wrap:wrap }
    .gri-wrapper .gri-header { justify-content:space-between }
    .gri-wrapper .gri-title { flex-wrap:nowrap; font-weight:500; letter-spacing:.2px; font-size:14px }
    .gri-wrapper .gri-title svg { flex:none; color:var(--gri-accent) }
    .gri-wrapper .gri-title b { white-space:nowrap }
    .gri-wrapper .gri-status { gap:6px; border:1px solid var(--gri-border); border-radius:20px; background:var(--gri-panelBg); padding:3px 10px; font-size:11px; color:var(--gri-accent) }
    .gri-wrapper .gri-status::before { content:""; height:6px; width:6px; border-radius:50%; background:currentColor }
    .gri-wrapper .gri-params { margin:14px 0 16px; gap:4px; font-size:10px; color:var(--gri-textSecondary) }
    .gri-wrapper .gri-params span { background:var(--gri-panelBg); border:1px solid var(--gri-border); border-radius:6px; padding:3px 8px; overflow-wrap:anywhere }
    .gri-wrapper b { color:var(--gri-accent); font-weight:600 }
    .gri-wrapper .gri-panel { position:relative; background:var(--gri-canvasBg); border:1px solid var(--gri-border); border-radius:12px; padding:12px 14px }
    .gri-wrapper canvas { display:block; width:100%; height:auto; margin:0 auto }
    .gri-wrapper .gri-tip { position:absolute; padding:5px 8px; color:var(--gri-text); background:var(--gri-tooltipBg); border:1px solid var(--gri-tooltipBorder); border-radius:7px; box-shadow:0 3px 10px #0002; z-index:1; font-size:11px; pointer-events:none; width:max-content; max-width:calc(100% - 2px); white-space:pre-line }
    .gri-wrapper .gri-caption, .gri-wrapper .gri-legend { display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; color:var(--gri-dim); font-size:11px }
    .gri-wrapper .gri-caption { margin-bottom:6px }
    .gri-wrapper .gri-caption strong, .gri-wrapper .gri-legend strong { font-weight:600; color:var(--gri-textSecondary) }
    .gri-wrapper .gri-caption b { font-variant-numeric:tabular-nums; color:var(--gri-text) }
    .gri-wrapper .gri-traces { margin-top:14px; gap:12px; align-items:stretch; color:var(--gri-dim) }
    .gri-wrapper .gri-plot { flex:1 1 145px; min-width:0 }
    .gri-wrapper .gri-echo { flex-grow:1.15 }
    .gri-wrapper .gri-legend { font-size:10px; gap:4px }
    .gri-wrapper .gri-legend .gri-im { color:var(--gri-im) }
    .gri-wrapper .gri-plot canvas { margin-top:5px; border:1px solid var(--gri-border); border-radius:8px; background:var(--gri-canvasBg) }
    .gri-wrapper .gri-hud { flex:1.2 1 176px; min-width:0; display:flex; flex-direction:column; justify-content:space-evenly; padding:5px 12px; border-radius:10px; border:1px solid var(--gri-border); background:var(--gri-panelBg) }
    .gri-wrapper .gri-hud div { display:flex; flex-wrap:wrap; gap:4px; justify-content:space-between; padding:7px 0; border-bottom:1px solid var(--gri-border) }
    .gri-wrapper .gri-hud div:last-child { border-bottom:0 }
    .gri-wrapper .gri-hud b { color:var(--gri-text) }
    .gri-wrapper .gri-actions { margin-top:14px; gap:8px }
    .gri-wrapper button, .gri-wrapper select { color:var(--gri-text); background:var(--gri-panelBg); font:inherit; border:1px solid var(--gri-border); border-radius:9px; cursor:pointer; display:flex; align-items:center; justify-content:center; padding:6px 10px; min-height:34px }
    .gri-wrapper button:hover, .gri-wrapper select:hover { border-color:var(--gri-accent) }
    .gri-wrapper button:disabled { opacity:.42; cursor:default }
    .gri-wrapper .gri-step { flex:none; min-width:30px; padding:4px; background:transparent; border-color:transparent; color:var(--gri-textSecondary); font-size:19px; line-height:1 }
    .gri-wrapper .gri-step:enabled:hover { color:var(--gri-accent); border-color:var(--gri-border) }
    .gri-wrapper .gri-seek { display:flex; align-items:center; flex:1 1 120px; min-width:0 }
    .gri-wrapper input[type="range"] { width:100%; margin:0; min-width:0; background:transparent; border:0; padding:0; height:28px; min-height:0; cursor:pointer; accent-color:var(--gri-accent); touch-action:pan-y }
    .gri-wrapper [hidden] { display:none !important }
    .gri-wrapper .gri-choices, .gri-wrapper .gri-seq-head, .gri-wrapper label, .gri-wrapper .gri-shot { display:flex; align-items:center; gap:8px; flex-wrap:wrap }
    .gri-wrapper .gri-choices { margin:0 0 14px; gap:14px }
    .gri-wrapper label { font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace; color:var(--gri-dim); flex:initial; min-width:0 }
    .gri-wrapper select { color:var(--gri-text); font-size:12px; min-width:0; padding:5px 8px; font-family:inherit }
    .gri-wrapper .gri-choices label { flex:1 }
    .gri-wrapper .gri-choices select { flex:1 }
    .gri-wrapper .gri-physics { border-top:1px solid var(--gri-border); margin-top:16px; padding-top:14px }
    .gri-wrapper .gri-seq-head strong { margin-right:auto; font-size:13px }
    .gri-wrapper .gri-seq-head button { font-size:11px }
    .gri-wrapper .gri-inputs { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:8px; margin:10px 0 }
    .gri-wrapper .gri-inputs label { display:block; line-height:1.7 }
    .gri-wrapper input[type="number"] { width:100%; padding:6px 7px; font:13px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace; color:var(--gri-text); border-radius:6px; min-height:34px; background:var(--gri-canvasBg); border:1px solid var(--gri-border) }
    .gri-wrapper .gri-warning { color:var(--gri-im); font-size:11px }
    .gri-wrapper .gri-warning:not(:empty) { margin-bottom:8px }
    .gri-wrapper .gri-curves { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin:10px 0 }
    .gri-wrapper .gri-curves > div { min-width:0; background:var(--gri-canvasBg); border:1px solid var(--gri-border); border-radius:8px; padding:7px 9px 0 }
    .gri-wrapper .gri-curves svg { display:block; width:100%; height:auto }
    .gri-wrapper .gri-curves .gri-legend { font-size:11px }
    .gri-wrapper .gri-shot { color:var(--gri-textSecondary); justify-content:space-between; font-size:11px; font-variant-numeric:tabular-nums }
    .gri-wrapper .gri-summary, .gri-wrapper .gri-note { color:var(--gri-dim); font-size:11px; line-height:1.5 }
    .gri-wrapper .gri-note { margin-top:6px }
    @container (max-width:560px) {
      .gri-wrapper .gri-choices { gap:8px }
      .gri-wrapper .gri-choices label { display:block }
      .gri-wrapper .gri-choices select { width:100%; margin-top:4px; padding-inline:4px }
      .gri-wrapper .gri-seq-head strong { flex-basis:100% }
      .gri-wrapper .gri-inputs { grid-template-columns:repeat(3,minmax(0,1fr)) !important }
      .gri-wrapper input[type="number"] { font-size:16px }
      .gri-wrapper .gri-shot { gap:4px 10px }
      .gri-wrapper .gri-curves .gri-legend { font-size:10px }
    }
    @container (max-width:420px) {
      .gri-wrapper .gri-curves { grid-template-columns:1fr }
    }
    .gri-wrapper :focus-visible { outline:2px solid var(--gri-accent); outline-offset:2px }
    @container (max-width:560px) {
      .gri-wrapper .gri-card { padding:15px 12px }
      .gri-wrapper .gri-panel { padding:10px 6px }
      .gri-wrapper .gri-plot { flex-basis:95px }
      .gri-wrapper .gri-hud { flex-basis:100%; flex-direction:row; padding:9px 0; align-items:center; font-size:11px }
      .gri-wrapper .gri-hud div { flex:1; flex-direction:column; align-items:center; border-bottom:0; padding:0; border-right:1px solid var(--gri-border) }
      .gri-wrapper .gri-hud div:last-child { flex-grow:1.35; border-right:0 }
      .gri-wrapper .gri-traces { gap:10px; margin-top:10px }
      .gri-wrapper .gri-params span { padding:3px 6px }
      .gri-wrapper .gri-title { font-size:13px; gap:6px }
      .gri-wrapper button, .gri-wrapper select { min-height:42px; min-width:42px }
      .gri-wrapper .gri-actions { margin-top:5px; gap:4px }
      .gri-wrapper .gri-seek { flex-basis:100%; order:-1 }
      .gri-wrapper .gri-step { min-width:40px }
      .gri-wrapper .gri-legend { font-size:9px }
      .gri-wrapper .gri-caption { font-size:10px }
      .gri-wrapper .gri-tip { font-size:clamp(9px, 3cqw, 11px) }
    }
    @container (max-width:345px) {
      .gri-wrapper .gri-legend .gri-index { display:none }
      .gri-wrapper .gri-hud { font-size:10px }
    }
  `;

  let nextId = 0;
  const active = new WeakMap();
  const LP = 26,
    TP = 16,
    ROW_HEIGHT = 96;

  function scanControls(id) {
    const inputs = {
      tr: 'TR · ms',
      te: 'TE · ms',
      flip: 'Flip · °',
      t1: 'T1 · ms',
      t2: 'T2 · ms',
      etl: 'Echoes',
      t2prime: 'T2′ · ms',
    };
    const fields = Object.entries(inputs)
      .map(
        ([key, label]) =>
          `<label id="gri-field-${key}-${id}"><span id="gri-label-${key}-${id}">${label}</span>
        <input type="number" id="gri-${key}-${id}" step="${key === 'etl' ? 1 : 'any'}" aria-describedby="gri-validation-${id}" required>
      </label>`
      )
      .join('');
    return {
      choices: `<div class="gri-choices">
      <label>Sequence
        <select id="gri-sequence-${id}" aria-label="Pulse sequence">
          ${Object.entries(presets)
            .map(([key, p]) => `<option value="${key}">${p.label}</option>`)
            .join('')}
        </select>
      </label>
      <label>Order
        <select id="gri-order-${id}" aria-label="Acquisition order">
          ${Object.entries(orders)
            .map(([key, label]) => `<option value="${key}">${label}</option>`)
            .join('')}
        </select>
      </label>
    </div>
    `,
      settings: `<div class="gri-physics" id="gri-physics-${id}" hidden>
      <div class="gri-seq-head">
        <strong>RF &amp; relaxation</strong>
        <label>Model
         <select id="gri-map-${id}" aria-label="Relaxation model">
          <option value="uniform">Uniform</option><option value="activity">By activity</option>
         </select>
        </label>
        <button type="button" id="gri-reset-${id}">Reset</button>
      </div>
      <div class="gri-inputs" id="gri-inputs-${id}">${fields}</div>
      <div class="gri-warning" id="gri-validation-${id}" role="alert"></div>
      <div id="gri-summary-${id}" class="gri-summary"></div>
      <div class="gri-curves" id="gri-curves-${id}"></div>
      <div class="gri-shot" id="gri-shot-${id}"></div>
      <div class="gri-note" id="gri-note-${id}"></div>
    </div>`,
    };
  }

  function plotsForShot(scan) {
    const { shot, protocol: p } = scan;
    const last = shot.echoes.at(-1).time;
    // The two plots have separate linear time axes so early echoes remain
    // legible even for long TR. Both use the same reference material (M0 = 1).
    const plot = (isZ) => {
      const duration = isZ ? p.tr : last;
      const color = isZ ? 'var(--gri-accent)' : 'var(--gri-im)';
      const name = isZ ? 'Mz · recovery' : '|Mxy| · echo window';
      const x = (t) => +(12 + (256 * t) / duration).toFixed(3);
      const y = (v) => +((isZ ? 46 : 77) - (isZ ? 31 : 62) * v).toFixed(3);
      const points = shot.trace
        .filter((s) => s.time <= duration)
        .map((s) => `${x(s.time)},${y(isZ ? s.mz : Math.hypot(s.mx, s.my))}`)
        .join(' ');
      const pulses = shot.pulses
        .map(
          (q) => `<path d="M${x(q.time)} 77V14" stroke="var(--gri-border)" stroke-dasharray="3 3"/>
        <path d="M${x(q.time)} 13v${-q.angle / 18}" stroke="var(--gri-textSecondary)" stroke-width="2.5"/>`
        )
        .join('');
      const markers = isZ
        ? ''
        : shot.echoes
            .map(
              (e) =>
                `<circle cx="${x(e.time)}" cy="${y(Math.hypot(e.mx, e.my))}" r="2.6" fill="${color}"/>`
            )
            .join('');
      return `<div><div class="gri-legend"><strong style="color:${color}">${name}</strong><span>${+duration.toFixed(4)} ms</span></div>
      <svg viewBox="0 0 280 90" role="img" aria-label="${name} from 0 to ${+duration.toFixed(4)} milliseconds">
        <path d="M12 15H268M12 77H268" stroke="var(--gri-border)"/>
        ${pulses}
        <path d="M12 ${y(0)}H268" stroke="var(--gri-dim)" opacity=".5"/>
        <g fill="var(--gri-dim)" font-size="9"><text x="1" y="18">1</text><text x="1" y="${y(0) + 3}">0</text></g>
        <polyline points="${points}" stroke="${color}" stroke-width="1.7" stroke-linejoin="round" fill="none"/>
        ${markers}
      </svg></div>`;
    };
    return plot(false) + plot(true);
  }

  class GRIRenderer {
    constructor(container, options, data) {
      this.container = container;
      this.id = ++nextId;
      const {
        username = 'user',
        theme = 'dark',
        watermark = false,
        speed = 'normal',
        order = 'centric',
        showKSpace = true,
        showEcho = true,
        showHUD = true,
        autoPlay = !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
      } = options;
      this.options = {
        username,
        theme,
        watermark,
        speed,
        order,
        protocol: options.protocol,
        showKSpace,
        showEcho,
        showHUD,
        autoPlay,
      };
      this.duration = scanDuration(speed);
      this.acc = 0;
      this.last = null;
      this.animationId = null;
      this.running = false;
      this.destroyed = false;
      this.cleanups = [];
      this.onFrame = (ts) => this.tick(ts);
      this.createDOM();
      this.setTheme(theme);
      if (showKSpace) this.kx = setupCanvas(this.kCanvas, CONFIG.KW, CONFIG.KH);
      if (showEcho) this.ex = setupCanvas(this.readout, CONFIG.EW, CONFIG.EH);
      this.setData(data);
      this.setupEvents();
      if (autoPlay) this.start();
      else this.updatePlayButton();
    }

    el(key) {
      const id = `gri-${key}-${this.id}`;
      return this.container.querySelector
        ? this.container.querySelector('#' + id)
        : document.getElementById(id);
    }

    createDOM() {
      const { showKSpace, showEcho, showHUD } = this.options;
      const id = this.id;
      const controls = scanControls(id);
      const plots = [
        showKSpace &&
          `<div class="gri-plot">
          <div class="gri-legend"><strong>k-space</strong><span>log(1+|K|)</span></div>
          <canvas id="gri-k-${id}" role="img"></canvas>
        </div>`,
        showEcho &&
          `<div class="gri-plot gri-echo">
          <div class="gri-legend">
            <strong>Readout</strong><span class="gri-index" id="gri-index-${id}"></span>
            <span><b>Re</b> <b class="gri-im">Im</b></span>
          </div>
          <canvas id="gri-echo-${id}" role="img"></canvas>
        </div>`,
        showHUD &&
          `<div class="gri-hud">
          <div>PE lines <b id="gri-pe-${id}"></b></div>
          <div>Energy <b id="gri-energy-${id}"></b></div>
          <div>Contributions <b id="gri-total-${id}"></b></div>
        </div>`,
      ]
        .filter(Boolean)
        .join('');
      this.container.innerHTML = `
        <style>${CSS}</style>
        <section class="gri-wrapper" id="gri-card-${id}" aria-label="GitHub Resonance Imaging">
          <div class="gri-card">
            <div class="gri-header">
              <div class="gri-title">
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>
                </svg>
                <span>GitHub Resonance Imaging <b>(GRI 2.0)</b></span>
              </div>
              <span class="gri-status" id="gri-status-${id}"></span>
            </div>
            <div class="gri-params" id="gri-params-${id}"></div>
            ${controls.choices}
            <div class="gri-caption">
              <span><strong>Reconstruction</strong> · |iFFT|</span>
              <span title="Root mean square error against the fully sampled image for this protocol">RMSE <b id="gri-error-${id}"></b></span>
            </div>
            <div class="gri-panel" id="gri-panel-${id}">
              <canvas id="gri-main-${id}" tabindex="0" aria-describedby="gri-tip-${id}"></canvas>
              <span class="gri-tip" id="gri-tip-${id}" role="tooltip" aria-live="polite" hidden></span>
            </div>
            ${plots ? `<div class="gri-traces">${plots}</div>` : ''}
            <div class="gri-actions">
              <button type="button" id="gri-play-${id}"></button>
              <button type="button" id="gri-rescan-${id}">Re-scan</button>
              <div class="gri-seek">
                <button class="gri-step" type="button" id="gri-prev-${id}" aria-label="Previous line" title="Previous line">−</button>
                <input id="gri-lines-${id}" type="range" aria-label="Acquired k-space lines" min="0" step="1">
                <button class="gri-step" type="button" id="gri-next-${id}" aria-label="Next line" title="Next line">+</button>
              </div>
            </div>
            ${controls.settings}
          </div>
        </section>`;
      this.canvas = this.el('main');
      this.panel = this.el('panel');
      this.tip = this.el('tip');
      this.play = this.el('play');
      this.status = this.el('status');
      this.slider = this.el('lines');
      this.orderSelect = this.el('order');
      this.previous = this.el('prev');
      this.next = this.el('next');
      this.rmse = this.el('error');
      if (showKSpace) this.kCanvas = this.el('k');
      if (showEcho) {
        this.readout = this.el('echo');
        this.peIndex = this.el('index');
      }
      if (showHUD) {
        this.pe = this.el('pe');
        this.energy = this.el('energy');
        this.signal = this.el('total');
      }
    }

    setTheme(theme) {
      this.options.theme = themeName(theme);
      this.C = THEMES[this.options.theme];
      this.imaginaryColor = this.options.theme === 'dark' ? '#f4ad6d' : '#b25417';
      const style = this.el('card').style;
      style.cssText = Object.entries({ ...this.C, im: this.imaginaryColor })
        .filter(([, value]) => typeof value === 'string')
        .map(([name, value]) => `--gri-${name}:${value}`)
        .join(';');
      style.colorScheme = this.options.theme;
      if (this.data) this.draw();
    }

    setData(input) {
      const data = normalize(input);
      this.scan = mri.createScan(data.counts, this.options.order, this.options.protocol);
      this.data = data;
      this.weeks = this.scan.width;
      this.total = this.scan.total;
      this.monthLabels = monthLabels(data.dates);
      this.slider.max = this.weeks;
      this.orderSelect.value = this.options.order;
      this.updateSettings();
      if (this.signal) this.signal.textContent = String(this.total);
      const dates = data.dates.flat();
      const valid = dates.filter(Boolean);
      const params = [
        ['Matrix', `${this.weeks}×7`],
        ['FOV', `${valid.length} d`],
        ['FFT', '2D'],
        ['User', this.options.username],
      ];
      this.el('params').innerHTML = params
        .map(([k, v]) => `<span>${k} <b>${escapeText(v)}</b></span>`)
        .join('');
      this.canvas.setAttribute(
        'aria-label',
        `Reconstructed image of ${this.total} contributions from ${valid[0]} to ${valid.at(-1)}. Use arrow keys to inspect the original dates.`
      );
      this.cursor = dates.findLastIndex(Boolean);
      // Manual and reduced-motion views open on the completed reconstruction.
      this.acc = this.running || this.options.autoPlay ? 0 : this.duration;
      this.last = null;
      this.resize(true);
    }

    setProtocol(patch = {}) {
      const current = this.scan.protocol;
      const { t1, t2, t2prime, map } = current;
      const defaults =
        patch.sequence !== undefined && patch.sequence !== current.sequence
          ? { t1, t2, t2prime, map }
          : current;
      this.applyProtocol({ ...defaults, ...patch });
    }

    applyProtocol(next, editing = false) {
      this.scan = createScan(this.data.counts, this.options.order, next);
      this.updateSettings(editing);
      this.draw();
    }

    updateSettings(editing = false) {
      const { protocol: p, shot, shots, durationMs, effectiveTE } = this.scan;
      this.options.protocol = p;
      this.el('sequence').value = p.sequence;
      this.el('physics').hidden = !shot;
      this.el('validation').textContent = '';
      if (!shot) return;
      this.el('map').value = p.map;
      this.el('field-etl').hidden = p.sequence !== 'fse';
      this.el('field-t2prime').hidden = p.sequence !== 'gre';
      this.el('label-te').textContent = p.sequence === 'fse' ? 'Spacing · ms' : 'TE · ms';
      this.el('inputs').style.gridTemplateColumns =
        `repeat(${p.sequence === 'se' ? 5 : 6}, minmax(0,1fr))`;
      if (!editing) for (const key of parameters) this.el(key).value = String(p[key]);
      const rf =
        p.sequence === 'gre' ? `T2* ${+shot.t2star.toFixed(2)} ms` : `${p.etl} × 180° refocus`;
      this.el('summary').textContent =
        `${p.flip}° RF · ${rf} · Center TE ${+effectiveTE.toFixed(3)} ms · ${shots} shots · ${(durationMs / 1000).toFixed(2)} s`;
      this.el('curves').innerHTML = plotsForShot(this.scan);
      this.echoMarkers = this.el('curves').querySelectorAll('circle');
      this.el('note').textContent =
        p.map === 'activity'
          ? 'Reference curves use the entered T1 and T2. Days with 0–1 or 5+ contributions use shorter or longer synthetic relaxation times.'
          : 'All days share T1 and T2. Pulse marks show RF timing. Dots mark echoes. Signal is relative to equilibrium.';
    }

    readSettings() {
      const next = { ...this.scan.protocol };
      for (const key of parameters) {
        if (this.el('field-' + key).hidden) continue;
        const raw = this.el(key).value;
        next[key] = raw.trim() === '' ? NaN : Number(raw);
      }
      try {
        this.applyProtocol(next, true);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        this.el('validation').textContent = error.message + ' Showing the last valid scan.';
      }
    }

    displayShot(frame) {
      const { shot, protocol: p, shots } = this.scan;
      if (!shot) return;
      const echo = shot.echoes[frame.echoNumber - 1];
      this.echoMarkers.forEach((marker, i) => {
        const active = i + 1 === frame.echoNumber;
        marker.setAttribute('r', active ? '4' : '2.6');
        marker.setAttribute('stroke', active ? 'var(--gri-text)' : 'none');
      });
      const value = echo ? `${(100 * Math.hypot(echo.mx, echo.my)).toFixed(1)}%` : '—';
      this.el('shot').innerHTML = `<span>Shot <b>${frame.shotNumber} / ${shots}</b></span>
       <span>Echo <b>${frame.echoNumber} / ${p.etl}</b></span>
       <span>TE <b>${echo ? +echo.time.toFixed(3) + ' ms' : '—'}</b></span>
       <span>Ref. signal <b>${value}</b></span>`;
    }

    setOrder(order) {
      if (order === this.options.order) return;
      this.scan = mri.createScan(this.data.counts, order, this.options.protocol);
      this.options.order = order;
      this.orderSelect.value = order;
      this.updateSettings();
      this.draw();
    }

    seek(lines) {
      if (!Number.isInteger(lines) || lines < 0 || lines > this.weeks) {
        throw new RangeError(`Acquired lines must be an integer from 0 to ${this.weeks}.`);
      }
      this.pause();
      this.acc = (lines / this.weeks) * this.duration;
      this.last = null;
      this.draw();
    }

    resize(force = false) {
      if (this.destroyed) return;
      const width = this.panel.clientWidth;
      const rows = width && width < 460 && this.weeks > 30 ? 2 : 1;
      if (!force && rows === this.rows) return;
      this.rows = rows;
      this.columns = rows === 1 ? this.weeks : Math.max(17, Math.ceil(this.weeks / rows));
      // Keep the whole watermark on the first row when the calendar wraps.
      this.isGRI = this.options.watermark ? griMask(this.columns) : null;
      this.width = LP + this.columns * CONFIG.P + 4;
      this.height = rows * ROW_HEIGHT;
      this.canvas.style.maxWidth = `${this.width * 1.3}px`;
      this.mx = setupCanvas(this.canvas, this.width, this.height);
      this.tip.hidden = true;
      this.draw();
    }

    setupEvents() {
      const listen = (target, event, fn) => {
        target.addEventListener(event, fn);
        this.cleanups.push(() => target.removeEventListener(event, fn));
      };
      listen(this.play, 'click', () => (this.running ? this.pause() : this.start()));
      listen(this.el('rescan'), 'click', () => this.rescan());
      listen(this.slider, 'pointerdown', () => this.pause());
      listen(this.slider, 'input', () => this.seek(Number(this.slider.value)));
      listen(this.previous, 'click', () => this.seek(Math.max(0, this.frame.lines - 1)));
      listen(this.next, 'click', () => this.seek(Math.min(this.weeks, this.frame.lines + 1)));
      listen(this.orderSelect, 'change', () => this.setOrder(this.orderSelect.value));
      listen(this.el('sequence'), 'change', () =>
        this.setProtocol({ sequence: this.el('sequence').value })
      );
      listen(this.el('map'), 'change', () => this.setProtocol({ map: this.el('map').value }));
      listen(this.el('reset'), 'click', () =>
        this.applyProtocol({ sequence: this.scan.protocol.sequence })
      );
      for (const key of parameters) listen(this.el(key), 'input', () => this.readSettings());
      listen(this.canvas, 'pointermove', (event) => this.inspect(event));
      listen(this.canvas, 'pointerdown', (event) => this.inspect(event));
      listen(this.canvas, 'pointerleave', (event) => {
        if (event.pointerType !== 'touch') this.tip.hidden = true;
      });
      listen(this.canvas, 'focus', () => this.showDate(this.cursor));
      listen(this.canvas, 'blur', () => {
        this.tip.hidden = true;
      });
      listen(this.canvas, 'keydown', (event) => {
        if (event.key === 'Escape') this.tip.hidden = true;
        const delta = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
        if (delta) {
          event.preventDefault();
          this.showDate(this.cursor + delta);
        }
      });
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(() => this.resize());
        observer.observe(this.panel);
        this.cleanups.push(() => observer.disconnect());
      } else if (window.addEventListener) {
        listen(window, 'resize', () => this.resize());
      }
    }

    inspect(event) {
      const box = this.canvas.getBoundingClientRect();
      const x = ((event.clientX - box.left) * this.width) / box.width - LP;
      const y = ((event.clientY - box.top) * this.height) / box.height;
      const row = Math.floor(y / ROW_HEIGHT);
      const col = Math.floor(x / CONFIG.P);
      const d = Math.floor(((y % ROW_HEIGHT) - TP) / CONFIG.P);
      this.tip.hidden = true;
      if (col >= 0 && col < this.columns && d >= 0 && d < 7) {
        this.showDate((row * this.columns + col) * 7 + d);
      }
    }

    showDate(index) {
      const w = Math.floor(index / 7);
      const d = index % 7;
      if (!this.data.dates[w]?.[d]) return;
      this.cursor = index;
      const box = this.canvas.getBoundingClientRect();
      const panel = this.panel.getBoundingClientRect();
      const x = LP + ((w % this.columns) + 0.5) * CONFIG.P;
      const y = Math.floor(w / this.columns) * ROW_HEIGHT + TP + d * CONFIG.P;
      const value = this.frame.magnitude[index].toFixed(2);
      const { shot, target } = this.scan;
      const reference = shot
        ? `Full scan ${Math.hypot(target.re[index], target.im[index]).toFixed(2)}\n`
        : '';
      this.tip.textContent = `Reconstructed |iFFT| ${value}\n${reference}Original: ${cellLabel(this.data, w, d)}`;
      this.tip.hidden = false;
      const left = box.left - panel.left + (x * box.width) / this.width - this.tip.offsetWidth / 2;
      this.tip.style.left =
        Math.max(0, Math.min(left, panel.width - this.tip.offsetWidth - 2)) + 'px';
      this.tip.style.top =
        box.top - panel.top + (y * box.height) / this.height - this.tip.offsetHeight - 4 + 'px';
    }

    updatePlayButton() {
      const label = this.running ? 'Pause' : 'Play';
      // Avoid announcing every reconstruction while the clock is running.
      this.tip.setAttribute('aria-live', this.running ? 'off' : 'polite');
      this.play.setAttribute('aria-label', label);
      this.play.title = label;
      const icon = this.running
        ? '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>'
        : '<polygon points="5 3 19 12 5 21"/>';
      this.play.innerHTML = `<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">${icon}</svg>`;
    }

    start() {
      if (this.destroyed || this.running) return;
      if (this.frame.lines === this.weeks) this.acc = 0;
      this.running = true;
      this.last = null;
      this.updatePlayButton();
      this.draw();
      this.animationId = requestAnimationFrame(this.onFrame);
    }

    pause() {
      this.running = false;
      if (this.frame.lines < this.weeks) this.status.textContent = 'PAUSED';
      if (this.animationId !== null) cancelAnimationFrame(this.animationId);
      this.animationId = null;
      this.updatePlayButton();
    }

    rescan() {
      this.acc = 0;
      this.last = null;
      if (this.running) this.draw();
      else this.start();
    }

    destroy() {
      if (this.destroyed) return;
      this.pause();
      this.destroyed = true;
      this.tip.hidden = true;
      for (const release of this.cleanups) release();
      this.cleanups.length = 0;
      if (active.get(this.container) === this) active.delete(this.container);
    }

    tick(ts) {
      if (!this.running) return;
      if (this.last !== null) this.acc += ts - this.last;
      this.last = ts;
      this.draw(false);
      this.animationId = requestAnimationFrame(this.onFrame);
    }

    draw(force = true) {
      // The scan clock drives the acquisition only. Every visible image, line
      // and statistic is calculated for the same discrete frequency mask.
      const elapsed = this.acc % (this.duration + CONFIG.DONE_DURATION);
      const n = Math.min(this.weeks, Math.floor((elapsed / this.duration) * this.weeks + 1e-9));
      if (!force && n === this.frame.lines) return;
      const frame = this.scan.frame(n);
      this.frame = frame;
      const done = n === this.weeks;
      const pe = n ? this.scan.order[n - 1] - Math.floor(this.weeks / 2) : null;
      const frequency = pe == null ? '—' : (pe > 0 ? '+' : '') + pe;
      this.drawMain(frame);
      this.displayShot(frame);
      if (!this.tip.hidden) this.showDate(this.cursor);
      if (this.kx) this.drawK(frame, frequency);
      if (this.ex) this.drawReadout(n, frequency);
      this.status.textContent = done ? 'SCAN COMPLETE' : this.running ? 'ACQUIRING' : 'PAUSED';
      this.status.style.color = done ? this.C.green : this.C.accent;
      this.slider.value = n;
      this.slider.setAttribute('aria-valuetext', `${n} of ${this.weeks} lines`);
      this.previous.disabled = n === 0;
      this.next.disabled = done;
      this.rmse.textContent = frame.error < 1e-10 ? '0' : frame.error.toPrecision(3);
      if (this.pe) {
        this.pe.textContent = `${n} / ${this.weeks}`;
        this.energy.textContent = `${(frame.energy * 100).toFixed(1)}%`;
        this.energy.style.color = done ? this.C.green : this.C.accent;
      }
    }

    drawMain(frame) {
      const { P, HTML_CELL } = CONFIG;
      const ctx = this.mx;
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.font = '10px ui-monospace,monospace';
      ctx.fillStyle = this.C.dim;
      for (let row = 0; row < this.rows; row++) {
        const top = row * ROW_HEIGHT;
        for (const [day, label] of Object.entries(DAY_LABELS)) {
          ctx.fillText(label, 0, top + TP + +day * P + HTML_CELL / 2 + 3);
        }
      }
      for (const { week, label } of this.monthLabels) {
        const row = Math.floor(week / this.columns);
        const x = Math.min(LP + (week % this.columns) * P, this.width - 20);
        ctx.fillText(label, x, row * ROW_HEIGHT + 11);
      }
      for (let w = 0; w < this.weeks; w++) {
        const x = LP + (w % this.columns) * P;
        const top = Math.floor(w / this.columns) * ROW_HEIGHT + TP;
        for (let d = 0; d < 7; d++) {
          if (!this.data.dates[w][d]) continue;
          ctx.fillStyle = cellColor(this.scan, frame, this.isGRI, this.C, w, d);
          roundRect(ctx, x, top + d * P, HTML_CELL);
        }
      }
    }

    drawK(frame, frequency) {
      const { KW, KH } = CONFIG;
      const ctx = this.kx;
      const cw = (KW - 16) / this.weeks,
        ch = (KH - 30) / 7;
      ctx.clearRect(0, 0, KW, KH);
      for (let w = 0; w < this.weeks; w++) {
        for (let d = 0; d < 7; d++) {
          ctx.fillStyle = frame.acquired[w]
            ? mri.kColor(this.scan.kMagnitude[w * 7 + d])
            : this.C.unacq;
          ctx.fillRect(8 + w * cw, 9 + d * ch, Math.max(cw - 0.25, 0.1), ch - 0.5);
        }
      }
      // The cursor lives in shifted k-space, never on a calendar week.
      if (frame.lines) {
        const w = this.scan.order[frame.lines - 1];
        ctx.strokeStyle = this.imaginaryColor;
        ctx.lineWidth = 1.4;
        ctx.strokeRect(8 + w * cw, 7, cw, ch * 7 + 3);
      }
      ctx.fillStyle = this.C.dim;
      ctx.font = '9px ui-monospace,monospace';
      ctx.textAlign = 'left';
      ctx.fillText('−PE', 8, KH - 6);
      ctx.textAlign = 'center';
      ctx.fillText('DC', 8 + (Math.floor(this.weeks / 2) + 0.5) * cw, KH - 6);
      ctx.textAlign = 'right';
      ctx.fillText('+PE', KW - 8, KH - 6);
      this.kCanvas.setAttribute(
        'aria-label',
        `Centered k-space, ${frame.lines} of ${this.weeks} phase encoding lines. Current PE ${frequency}.`
      );
    }

    drawReadout(n, frequency) {
      const { EW, EH } = CONFIG;
      const ctx = this.ex;
      const { re, im } = mri.readout(this.scan, n);
      const x = (i) => 14 + ((EW - 28) * i) / 6;
      const y = (value) => (EH - 12) / 2 - (value * (EH - 30)) / 2;
      this.peIndex.textContent = `PE ${frequency}`;
      this.readout.setAttribute(
        'aria-label',
        n
          ? `PE ${frequency}. Normalized real samples ${Array.from(re, (v) => v.toFixed(2)).join(', ')}. Imaginary samples ${Array.from(im, (v) => v.toFixed(2)).join(', ')}.`
          : 'No readout line acquired.'
      );
      ctx.clearRect(0, 0, EW, EH);
      ctx.strokeStyle = this.C.echoAxis;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x(0), y(0));
      ctx.lineTo(x(6), y(0));
      ctx.moveTo(x(3), y(1));
      ctx.lineTo(x(3), y(-1));
      ctx.stroke();
      ctx.fillStyle = this.C.dim;
      ctx.font = '9px ui-monospace,monospace';
      ctx.textAlign = 'center';
      ctx.fillText('−3', x(0), EH - 6);
      ctx.fillText('0', x(3), EH - 6);
      ctx.fillText('+3', x(6), EH - 6);
      if (!n) return;
      for (const [samples, color] of [
        [re, this.C.accent],
        [im, this.imaginaryColor],
      ]) {
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x(0), y(samples[0]));
        for (let i = 1; i < samples.length; i++) ctx.lineTo(x(i), y(samples[i]));
        ctx.stroke();
        for (let i = 0; i < samples.length; i++)
          ctx.fillRect(x(i) - 1.7, y(samples[i]) - 1.7, 3.4, 3.4);
      }
    }
  }

  // Resolve data before creating any animation state. A later call for the same
  // element supersedes a pending request and releases that element's old loop.
  async function init(options = {}) {
    const container =
      typeof options.container === 'string'
        ? document.querySelector(options.container)
        : options.container;
    if (!container || typeof container !== 'object') throw new Error('GRI container not found.');
    active.get(container)?.destroy();
    const controller = new AbortController();
    const pending = { destroy: () => controller.abort() };
    active.set(container, pending);
    try {
      let data = options.data;
      if (data == null) {
        container.textContent = 'Loading contributions…';
        data = await fetchContributions(options.username, options.token, controller.signal);
      }
      if (controller.signal.aborted)
        throw new DOMException('Replaced by a new GRI request.', 'AbortError');
      const renderer = new GRIRenderer(container, options, data);
      active.set(container, renderer);
      return renderer;
    } catch (error) {
      if (active.get(container) === pending) {
        active.delete(container);
        container.textContent = `Unable to load contributions. ${error.message}`;
      }
      throw error;
    }
  }

  return {
    version: '2.0.0',
    init,
    generateSVG,
    fetchData: fetchContributions,
    calendar,
    mri,
    THEMES,
    CONFIG,
  };
});
