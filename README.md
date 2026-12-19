# GitHub Resonance Imaging (GRI 2.0)

[![Generate GRI](https://img.shields.io/github/actions/workflow/status/MaiwulanjiangMaiming/GRI-contribution-graph/main.yml?label=demo&style=flat-square)](https://github.com/MaiwulanjiangMaiming/GRI-contribution-graph/actions)

GRI reconstructs a GitHub contribution calendar one k-space line at a time. A 2D FFT turns the daily counts into a complex spectrum. Each new line changes the whole image through an inverse FFT.

Open [index.html](index.html) locally, drag the slider to **26 / 52**, then switch **Centric** to **Linear**. Watch which frequencies appear, how much energy they carry and what happens to the reconstructed calendar.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/MaiwulanjiangMaiming/GRI-contribution-graph/output/gri-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/MaiwulanjiangMaiming/GRI-contribution-graph/output/gri-light.svg" />
  <img alt="GitHub contribution reconstruction with k-space and complex readout" src="https://raw.githubusercontent.com/MaiwulanjiangMaiming/GRI-contribution-graph/output/gri-dark.svg" />
</picture>

[How the scan works](#how-the-scan-works) · [Hosted demo](https://maiwulanjiangmaiming.github.io/pages/gri-demo.html) · [Profile setup](#use-in-your-own-readme) · [Web embed](#web-embed) · [Local development](#local-development)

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
    dist/scanner.html?theme=dark&speed=slow&order=linear
    dist/preview.png?theme=light&watermark=1
```

| Option      | Default   | Meaning                                                                                                               |
| ----------- | --------- | --------------------------------------------------------------------------------------------------------------------- |
| `theme`     | `dark`    | `dark` or `light`                                                                                                     |
| `speed`     | `normal`  | Acquisition takes 10 s with `slow`, 6 s with `normal` and 3 s with `fast`. Each loop holds the final image for 2.4 s. |
| `order`     | `centric` | Read the center line first and alternate sides, or choose `linear` for left to right.                                 |
| `watermark` | `0`       | `1` overlays the GRI letters on the completed image only. It leaves the input, spectrum and reconstruction unchanged. |

SVG and HTML generation use Node.js alone. PNG generation uses `rsvg-convert` or the built-in `sips` on macOS. On GitHub-hosted Ubuntu runners the Action installs `librsvg2-bin` when a PNG is requested. On self-hosted Linux, install that package before exporting PNGs.

## Web embed

Include the container and the browser script on your page. The script is also available locally as `dist/gri-core.js` after building.

```html
<div id="gri-container"></div>
<script src="https://cdn.jsdelivr.net/gh/MaiwulanjiangMaiming/GRI-contribution-graph@output/gri-core.js"></script>
<script>
  GRI.init({
    container: '#gri-container',
    username: 'octocat',
    theme: 'dark',
    speed: 'normal',
    order: 'centric',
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
scanner.setOrder('linear'); // Preserve the number of acquired lines.
scanner.setTheme('light');
scanner.start(); // Resume acquisition.
// Call scanner.destroy() when removing the component.
```

## How the scan works

GRI uses the calendar as an image for a numerical simulation of Cartesian sampling. It models Fourier encoding and reconstruction only. It does not simulate tissue, RF pulses or scanner hardware.

1. **Input.** Each column is a UTC week starting on Sunday. Each row is a weekday. The input is the daily contribution count. Missing dates in partial weeks contribute zeros and stay hidden in the calendar. A dated cell with zero contributions remains inspectable.
2. **2D FFT.** GRI transforms both axes, then shifts the zero frequency to the center. Radix-2 FFTs and Bluestein’s algorithm keep the exact calendar dimensions, including 53 × 7. Only Bluestein’s internal convolution buffer needs padding.
3. **Acquisition.** Each phase-encoding (PE) line is a column of seven complex coefficients. Centric order visits PE 0, +1, −1, +2, −2 and so on. Linear order starts at the left edge. Unacquired coefficients remain zero. The k-space display uses normalized `log(1 + |K|)`. The readout plots the real and imaginary parts of the newest line on a shared scale.
4. **Reconstruction.** Each frame computes `ifft2d(ifftshift(acquiredKSpace))` with both complex components intact. The image shows the magnitude. Hover or tap a date to compare the current value with its original count. After the first centric line, every week has the same weekday averages. Later lines add detail along the week axis.

**Energy** measures the acquired fraction of the sum of squared Fourier magnitudes, before display scaling. A calendar with no activity reports 0% throughout. **RMSE** measures the root mean square of the complex reconstruction error over the entire matrix, in contributions. The contribution total stays fixed. The slider and **−** / **+** buttons pause playback for comparison.

### Numerical API

The package entry point and browser script expose the same `GRI.mri` functions. The example below runs in Node.js from the repository root.

```js
const GRI = require('.');
const { counts } = GRI.calendar.sample();
const scan = GRI.mri.createScan(counts, 'centric');
const half = scan.frame(Math.floor(scan.width / 2));
console.log(half.energy, half.error);
const reconstructed = GRI.mri.ifft2d(GRI.mri.ifftshift(half.kSpace));
console.log(reconstructed.re[0], reconstructed.im[0]);
console.log(scan.frame(scan.width).error); // Close to floating-point zero.
```

- `fft2d` and `ifft2d` accept real columns `counts[x][y]` or complex planes `{ width, height, re, im }`. Both return new complex planes with `Float64Array` components indexed by `x * height + y`. The forward FFT uses a negative exponent. The inverse scales by `1 / (width * height)`.
- `fftshift` centers the spectrum and `ifftshift` restores FFT order. Use them in this order even when an axis has odd length.
- `scan.frame(n)` accepts integers from zero through the width. It returns a line mask (`acquired`), centered `kSpace`, complex `image`, `magnitude`, `energy` and `error`. Treat the returned arrays as read-only because frames are cached for replay.

For legacy browser embeds, load `gri-core.js` before `gri.js` or `svg-generator.js`. Node.js loads the core automatically. Supply `counts` to the legacy scanner when available. With only a grid, the grid levels become the input intensities.

## Local development

Use Node.js 20 or later. The build and test suite run offline. Install the PNG renderer described above to exercise PNG export.

```sh
npm test
npm run build
```

Open `dist/index.html` directly or run `npm run dev` to start a local server. The homepage starts with the saved 52-week calendar. Choose **Load** to display a public user's data. For a direct GitHub request, expand **Use GitHub GraphQL directly** and enter a token for that request. The form clears the token on submission and never retries a failed GraphQL request through the public service. The two `preview-*.html` pages use the same snapshot from September 7, 2025 through September 1, 2026. The two `github_resonance_imaging_scanner*.html` pages show the offline sample.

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
