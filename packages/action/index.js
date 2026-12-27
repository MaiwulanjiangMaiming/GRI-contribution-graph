'use strict';

const fs = require('node:fs');
const path = require('node:path');
const GRI = require('../core/gri-core');
const { generateSVG } = require('./svg');
const { renderPNG } = require('./png');

const defaults = 'dist/gri-dark.svg?theme=dark\ndist/gri-light.svg?theme=light';

function parseOutputs(raw) {
  const lines = (raw?.trim() || defaults)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.map((line) => {
    const [filename, query] = line.split('?');
    const format = path.extname(filename).slice(1).toLowerCase();
    if (!['svg', 'png', 'html'].includes(format)) {
      throw new Error(`Unsupported output format for "${filename}". Use .svg, .png or .html.`);
    }
    const params = new URLSearchParams(query);
    const theme = params.get('theme') || 'dark';
    const speed = params.get('speed') || 'normal';
    const order = params.get('order') || 'centric';
    const watermark = params.get('watermark') || '0';
    if (!Object.hasOwn(GRI.THEMES, theme)) throw new Error(`Unsupported theme: ${theme}`);
    if (!Object.hasOwn(GRI.CONFIG.SPEEDS, speed)) throw new Error(`Unsupported speed: ${speed}`);
    if (!Object.hasOwn(GRI.mri.orders, order)) throw new Error(`Unsupported order: ${order}`);
    if (!['0', '1'].includes(watermark)) throw new Error('watermark must be 0 or 1');
    const requested = {
      sequence: params.get('sequence') ?? 'ideal',
      map: params.get('map') ?? 'uniform',
    };
    for (const key of ['tr', 'te', 'flip', 't1', 't2', 't2prime', 'etl']) {
      if (!params.has(key)) continue;
      const raw = params.get(key).trim();
      if (!raw || requested.sequence === 'ideal')
        throw new Error(`Specify a pulse sequence and a value for ${key}.`);
      requested[key] = Number(raw);
    }
    const protocol = GRI.mri.protocol(requested);
    return { filename, format, theme, speed, order, protocol, watermark: watermark === '1' };
  });
}

// A standalone, offline page with the same responsive renderer as the demo.
// Only public display options and calendar data belong in the exported script.
function generateHTML(
  data,
  {
    username = 'user',
    theme = 'dark',
    speed = 'normal',
    order = 'centric',
    protocol,
    watermark = false,
    phantom = false,
  } = {}
) {
  const core = fs
    .readFileSync(require.resolve('../core/gri-core'), 'utf8')
    .replace(/<\/script/gi, '<\\/script');
  const { counts, dates, grid } = GRI.calendar.normalize(data);
  const config = JSON.stringify({
    container: '#gri',
    username,
    theme,
    speed,
    order,
    protocol: GRI.mri.protocol(protocol),
    watermark,
    phantom,
    // Only persist the source. The browser computes k-space from these counts.
    data: { counts, dates, grid },
  }).replaceAll('<', '\\u003c');
  const colors = GRI.THEMES[theme];
  const dir = path.join(__dirname, '../../fonts');
  const licenses = [];
  const fonts = fs
    .readFileSync(path.join(dir, 'type.css'), 'utf8')
    .replace(/url\(["']?([\w-]+)\.woff2["']?\)/g, (_, name) => {
      licenses.push(fs.readFileSync(path.join(dir, name + '-LICENSE.txt'), 'utf8'));
      const font = fs.readFileSync(path.join(dir, name + '.woff2')).toString('base64');
      return `url(data:font/woff2;base64,${font})`;
    });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GitHub Resonance Imaging</title>
<style>
  /* ${licenses.join('\n')} */
  ${fonts}
  body { margin: 0; padding: 28px 18px; background: ${colors.bg}; color: ${colors.text}; }
  #gri { max-width: 880px; margin: auto; }
</style>
</head>
<body>
<main id="gri"></main>
<script>${core}</script>
<script>
GRI.init(${config}).catch(error => {
  document.getElementById('gri').textContent = error.message;
});
</script>
</body>
</html>`;
}

async function run(env = process.env) {
  const username = env.GITHUB_USER_NAME?.trim();
  if (!username) throw new Error('GITHUB_USER_NAME is required');
  const outputs = parseOutputs(env.OUTPUTS);

  const token = env.GITHUB_TOKEN;
  if (!token) console.log('No GITHUB_TOKEN provided, using offline sample data');
  const data = token ? await GRI.fetchData(username, token) : GRI.calendar.sample();
  console.log(`Loaded ${data.dates.length} weeks of contribution data`);

  for (const { filename, format, theme, speed, order, protocol, watermark } of outputs) {
    const options = {
      username: token ? username : `${username} (sample)`,
      theme,
      speed,
      order,
      protocol,
      watermark,
    };
    let content;
    if (format === 'html') {
      content = generateHTML(data, options);
    } else if (format === 'png') {
      content = renderPNG(generateSVG(data, { ...options, animated: false }));
    } else {
      content = generateSVG(data, options);
    }
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, content);
    console.log(`Generated ${format.toUpperCase()}: ${filename}`);
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error('Error:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { run, parseOutputs, generateHTML };
