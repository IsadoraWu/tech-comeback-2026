'use strict';

const element = id => document.getElementById(id);
const entry = element('entry');
const notice = element('notice');
const difficultyNames = { 1: '初級', 2: '中級', 3: '高級' };
let csrfToken;
let challengeId;
let target = [];
let passages = [];
let current;
let phase = 'idle';
let composing = false;
let compositionCommit;
let elapsed = 0;
let startedAt;
let timerUpdate;
let busy = false;
let pendingResult;
let challengeOwner;
let canSaveScore;
const retryDelays = [10000, 30000];
let nextRequested = false;
let historyRequest = 0;

async function api(path, method = 'GET', data, extra = {}) {
  const response = await fetch('/api/v1/' + path, {
    method, cache: 'no-store',
    headers: { 'X-CSRF-TOKEN': csrfToken ?? '', ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: data ? JSON.stringify(data) : undefined, ...extra
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const failure = new Error(error.message ?? (response.status === 401 ? '請先登入。' : '操作失敗，請再試一次。'));
    failure.status = response.status;
    throw failure;
  }
  return response.status === 204 || response.status === 201 ? undefined : response.json();
}

function show(panel) {
  if (panel !== 'history') historyRequest++;
  for (const id of ['lobby', 'configuration', 'game', 'result', 'history']) element(id).hidden = id !== panel;
  element('timer').hidden = panel !== 'game';
  notice.textContent = '';
}

async function session() {
  const data = await api('account/session');
  csrfToken = data.csrfToken;
  element('email').textContent = data.email ?? '';
  element('account').hidden = Boolean(data.email);
  element('member').hidden = !data.email;
  element('accountHeader').hidden = !data.email;
  element('logout').hidden = false;
  show('lobby');
}

function report(error) { notice.textContent = error.message; }

element('account').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const operation = event.submitter?.value ?? 'login';
  const input = Object.fromEntries(new FormData(form));
  try {
    if (operation === 'register') await api('account/register', 'POST', input);
    await api('account/login', 'POST', input);
    form.reset();
    await session();
  } catch (error) { report(error); }
});
element('logout').addEventListener('click', async () => {
  try { await api('account/logout', 'POST'); await session(); }
  catch (error) { report(error); }
});
async function chooseMode() {
  try {
    const available = await api('challenges/difficulties');
    element('difficulty').replaceChildren(...Object.entries(difficultyNames).map(([id, name]) => {
      const option = new Option(name, id);
      option.disabled = !available.includes(Number(id));
      return option;
    }));
    element('difficulty').value = available[0] ?? '';
    element('start').disabled = available.length === 0;
    show('configuration');
    if (!available.length) notice.textContent = '目前沒有可用的短文。';
  } catch (error) { report(error); }
}
element('chooseMode').addEventListener('click', chooseMode);
element('back').addEventListener('click', () => show('lobby'));
element('configuration').addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  try {
    const opened = await api('challenges', 'POST', { difficulty: Number(element('difficulty').value) });
    challengeId = opened.id;
    challengeOwner = opened.accountId;
    canSaveScore = opened.canSave;
    elapsed = 0;
    passages = [];
    pendingResult = undefined;
    element('logout').hidden = true;
    show('game');
    loadPassage(opened.passage);
  } catch (error) { report(error); }
  finally { busy = false; }
});

