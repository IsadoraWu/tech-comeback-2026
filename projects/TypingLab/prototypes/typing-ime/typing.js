'use strict';

const target = Array.from('今天老師說：Typing 123，請慢慢練習。');
const han = /\p{Script=Han}/u;
const entry = document.querySelector('#entry');
const comparison = document.querySelector('#comparison');
const status = document.querySelector('#status');
const start = document.querySelector('#start');
const resume = document.querySelector('#resume');
const reset = document.querySelector('#reset');
const mistakes = document.querySelector('#mistakes');
const empty = document.querySelector('#empty');
const firstMistakes = new Map();

let phase = 'ready';
let composing = false;
let compositionCommit;
let confirmed = '';

document.querySelector('#target').textContent = target.join('');

// Fold printable full-width ASCII and ideographic space without changing case
// or accepting unrelated compatibility forms such as circled numbers.
function foldWidth(character) {
  if (character === '\u3000') return ' ';
  const code = character.codePointAt(0);
  return code >= 0xff01 && code <= 0xff5e ? String.fromCodePoint(code - 0xfee0) : character;
}

function differs(expected, actual) {
  return actual !== undefined && foldWidth(expected) !== foldWidth(actual);
}

function showCharacter(character) {
  return character === ' ' || character === '\u3000' ? '␣' : character ?? '';
}

function render() {
  const actual = Array.from(confirmed);
  const cells = target.map((expected, index) => {
    const column = document.createElement('div');
    column.className = 'column';
    const question = document.createElement('span');
    const answer = document.createElement('span');
    question.textContent = showCharacter(expected);
    answer.textContent = showCharacter(actual[index]);
    answer.classList.toggle('wrong', differs(expected, actual[index]));
    column.append(question, answer);
    return column;
  });
  comparison.replaceChildren(...cells);
  const items = Array.from(firstMistakes, ([index, actual]) => {
    const item = document.createElement('li');
    item.textContent = `第 ${index + 1} 位，應輸入「${target[index]}」，首次輸入「${showCharacter(actual)}」`;
    return item;
  });
  mistakes.replaceChildren(...items);
  empty.hidden = items.length > 0;
}

function begin() {
  clearTimeout(compositionCommit);
  composing = false;
  confirmed = '';
  firstMistakes.clear();
  entry.value = '';
  entry.readOnly = false;
  phase = 'playing';
  start.hidden = true;
  resume.hidden = true;
  reset.hidden = false;
  status.textContent = '輸入中';
  render();
  entry.focus();
}

function commit() {
  clearTimeout(compositionCommit);
  if (phase !== 'playing' || composing) return;
  const actual = Array.from(entry.value.replace(/[\r\n]/g, '')).slice(0, target.length);
  confirmed = actual.join('');
  if (entry.value !== confirmed) entry.value = confirmed;
  actual.forEach((character, index) => {
    if (han.test(target[index]) && differs(target[index], character) && !firstMistakes.has(index)) {
      firstMistakes.set(index, character);
    }
  });
  render();
  if (actual.length === target.length && !target.some((character, index) => differs(character, actual[index]))) {
    phase = 'complete';
    entry.readOnly = true;
    status.textContent = '短文完成';
  }
}

function pause() {
  if (phase !== 'playing') return;
  phase = 'paused';
  clearTimeout(compositionCommit);
  entry.readOnly = true;
  status.textContent = '已暫停';
  resume.hidden = false;
}

entry.addEventListener('compositionstart', () => {
  clearTimeout(compositionCommit);
  composing = true;
});
entry.addEventListener('compositionend', () => {
  composing = false;
  if (phase !== 'playing') return;
  // Some browsers send one final input event after compositionend.
  // Use that input if available, otherwise commit at the next task.
  compositionCommit = setTimeout(commit, 0);
});
entry.addEventListener('input', event => {
  if (!event.isComposing) commit();
});
entry.addEventListener('paste', event => event.preventDefault());
entry.addEventListener('drop', event => event.preventDefault());
entry.addEventListener('beforeinput', event => {
  if (['insertFromPaste', 'insertFromDrop', 'insertLineBreak', 'insertParagraph'].includes(event.inputType)) {
    event.preventDefault();
  }
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.repeat || event.isComposing || composing || event.keyCode === 229) return;
  if (phase !== 'playing' && phase !== 'paused') return;
  event.preventDefault();
  if (phase === 'playing') pause();
  else resumeChallenge();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
window.addEventListener('blur', pause);
start.addEventListener('click', begin);
reset.addEventListener('click', begin);
function resumeChallenge() {
  composing = false;
  entry.value = confirmed;
  entry.readOnly = false;
  phase = 'playing';
  resume.hidden = true;
  status.textContent = '輸入中';
  entry.focus();
}

resume.addEventListener('click', resumeChallenge);
render();
