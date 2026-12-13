const { test, expect, openApp } = require('./studio-fixture.cjs');

test('NavaSettings waits for backend data and persists appearance and controls', async ({
  page,
  context,
  studio,
}) => {
  let releaseSettings;
  studio.tv.settingsGate = new Promise((resolve) => {
    releaseSettings = resolve;
  });
  try {
    await openApp(page);
    await page.setViewportSize({ width: 1550, height: 1000 });
    await page.locator('#url').fill('open tele');
    const app = page.frameLocator('#studioView');
    await expect(app.locator('#settings-loading')).toBeVisible();
    await expect(app.locator('#settings-shell')).toBeHidden();
    releaseSettings();
    await expect(app.locator('#settings-loading')).toBeHidden();
    await expect(app.locator('#page-overview')).toBeVisible();
    await expect(app.locator('#overview-elements')).toHaveText('4');
    await expect(page.getByRole('tab', { name: 'OpenNava', exact: true })).toBeVisible();
    await expect(page.locator('#sharedBackground')).toBeVisible();
    const parentInk = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--ink').trim(),
    );
    await expect
      .poll(() =>
        app.locator('html').evaluate((el) => getComputedStyle(el).getPropertyValue('--ink').trim()),
      )
      .toBe(parentInk);

    await app.locator('[data-page-target=appearance]').first().click();
    await expect(app.locator('#page-appearance')).toBeVisible();
    await app.locator('#settings-accent').selectOption('mint');
    await app.locator('#settings-labelSize').selectOption('32');
    await app.locator('#settings-backgroundDim').fill('24');
    await app.locator('[data-settings-form=appearance] button[type=submit]').click();
    await expect
      .poll(() => studio.call('GetSettings'))
      .toMatchObject({ revision: 1, accent: 'mint', labelSize: 32, backgroundDim: 24 });
    await expect(app.locator('#appearance-preview .tile.live > span')).toHaveCSS(
      'font-size',
      '32px',
    );

    await app.locator('[data-page-target=controls]').first().click();
    await expect(app.locator('#page-controls')).toBeVisible();
    await app.locator('#settings-snap').selectOption('8');
    await app.locator('#settings-keyboardStep').selectOption('16');
    await app.locator('#settings-showGuides').check();
    await app.locator('#settings-reduceMotion').check();
    await app.locator('[data-settings-form=controls] button[type=submit]').click();
    await expect
      .poll(() => studio.call('GetSettings'))
      .toMatchObject({
        revision: 2,
        snap: 8,
        keyboardStep: 16,
        showGuides: true,
        reduceMotion: true,
      });

    await app.locator('[data-page-target=devices]').first().click();
    await expect(app.locator('#page-devices')).toContainText('Dieser Computer');
    await expect(app.locator('#page-devices')).toContainText('Aktiv lokal');
    await expect(app.locator('#page-devices')).toContainText('Fernseher');
    await expect(app.locator('#page-devices')).toContainText('Gekoppelt · tv.test');
    await expect(app.getByRole('button', { name: 'Auf TV übernehmen', exact: true })).toBeEnabled();
    await expect(app.locator('#allow')).not.toBeChecked();

    await app.locator('[data-page-target=editor]').first().click();
    const live = app.locator('#page-editor .tile.live');
    await expect(live).toBeVisible();
    await expect(live.locator(':scope > span')).toHaveCSS('font-size', '32px');

    await expect(app.locator('#studio .scene')).toHaveAttribute('data-guides', 'true');
    await expect(app.locator('body')).toHaveAttribute('data-reduce-motion', 'true');
    await live.click();
    await app.getByRole('button', { name: 'Größe Klein', exact: true }).click();
    await expect.poll(() => live.evaluate((el) => el.offsetWidth)).toBe(179);
    await live.click();
    await live.press('ArrowRight');
    await expect.poll(() => live.evaluate((el) => el.offsetLeft)).toBe(259);
    const moved = await studio.call('GetDraft');
    expect(moved.items.find((item) => item.id === 'live')).toMatchObject({
      x: 259,
      y: 124,
      w: 178,
      h: 156,
    });
    await app.locator('#undo').click();
    await expect.poll(() => live.evaluate((el) => el.offsetLeft)).toBe(64);
    await app.locator('#undo').click();
    await expect.poll(() => live.evaluate((el) => el.offsetWidth)).toBe(373);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#splash.gone').waitFor({ state: 'attached' });
    await page.locator('#url').fill('open tele');
    await expect(app.locator('#page-overview')).toBeVisible();
    await app.locator('[data-page-target=appearance]').first().click();
    await expect(app.locator('#settings-accent')).toHaveValue('mint');
    await expect(app.locator('#settings-labelSize')).toHaveValue('32');
    await expect(app.locator('#settings-backgroundDim')).toHaveValue('24');
    await expect(app.locator('#appearance-preview .tile.live > span')).toHaveCSS(
      'font-size',
      '32px',
    );
    await app.locator('[data-page-target=controls]').first().click();
    await expect(app.locator('#settings-snap')).toHaveValue('8');
    await expect(app.locator('#settings-keyboardStep')).toHaveValue('16');
    await expect(app.locator('#settings-showGuides')).toBeChecked();
    await expect(app.locator('#settings-reduceMotion')).toBeChecked();
    await app.locator('[data-page-target=overview]').first().click();
    expect(context.pages()).toHaveLength(1);
    expect(page.url()).toBe('http://127.0.0.1:5174/');
  } finally {
    releaseSettings();
  }
});
