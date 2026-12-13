const { test, expect, openApp, openEditor } = require('./studio-fixture.cjs');

test('an unpaired TV only offers pairing, with publishing disabled', async ({ page, studio }) => {
  studio.tv.paired = false;
  await openApp(page);
  await page.locator('#url').fill('luna:studio');
  const app = page.frameLocator('#studioView');
  await app.locator('.settings-nav [data-page-target=devices]').click();
  await expect(app.locator('#page-devices')).toContainText('Nicht verbunden');
  await app.locator('.settings-nav [data-page-target=editor]').click();
  await expect(app.locator('#gate-title')).toHaveText('Kein Fernseher verbunden');
  await expect(app.locator('#studio')).toBeHidden();
  await expect(app.locator('.publish-button')).toBeDisabled();
  await app.locator('#gate-connect').click();
  await expect(app.locator('#pair-address')).toBeVisible();
  await expect(app.locator('#pair-code')).toBeVisible();
});

test('paired TV layouts support swapping, resize, history, persistence and explicit publish', async ({
  page,
  context,
  studio: backend,
}) => {
  await openApp(page);
  await page.setViewportSize({ width: 1550, height: 1000 });
  let studio = await openEditor(page);
  await expect(studio.locator('#studio .tile')).toHaveCount(4);
  await expect(studio.locator('.tile.search')).toHaveCount(1);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toBe('http://127.0.0.1:5174/');
  await expect(page.locator('#start')).toBeHidden();
  const rect = () =>
    studio
      .locator('.tile.live')
      .evaluate((el) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]);
  async function drag(locator, dx, dy) {
    // Wait for the responsive frame to settle before using pointer coordinates.
    await locator.hover();
    await expect
      .poll(() =>
        locator.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }),
      )
      .toBe(true);
    await expect
      .poll(() =>
        studio
          .locator('.scene')
          .evaluate((el) =>
            Math.abs(
              el.getBoundingClientRect().width - el.parentElement.getBoundingClientRect().width,
            ),
          ),
      )
      .toBeLessThan(1);
    const box = await locator.boundingBox();
    const scale = (await studio.locator('.scene').boundingBox()).width / 1280;
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx * scale, y + dy * scale, { steps: 10 });
    await page.mouse.up();
  }

  await expect.poll(rect).toEqual([64, 124, 373, 328]);
  await drag(studio.locator('.tile.live'), 389, 0);
  await expect.poll(rect).toEqual([453, 124, 374, 328]);
  await expect.poll(() => studio.locator('.tile.library').evaluate((el) => el.offsetLeft)).toBe(64);
  await page.setViewportSize({ width: 1200, height: 900 });
  await drag(studio.locator('.tile.live .resize'), -195, -172);
  await expect.poll(rect).toEqual([453, 124, 179, 156]);
  await studio.locator('#undo').click();
  await expect.poll(rect).toEqual([453, 124, 374, 328]);
  await studio.locator('#redo').click();
  await expect.poll(rect).toEqual([453, 124, 179, 156]);
  await expect(studio.locator('.publish-button')).toContainText('•');
  expect(backend.tv.published).toBeNull();
  const draft = await backend.call('GetDraft');
  expect(draft.items.find((item) => item.kind === 'live')).toMatchObject({
    x: 453,
    y: 124,
    w: 179,
    h: 156,
  });
  await studio.locator('.publish-button').click();
  await expect.poll(() => backend.tv.published).toEqual([draft.revision, {}]);
  await expect(studio.locator('.publish-button')).toHaveText('Auf TV übernehmen');
  await page.locator('#bBack').click();
  await expect(page.locator('#studioView')).toBeHidden();
  await expect(page.locator('#start')).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#splash.gone').waitFor({ state: 'attached' });
  studio = await openEditor(page);
  await expect.poll(rect).toEqual([453, 124, 179, 156]);
  expect(context.pages()).toHaveLength(1);
});

test('studio shares Luna background and live theme while preserving native preview', async ({
  page,
  context,
  studio: backend,
}) => {
  await openApp(page);
  expect(backend.tv.paired).toBe(true);
  await page.setViewportSize({ width: 1550, height: 1000 });
  await page.locator('#url').fill('tele open');

  const studio = page.frameLocator('#studioView');
  await studio.locator('[data-page-target=editor]').first().click();
  await expect(studio.locator('.tile.live')).toBeVisible();
  await expect(page.locator('#sharedBackground')).toBeVisible();
  await expect(page.locator('#sharedBackground')).toHaveCount(1);
  await expect(page.locator('#sharedBackground .st-waves')).toHaveCount(1);
  await expect(page.locator('#studioView')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(studio.locator('html')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(studio.locator('body')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const scene = studio.locator('.scene');
  const nativeImage = await scene.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(nativeImage).toContain('/tele/background.png');
  const ink = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--ink').trim(),
    );
  const studioInk = () =>
    studio.locator('html').evaluate((el) => getComputedStyle(el).getPropertyValue('--ink').trim());
  await expect.poll(studioInk).toBe(await ink());
  const lightInk = await ink();
  await page.locator('#bMenu').click();
  await page.locator('#menu [data-cmd="toggle-theme"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(studio.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(studioInk).toBe(await ink());
  expect(await ink()).not.toBe(lightInk);
  expect(await scene.evaluate((el) => getComputedStyle(el).backgroundImage)).toBe(nativeImage);
  await expect(studio.locator('#studio .tile')).toHaveCount(4);

  let playerLoads = 0;
  await page.route('https://luna-browser.com/youtube-background.html*', (route) => {
    playerLoads++;
    return route.fulfill({ contentType: 'text/html', body: '<p>Local test player</p>' });
  });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('luna-personalization') || '{}');
    localStorage.setItem(
      'luna-personalization',
      JSON.stringify({ ...saved, background: 'youtube', youtube: 'https://youtu.be/M7lc1UVf-VE' }),
    );
    window.dispatchEvent(new Event('luna-personalization'));
  });
  const player = page.locator('#sharedBackground iframe');
  await expect(player).toHaveCount(1);
  await expect(player).toBeVisible();
  await expect.poll(() => playerLoads).toBe(1);
  const originalPlayer = await player.elementHandle();
  await page.locator('#bBack').click();
  await expect(page.locator('#start')).toBeVisible();
  await page.locator('#url').fill('tele open');

  await expect(page.locator('#studioView')).toBeVisible();
  await expect(player).toHaveCount(1);
  expect(
    await originalPlayer.evaluate(
      (el) => el === document.querySelector('#sharedBackground iframe'),
    ),
  ).toBe(true);
  expect(playerLoads).toBe(1);
  expect(await scene.evaluate((el) => getComputedStyle(el).backgroundImage)).toBe(nativeImage);

  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('luna-personalization'));
    localStorage.setItem(
      'luna-personalization',
      JSON.stringify({ ...saved, background: 'waves', youtube: '' }),
    );
    window.dispatchEvent(new Event('luna-personalization'));
  });
  await page.locator('#bMenu').click();
  await page.locator('#menu [data-cmd="toggle-theme"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(studio.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect.poll(studioInk).toBe(await ink());
  await expect(page.locator('#sharedBackground .st-waves')).toHaveCount(1);
  await expect(player).toHaveCount(0);
  expect(context.pages()).toHaveLength(1);
  await studio.locator('[data-page-target=editor]').first().click();
  await studio.locator('body').evaluate(() => document.fonts.ready);
});
