const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function verify() {
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
    executablePath: process.env.TYPINGLAB_EDGE_PATH || undefined
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const prototypePage = path.resolve(__dirname, '../../prototypes/typing-ime/index.html');
    await page.goto(pathToFileURL(prototypePage).href);
    console.log('Edge', browser.version());
    const entry = page.locator('#entry');
    const wrong = page.locator('.wrong');
    const log = page.locator('#mistakes li');
    const status = page.locator('#status');
    const target = await page.locator('#target').textContent();

    await page.getByRole('button', { name: '開始', exact: true }).click();
    await cdp.send('Input.imeSetComposition', { text: 'ㄐㄧㄣ', selectionStart: 3, selectionEnd: 3 });
    assert.equal(await entry.inputValue(), 'ㄐㄧㄣ');
    assert.equal(await wrong.count(), 0);
    assert.equal(await log.count(), 0);
    await entry.dispatchEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true });
    assert.equal(await status.textContent(), '輸入中');
    await cdp.send('Input.insertText', { text: '金' });
    await log.first().waitFor();
    assert.equal(await wrong.count(), 1);
    assert.match(await log.textContent(), /首次輸入「金」/);
    await entry.fill('京');
    await entry.fill('今');
    assert.equal(await wrong.count(), 0);
    assert.equal(await log.count(), 1);
    assert.match(await log.textContent(), /首次輸入「金」/);
    console.log('PASS Chromium composition, committed error and first-error retention');

    await entry.fill(target.replace('Ｔ', 'T').replace('Typing', 'typing'));
    assert.equal(await wrong.count(), 1);
    assert.equal(await log.count(), 1);
    await entry.fill(target.replace('老師', ' 老師'));
    assert.ok(await wrong.count() > 1);
    assert.equal(Array.from(await entry.inputValue()).length, Array.from(target).length);
    await entry.fill('今天老師說:Ｔｙｐｉｎｇ　１２３,請慢慢練習。');
    assert.equal(await status.textContent(), '短文完成');
    console.log('PASS fixed positions, length cap, case and width equivalence');

    await page.getByRole('button', { name: '重新開始' }).click();
    await entry.fill('今');
    const pasteBlocked = await entry.evaluate(element =>
      !element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true }))
    );
    assert.ok(pasteBlocked);
    await page.keyboard.down('Escape');
    assert.equal(await status.textContent(), '已暫停');
    assert.equal(await entry.getAttribute('readonly'), '');
    await page.keyboard.down('Escape');
    assert.equal(await status.textContent(), '已暫停');
    await page.keyboard.up('Escape');
    await page.getByRole('button', { name: '回到挑戰' }).click();
    assert.equal(await entry.inputValue(), '今');
    console.log('PASS paste cancellation, Escape and manual resume');

    // Headless pages may remain visible when another tab is brought forward.
    // Exercise the hidden/visible event path deterministically in that environment.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await status.textContent(), '已暫停');
    await page.keyboard.press('Escape');
    assert.equal(await status.textContent(), '輸入中');
    assert.equal(await entry.inputValue(), '今');
    console.log('PASS simulated visibility change pauses until Escape resumes');

    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    await entry.fill(target);
    assert.equal(await status.textContent(), '短文完成');
    console.log('PASS loaded passage completes with browser offline');
  } finally {
    await browser.close();
  }
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
