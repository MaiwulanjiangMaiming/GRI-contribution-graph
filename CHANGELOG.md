# GRI changes

## 2.0 · Scanner and interactive demo

- Reconstruct a looping GRI phantom from synthetic signals. Loading a GitHub calendar replaces every sample, including the letters.
- Open the sample with the letters already visible. Restore calendar labels, date range and intensity key. Show only integer contribution counts in day tooltips.
- Put the reconstruction first, with a shared light and dark palette, local typefaces and native chart labels. Redraw plots and magnified views at the display resolution.
- Select a k-space column, adjust RF parameters and compare pinned settings at the same line count. Track peak readout magnitude and signal loss at a fixed k-space gain.
- Update the standalone pages, offline HTML, SVG and PNG exports. The offline HTML carries its fonts and licenses.

## 2.0 · Phase 2 — RF pulses and relaxation

- Simulate RF rotations, T1 recovery, T2 decay, reversible dephasing and periodic steady state. Choose spin echo, spoiled GRE, fast spin echo or the original ideal FFT.
- Assign a Fourier line to each echo. Add interleaved sampling alongside centric and linear ordering. Report acquisition duration and the echo time at the center of k-space.
- Edit timing, excitation angle and synthetic relaxation parameters on the scanner. Inspect the magnetization curves, current shot, echo and full-scan reference without losing progress.
- Apply the same protocols in the Action and standalone HTML, SVG and PNG exports. The homepage defaults to fast spin echo. The API and Action keep ideal FFT as their default.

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
