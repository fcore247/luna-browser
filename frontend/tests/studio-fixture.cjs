const { test: base, expect } = require('@playwright/test');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const root = path.resolve(__dirname, '../..');
const suffix = process.platform === 'win32' ? '.exe' : '';
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'luna-studio-'));
const clean = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });

// The Go server and stdio client share one isolated profile per test. Both binaries
// use the real app package. The test transport only exists in the go test binary.
const test = base.extend({
  binaries: [
    async ({}, use) => {
      const dir = temp();
      try {
        if (!fs.existsSync(path.join(root, 'frontend/dist/index.html'))) {
          execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
            cwd: path.join(root, 'frontend'),
          });
        }
        const fixture = process.env.STUDIO_FIXTURE || path.join(dir, 'server' + suffix);
        const bridge = process.env.STUDIO_EXE || path.join(dir, 'luna' + suffix);
        if (!process.env.STUDIO_FIXTURE)
          execFileSync('go', ['test', '-c', '-o', fixture, '.'], { cwd: root });
        if (!process.env.STUDIO_EXE)
          execFileSync('go', ['build', '-o', bridge, '.'], { cwd: root });
        await use({ fixture, bridge });
      } finally {
        clean(dir);
      }
    },
    { scope: 'worker', timeout: 180000 },
  ],
  studio: async ({ binaries, page }, use) => {
    const dir = temp();
    const env = {
      ...process.env,
      APPDATA: dir,
      HOME: dir,
      XDG_CONFIG_HOME: dir,
      LUNA_TEST_MODE: '1',
      LUNA_STUDIO_FIXTURE: '1',
    };
    const children = [];
    function start(exe, args) {
      const child = spawn(exe, args, {
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'inherit'],
      });
      children.push(child);
      return child;
    }
    const server = start(binaries.fixture, ['-test.run=^TestStudioTransportFixture$']);
    const pending = [];
    const ready = new Promise((resolve, reject) => {
      server.on('error', reject);
      server.on('exit', (code) => {
        const err = Error('Studio server exited (' + code + ')');
        reject(err);
        for (const { fail } of pending) fail(err);
      });
      readline.createInterface({ input: server.stdout }).on('line', (line) => {
        if (line === 'READY') resolve();
        else if (line.startsWith('{') && pending.length) {
          const { ok, fail } = pending.shift();
          const response = JSON.parse(line);
          if (response.error) fail(Error(response.error));
          else ok(response.value);
        }
      });
    });
    const call = (method, ...args) =>
      new Promise((ok, fail) => {
        pending.push({ ok, fail });
        server.stdin.write(JSON.stringify({ method, args }) + '\n');
      });
    try {
      await ready;
      // Only the television is simulated. The editor reads and writes real Go
      // documents, settings, images and consent through the Wails-shaped API.
      const tv = { paired: true, published: null };
      await page.exposeBinding('studioTestBinding', async (_, method, args) => {
        if (method === 'TVStatus')
          return { paired: tv.paired, reachable: tv.paired, address: 'tv.test' };
        if (method === 'SyncFromTV') return { draft: await call('GetDraft') };
        if (method === 'PublishToTV') {
          tv.published = args;
          return call('GetDraft');
        }
        if (method === 'GetSettings' && tv.settingsGate) await tv.settingsGate;
        return call(method, ...args);
      });
      await page.addInitScript(() => {
        if (location.pathname !== '/tele/index.html' || window === parent) return;
        const methods = [
          'TVStatus',
          'SyncFromTV',
          'PublishToTV',
          'SaveDocument',
          'GetDraft',
          'ImportImage',
          'ReadLogo',
          'AgentAllowed',
          'SetAgentAllowed',
          'GetSettings',
          'SaveSettings',
        ];
        const StudioBackend = Object.fromEntries(
          methods.map((method) => [method, (...args) => window.studioTestBinding(method, args)]),
        );
        parent.go = { main: { StudioBackend } };
      });
      await use({ call, tv, bridge: () => start(binaries.bridge, ['--mcp']) });
    } finally {
      for (const child of children.reverse()) {
        if (child.pid && child.exitCode === null && child.signalCode === null) {
          const exited = once(child, 'exit');
          child.kill();
          await exited;
        }
      }
      clean(dir);
    }
  },
});
async function openApp(page) {
  const names = [
    ...fs
      .readFileSync(path.join(__dirname, '../src/api.js'), 'utf8')
      .matchAll(/export const (\w+)/g),
  ].map((x) => x[1]);
  const mocks = {
    IS_NATIVE: 'false',
    prefs: 'async()=>({})',
    mcpStatus: 'async()=>({enabled:false,running:false})',
    keyStatus: 'async()=>false',
    bookmarks: 'async()=>[]',
    history: 'async()=>[]',
    downloads: 'async()=>[]',
    notes: 'async()=>[]',
    spotifyState: 'async()=>({status:"stopped"})',
  };
  await page.addInitScript(() => localStorage.setItem('luna-onboarding-done', '1'));
  await page.route('**/src/api.js*', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: names.map((n) => `export const ${n}=${mocks[n] || 'async()=>null'};`).join('\n'),
    }),
  );
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto('http://127.0.0.1:5174', { waitUntil: 'domcontentloaded' });
  await page.locator('#splash.gone').waitFor({ state: 'attached' });
}

async function openEditor(page, command = 'tele open') {
  await page.locator('#url').fill(command);
  await expect(page.locator('#studioView')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'OpenNava', exact: true })).toBeVisible();
  const frame = page.frameLocator('#studioView');
  await frame.locator('.settings-nav [data-page-target=editor]').click();
  await expect(frame.locator('#studio .tile.live')).toBeVisible();
  return frame;
}

module.exports = { test, expect, openApp, openEditor };
