// All five HTML pages use the same calendar and renderer as the embeddable GRI library.
(function (global) {
  'use strict';

  const GRI = global.GRI;
  const snapshot = {
    start: '2025-09-07',
    end: '2026-09-01',
    counts: [
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 7, 0, 0, 0, 0],
      [0, 2, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 3, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 10, 2],
      [5, 3, 1, 1, 0, 0, 0],
      [0, 2, 3, 0, 0, 1, 0],
      [8, 8, 7, 0, 0, 0, 3],
      [0, 0, 0, 1, 0, 0, 3],
      [0, 5, 0, 4, 0, 38, 1],
      [7, 3, 0, 1, 6, 7, 1],
      [3, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 3, 0, 6, 4],
      [1, 2, 8, 15, 7, 5, 0],
      [2, 0, 1, 38, 15, 0, 28],
      [18, 29, 0, 4, 20, 13, 0],
      [0, 21, 19, 1, 1, 1, 1],
      [1, 2, 2, 1, 1, 3, 1],
      [3, 5, 1, 3, 1, 9, 1],
      [12, 1, 1, 1, 1, 1, 2],
      [1, 1, 1, 2, 6, 1, 1],
      [1, 4, 1, 1, 1, 15, 10],
      [6, 1, 1, 1, 1, 1, 9],
      [3, 1, 1, 1, 1, 1, 7],
      [1, 10, 1, 2, 1, 1, 5],
      [1, 1, 1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1, 2],
      [2, 1, 1, 0, 0, 0, 0],
    ],
  };

  async function init({
    container = '#scanner-wrapper',
    theme = 'dark',
    order = 'centric',
    protocol,
    data = 'phantom',
    username,
  } = {}) {
    const sample = data === 'fake';
    const phantom = data === 'phantom';
    const calendar = phantom
      ? GRI.calendar.phantom()
      : sample
        ? GRI.calendar.sample()
        : data === 'snapshot'
          ? snapshot
          : data;
    return GRI.init({
      container,
      theme,
      order,
      protocol,
      phantom,
      username: username || (phantom ? 'GRI' : sample ? 'Sample' : 'Snapshot'),
      data: calendar.dates ? calendar : GRI.calendar.fromCounts(calendar),
      watermark: sample,
    });
  }

  const validUsername = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;

  function profileCode(user, branch) {
    const root = `https://raw.githubusercontent.com/${user}/${user}/${branch}`;
    return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="${root}/gri-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="${root}/gri-light.svg" />
  <img alt="GitHub Resonance Imaging" src="${root}/gri-dark.svg" />
</picture>`;
  }

  function bindProfile(username) {
    const branch = document.getElementById('output-branch');
    const code = document.getElementById('embed-code');
    const copy = document.getElementById('copy');
    const feedback = document.getElementById('copy-status');
    let timeout;
    function update() {
      copy.classList.toggle('done', false);
      const user = username.value.trim();
      const ref = branch.value.trim();
      const validRef = /^[\w.-]+(?:\/[\w.-]+)*$/.test(ref) && !ref.includes('..');
      const validUser = validUsername.test(user);
      code.textContent = profileCode(validUser ? user : 'YOUR_USERNAME', validRef ? ref : 'output');
      copy.disabled = !validRef || !validUser;
      feedback.textContent = validRef ? '' : 'Enter a valid output branch.';
    }
    username.addEventListener('input', update);
    branch.addEventListener('input', update);
    update();

    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code.textContent);
        feedback.textContent = 'Copied to clipboard.';
        copy.classList.toggle('done', true);
        global.clearTimeout?.(timeout);
        timeout = global.setTimeout?.(() => {
          copy.classList.toggle('done', false);
          if (feedback.textContent === 'Copied to clipboard.') feedback.textContent = '';
        }, 1800);
      } catch {
        feedback.textContent = 'Select the snippet below and copy it manually.';
      }
    });
  }

  async function mount() {
    const preference = global.matchMedia('(prefers-color-scheme: light)');
    const tabs = document.querySelectorAll('[data-theme]');
    const form = document.getElementById('load-user');
    const username = document.getElementById('username-input');
    const tokenField = document.getElementById('token-input');
    const button = document.getElementById('load');
    const status = document.getElementById('status-msg');
    const source = document.getElementById('data-source');
    let mode = 'auto';
    try {
      mode = global.localStorage?.getItem('gri-appearance') || mode;
    } catch {}
    if (!['light', 'dark', 'auto'].includes(mode)) mode = 'auto';
    let scanner, theme, layer;
    function setTheme(next, animate = false) {
      mode = next;
      const color = mode === 'auto' ? (preference.matches ? 'light' : 'dark') : mode;
      if (
        animate &&
        theme !== color &&
        document.createElement &&
        !global.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        global.parent === global
      ) {
        layer?.remove();
        layer = document.createElement('div');
        const box = document.querySelector('[data-theme="light"]').getBoundingClientRect();
        layer.style.setProperty('--tx', box.left + box.width / 2 + 'px');
        layer.style.setProperty('--ty', box.top + box.height / 2 + 'px');
        layer.className = 'theme-atmosphere ' + (color === 'dark' ? 'night' : 'sun');
        layer.addEventListener('animationend', (event) => event.target.remove(), { once: true });
        document.body.append(layer);
      }
      theme = color;
      document.documentElement.style.colorScheme = theme;
      document.documentElement.classList.toggle('light', theme === 'light');
      for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.theme === mode));
      scanner?.setTheme(theme);
    }
    setTheme(mode);
    scanner = await init({ theme, data: 'phantom', protocol: { sequence: 'fse' } });
    preference.addEventListener('change', (e) => {
      if (mode === 'auto') {
        theme = e.matches ? 'light' : 'dark';
        document.documentElement.style.colorScheme = theme;
        document.documentElement.classList.toggle('light', theme === 'light');
        scanner.setTheme(theme);
      }
    });
    for (const tab of tabs)
      tab.addEventListener('click', () => {
        setTheme(tab.dataset.theme, true);
        if (global.parent === global)
          try {
            global.localStorage?.setItem('gri-appearance', mode);
          } catch {}
      });
    const choose = document.getElementById('choose');
    const sourceForm = document.getElementById('source-form');
    function toggleForm(open) {
      sourceForm.hidden = !open;
      choose.setAttribute('aria-expanded', String(open));
      if (open) username.focus();
    }
    choose.addEventListener('click', () => toggleForm(sourceForm.hidden));
    document.getElementById('open-source').addEventListener('click', () => toggleForm(true));
    bindProfile(username);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (button.disabled) return;
      const user = username.value.trim();
      if (!validUsername.test(user)) {
        status.textContent = 'Enter a valid GitHub username.';
        username.focus();
        return;
      }

      button.disabled = true;
      username.readOnly = true;
      const token = tokenField.value.trim();
      tokenField.value = '';
      button.textContent = 'Loading…';
      status.textContent = '';
      try {
        const data = await GRI.fetchData(user, token);
        scanner = await init({
          username: user,
          theme,
          data,
          order: scanner.options.order,
          protocol: scanner.options.protocol,
        });
        toggleForm(false);
        choose.textContent = 'Change calendar';
        choose.focus();
        source.textContent = token
          ? `GitHub GraphQL · @${user}`
          : `Public contributions for @${user}`;
      } catch (err) {
        status.textContent = `Could not load @${user}. ${err.message}`;
      } finally {
        username.readOnly = false;
        button.textContent = 'Load';
        button.disabled = false;
      }
    });
  }

  function showError(error) {
    document.getElementById('scanner-wrapper').textContent =
      `Scanner unavailable. ${error.message}`;
  }

  global.GRIDemo = { init, mount, showError };
})(window);
