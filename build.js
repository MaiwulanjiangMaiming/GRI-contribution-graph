const { cpSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

// Keep the site self-contained. Only ship the public pages and their browser scripts.
const pages = [
  'index.html',
  'preview-dark.html',
  'preview-light.html',
  'github_resonance_imaging_scanner.html',
  'github_resonance_imaging_scanner_light.html',
];

function build(destination = path.join(__dirname, 'dist')) {
  mkdirSync(destination, { recursive: true });
  cpSync(path.join(__dirname, 'fonts'), path.join(destination, 'fonts'), { recursive: true });
  const core = 'packages/core/gri-core.js';
  for (const file of [core, 'demo-core.js']) {
    copyFileSync(path.join(__dirname, file), path.join(destination, path.basename(file)));
  }
  for (const page of pages) {
    const html = readFileSync(path.join(__dirname, page), 'utf8');
    writeFileSync(path.join(destination, page), html.replaceAll(core, 'gri-core.js'));
  }
}

if (require.main === module) {
  build();
  console.log('Built GRI in dist/. Open dist/index.html to try it.');
}

module.exports = { build };
