const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const baseUrl = process.env.TYPINGLAB_TEST_URL || 'http://localhost:5080';
const password = 'TypingLab-Acceptance!123';

async function verify() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const email = `typinglab-acceptance-${Date.now()}@example.test`;
    await page.goto(baseUrl);
    assert.equal(await page.title(), 'TypingLab');
    await account(page, email, '註冊');
    await page.getByRole('button', { name: '登出' }).click();
    await account(page, email, '登入');
    console.log('PASS: register, logout and login');

    await start(page);
    const entry = page.locator('#entry');
    const timer = page.locator('#elapsedTime');
    const titleBox = await page.locator('h1').boundingBox();
    for (const id of ['timer', 'accountHeader']) {
      const box = await page.locator('#' + id).boundingBox();
      assert.ok(Math.abs(box.y + box.height / 2 - titleBox.y - titleBox.height / 2) < 2);
      assert.ok(box.x > titleBox.x);
    }
    await page.waitForFunction(() => document.querySelector('#elapsedTime').textContent !== '00:00');
    await entry.press('Escape');
    const pausedTime = await timer.textContent();
    await page.waitForTimeout(1100);
    assert.equal(await timer.textContent(), pausedTime);
    await entry.press('Escape');
    await page.waitForFunction(previous => document.querySelector('#elapsedTime').textContent !== previous, pausedTime);
    console.log('PASS: header alignment and timer freezes on pause and continues on resume');

    const first = await passage(page);
    assert.equal(await page.locator('#passage').count(), 0);
    await entry.fill('錯誤ab');
    assert.equal(await page.locator('.wrong').count(), 4);
    await entry.fill('誤錯cd');
    await entry.fill(first);
    assert.equal(await page.locator('.wrong').count(), 0);
    await page.getByRole('button', { name: '下一篇（Enter）' }).waitFor();
    assert.equal(await page.locator('#round').textContent(), '第 1 篇');
    const completedTime = await timer.textContent();
    await page.waitForTimeout(1100);
    assert.equal(await timer.textContent(), completedTime);
    await entry.press('Enter');
    await page.getByText('第 2 篇', { exact: true }).waitFor();
    const second = await passage(page);
    assert.notEqual(first, second);
    console.log('PASS: correct input completes a passage, Enter loads a different passage');

    await entry.fill(Array.from(second)[0]);
    await page.waitForTimeout(600);
    const saved = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith('/result'));
    await page.getByRole('button', { name: '結束挑戰並結算' }).click();
    const score = await (await saved).json();
    const chinese = Array.from(first).filter(character => /[\u4e00-\u9fff]/u.test(character)).length + 1;
    assert.equal(score.saved, true);
    assert.ok(score.effectiveSeconds >= 1);
    assert.equal(score.correctCharactersPerMinute, Number((chinese * 60 / score.effectiveSeconds).toFixed(2)));
    assert.equal(score.accuracyPercentage, Number(((chinese - 4) * 100 / chinese).toFixed(2)));
    await page.getByText(/已儲存。/).waitFor();
    await page.getByRole('button', { name: '回到首頁' }).click();
    await page.getByRole('button', { name: '紀錄查詢' }).click();
    const firstMistake = page.getByText(/Article 1\(1\).*「錯」\(X\)/);
    await firstMistake.waitFor();
    const secondMistake = page.getByText(/Article 1\(2\).*「誤」\(X\)/);
    const firstBox = await firstMistake.boundingBox();
    const secondBox = await secondMistake.boundingBox();
    const thirdBox = await page.getByText(/Article 1\(3\).*「a」\(X\)/).boundingBox();
    const fourthBox = await page.getByText(/Article 1\(4\).*「b」\(X\)/).boundingBox();
    assert.equal(firstBox.y, secondBox.y);
    assert.equal(firstBox.y, thirdBox.y);
    assert.ok(secondBox.x > firstBox.x);
    assert.ok(thirdBox.x > secondBox.x);
    assert.equal(fourthBox.x, firstBox.x);
    assert.ok(fourthBox.y > firstBox.y);
    assert.equal(await page.locator('#historyRows > li').count(), 1);
    await page.locator('#historyMode').selectOption('Vocabulary');
    const emptyHistory = page.locator('#historyEmpty');
    await emptyHistory.waitFor();
    const filterBox = await page.locator('#historyMode').boundingBox();
    const emptyBox = await emptyHistory.boundingBox();
    assert.ok(emptyBox.y >= filterBox.y + filterBox.height);
    await page.locator('#historyMode').selectOption('Passage');
    await firstMistake.waitFor();
    await emptyHistory.waitFor({ state: 'hidden' });
    const difficulty = page.locator('#historyDifficulty');
    assert.equal(await difficulty.inputValue(), '');
    await difficulty.selectOption('Intermediate');
    await emptyHistory.waitFor();
    await difficulty.selectOption('Beginner');
    await firstMistake.waitFor();
    await emptyHistory.waitFor({ state: 'hidden' });
    await page.locator('#historyMode').selectOption('Vocabulary');
    await emptyHistory.waitFor();
    console.log('PASS: persisted score and first mistakes, combined mode and difficulty filters');

    await page.getByRole('button', { name: '回到首頁' }).click();
    await start(page);
    await page.locator('#entry').fill('放');
    page.once('dialog', dialog => dialog.accept());
    await page.reload();
    await page.getByRole('button', { name: '紀錄查詢' }).click();
    await firstMistake.waitFor();
    assert.equal(await page.locator('#historyRows > li').count(), 1);
    console.log('PASS: reload abandons unfinished challenge without adding history');

    const other = await browser.newPage();
    other.setDefaultTimeout(8000);
    await other.goto(baseUrl);
    const otherEmail = email.replace('@', '-other@');
    await account(other, otherEmail, '註冊');
    await other.getByRole('button', { name: '紀錄查詢' }).click();
    await other.getByText('目前沒有這類成績。').waitFor();
    console.log('PASS: a different student cannot see the first student’s history');

    await page.getByRole('button', { name: '回到首頁' }).click();
    await start(page);
    await page.locator('#entry').fill('錯');
    await page.waitForTimeout(650);
    const context = page.context();
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    await page.locator('#entry').press('Escape');
    await page.getByRole('button', { name: '正常結束挑戰' }).click();
    await page.getByText(/有效時間 \d+ 秒/).waitFor();
    await page.getByText('尚未儲存。等待連線恢復。').waitFor();
    await context.clearCookies({ name: '.AspNetCore.Identity.Application' });
    await context.setOffline(false);
    const reauth = page.locator('#reauth');
    await reauth.waitFor();
    async function reauthenticate(address) {
      await reauth.getByLabel('信箱').fill(address);
      await reauth.getByLabel('密碼').fill(password);
      await reauth.getByRole('button', { name: '重新登入' }).click();
    }
    await reauthenticate(otherEmail);
    await page.getByText(/登入的帳號與原帳號不同/).waitFor();
    await reauthenticate(email);
    await page.getByText('已儲存。', { exact: true }).waitFor();
    console.log('PASS: offline score, reconnect and original-account reauthentication');

    await page.getByRole('button', { name: '回到首頁' }).click();
    await page.clock.install();
    await start(page);
    await page.locator('#entry').fill('錯');
    await page.clock.fastForward(650);
    let attempts = 0;
    let original;
    let releaseTimeout;
    let thirdStarted;
    const thirdAttempt = new Promise(resolve => { thirdStarted = resolve; });
    const resultRoute = '**/api/v1/challenges/*/result';
    await page.route(resultRoute, async route => {
      attempts++;
      if (attempts === 1) {
        original = { url: route.request().url(), data: route.request().postDataJSON() };
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        await route.abort();
      } else if (attempts === 2) {
        await route.fulfill({ status: 503 });
      } else if (attempts === 3) {
        await new Promise(resolve => {
          releaseTimeout = resolve;
          thirdStarted();
        });
        await route.abort().catch(() => {});
      } else {
        const response = await route.fetch();
        await route.fulfill({ response });
      }
    });
    await page.getByRole('button', { name: '結束挑戰並結算' }).click();
    await page.getByText(/10 秒後重試/).waitFor();
    assert.equal(attempts, 1);
    await page.clock.fastForward(10000);
    await page.getByText(/30 秒後重試/).waitFor();
    assert.equal(attempts, 2);
    await Promise.all([
      page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/result')),
      page.clock.fastForward(30000)
    ]);
    await thirdAttempt;
    assert.equal(attempts, 3);
    await page.clock.fastForward(20000);
    await page.getByText(/自動重試已結束/).waitFor();
    releaseTimeout();
    await page.getByRole('button', { name: '重新同步' }).click();
    await page.getByText('已儲存。', { exact: true }).waitFor();
    assert.equal(attempts, 4);
    const status = await other.evaluate(async ({ url, data }) => {
      const { csrfToken } = await (await fetch('/api/v1/account/session')).json();
      const response = await fetch(url, {
        method: 'PUT', body: JSON.stringify(data),
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrfToken }
      });
      return response.status;
    }, original);
    assert.equal(status, 404);
    await page.getByRole('button', { name: '回到首頁' }).click();
    await page.getByRole('button', { name: '紀錄查詢' }).click();
    await page.waitForFunction(() => document.querySelectorAll('#historyRows > li').length === 3);
    console.log('PASS: 10/30 second retry, 20 second timeout, lost response idempotency and foreign account rejection');

    await page.getByRole('button', { name: '回到首頁' }).click();
    await start(page);
    await page.locator('#entry').fill('錯');
    await page.clock.fastForward(650);
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    await page.getByRole('button', { name: '結束挑戰並結算' }).click();
    await page.getByText('尚未儲存。等待連線恢復。').waitFor();
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('button', { name: '開始新挑戰' }).click();
    await page.getByText('尚未儲存。等待連線恢復。').waitFor();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '開始新挑戰' }).click();
    await page.getByRole('button', { name: '紀錄查詢' }).waitFor();
    await context.setOffline(false);
    await page.getByRole('button', { name: '紀錄查詢' }).click();
    await page.waitForFunction(() => document.querySelectorAll('#historyRows > li').length === 3);
    assert.equal(attempts, 4);
    console.log('PASS: cancel preserves pending score; confirmed discard is final even if new flow fails');
  } finally {
    await browser.close();
  }
}

async function account(page, email, operation) {
  const form = page.locator('#account');
  await form.getByLabel('信箱').fill(email);
  await form.getByLabel('密碼').fill(password);
  await form.getByRole('button', { name: operation, exact: true }).click();
  await page.getByText(email, { exact: true }).waitFor();
}

async function start(page) {
  await page.getByRole('button', { name: '短文輸入' }).click();
  await page.getByRole('button', { name: '開始挑戰' }).click();
  await page.locator('#entry').waitFor();
}

async function passage(page) {
  const characters = await page.locator('#comparison .column span:first-child').allTextContents();
  return characters.join('').replaceAll('␣', ' ');
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
