import SolverWorker from '../game/solver.worker.js?worker&inline';
import { findHint } from '../game/logic.js';
import { replayFrame } from '../game/gameEngine.js';
import { showConfirm, showMessage } from '../ui/dialogs.js';
import { favoritesDialog, replayDialog } from '../ui/playTools.js';

export function createRounds({ engine, storage, renderer, dialogs, menu, notifier, els, view, onConfig, resetInput, startCustom }) {
  let noGuess = storage.read('noGuess', false) === true;
  let verified = false;
  let work = null;
  let timeout;
  let hintNode;
  let savingFailed = false;
  let hydrating = false;
  let owner = null;
  let roundId = null;
  let detached = false;
  function claims() {
    const rows = storage.read('resumed', []);
    return Array.isArray(rows) ? rows.filter(row => typeof row?.roundId === 'string' && typeof row.owner === 'string') : [];
  }
  // Independent games in two tabs both count. If the same board has been
  // reopened in a second tab, only its latest owner may save or post a score.
  function stale() {
    if (!roundId || detached) return detached;
    const current = claims().find(row => row.roundId === roundId);
    if (current && current.owner !== owner) {
      detached = true;
      notifier.toast({ title: '本局已在其他标签页继续', text: '此处可继续练习，不会覆盖存档或重复计分。' });
    }
    return detached;
  }
  let last = storage.read('lastReplay');
  if (!['won', 'lost'].includes(last?.status) || !replayFrame(last)) last = null;
  const write = (key, value) => {
    if (!storage.write(key, value) && !savingFailed) {
      savingFailed = true;
      notifier.toast({ title: '本地存储不足', text: '本次进度可能无法保存。' });
    }
  };
  const identity = () => view.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random();
  const describe = () => (engine.state.practice || detached) ? '练习' : verified || (noGuess && !engine.state.minesPlaced) ? '无猜' : '';
  function save() {
    if (hydrating || !owner || !engine.state.actions.length || !['playing', 'ready'].includes(engine.status)) return;
    if (!stale()) write('active', { ...engine.snapshot(), owner, roundId, verified });
  }
  function clearOwned() {
    if (owner && storage.read('active')?.owner === owner) storage.remove('active');
    owner = null;
  }
  function restore() {
    const data = storage.read('active');
    if (!data) return false;
    hydrating = true;
    try {
      if (!engine.restore(data)) return false;
      owner = identity();
      roundId = typeof data.roundId === 'string' ? data.roundId : owner;
      write('resumed', [{ roundId, owner }, ...claims().filter(c => c.roundId !== roundId)].slice(0, 64));
      // The restored tab now owns checkpoints. A stale tab closing later
      // must not replace the more recent game with an older snapshot.
      write('active', { ...engine.snapshot(), roundId, owner, verified: data.verified === true });
      verified = data.verified === true;
      onConfig();
      return true;
    } finally {
      hydrating = false;
    }
  }
  function clearHint() {
    if (hintNode) {
      hintNode.classList.remove('hint-target', 'hint-mine');
      hintNode.removeAttribute('title');
      hintNode = null;
    }
  }
  function stopWorker() {
    work?.terminate();
    work = null;
    view.clearTimeout(timeout);
  }
  function onNew() {
    clearHint();
    stopWorker();
    resetInput();
    if (!hydrating) {
      clearOwned();
      owner = identity();
      roundId = owner;
      detached = false;
      verified = false;
    }
  }
  function onFinish() {
    if (stale()) return false;
    clearOwned();
    last = { ...engine.snapshot(), verified };
    write('lastReplay', last);
    sync();
    return true;
  }
  function sync() {
    const playing = engine.status === 'playing';
    const paused = engine.paused;
    const covered = Boolean(paused || work);
    els.board.inert = covered;
    els.board.classList.toggle('concealed', covered);
    els.boardCover.hidden = !covered;
    els.boardCover.textContent = work ? '正在验证… 点击取消' : '▶ 继续游戏';
    els.pauseToggle.textContent = paused ? '▶' : 'Ⅱ';
    els.pauseToggle.title = paused ? '继续游戏 (P)' : '暂停 (P)';
    els.pauseToggle.setAttribute('aria-label', paused ? '继续游戏' : '暂停');
    els.pauseToggle.disabled = !playing;
    menu.setLabel('game.pause', paused ? '继续游戏' : '暂停');
    menu.setEnabled('game.pause', playing);
    menu.setEnabled('game.hint', playing && !paused && !work);
    menu.setEnabled('game.retry', Boolean(last) && !work);
    menu.setEnabled('game.replay', Boolean(last) && !work);
    menu.setChecked('game.noGuess', noGuess);
  }
  function beforeOpen(index) {
    if (engine.state.minesPlaced || !noGuess) return false;
    function failed() {
      stopWorker();
      sync();
      showMessage(dialogs, { title: '未生成无猜局', message: '这次没找到能靠逻辑解完的布局。',
        detail: '请换一个首格、减少雷数，或在游戏菜单关闭无猜模式。' });
    }
    try {
      const task = new SolverWorker();
      work = task;
      const { rows, cols, mines } = engine.state;
      task.onmessage = ({ data }) => {
        if (task !== work) return;
        if (!Array.isArray(data)) return failed();
        stopWorker();
        verified = true;
        engine.open(index, data);
        sync();
      };
      task.onerror = (event) => {
        event.preventDefault();
        if (work === task) failed();
      };
      timeout = view.setTimeout(() => { if (work === task) failed(); }, 6500);
      task.postMessage({ rows, cols, mines, safeIndex: index });
      sync();
    } catch { failed(); }
    return true;
  }
  function pause() {
    resetInput();
    if (engine.paused) {
      engine.resume();
      els.board.focus({ preventScroll: true });
    } else if (engine.pause()) {
      clearHint();
      els.boardCover.focus({ preventScroll: true });
    }
  }
  function showHint() {
    if (engine.status !== 'playing' || engine.paused || work) return;
    const hint = findHint(engine.state);
    if (!hint) return notifier.toast({ title: '暂无确定的推理步骤', text: '现有线索无法推出下一格，未改变成绩资格。' });
    const { index, kind, reason } = hint;
    const cols = engine.state.cols;
    engine.setPractice();
    clearHint();
    hintNode = renderer.getCellElement(index);
    hintNode.classList.add('hint-target');
    hintNode.classList.toggle('hint-mine', kind === 'mine');
    hintNode.title = reason;
    hintNode.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    notifier.clear();
    notifier.toast({ title: `第 ${Math.floor(index / cols) + 1} 行第 ${index % cols + 1} 列 · ${kind === 'mine' ? '有雷' : '安全'}`,
      text: reason + ' 本局已转为练习。', duration: 5400 });
  }
  async function command(id) {
    switch (id) {
      case 'game.pause': pause(); break;
      case 'game.noGuess':
        stopWorker();
        noGuess = !noGuess;
        write('noGuess', noGuess);
        sync();
        notifier.toast({ title: '无猜模式已' + (noGuess ? '开启' : '关闭'),
          text: engine.state.minesPlaced ? '下一局生效，当前棋盘保持不变。' : '点击任意格开始。' });
        break;
      case 'game.hint': showHint(); break;
      case 'game.replay':
        if (last && !work) {
          if (engine.status === 'playing' && !engine.paused) pause();
          await replayDialog(dialogs, last);
        }
        break;
      case 'game.retry':
        if (!last || work) return;
        if ((!engine.isLocked() && engine.state.actions.length) || engine.paused) {
          if (!await showConfirm(dialogs, { title: '原局重玩', message: '放弃当前进度，重新练习上一局？' })) return;
        }
        if (engine.replay(last)) {
          onConfig();
          notifier.toast({ title: '原局重玩', text: '雷区和首格不变，练习局不计成绩。' });
        }
        break;
      case 'game.favorites': {
        const c = await favoritesDialog(dialogs, storage, engine.config);
        if (c) startCustom(c);
        break;
      }
    }
  }
  const onCover = () => { if (work) { stopWorker(); sync(); } else pause(); };
  els.pauseToggle.addEventListener('click', pause);
  els.boardCover.addEventListener('click', onCover);
  const checkpoint = () => {
    if (!owner || storage.read('active')?.owner !== owner) return;
    save();
  };
  view.addEventListener('pagehide', checkpoint);
  const timer = view.setInterval(() => {
    if (engine.status === 'playing' && !engine.paused) checkpoint();
  }, 5000);
  function dispose() {
    checkpoint();
    stopWorker();
    view.clearInterval(timer);
    view.removeEventListener('pagehide', checkpoint);
    els.pauseToggle.removeEventListener('click', pause);
    els.boardCover.removeEventListener('click', onCover);
  }
  return { sync, onFinish, onNew, save, restore, clearHint, beforeOpen, describe, command, dispose, checkpoint,
    generating: () => Boolean(work) };
}
