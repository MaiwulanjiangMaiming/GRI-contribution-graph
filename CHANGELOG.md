# GRI changes

## 2.0 · Phase 1 — Fourier reconstruction

- Transform daily counts with a complex 2D FFT at the calendar's native size. Acquire centered or linear k-space lines and reconstruct each partial image with a zero-filled inverse FFT.
- Add playback, single-line stepping, live complex readout, spectral energy, RMSE and per-day comparisons. Use the same model in Canvas, animated SVG, standalone HTML and PNG.
- Check both transforms against independent direct sums, including partial acquisitions, odd dimensions, phase and zero-signal cases.

### Foundation fixes included in Phase 1

- Align calendars to Sunday in UTC, keep partial weeks and leap days, and separate counts, missing dates, display levels and optional watermark.
- Share the calendar and renderer across the five local pages. Support responsive layouts, keyboard and touch inspection, reduced motion, theme changes and cancellation of stale requests.
- Label sample and saved data. Separate public and authenticated lookups, surface failures, and keep credentials out of exports.
- Validate Action options, generate real PNGs and portable HTML, publish from a dedicated output directory, and add repeatable builds, formatting and regression tests.

The combined local checkpoint passed 35 tests, formatting and the site build.
