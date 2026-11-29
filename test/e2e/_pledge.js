'use strict';
// G1: the Honor Code pledge blocks a first save, so a test context counts as agreed (the flag is kept on the device, as in
// the app). Tests that launch Chromium themselves open their contexts through newCtx(browser, options); a browser with
// pledgeOff = true (gov-g1.test.js) gets a context without the flag.
const AGREED = "try { localStorage.setItem('gp-pledge-v1', '1'); } catch (e) {}";
module.exports = async function newCtx(browser, options) {
  const ctx = await browser.newContext(options);
  if (!browser.pledgeOff) await ctx.addInitScript(AGREED);
  return ctx;
};
