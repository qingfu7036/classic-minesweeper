import { el } from './dom.js';
import { createBoardRenderer } from './renderBoard.js';
import { replayFrame } from '../game/gameEngine.js';
import { validateCustomConfig } from '../utils/validation.js';
import { formatDuration } from '../utils/formatTime.js';

const label = c => `${c.cols} × ${c.rows} · ${c.mines} 雷`;
const button = (text, click) => el('button.btn', { text, type: 'button', on: { click } });

export function favoritesDialog(dialogs, storage, config) {
  const raw = storage.read('favorites', []);
  const items = (Array.isArray(raw) ? raw : []).slice(0, 30)
    .map(c => c && validateCustomConfig(c).value).filter(Boolean);
  const content = el('div.favorites');
  const feedback = el('p.dialog__hint', { role: 'status' });
  const list = el('div.favorite-list');
  let close;
  function save() {
    feedback.textContent = storage.write('favorites', items) ? '已更新收藏' : '存储空间不足，无法保存';
    render();
  }
  function render() {
    list.replaceChildren();
    if (!items.length) list.append(el('p.dialog__hint', { text: '还没有收藏。先选择「游戏 → 自定义」设置棋盘。' }));
    for (const [i, item] of items.entries()) {
      const launch = button(label(item), () => close(item));
      launch.title = '按这个难度开始新游戏';
      const remove = button('移除', () => { items.splice(i, 1); save(); });
      remove.setAttribute('aria-label', '移除 ' + label(item));
      list.append(el('div.favorite-row', {}, [launch, remove]));
    }
    add.disabled = !config.custom || items.length >= 30 || items.some(c => label(c) === label(config));
  }
  const add = button('收藏当前难度', () => {
    if (add.disabled) return;
    items.unshift({ rows: config.rows, cols: config.cols, mines: config.mines });
    save();
  });
  content.append(el('p', { text: config.custom ? '当前 ' + label(config) : '点击收藏的难度开始新游戏。' }));
  if (config.custom) content.append(add);
  content.append(feedback, list);
  render();
  return dialogs.show({ title: '收藏难度', content, buttons: [{ label: '关闭', value: null }],
    onMount(_, api) { close = api.close; } });
}

export async function replayDialog(dialogs, snapshot) {
  const count = snapshot.actions.length;
  const board = el('div.board.replay-board', { 'aria-label': '对局回放' });
  const view = createBoardRenderer(board);
  const panel = el('div.replay-scroll', {}, [board]);
  const status = el('p.replay-caption', { role: 'status' });
  const slider = el('input.replay-slider', { type: 'range', min: '0', max: String(count), value: '0', 'aria-label': '回放步数' });
  let at = 0, timer = null;
  function stop() {
    clearInterval(timer);
    timer = null;
    play.textContent = '播放';
  }
  function seek(step) {
    at = Math.min(count, Math.max(0, step));
    const state = replayFrame(snapshot, at);
    if (!state) { stop(); status.textContent = '回放数据不完整'; return; }
    if (view.size.total !== state.board.length) view.build(state);
    else view.refresh(state);
    const action = snapshot.actions[at - 1];
    let text = '开局';
    if (action) {
      const i = action.index;
      const verb = { mark: '标记', chord: '快速开格', open: '开格' }[action.type];
      text = `${verb} · ${Math.floor(i / state.cols) + 1} 行 ${i % state.cols + 1} 列`;
      const node = view.getCellElement(i);
      node.classList.add('replay-focus');
      node.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
    if (at === count) {
      text += snapshot.status === 'won' ? ' · 胜利' : ' · 触雷';
      stop();
    }
    status.textContent = `${at}/${count} · ${formatDuration(state.elapsedMs)} · ${text}`;
    slider.value = String(at);
    back.disabled = at === 0;
    next.disabled = at === count;
  }
  const back = button('上一步', () => { stop(); seek(at - 1); });
  const next = button('下一步', () => { stop(); seek(at + 1); });
  const play = button('播放', () => {
    if (timer !== null) return stop();
    if (at === count) seek(0);
    play.textContent = '暂停';
    timer = setInterval(() => seek(at + 1), 550);
  });
  slider.addEventListener('input', () => { stop(); seek(Number(slider.value)); });
  const content = el('div.replay-content', {}, [
    panel, status, slider, el('div.replay-controls', {}, [back, play, next]),
  ]);
  try {
    await dialogs.show({ title: '对局回放 · ' + label(snapshot.config), content, className: 'replay-dialog',
      buttons: [{ label: '关闭', value: null }], onMount: () => seek(0) });
  } finally { stop(); }
}
