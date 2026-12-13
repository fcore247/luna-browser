const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

test('typing open tele opens the internal studio without Enter and respects whole input', async ({
  page,
  context,
}) => {
  const names = [
    ...fs
      .readFileSync(path.join(__dirname, '../src/api.js'), 'utf8')
      .matchAll(/export const (\w+)/g),
  ].map((match) => match[1]);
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
    load: 'async(id,url)=>{window.studioCommandLoads.push(url)}',
    search: 'async(q)=>{window.studioCommandSearches.push(q);return null}',
    spotifySearch: 'async(q)=>{window.studioSpotifySearches.push(q);return {tracks:{items:[]}}}',
  };
  await page.addInitScript(() => {
    localStorage.setItem('luna-onboarding-done', '1');
    window.studioCommandLoads = [];
    window.studioCommandSearches = [];
    window.studioSpotifySearches = [];
  });
  await page.route('**/src/api.js*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: names
        .map((name) => `export const ${name}=${mocks[name] || 'async()=>null'};`)
        .join('\n'),
    }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('http://127.0.0.1:5174', { waitUntil: 'domcontentloaded' });
  await page.locator('#splash.gone').waitFor({ state: 'attached' });
  const address = page.locator('#url');

  // A complete pasted query must stay intact even when it starts like the command.
  await address.fill('open television');
  await page.waitForTimeout(800);
  await expect(page.locator('#studioView')).toBeHidden();
  await expect(address).toHaveValue('open television');
  await expect(page.locator('#start')).toBeVisible();

  await address.fill('');
  await address.pressSequentially('open tele', { delay: 50 });
  await expect(page.locator('#studioView')).toBeVisible();
  await expect(page.frameLocator('#studioView').locator('#page-overview')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'OpenNava', exact: true })).toBeVisible();
  await expect(page.locator('#start')).toBeHidden();
  await expect(page.locator('#searchView')).toBeHidden();
  await page.locator('#bBack').click();
  await expect(page.locator('#studioView')).toBeHidden();
  await address.fill('tele open');
  await expect(page.locator('#studioView')).toBeVisible();

  await page.locator('#bBack').click();
  await address.fill('spotify ');
  await expect(address).toHaveAttribute('data-spotify-search', 'true');
  await page.evaluate(() => (window.studioSpotifySearches = []));
  await address.pressSequentially('open tele', { delay: 50 });
  await expect(page.locator('#studioView')).toBeVisible();
  await expect(page.locator('#searchView')).toBeHidden();
  await page.waitForTimeout(1200);
  await expect(page.locator('#studioView')).toBeVisible();
  expect(await page.evaluate(() => window.studioSpotifySearches)).toEqual([]);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toBe('http://127.0.0.1:5174/');
  expect(await page.evaluate(() => window.studioCommandLoads)).toEqual([]);
  expect(await page.evaluate(() => window.studioCommandSearches)).toEqual([]);
});
