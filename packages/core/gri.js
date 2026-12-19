// Legacy bare-canvas API. Load gri-core.js first when using classic scripts.
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const core = node ? require('./gri-core') : globalThis.GRI;
  if (!core?.mri) throw new Error('Load gri-core.js before gri.js.');
  const { CONFIG, THEMES, calendar, mri } = core;
  const { WEEKS, DAYS } = CONFIG;

  class GRIScanner {
    constructor(options = {}) {
      this.theme = options.theme === 'light' ? 'light' : 'dark';
      this.colors = THEMES[this.theme];
      this.seed = options.seed ?? 20260531;
      this.speed = Number(options.speed) > 0 ? Number(options.speed) : 1;
      this.SCAN = CONFIG.SCAN_DURATION / this.speed;
      this.RECON = 0; // Every line now includes its own inverse transform.
      this.DONE = CONFIG.DONE_DURATION / this.speed;
      this.CYCLE = this.SCAN + this.DONE;
      this.onFrame = options.onFrame;
      this.onComplete = options.onComplete;

      // The old kmagData field held display intensities, not complex samples.
      const grid = options.gridData ?? options.grid;
      const source = options.counts ?? grid;
      const data = source
        ? calendar.fromCounts({
            counts: source,
            dates: options.dates,
            grid,
            start: options.start ?? (options.dates ? undefined : '2023-01-01'),
            end: options.end,
          })
        : calendar.sample(this.seed);
      this.data = data.grid;
      this.dates = data.dates;
      this.scan = mri.createScan(data.counts, options.order, options.protocol);
      this.weeks = this.scan.width;
      this.total = this.scan.total;
      this.kmag = Array.from({ length: this.weeks }, (_, w) =>
        Array.from(this.scan.kMagnitude.subarray(w * DAYS, (w + 1) * DAYS))
      );
      this.reset();
    }

    getState() {
      const elapsed = this.acc % this.CYCLE;
      const frac = Math.min(1, elapsed / this.SCAN);
      const pe = Math.floor(frac * this.weeks + 1e-9);
      return {
        frac,
        pe,
        mode: pe === this.weeks ? 'DONE' : 'ACQ',
        progress: elapsed / this.CYCLE,
        frame: this.scan.frame(pe),
      };
    }

    tick(timestamp) {
      const previous = this.acc;
      if (this.running && this.lastTs !== null) this.acc += timestamp - this.lastTs;
      this.lastTs = timestamp;
      const state = this.getState();
      this.onFrame?.(state);
      if (
        Math.floor((this.acc - this.SCAN) / this.CYCLE) >
        Math.floor((previous - this.SCAN) / this.CYCLE)
      )
        this.onComplete?.();
      return state;
    }

    play() {
      if (!this.running) this.lastTs = null;
      this.running = true;
    }

    pause() {
      this.running = false;
    }

    toggle() {
      if (this.running) this.pause();
      else this.play();
      return this.running;
    }

    reset() {
      this.acc = 0;
      this.running = true;
      this.lastTs = null;
    }

    getGridData() {
      return this.data;
    }
    getKSpaceData() {
      return this.kmag;
    }
    getTotalSignal() {
      return this.total;
    }
  }

  function setup(canvas, width, height) {
    if (!canvas) return null;
    const ratio = globalThis.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    Object.assign(canvas.style, { width: width + 'px', maxWidth: '100%', height: 'auto' });
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return ctx;
  }

  class GRIRenderer {
    constructor(scanner, canvases) {
      this.scanner = scanner;
      this.colors = scanner.colors;
      this.labels = calendar.monthLabels(scanner.dates);
      this.MW = 24 + scanner.weeks * CONFIG.P;
      this.mx = setup(canvases.main, this.MW, CONFIG.MH);
      this.kx = setup(canvases.kspace, CONFIG.KW, CONFIG.KH);
      this.ex = setup(canvases.echo, CONFIG.EW, CONFIG.EH);
    }

    frame(frac) {
      return this.scanner.scan.frame(
        Math.floor(Math.max(0, Math.min(1, frac)) * this.scanner.weeks + 1e-9)
      );
    }

    drawMain(frac) {
      const c = this.mx;
      if (!c) return;
      const { scan, dates } = this.scanner;
      const frame = this.frame(frac);
      c.clearRect(0, 0, this.MW, CONFIG.MH);
      c.font = '10px ui-monospace,monospace';
      c.fillStyle = this.colors.dim;
      for (const { week, label } of this.labels)
        c.fillText(label, Math.min(24 + week * CONFIG.P, this.MW - 19), 11);
      ['Mon', 'Wed', 'Fri'].forEach((label, i) =>
        c.fillText(label, 0, 24 + (1 + 2 * i) * CONFIG.P)
      );
      for (let w = 0; w < scan.width; w++) {
        for (let d = 0; d < DAYS; d++) {
          if (!dates[w][d]) continue;
          c.fillStyle = mri.pixelColor(scan, frame, w, d, this.colors);
          c.fillRect(24 + w * CONFIG.P, 16 + d * CONFIG.P, CONFIG.HTML_CELL, CONFIG.HTML_CELL);
        }
      }
    }

    drawKSpace(frac) {
      const c = this.kx;
      if (!c) return;
      const { scan } = this.scanner;
      const frame = this.frame(frac);
      const cw = (CONFIG.KW - 12) / scan.width,
        ch = (CONFIG.KH - 12) / DAYS;
      c.clearRect(0, 0, CONFIG.KW, CONFIG.KH);
      for (let w = 0; w < scan.width; w++) {
        for (let d = 0; d < DAYS; d++) {
          c.fillStyle = frame.acquired[w]
            ? mri.kColor(scan.kMagnitude[w * DAYS + d])
            : this.colors.unacq;
          c.fillRect(6 + w * cw, 6 + d * ch, cw, ch - 0.5);
        }
      }
    }

    drawEcho(frac) {
      const c = this.ex;
      if (!c) return;
      const { EW, EH } = CONFIG;
      const { lines } = this.frame(frac);
      c.clearRect(0, 0, EW, EH);
      if (!lines) return;
      const { re, im } = mri.readout(this.scanner.scan, lines);
      for (const [samples, color] of [
        [re, this.colors.accent],
        [im, this.scanner.theme === 'dark' ? '#f4ad6d' : '#b25417'],
      ]) {
        c.strokeStyle = color;
        c.lineWidth = 1.5;
        c.beginPath();
        samples.forEach((value, d) => {
          const x = 8 + (d * (EW - 16)) / (DAYS - 1),
            y = EH / 2 - value * (EH / 2 - 8);
          if (d === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        });
        c.stroke();
      }
    }

    drawRecon(frac) {
      this.drawMain(frac);
    }

    render({ frac }) {
      this.drawMain(frac);
      this.drawKSpace(frac);
      this.drawEcho(frac);
    }
  }

  const legacy = { GRIScanner, GRIRenderer, PALETTES: THEMES, WEEKS, DAYS };
  if (node) module.exports = legacy;
  else Object.assign(core, legacy);
})();
