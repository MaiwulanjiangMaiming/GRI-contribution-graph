// Compatibility entry points for Node consumers and existing browser embeds.
// Real contributions use the same calendar as the Action and GRI.init.
function getGRICore() {
  if (typeof module !== 'undefined' && module.exports) return require('./gri-core');
  return globalThis.GRI;
}

async function getGithubContributions(username, token) {
  if (!getGRICore()?.fetchData) await import('./gri-core.js');
  const data = await getGRICore().fetchData(username, token);
  return { ...data, weeks: data.grid.length };
}

// Preserve the original synchronous, seeded fixture for standalone scripts
// that load github-api.js by itself. Website and Action demos use calendar.sample.
function generateFakeData(seed = 20260531) {
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const rnd = mulberry32(seed);
  const grid = [];

  for (let w = 0; w < 52; w++) {
    grid[w] = [];
    for (let d = 0; d < 7; d++) {
      const r = rnd();
      const lv = r > 0.82 ? 2 : r > 0.55 ? 1 : 0;
      grid[w][d] = lv;
      rnd(); // Preserve the original two PRNG draws per cell.
    }
  }

  // Embed "GRI" letters
  const GLYPHS = {
    G: ['01110', '10001', '10000', '10011', '10001', '10001', '01110'],
    R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
    I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  };
  const letters = ['G', 'R', 'I'];
  let sx = 17;
  for (let li = 0; li < 3; li++) {
    const g = GLYPHS[letters[li]];
    for (let cy = 0; cy < 7; cy++) {
      const row = g[cy];
      for (let cx = 0; cx < 5; cx++) {
        if (row[cx] === '1') {
          const ww = sx + cx;
          if (ww < 52) grid[ww][cy] = rnd() > 0.35 ? 4 : 3;
        }
      }
    }
    sx += 6;
  }

  const core = getGRICore();
  if (core?.calendar) {
    const { kmag } = core.calendar.fromCounts({ counts: grid, start: '2023-01-01' });
    return { grid, kmag, weeks: grid.length };
  }

  // Classic scripts can call this synchronous fixture without loading the FFT
  // library. Directly sum its small DFT once, using the same centered log scale.
  const width = grid.length;
  const height = grid[0].length;
  const scale = Math.log1p(grid.flat().reduce((sum, value) => sum + value, 0)) || 1;
  const kmag = grid.map((column, u) =>
    column.map((_, v) => {
      let re = 0,
        im = 0;
      const kx = (u - Math.floor(width / 2)) / width;
      const ky = (v - Math.floor(height / 2)) / height;
      for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) {
          if (!grid[x][y]) continue;
          const phase = -2 * Math.PI * (x * kx + y * ky);
          re += grid[x][y] * Math.cos(phase);
          im += grid[x][y] * Math.sin(phase);
        }
      }
      return Math.log1p(Math.hypot(re, im)) / scale;
    })
  );
  return { grid, kmag, weeks: width };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getGithubContributions, generateFakeData };
}
