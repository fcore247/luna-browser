const { test, expect } = require('@playwright/test');

async function openSettings(page, { offline = false, reduceMotion = false, invalid = false } = {}) {
  await page.addInitScript(
    ({ offline, reduceMotion, invalid }) => {
      if (window !== window.top) return;
      const tv = (window.testTV = { offline });
      const StudioBackend = {
        TVStatus: async () => ({ paired: true, reachable: true, address: 'tv.test' }),
        SyncFromTV: async () => {
          if (tv.offline) throw Error('TV offline');
          // Keep the actual request pending until the test has inspected the loading screen.
          await new Promise((resolve) => (tv.reply = resolve));
          return { draft: { revision: 7, items: [] } };
        },
        GetSettings: async () => ({
          version: invalid && !sessionStorage.getItem('retry') ? 0 : 1,
          revision: 0,
          accent: 'lavender',
          labelSize: 28,
          backgroundDim: 0,
          snap: 0,
          keyboardStep: 1,
          showGuides: false,
          reduceMotion,
        }),
      };
      window.go = { main: { StudioBackend } };
    },
    { offline, reduceMotion, invalid },
  );
  // Just like Luna, provide the Go bridge on the parent of the Studio frame.
  await page.route('**/tv-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<iframe name="studio" src="/tele/index.html" width="100%" height="90%"></iframe>',
    }),
  );
  await page.goto('http://127.0.0.1:5174/tv-test');
  return page.frameLocator('iframe');
}

test('the TV loader stays visible until the initial sync completes', async ({ page }) => {
  const studio = await openSettings(page);
  await page.waitForFunction(() => !!window.testTV.reply);
  const loader = studio.locator('#settings-loading');
  await expect(loader.locator('.loader-screen')).toBeVisible();
  await expect(loader.locator('.loader-bar')).toBeVisible();
  await expect(loader.locator('#loading-message')).toHaveText(/\S/);
  await expect(studio.locator('#settings-shell')).toBeHidden();

  await page.evaluate(() => window.testTV.reply());
  await expect(loader).toBeHidden();
  await expect(studio.locator('#page-overview')).toBeVisible();
  await expect(studio.locator('#overview-revision')).toHaveText('7');
});

test('retrying a failed TV sync shows the loader in the editor until recovery', async ({
  page,
}) => {
  const studio = await openSettings(page, { offline: true });
  await studio.locator('.settings-nav [data-page-target="editor"]').click();
  await expect(studio.locator('#gate-text')).toContainText('TV offline');
  await expect(studio.locator('#studio-loader')).toBeHidden();

  await page.evaluate(() => (window.testTV.offline = false));
  await studio.locator('#gate-retry').click();
  await page.waitForFunction(() => !!window.testTV.reply);
  await expect(studio.locator('#studio-loader .loader-screen')).toBeVisible();
  await expect(studio.locator('#studio-loader .loader-bar')).toBeVisible();
  await expect(studio.locator('#tv-gate')).toBeHidden();
  await expect(studio.locator('#studio')).toBeHidden();

  await page.evaluate(() => window.testTV.reply());
  await expect(studio.locator('#studio-loader')).toBeHidden();
  await expect(studio.locator('#studio')).toBeVisible();
});

for (const preference of ['system', 'editor']) {
  test('no looping animation with reduced motion in the ' + preference, async ({ page }) => {
    if (preference === 'system') await page.emulateMedia({ reducedMotion: 'reduce' });
    const studio = await openSettings(page, { reduceMotion: preference === 'editor' });
    await page.waitForFunction(() => !!window.testTV.reply);
    await expect(studio.locator('#loading-message')).toBeVisible();
    const looping = await studio
      .locator('#settings-loading')
      .evaluate(
        (loader) =>
          loader
            .getAnimations({ subtree: true })
            .filter(
              (animation) =>
                animation.playState === 'running' &&
                animation.effect.getTiming().iterations === Infinity,
            ).length,
      );
    expect(looping).toBe(0);
    await page.evaluate(() => window.testTV.reply());
    await expect(studio.locator('#page-overview')).toBeVisible();
  });
}
test('a local settings failure stops the loader and offers a working retry', async ({ page }) => {
  const studio = await openSettings(page, { invalid: true, offline: true });
  await expect(studio.locator('#loading-error')).toContainText(
    'NavaSettings konnte nicht geladen werden',
  );
  await expect(studio.locator('.loader-bar')).toBeHidden();
  await page.evaluate(() => sessionStorage.setItem('retry', '1'));
  await studio.locator('#settings-retry').click();
  await expect(studio.locator('#page-overview')).toBeVisible();
});
