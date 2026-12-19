// Compatibility wrapper for the original generateSVGGRI(grid, theme, username).
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const core = node ? require('./gri-core') : globalThis.GRI;
  if (!core?.generateSVG) throw new Error('Load gri-core.js before svg-generator.js.');

  function generateSVGGRI(grid, theme, username, options = {}) {
    // Legacy week matrices have no dates. Anchor column 0 to a Sunday.
    const data =
      Array.isArray(grid) && Array.isArray(grid[0])
        ? { counts: grid, start: options.start ?? '2023-01-01' }
        : grid;
    return core.generateSVG(data, theme, username, options);
  }

  if (node) module.exports = { generateSVGGRI };
  else {
    core.generateSVGGRI = generateSVGGRI;
    globalThis.generateSVGGRI = generateSVGGRI;
  }
})();