function fold(character) {
  if (character === '\u3000') return ' ';
  const code = character.codePointAt(0);
  return code >= 0xff01 && code <= 0xff5e ? String.fromCodePoint(code - 0xfee0) : character;
}
function isHan(character) {
  const code = character.codePointAt(0);
  return code === 0x3007 || [
    [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xf900, 0xfaff], [0x20000, 0x2fa1f], [0x30000, 0x3347f]
  ].some(([start, end]) => code >= start && code <= end);
}
function clockStop() {
  if (startedAt !== undefined) elapsed += performance.now() - startedAt;
  startedAt = undefined;
  clearInterval(timerUpdate);
  renderClock();
}
function effectiveSeconds() {
  const running = startedAt === undefined ? 0 : performance.now() - startedAt;
  return Math.round((elapsed + running) / 1000);
}
function renderClock() {
  const seconds = effectiveSeconds();
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  const remainder = String(seconds % 60).padStart(2, '0');
  element('elapsedTime').textContent = `${minutes}:${remainder}`;
}
function clockStart() {
  startedAt = performance.now();
  renderClock();
  timerUpdate = setInterval(renderClock, 100);
}
function setPhase(value, message) {
  phase = value;
  entry.readOnly = value !== 'playing';
  element('pausePanel').hidden = value !== 'paused';
  element('next').hidden = value !== 'complete';
  element('gameStatus').textContent = message;
}
function loadPassage(text) {
  nextRequested = false;
  composing = false;
  target = Array.from(text);
  entry.value = '';
  current = { text: '', reached: 0, mistakes: new Map(), expected: target };
  passages.push(current);
  element('round').textContent = `第 ${passages.length} 篇`;
  render();
  setPhase('playing', '輸入中');
  clockStart();
  entry.focus();
}
function render() {
  const actual = Array.from(current.text);
  const display = character => character === ' ' || character === '\u3000' ? '␣' : character ?? '';
  element('comparison').replaceChildren(...target.map((expected, index) => {
    const column = document.createElement('div');
    column.className = 'column';
    const top = document.createElement('span');
    const bottom = document.createElement('span');
    top.textContent = display(expected);
    bottom.textContent = display(actual[index]);
    bottom.classList.toggle('wrong', actual[index] !== undefined && fold(expected) !== fold(actual[index]));
    column.append(top, bottom);
    return column;
  }));
}
function commit() {
  clearTimeout(compositionCommit);
  if (phase !== 'playing' || composing) return;
  const actual = Array.from(entry.value.replace(/[\r\n]/g, '')).slice(0, target.length);
  current.text = actual.join('');
  if (entry.value !== current.text) entry.value = current.text;
  current.reached = Math.max(current.reached, actual.length);
  actual.forEach((character, index) => {
    if (isHan(target[index]) && fold(target[index]) !== fold(character) && !current.mistakes.has(index)) {
      current.mistakes.set(index, character);
    }
  });
  render();
  if (target.length === actual.length && target.every((character, index) => fold(character) === fold(actual[index]))) {
    clockStop();
    setPhase('complete', '本篇完成。按 Enter 進入下一篇，等待期間不計時。');
  }
}
function pause() {
  if (phase !== 'playing') return;
  clockStop();
  clearTimeout(compositionCommit);
  setPhase('paused', '已暫停。');
}
function resume() {
  if (phase !== 'paused') return;
  composing = false;
  entry.value = current.text;
  setPhase('playing', '輸入中');
  clockStart();
  entry.focus();
}

