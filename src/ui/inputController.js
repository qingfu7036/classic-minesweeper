/**
 * 鼠标与键盘输入。
 *
 * 交互映射（与「帮助 → 操作说明」中的文案保持一致）：
 *  1. 左键单击未打开格           → 开格（首次点击保证安全）
 *  2. 右键单击未打开格           → 循环标记：未标记 → 红旗 → 问号 → 未标记
 *  3. 按住右键拖动               → 连续标记（每个格子只循环一次）
 *  4. 左键按住已打开数字格再松开 → 快速开格（旗数等于数字时生效，按下时显示预览）
 *  5. 左右键同时按下             → 快速开格
 *  6. 中键单击已打开数字格       → 快速开格
 *  7. 双击已打开数字格           → 快速开格
 * 所有操作都直接进入引擎，UI 只根据引擎返回结果与事件更新。
 */
import { GAME_STATUS, MARK } from '../game/config.js';
import { neighborIndexes } from '../game/boardGenerator.js';

export function createInputController({ board, renderer, engine, face, hooks = {} }) {
  const notify = (payload) => {
    if (typeof hooks.onAction === 'function') hooks.onAction(payload);
  };

  let leftDown = false;
  let rightDown = false;
  let middleDown = false;
  let pressedIndex = null;
  let chordIndex = null;
  let chordDone = false;
  let chordPreview = false;
  const rightDragMarked = new Set();

  const doc = board.ownerDocument;
  const view = doc.defaultView;
  const blocked = () => engine.isLocked() || Boolean(hooks.blocked?.());
  const cellAt = (index) => (index === null ? null : engine.state.board[index] ?? null);

  function syncFace() {
    if (leftDown || rightDown || middleDown) {
      face.set('oh');
      return;
    }
    if (engine.status === GAME_STATUS.LOST) face.set('dead');
    else if (engine.status === GAME_STATUS.WON) face.set('win');
    else face.set('smile');
  }

  function clearPress() {
    pressedIndex = null;
    chordIndex = null;
    chordDone = false;
    chordPreview = false;
    renderer.clearPressed();
  }

  function pressSingle(index) {
    pressedIndex = index;
    chordIndex = null;
    renderer.setPressed([index]);
  }

  function pressChord(index) {
    chordIndex = index;
    pressedIndex = null;
    chordDone = false;
    chordPreview = true;
    renderer.setPressed(neighborIndexes(index, engine.state.rows, engine.state.cols));
  }

  function markAt(index) {
    const result = engine.mark(index);
    notify({ type: 'mark', index, result });
    return result;
  }

  function openAt(index) {
    const cell = cellAt(index);
    if (blocked() || !cell || cell.open || cell.mark === MARK.FLAG || hooks.beforeOpen?.(index)) return;
    const result = engine.open(index);
    notify({ type: 'open', index, result });
    return result;
  }

  function chordAt(index) {
    const result = engine.chord(index);
    notify({ type: 'chord', index, result });
    return result;
  }

  function handleMouseDown(event) {
    if (blocked()) return;
    const index = renderer.indexFromTarget(event.target);
    const cell = cellAt(index);
    if (!cell) return;

    if (event.button === 2) {
      rightDown = true;
      rightDragMarked.clear();
      if (!cell.open) {
        rightDragMarked.add(index);
        markAt(index);
      }
      // 快速开格的预览只由左键或中键发起。双键组合无论先后都包含一次左键按下。
    } else if (event.button === 0 || event.button === 1) {
      if (event.button === 1) {
        event.preventDefault();
        middleDown = true;
      } else {
        leftDown = true;
      }
      if (cell.open && cell.adjacent > 0) pressChord(index);
      else if (event.button === 0 && !cell.open && cell.mark !== MARK.FLAG) pressSingle(index);
    } else {
      return;
    }
    syncFace();
  }

  function handleMouseUp(event) {
    if (event.button === 0 && leftDown) leftDown = false;
    else if (event.button === 1 && middleDown) middleDown = false;
    else if (event.button === 2 && rightDown) {
      rightDown = false;
      rightDragMarked.clear();
    } else return; // 失焦或换局后到达的旧松键事件

    const index = renderer.indexFromTarget(event.target);
    if (!blocked()) {
      if (chordIndex !== null && !chordDone && index === chordIndex) {
        chordDone = true;
        chordAt(chordIndex);
      } else if (pressedIndex !== null && index === pressedIndex && event.button === 0) {
        openAt(pressedIndex);
      }
    }
    // 双键快速开格只执行一次，另一键释放前不再开始开格或标记手势。
    if (blocked() || (!leftDown && !rightDown && !middleDown)) resetPress();
    else syncFace();
  }

  function handleMouseMove(event) {
    if (!leftDown && !rightDown && !middleDown) return;
    const held = (leftDown ? 1 : 0) | (rightDown ? 2 : 0) | (middleDown ? 4 : 0);
    if (blocked() || (event.buttons & held) !== held) {
      // 鼠标在窗口外松开时，浏览器可能没有收到 mouseup。
      resetPress();
      return;
    }
    const index = renderer.indexFromTarget(event.target);
    if (index === null || chordDone) return;
    if (chordIndex !== null) {
      // 轻微移动仍落在原数字格时保留预览。离开数字时不能把该手势变成普通开格。
      if (index === chordIndex && !chordPreview) pressChord(index);
      else if (index !== chordIndex && chordPreview) {
        chordPreview = false;
        renderer.clearPressed();
      }
      return;
    }
    const cell = cellAt(index);
    if (rightDown && !leftDown) {
      if (rightDragMarked.has(index)) return;
      rightDragMarked.add(index);
      if (cell && !cell.open) markAt(index);
    } else if (leftDown && !rightDown) {
      if (cell && !cell.open && cell.mark !== MARK.FLAG) {
        if (index !== pressedIndex) pressSingle(index);
      } else {
        clearPress();
      }
    }
  }

  function handleDoubleClick(event) {
    const index = renderer.indexFromTarget(event.target);
    if (index === null || blocked() || event.button !== 0) return;
    const cell = cellAt(index);
    if (cell && cell.open && cell.adjacent > 0) chordAt(index);
    syncFace();
  }

  function handleContextMenu(event) {
    event.preventDefault();
    event.stopPropagation();
  }

  function setCursor(index) {
    renderer.setCursor(index);
    renderer.getCellElement(index)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  function moveCursor(dx, dy) {
    const { rows, cols } = engine.state;
    const current = renderer.getCursor();
    if (current === null) return setCursor(0);
    const row = Math.floor(current / cols) + dy;
    const col = current % cols + dx;
    if (row < 0 || row >= rows || col < 0 || col >= cols) return;
    setCursor(row * cols + col);
  }

  function activateCursor() {
    const cursor = renderer.getCursor();
    if (cursor === null || engine.isLocked()) return;
    const cell = cellAt(cursor);
    if (!cell) return;
    if (cell.open) {
      if (cell.adjacent > 0) chordAt(cursor);
    } else {
      openAt(cursor);
    }
    syncFace();
  }

  function handleKeyDown(event) {
    // 终局后棋盘完全锁定：方向键光标也不再移动
    if (blocked() || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.repeat && [' ', 'Enter', 'f', 'F'].includes(event.key)) {
      event.preventDefault();
      return;
    }
    const cols = engine.state.cols;
    switch (event.key) {
      case 'ArrowLeft':
        moveCursor(-1, 0);
        break;
      case 'ArrowRight':
        moveCursor(1, 0);
        break;
      case 'ArrowUp':
        moveCursor(0, -1);
        break;
      case 'ArrowDown':
        moveCursor(0, 1);
        break;
      case 'Home':
        setCursor(0);
        break;
      case 'End':
        setCursor(engine.state.rows * cols - 1);
        break;
      case ' ':
      case 'Enter':
        activateCursor();
        break;
      case 'f':
      case 'F': {
        const cursor = renderer.getCursor();
        if (cursor !== null && !engine.isLocked()) markAt(cursor);
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  }

  function handleDocumentMouseUp(event) {
    if ((leftDown || rightDown || middleDown) && !board.contains(event.target)) resetPress();
  }

  function handleVisibilityChange() {
    if (doc.hidden) resetPress();
  }

  function resetPress() {
    clearPress();
    leftDown = false;
    rightDown = false;
    middleDown = false;
    rightDragMarked.clear();
    syncFace();
  }

  board.addEventListener('mousedown', handleMouseDown);
  board.addEventListener('mousemove', handleMouseMove);
  board.addEventListener('mouseup', handleMouseUp);
  board.addEventListener('dblclick', handleDoubleClick);
  board.addEventListener('contextmenu', handleContextMenu);
  board.addEventListener('keydown', handleKeyDown);
  doc.addEventListener('mouseup', handleDocumentMouseUp);
  doc.addEventListener('visibilitychange', handleVisibilityChange);
  board.addEventListener('pointercancel', resetPress);
  view?.addEventListener('blur', resetPress);

  return {
    destroy() {
      board.removeEventListener('mousedown', handleMouseDown);
      board.removeEventListener('mousemove', handleMouseMove);
      board.removeEventListener('mouseup', handleMouseUp);
      board.removeEventListener('dblclick', handleDoubleClick);
      board.removeEventListener('contextmenu', handleContextMenu);
      board.removeEventListener('keydown', handleKeyDown);
      doc.removeEventListener('mouseup', handleDocumentMouseUp);
      doc.removeEventListener('visibilitychange', handleVisibilityChange);
      board.removeEventListener('pointercancel', resetPress);
      view?.removeEventListener('blur', resetPress);
    },
    syncFace,
    resetPress,
    /** 供测试与外部程序化调用：模拟一次完整左键点击。 */
    simulateClick(index) {
      openAt(index);
      syncFace();
    },
  };
}
