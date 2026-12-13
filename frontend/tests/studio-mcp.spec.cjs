const { test, expect, openApp, openEditor } = require('./studio-fixture.cjs');
const path = require('node:path');
const readline = require('node:readline');

test('MCP transport and editable studio share a versioned draft', async ({
  page,
  context,
  studio: backend,
}) => {
  test.setTimeout(120000);
  const bridge = backend.bridge();
  const pending = new Map();
  let sequence = 0;
  readline.createInterface({ input: bridge.stdout }).on('line', (line) => {
    const r = JSON.parse(line),
      entry = pending.get(r.id);
    if (!entry) return;
    pending.delete(r.id);
    r.error ? entry[1](Error(r.error.message)) : entry[0](r.result);
  });
  function rpc(method, params) {
    const id = ++sequence;
    return new Promise((ok, fail) => {
      pending.set(id, [ok, fail]);
      bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }
  await rpc('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'studio-test', version: '1' },
  });
  bridge.stdin.write(
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
  );
  const tools = (await rpc('tools/list', {})).tools.map((t) => t.name);
  expect(tools).toContain('opennava_studio_get_draft');
  expect(tools).toContain('opennava_studio_apply_edits');
  expect(tools).toContain('opennava_settings_get');
  expect(tools).toContain('opennava_settings_update');
  const call = (name, args) => rpc('tools/call', { name, arguments: args });
  const get = async () => JSON.parse((await call('opennava_studio_get_draft', {})).content[0].text);
  const apply = (revision, items) => call('opennava_studio_apply_edits', { revision, items });
  const getSettings = async () =>
    JSON.parse((await call('opennava_settings_get', {})).content[0].text);
  const saveSettings = (settings) => call('opennava_settings_update', settings);
  const initialSettings = await getSettings();
  expect((await saveSettings({ ...initialSettings, labelSize: 32 })).isError).toBe(true);
  const first = await get();
  expect((await apply(first.revision, first.items)).isError).toBe(true);

  await openApp(page);
  await page.setViewportSize({ width: 1550, height: 1000 });
  const studio = await openEditor(page);
  const show = (name) => studio.locator('.settings-nav [data-page-target=' + name + ']').click();
  await expect(studio.locator('#studio .tile.search')).toHaveCount(1);
  expect(first.revision).toBe(0);
  expect(first.items.find((v) => v.kind === 'live')).toMatchObject({
    x: 64,
    y: 124,
    w: 373,
    h: 328,
  });
  await expect(page.locator('#start')).toBeHidden();
  expect(context.pages()).toHaveLength(1);
  await show('devices');
  await studio.locator('#allow').check();
  await show('editor');
  await expect.poll(() => backend.call('AgentAllowed')).toBe(true);
  expect(
    (await saveSettings({ ...initialSettings, accent: 'blue', labelSize: 32 })).isError,
  ).toBeFalsy();
  await expect(studio.locator('#page-editor .tile.live > span')).toHaveCSS('font-size', '32px');
  expect((await saveSettings(initialSettings)).isError).toBe(true);
  const updatedSettings = await getSettings();
  expect(updatedSettings).toMatchObject({
    revision: initialSettings.revision + 1,
    accent: 'blue',
    labelSize: 32,
  });

  // Move the three native tiles to the top row, leaving room for new widgets.
  const top = first.items.map((item) => (item.kind === 'search' ? item : { ...item, h: 156 }));
  const banner = {
    id: 'welcome',
    kind: 'text',
    label: 'Willkommen zu Hause',
    x: 64,
    y: 468,
    w: 179,
    h: 156,
  };
  expect((await apply(first.revision, [...top, banner])).isError).toBeFalsy();
  expect((await apply(first.revision, first.items)).isError).toBe(true);
  const next = await get();
  expect(next.revision).toBe(first.revision + 1);
  expect(
    (
      await apply(
        next.revision,
        next.items.filter((item) => item.kind !== 'search'),
      )
    ).isError,
  ).toBe(true);
  expect(
    (
      await apply(next.revision, [
        ...next.items,
        { ...banner, id: 'bad', kind: 'link', url: 'javascript:void(0)' },
      ])
    ).isError,
  ).toBe(true);
  // The paired editor reads the updated draft on entry.
  await show('overview');
  await show('editor');
  await expect(studio.locator('[data-id=welcome] .value')).toHaveText('Willkommen zu Hause');
  const dragBlock = async (label, col) => {
    const source = studio.locator('#block-list .block').filter({ hasText: label });
    await source.dragTo(studio.locator('.free-cell[data-r="1"][data-c="' + col + '"]'));
  };
  await dragBlock('Uhr', 0);
  await expect(studio.locator('.widget.clock')).toHaveCount(1);
  await dragBlock('Webseite', 1);
  await studio.locator('.dialog-card input').fill('https://example.org/programm');
  await studio.locator('.dialog-card button.primary').click();
  await expect(studio.locator('.widget.link')).toBeVisible();
  await studio.locator('.widget.link').click();
  await studio.locator('#props label input').fill('Programm');
  await studio.locator('#props label input').press('Tab');
  await expect(studio.locator('.widget.link .value')).toHaveText('Programm');
  await dragBlock('Eigenes Bild', 2);
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    studio.locator('.picker-choice').filter({ hasText: 'Eigenes Bild' }).click(),
  ]);
  await chooser.setFiles(path.resolve(__dirname, '../public/tele/ard-logo.png'));
  const photo = studio.locator('.widget.image');
  await expect(photo).toBeVisible();
  await photo.click();
  await studio.locator('#props').getByRole('button', { name: 'Entfernen', exact: true }).click();
  await expect(photo).toHaveCount(0);
  await studio.locator('#undo').click();
  await expect(photo).toBeVisible();
  const draft = await get();
  expect(draft.items.find((v) => v.kind === 'link')).toMatchObject({
    label: 'Programm',
    url: 'https://example.org/programm',
  });
  expect(draft.items.find((v) => v.kind === 'image').image).toMatch(/^[a-f0-9]{64}$/);
  expect(draft.items.find((v) => v.kind === 'clock')).toMatchObject({ x: 64, y: 296 });
  await page.locator('#bBack').click();
  await expect(page.locator('#studioView')).toBeHidden();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#splash.gone').waitFor({ state: 'attached' });
  await openEditor(page);
  await expect(studio.locator('[data-id=welcome] .value')).toHaveText('Willkommen zu Hause');
  await expect(studio.locator('#page-editor .tile.live > span')).toHaveCSS('font-size', '32px');
  await expect(photo).toBeVisible();
  expect(await getSettings()).toMatchObject({ accent: 'blue', labelSize: 32 });
  await show('devices');
  await expect(studio.locator('#allow')).toBeChecked();
  await studio.locator('#allow').uncheck();
  await expect.poll(() => backend.call('AgentAllowed')).toBe(false);
  expect((await apply(draft.revision, draft.items)).isError).toBe(true);
  expect((await saveSettings({ ...updatedSettings, labelSize: 24 })).isError).toBe(true);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toBe('http://127.0.0.1:5174/');
});