entry.addEventListener('compositionstart', () => { clearTimeout(compositionCommit); composing = true; });
entry.addEventListener('compositionend', () => { composing = false; compositionCommit = setTimeout(commit, 0); });
entry.addEventListener('input', event => { if (!event.isComposing) commit(); });
for (const type of ['paste', 'drop']) entry.addEventListener(type, event => event.preventDefault());
entry.addEventListener('beforeinput', event => {
  if (['insertFromPaste', 'insertFromDrop', 'insertLineBreak', 'insertParagraph'].includes(event.inputType)) {
    event.preventDefault();
  }
});
document.addEventListener('keydown', event => {
  if (event.repeat || event.isComposing || composing || event.keyCode === 229) return;
  if (event.key === 'Escape' && (phase === 'playing' || phase === 'paused')) {
    event.preventDefault();
    if (phase === 'playing') pause(); else resume();
  } else if (event.key === 'Enter' && phase === 'complete' && [entry, document.body, element('next')].includes(event.target)) {
    event.preventDefault();
    void next();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', pause);
window.addEventListener('online', () => { if (nextRequested && phase === 'complete') void next(); });
element('resume').addEventListener('click', resume);
element('next').addEventListener('click', next);

async function next() {
  if (phase !== 'complete' || busy) return;
  nextRequested = true;
  if (!navigator.onLine) {
    element('gameStatus').textContent = '等待連線後取得下一篇。';
    return;
  }
  busy = true;
  try {
    const response = await api(`challenges/${challengeId}/next`, 'POST', { sequence: passages.length, text: current.text });
    if (response.passage) {
      loadPassage(response.passage);
      if (document.hidden || !document.hasFocus()) pause();
    } else {
      finish('目前沒有可用的短文，挑戰已結束。');
    }
  } catch (error) { report(error); }
  finally { busy = false; }
}

function finish(message = '') {
  clockStop();
  const id = challengeId;
  const input = {
    effectiveSeconds: effectiveSeconds(),
    passages: passages.map(({ text, reached, mistakes }) => ({
      text, reached, mistakes: Array.from(mistakes, ([position, actual]) => ({ position, actual }))
    }))
  };
  phase = 'result';
  show('result');
  showScore(calculateScore(input), message);
  element('reauth').hidden = true;
  element('retry').hidden = true;
  if (!canSaveScore || input.effectiveSeconds === 0) {
    element('syncStatus').textContent = '本場未儲存。';
    discardOnServer(id);
    challengeId = undefined;
    return;
  }
  pendingResult = { id, input, message, owner: challengeOwner, retries: 0 };
  void submitResult();
}

function calculateScore(input) {
  let correct = 0;
  let practiced = 0;
  let wrong = 0;
  for (const { text, reached, mistakes, expected } of passages) {
    const actual = Array.from(text);
    for (let index = 0; index < reached; index++) {
      if (!isHan(expected[index])) continue;
      practiced++;
      if (actual[index] !== undefined && fold(actual[index]) === fold(expected[index])) correct++;
    }
    wrong += mistakes.size;
  }
  const roundRatio = (numerator, denominator) =>
    denominator ? Math.floor((numerator * 100 + denominator / 2) / denominator) / 100 : 0;
  return {
    effectiveSeconds: input.effectiveSeconds,
    correctCharactersPerMinute: roundRatio(correct * 60, input.effectiveSeconds),
    accuracyPercentage: roundRatio((practiced - wrong) * 100, practiced)
  };
}

function showScore(score, message) {
  element('scores').textContent = `${message ? message + ' ' : ''}有效時間 ${score.effectiveSeconds} 秒，${score.correctCharactersPerMinute} 字／分鐘，正確率 ${score.accuracyPercentage}%。`;
}

function setSyncStatus(message) {
  element('syncStatus').textContent = '尚未儲存。' + message;
}

async function submitResult() {
  const pending = pendingResult;
  if (!pending || pending.controller || pending.needsLogin || pending.timer) return;
  element('retry').hidden = true;
  if (!navigator.onLine) {
    pending.waitingForNetwork = true;
    setSyncStatus('等待連線恢復。');
    return;
  }
  pending.waitingForNetwork = false;
  const controller = new AbortController();
  pending.controller = controller;
  const timeout = setTimeout(() => controller.abort(), 20000);
  const options = { signal: controller.signal };
  setSyncStatus('正在同步成績。');
  try {
    const sessionInfo = await api('account/session', 'GET', undefined, options);
    if (pendingResult !== pending) return;
    csrfToken = sessionInfo.csrfToken;
    if (sessionInfo.accountId !== pending.owner) {
      requireOriginalLogin(pending, '請用開始本場挑戰的帳號重新登入。');
      return;
    }
    const score = await api(`challenges/${pending.id}/result`, 'PUT', pending.input, options);
    if (pendingResult !== pending) return;
    pendingResult = undefined;
    challengeId = undefined;
    showScore(score, pending.message);
    element('syncStatus').textContent = score.saved ? '已儲存。' : '本場未儲存。';
  } catch (error) {
    if (pendingResult !== pending) return;
    if (error.status === 401) {
      requireOriginalLogin(pending, '登入已失效，請以原帳號重新登入。');
      return;
    }
    const transient = error.name === 'TypeError' || error.name === 'AbortError'
      || error.status === 408 || error.status === 429 || error.status >= 500;
    if (transient && pending.retries < retryDelays.length) {
      const delay = retryDelays[pending.retries++];
      setSyncStatus(`同步暫時失敗，${delay / 1000} 秒後重試。`);
      pending.timer = setTimeout(() => {
        pending.timer = undefined;
        void submitResult();
      }, delay);
      return;
    }
    setSyncStatus(transient ? '自動重試已結束，可手動重新同步。' :
      error.status === 404 ? '找不到本場挑戰，請確認登入帳號及服務是否曾重新啟動。' : '同步被拒絕，請確認資料或權限。');
    element('retry').hidden = !transient;
  } finally {
    clearTimeout(timeout);
    pending.controller = undefined;
  }
}

function requireOriginalLogin(pending, message) {
  pending.needsLogin = true;
  setSyncStatus(message);
  element('reauth').hidden = false;
}

element('reauth').addEventListener('submit', async event => {
  event.preventDefault();
  const pending = pendingResult;
  if (!pending?.needsLogin) return;
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    csrfToken = (await api('account/session')).csrfToken;
    if (pendingResult !== pending) return;
    await api('account/login', 'POST', Object.fromEntries(new FormData(form)));
    form.reset();
    const signedIn = await api('account/session');
    if (pendingResult !== pending) return;
    csrfToken = signedIn.csrfToken;
    element('email').textContent = signedIn.email ?? '';
    if (signedIn.accountId !== pending.owner) {
      setSyncStatus('登入的帳號與原帳號不同，請重新登入。');
      return;
    }
    pending.needsLogin = false;
    form.hidden = true;
    void submitResult();
  } catch (error) {
    if (pendingResult === pending) setSyncStatus(error.message);
  } finally { button.disabled = false; }
});

function finishChallenge() {
  if (busy || !challengeId) return;
  finish();
}
element('finish').addEventListener('click', finishChallenge);
element('finishPaused').addEventListener('click', finishChallenge);
element('retry').addEventListener('click', submitResult);
window.addEventListener('online', () => {
  if (pendingResult?.waitingForNetwork) void submitResult();
});
element('newChallenge').addEventListener('click', async () => {
  if (pendingResult && !window.confirm('成績尚未確認儲存。確定放棄並開始新挑戰？')) return;
  abandon();
  try {
    await session();
    if (!element('member').hidden) await chooseMode();
  } catch (error) { report(error); }
});
element('resultBack').addEventListener('click', () => {
  if (pendingResult && !window.confirm('成績尚未確認儲存。確定離開？')) return;
  abandon();
});

function discardOnServer(id) {
  if (id) void api(`challenges/${id}`, 'DELETE', undefined, { keepalive: true }).catch(() => {});
}
function abandon() {
  clockStop();
  discardOnServer(challengeId);
  challengeId = undefined;
  clearTimeout(pendingResult?.timer);
  pendingResult?.controller?.abort();
  pendingResult = undefined;
  phase = 'idle';
  element('logout').hidden = false;
  show('lobby');
}
element('abandon').addEventListener('click', () => {
  if (!busy && window.confirm('放棄這場挑戰？本場不會儲存。')) abandon();
});
window.addEventListener('beforeunload', event => {
  if (!challengeId) return;
  event.preventDefault();
  event.returnValue = '';
});
window.addEventListener('pagehide', () => discardOnServer(challengeId));
window.addEventListener('pageshow', event => { if (event.persisted && challengeId) abandon(); });

async function loadHistory() {
  const request = ++historyRequest;
  const mode = element('historyMode').value;
  const difficulty = element('historyDifficulty').value;
  const filters = new URLSearchParams();
  if (mode) filters.set('mode', mode);
  if (difficulty) filters.set('difficulty', difficulty);
  try {
    const rows = await api('challenges/history' + (filters.size ? '?' + filters : ''));
    if (request !== historyRequest) return;
    element('historyRows').replaceChildren(...rows.map(row => {
      const item = document.createElement('li');
      const date = new Date(row.endedAtUtc).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' });
      item.textContent = `${date}，${row.mode === 1 ? '短文' : '詞彙'}，${difficultyNames[row.difficulty]}，${row.effectiveSeconds} 秒，${row.correctCharactersPerMinute} 字／分鐘，正確率 ${row.accuracyPercentage}%`;
      const details = document.createElement('ul');
      details.className = 'history-mistakes';
      for (const passage of row.passages) {
        for (const mistake of passage.mistakes) {
          const detail = document.createElement('li');
          detail.textContent = `Article ${passage.sequence}(${mistake.position + 1})　「${mistake.expectedCharacter}」(O) 「${mistake.firstIncorrectCharacter}」(X)`;
          details.append(detail);
        }
      }
      if (details.childElementCount) item.append(details);
      return item;
    }));
    show('history');
    element('historyEmpty').hidden = rows.length > 0;
  } catch (error) { if (request === historyRequest) report(error); }
}
element('showHistory').addEventListener('click', loadHistory);
element('historyMode').addEventListener('change', loadHistory);
element('historyDifficulty').addEventListener('change', loadHistory);
element('historyBack').addEventListener('click', () => show('lobby'));
void session().catch(report);
