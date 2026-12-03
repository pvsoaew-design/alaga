const { chromium } = require('playwright');
const { makeCloud, serveApp, phone } = require('./cloud');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PORT = 8700 + Math.floor(Math.random() * 200);

async function setup() {
  const srv = await serveApp(PORT);
  const browser = await chromium.launch();
  const cloud = makeCloud();
  const url = `http://localhost:${PORT}/`;
  return { srv, browser, cloud, url, open: (tag, o) => phone(browser, cloud, tag, url, o),
    close: async () => { await browser.close(); srv.close(); } };
}

async function signup(page, o) {
  await page.evaluate(() => showPane('paneFarmerUp'));
  await page.fill('#suName', o.name || 'Juan Dela Cruz');
  await page.fill('#suFarm', o.farm || 'Test Piggery');
  await page.fill('#suMobile', o.mobile);
  await page.fill('#suAddr', 'Brgy. Test');
  await page.fill('#suPin', o.pin); await page.fill('#suPin2', o.pin);
  await page.fill('#suQ', 'q'); await page.fill('#suA', 'a');
  await page.click('#paneFarmerUp button.btn.wide.mt');
  await page.waitForSelector('#appView:not(.hide)', { timeout: 20000 });
}
async function login(page, mobile, pin) {
  await page.evaluate(() => showPane('paneFarmerIn'));
  await page.fill('#liMobile', mobile); await page.fill('#liPin', pin);
  await page.click('#paneFarmerIn button.btn.wide.mt');
  await page.waitForSelector('#appView:not(.hide)', { timeout: 20000 });
}
// Fill the open modal's fields and run a JS save call (same as tapping the Save button)
async function modal(page, open, fields, save) {
  await page.evaluate(open);
  for (const [sel, v] of Object.entries(fields)) {
    const tag = await page.$eval(sel, (e) => e.tagName);
    if (tag === 'SELECT') await page.selectOption(sel, v); else await page.fill(sel, String(v));
  }
  await page.evaluate(save);
}
const waitSync = async (page, ms = 2500) => { await sleep(ms); };
const pill = (page) => page.$eval('#syncPill', (e) => e.textContent + ' | ' + e.title);

module.exports = { setup, signup, login, modal, waitSync, sleep, pill };
