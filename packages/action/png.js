'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const options = {
  timeout: 30000,
  maxBuffer: 4 * 1024 * 1024,
  stdio: ['pipe', 'pipe', 'pipe'],
};

// Feed a completed, animation-free SVG to a local rasterizer. The original
// drawing (including all labels and tooltips) has no external resources.
function renderPNG(svg) {
  try {
    return execFileSync('rsvg-convert', ['--format=png'], { ...options, input: svg });
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    if (process.platform !== 'darwin') {
      throw new Error('PNG export requires rsvg-convert. On Ubuntu, install librsvg2-bin.');
    }
  }

  // macOS ships with sips, which requires actual files for SVG input.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gri-'));
  try {
    const input = path.join(dir, 'scan.svg');
    const output = path.join(dir, 'scan.png');
    fs.writeFileSync(input, svg);
    execFileSync('/usr/bin/sips', ['-s', 'format', 'png', input, '--out', output], options);
    return fs.readFileSync(output);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { renderPNG };
