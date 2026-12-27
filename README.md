# GitHub Resonance Imaging (GRI)

[![Generate GRI](https://img.shields.io/github/actions/workflow/status/MaiwulanjiangMaiming/GRI-contribution-graph/main.yml?label=demo&style=flat-square)](https://github.com/MaiwulanjiangMaiming/GRI-contribution-graph/actions)

I put my GitHub contributions through an MRI scanner.

Open [index.html](index.html) and watch the first scan. A synthetic sample (a _phantom_ in MRI) has strong signals in the shape of **GRI** and weaker signals around them. The first sweep opens at line 48 of 52, with the letters already visible. Re-scan and subsequent sweeps start from zero. **Scan your calendar** replaces the entire sample with your GitHub activity. The scanner loops automatically unless you prefer reduced motion.

Try **Fast spin echo** at **52 / 52**. Choose **Pin settings**, then change **Centric** to **Linear**. On the sample, the center line moves from echo 1 (22 ms) to echo 3 (66 ms). Use **Show pinned** and **Show changes** to compare at the same line count, or switch to **Ideal FFT** to recover the original input. [See the changes](CHANGELOG.md).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/MaiwulanjiangMaiming/GRI-contribution-graph/output/gri-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/MaiwulanjiangMaiming/GRI-contribution-graph/output/gri-light.svg" />
  <img alt="GitHub contribution reconstruction with k-space and complex readout" src="https://raw.githubusercontent.com/MaiwulanjiangMaiming/GRI-contribution-graph/output/gri-dark.svg" />
</picture>

[How the scan works](#how-the-scan-works) · [Hosted demo](https://maiwulanjiangmaiming.github.io/GRI-contribution-graph/) · [Profile setup](#use-in-your-own-readme) · [Web embed](#web-embed) · [Local development](#local-development)

| Output | Best for                     | What you get                                                                                                           |
| ------ | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| SVG    | GitHub README                | Precomputed reconstruction frames with k-space, readout, energy and error. The completed image is the static fallback. |
| HTML   | Websites and offline sharing | An offline scanner with playback, a line slider, order selection and per-day values on hover or tap.                   |
| PNG    | Slides and static previews   | A still image of the completed scan.                                                                                   |

## Use in your own README

### 1. Add the workflow

Save this as `.github/workflows/gri.yml` in your profile or project repository. It uses the repository owner's GitHub username by default. Change `github_user_name` to scan another account.

```yaml
name: GRI
on:
  schedule:
    - cron: '0 0 * * *'
  workflow_dispatch:
  push:
    branches: [main]

permissions:
  contents: write

jobs:
  gri:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Generate dark and light SVGs
        uses: MaiwulanjiangMaiming/GRI-contribution-graph@main
        with:
          github_user_name: ${{ github.repository_owner }}
      - name: Publish to the output branch
        uses: crazy-max/ghaction-github-pages@v4
        with:
          target_branch: output
          build_dir: dist
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

The Action uses the workflow's built-in token to fetch the GitHub GraphQL contribution calendar. The publishing step writes the contents of `dist` to a dedicated branch. Use a separate branch name if you already publish other files to `output`.

### 2. Generate the images

Push the workflow to your default branch. You can also run it from **Actions → GRI → Run workflow**. Check that the output branch contains `gri-dark.svg` and `gri-light.svg`. The schedule refreshes them daily at midnight UTC.

### 3. Embed the images

Replace `YOUR_USERNAME` and `YOUR_REPO` in the snippet. For a profile repository they are the same. If you changed the output branch, update all three URLs.

```html
<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="https://raw.githubusercontent.com/YOUR_USERNAME/YOUR_REPO/output/gri-dark.svg"
  />
  <source
    media="(prefers-color-scheme: light)"
    srcset="https://raw.githubusercontent.com/YOUR_USERNAME/YOUR_REPO/output/gri-light.svg"
  />
  <img
    alt="GitHub Resonance Imaging"
    src="https://raw.githubusercontent.com/YOUR_USERNAME/YOUR_REPO/output/gri-dark.svg"
  />
</picture>
```

The local homepage can fill in this snippet for you. Enter the username and the output branch, then choose **Copy**. This copies markup only. The workflow generates the files.

## Output options

Set `outputs` in the Action's `with` block to choose filenames and settings. Each line configures one file independently. The first two lines below are the defaults.

```yaml
with:
  github_user_name: ${{ github.repository_owner }}
  outputs: |
    dist/gri-dark.svg?theme=dark
    dist/gri-light.svg?theme=light
    dist/scanner.html?theme=dark&speed=slow&sequence=fse&etl=4&order=linear
    dist/spin.svg?sequence=se&tr=700&te=18&t1=900&t2=80
    dist/gradient.svg?sequence=gre&flip=20&order=interleaved
    dist/preview.png?theme=light&watermark=1
```

| Option                | Default     | Meaning                                                                                                               |
| --------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------- |
| `theme`               | `dark`      | `dark` or `light`                                                                                                     |
| `speed`               | `normal`    | Playback takes 10 s with `slow`, 6 s with `normal` and 3 s with `fast`. Each loop holds the final image for 2.4 s.    |
| `order`               | `centric`   | Choose `centric`, `linear` or `interleaved` for Cartesian line order.                                                 |
| `sequence`            | `ideal`     | Use `se`, `gre` or `fse` to enable RF and relaxation.                                                                 |
| `tr`, `te`            | preset      | Repetition time and echo time in ms. For FSE, `te` is the echo spacing.                                               |
| `flip`, `etl`         | preset      | Excitation angle from 0° to 180° and echoes per shot (1–32 for FSE, 1 otherwise).                                     |
| `t1`, `t2`, `t2prime` | 900, 90, 60 | Longitudinal, transverse and reversible dephasing times in ms.                                                        |
| `map`                 | `uniform`   | Use `activity` for synthetic contrast variation.                                                                      |
| `watermark`           | `0`         | `1` overlays the GRI letters on the completed image only. It leaves the input, spectrum and reconstruction unchanged. |

SVG and HTML generation use Node.js alone. PNG generation uses `rsvg-convert` or the built-in `sips` on macOS. On GitHub-hosted Ubuntu runners the Action installs `librsvg2-bin` when a PNG is requested. On self-hosted Linux, install that package before exporting PNGs.

## Web embed

Include the container and the browser script on your page. After building, use `dist/gri-core.js` and `dist/fonts/type.css` locally. Keep the font files next to the stylesheet. The widget can also use system fonts.

```html
<link
  rel="stylesheet"
  href="https://cdn.jsdelivr.net/gh/MaiwulanjiangMaiming/GRI-contribution-graph@output/fonts/type.css"
/>
<div id="gri-container"></div>
<script src="https://cdn.jsdelivr.net/gh/MaiwulanjiangMaiming/GRI-contribution-graph@output/gri-core.js"></script>
<script>
  GRI.init({
    container: '#gri-container',
    username: 'octocat',
    theme: 'dark',
    speed: 'normal',
    order: 'centric',
    protocol: { sequence: 'fse', etl: 4 },
    watermark: false,
  }).catch(console.error);
</script>
```

By default the browser sends the username to `github-contributions-api.jogruber.de` for public activity. Keep GitHub tokens out of browser code. To render without a network request, pass a calendar as `data`.

```js
const data = GRI.calendar.fromDays([
  { date: '2026-08-29', count: 2, level: 1 },
  { date: '2026-08-30', count: 0, level: 0 },
  { date: '2026-08-31', count: 8, level: 3 },
]);
const scanner = await GRI.init({ container: '#gri-container', username: 'example', data });
scanner.seek(1); // Pause after exactly one line.
scanner.setProtocol({ sequence: 'gre', tr: 40, te: 6, flip: 22 });
scanner.setOrder('linear'); // Preserve the number of acquired lines.
scanner.setTheme('light');
scanner.start(); // Resume acquisition.
// Call scanner.destroy() when removing the component.
```

## How the scan works

### Pulse sequences and timing

The homepage opens in fast spin echo. The library and Action default to Ideal FFT so existing embeds retain the original counts. Switching sequences loads its timing and flip defaults while preserving the material settings. **Reset** restores the selected preset.

| Sequence               |      TR | TE or spacing | Flip | What each shot records                                                    |
| ---------------------- | ------: | ------------: | ---: | ------------------------------------------------------------------------- |
| Ideal FFT (`ideal`)    |       — |             — |    — | Unweighted count data                                                     |
| Spin echo (`se`)       |  650 ms |         16 ms |  90° | One line after a 180° pulse at TE/2                                       |
| Spoiled GRE (`gre`)    |   40 ms |          6 ms |  22° | One line with T2\* decay and complete spoiling before the next excitation |
| Fast spin echo (`fse`) | 1800 ms |         22 ms |  90° | Four lines by default, one per refocused echo                             |

Each count sets equilibrium magnetization M0. A hard RF pulse rotates the magnetization about the y axis. Between pulses Mz recovers toward M0 with time constant T1 and the transverse components decay with T2. A symmetric Lorentzian spread of static offsets adds reversible dephasing. For GRE this gives `1/T2* = 1/T2 + 1/T2′`. Ideal 180° x pulses refocus that spread at the spin echoes. The model solves for periodic steady state with complete transverse spoiling before each repetition. See [Michigan’s Bloch and GRE equations](https://socr.umich.edu/BPAD1/BPAD1_notes/BPAD1_Chap04_MRI.html) and [Warwick’s spin echo derivation](https://warwick.ac.uk/fac/sci/physics/research/condensedmatt/imr_cdt/news_events/workshops/kick_off_workshop_2012/course_material/m2_mri/m2_handout_2_dl.pdf#page=7).

**Uniform** uses one set of material parameters. **By activity** multiplies T1 and T2 respectively by 0.65 and 0.55 for 0–1 contributions, 1 and 1 for 2–4, and 1.45 and 1.8 for 5 or more. These are synthetic classes for experimenting with contrast. The curves show the reference material at M0 = 1, with the transverse echo window and the full TR on separate time axes.

TR must exceed the last echo time. One shot occupies one TR, including a partial final group. The displayed duration is `ceil(weeks / etl) × TR`. Playback advances evenly by line for inspection. FSE combines lines with different T2 weighting, so changing their order can change contrast and sharpness even at full sampling. See [Tamir et al. on FSE echo modulation](https://pmc.ncbi.nlm.nih.gov/articles/PMC4990508/). The simulation assumes instantaneous readout per line and ideal refocusing. It omits gradient waveforms, scanner noise and hardware constraints.

### Sampling and reconstruction

1. **Input.** Each column is a UTC week starting on Sunday. Each row is a weekday. The input is the daily contribution count. Missing dates in partial weeks contribute zeros and stay hidden in the calendar. A dated cell with zero contributions remains inspectable.
2. **2D FFT.** For each distinct echo, GRI transforms the complex transverse image along both axes, then shifts the zero frequency to the center. Radix-2 FFTs and Bluestein’s algorithm keep the exact calendar dimensions, including 53 × 7. Only Bluestein’s internal convolution buffer needs padding.
3. **Acquisition.** Each phase-encoding (PE) line is a column of seven complex coefficients. Centric order visits PE 0, +1, −1, +2, −2 and so on. Linear order starts at the left edge. Interleaved order visits even column indices first, then odd ones. Unacquired coefficients remain zero. The k-space display uses normalized `log(1 + |K|)`. RF scans use a fixed k-space gain referenced to the total input. The readout plots the real and imaginary parts of the newest line on a shared scale. Its peak magnitude `|S|` is measured before that scaling.
4. **Reconstruction.** Each frame computes `ifft2d(ifftshift(acquiredKSpace))` with both complex components intact. The image shows the magnitude. Hover or tap a date for its exact integer contribution count. The color scale tracks the reconstructed signal magnitude, which can be fractional. In ideal mode the first centric line gives every week the same weekday averages. Later lines add detail along the week axis.

**Energy** measures the acquired fraction of the sum of squared Fourier magnitudes, before display scaling. A calendar with no activity reports 0% throughout. **RMSE** compares the complex image with the fully sampled image for the same sequence and order. Only Ideal FFT compares directly with the original counts. The contribution total stays fixed. Drag the slider, select a k-space column or step one line at a time to pause playback. Use the arrow keys on the reconstruction to inspect individual samples.

### Numerical API

The package entry point and browser script expose the same `GRI.mri` functions. The example below runs in Node.js from the repository root.

```js
const GRI = require('.');
const { counts } = GRI.calendar.sample();
const scan = GRI.mri.createScan(counts, 'centric', { sequence: 'fse', te: 22, etl: 4 });
console.log(scan.effectiveTE, scan.shots, scan.durationMs); // 22, 13, 23400
const half = scan.frame(Math.floor(scan.width / 2));
console.log(half.energy, half.error);
const reconstructed = GRI.mri.ifft2d(GRI.mri.ifftshift(half.kSpace));
console.log(reconstructed.re[0], reconstructed.im[0]);
console.log(scan.frame(scan.width).error); // Close to floating-point zero.
```

- `GRI.mri.rotateRF([x,y,z], angle, phase)` uses degrees. `GRI.mri.relax([x,y,z], ms, t1, t2, m0, hz)` evolves a single magnetization vector with optional off-resonance in Hz. `GRI.mri.simulateShot(protocol)` returns pulse times, echoes and a normalized trace for a physical sequence.
- `fft2d` and `ifft2d` accept real columns `counts[x][y]` or complex planes `{ width, height, re, im }`. Both return new complex planes with `Float64Array` components indexed by `x * height + y`. The forward FFT uses a negative exponent. The inverse scales by `1 / (width * height)`.
- `fftshift` centers the spectrum and `ifftshift` restores FFT order. Use them in this order even when an axis has odd length.
- `scan.frame(n)` accepts integers from zero through the width. It returns `shotNumber`, `echoNumber`, a line mask (`acquired`), centered `kSpace`, complex `image`, `magnitude`, `energy` and `error`. Treat the returned arrays as read-only because frames are cached for replay.

For legacy browser embeds, load `gri-core.js` before `gri.js` or `svg-generator.js`. Node.js loads the core automatically. Supply `counts` to the legacy scanner when available. With only a grid, the grid levels become the input intensities.

## Local development

Use Node.js 20 or later. The build and test suite run offline. Install the PNG renderer described above to exercise PNG export.

```sh
npm test
npm run build
```

Open `dist/index.html` directly or run `npm run dev` to start a local server. Choose **Scan your calendar**, enter a GitHub username and select **Load** to display public activity. For a direct GitHub request, expand **Use GitHub GraphQL directly** and enter a token for that request. The form clears the token on submission and never retries a failed GraphQL request through the public service. The two `preview-*.html` pages use a saved snapshot from September 7, 2025 through September 1, 2026. The two `github_resonance_imaging_scanner*.html` pages loop over the same phantom as the homepage. The optional `watermark` setting is independent of that phantom.

To generate local exports with repeatable sample data, run this in a POSIX shell.

```sh
GITHUB_USER_NAME=demo GITHUB_TOKEN='' OUTPUTS='dist/gri-dark.svg
dist/gri-light.svg?theme=light
dist/scanner.html?speed=fast
dist/preview.png' node packages/action/index.js
```

With a GitHub token already in the environment, omit `GITHUB_TOKEN=''` and set `GITHUB_USER_NAME` to the account you want to scan. A failed authenticated request stops generation.

For formatting, run `npm ci`, then `npm run lint` or `npm run format`.

## License

MIT © [MaiwulanjiangMaiming](https://github.com/MaiwulanjiangMaiming)
