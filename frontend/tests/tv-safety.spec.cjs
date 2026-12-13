const { test, expect } = require('@playwright/test');
const path = require('node:path');

async function openStudio(page, scenario) {
  await page.route('https://studio.test/*', (route) => {
    const file = path.basename(new URL(route.request().url()).pathname);
    if (file === 'host') {
      return route.fulfill({
        contentType: 'text/html',
        body: '<iframe width="100%" height="96%" src="/index.html"></iframe>',
      });
    }
    return route.fulfill({ path: path.join(__dirname, '../public/tele', file) });
  });
  await page.addInitScript((scenario) => {
    const tv = (window.tvFixture = {
      syncs: [],
      allowed: true,
      fail: true,
      paired: true,
    });
    window.go = {
      main: {
        StudioBackend: {
          AgentAllowed: async () => tv.allowed,
          SetAgentAllowed: async (allowed) => {
            if (tv.fail) throw Error('Speicherfehler');
            tv.allowed = allowed;
          },
          TVStatus: async () => ({ paired: tv.paired, reachable: scenario !== 'offline' }),
          SyncFromTV: async (force) => {
            tv.syncs.push(force);
            if (scenario === 'offline') throw Error('TV offline');
            return {
              draft: { revision: force ? 8 : 7, items: [] },
              dirty: scenario === 'conflict' && !force,
            };
          },
          UnpairTV: async () => {
            if (tv.fail) throw Error('Speicherfehler');
            tv.paired = false;
          },
          PublishToTV: async (revision) => {
            tv.published = revision;
            throw Error('Revision veraltet');
          },
          GetSettings: async () => ({
            version: 1,
            revision: 0,
            accent: 'lavender',
            labelSize: 28,
            backgroundDim: 0,
            snap: 0,
            keyboardStep: 1,
            showGuides: false,
            reduceMotion: false,
          }),
        },
      },
    };
  }, scenario);
  await page.goto('https://studio.test/host');
  return page.frameLocator('iframe');
}

test('only the explicit TV choice may overwrite local changes', async ({ page }) => {
  const studio = await openStudio(page, 'conflict');
  const dialog = studio.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Behalten' }).press('Escape');
  await expect(studio.locator('#overview-revision')).toHaveText('7');
  await studio.locator('.publish-button').click();
  await expect(studio.locator('.status')).toContainText('Revision veraltet');
  expect(await page.evaluate(() => window.tvFixture.published)).toBe(7);
  const editor = studio.locator('.settings-nav [data-page-target="editor"]');
  await editor.click();
  await dialog.click({ position: { x: 4, y: 4 } });
  await expect(studio.locator('#studio')).toBeVisible();
  expect(await page.evaluate(() => window.tvFixture.syncs)).toEqual([false, false]);
  await studio.locator('.settings-nav [data-page-target="overview"]').click();
  await editor.click();
  await dialog.getByRole('button', { name: 'Vom Fernseher laden' }).click();
  await expect(studio.locator('#studio')).toBeVisible();
  expect(await page.evaluate(() => window.tvFixture.syncs)).toEqual([false, false, false, true]);
});

test('failed permission and unpair writes preserve their previous state', async ({ page }) => {
  const studio = await openStudio(page, 'paired');
  await studio.locator('.settings-nav [data-page-target="devices"]').click();
  const allow = studio.locator('#allow');
  await expect(allow).toBeChecked();
  await allow.click();
  await expect(studio.locator('#settings-save-status')).toContainText('Speicherfehler');
  await expect(allow).toBeChecked();
  const unpair = async () => {
    await studio.locator('.connection-note button').click();
    await studio.getByRole('button', { name: 'Kopplung lösen', exact: true }).click();
  };
  await unpair();
  await expect(studio.locator('.status')).toContainText('Speicherfehler');
  await expect(studio.locator('.device-state').last()).toHaveText('Verbunden');
  await page.evaluate(() => (window.tvFixture.fail = false));
  await allow.click();
  await expect(allow).not.toBeChecked();
  expect(await page.evaluate(() => window.tvFixture.allowed)).toBe(false);
  await unpair();
  await expect(studio.locator('.device-state').last()).toHaveText('Nicht verbunden');
  await expect(studio.locator('.publish-button')).toBeDisabled();
});

test('opening the replacement form does not forget an offline TV', async ({ page }) => {
  const studio = await openStudio(page, 'offline');
  await page.evaluate(() => (window.tvFixture.fail = false));
  await studio.locator('.settings-nav [data-page-target="editor"]').click();
  await studio.locator('#gate-unpair').click();
  await expect(studio.locator('.pair-warning')).toBeVisible();
  expect(await page.evaluate(() => window.tvFixture.paired)).toBe(true);
});
