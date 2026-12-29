import { createBoard, neighborIndexes, placeMines } from './boardGenerator.js';
import { CUSTOM_LIMITS, GAME_STATUS, MARK } from './config.js';
import { revealAt } from './reveal.js';

function neighborhoods(rows, cols) {
  return Array.from({ length: rows * cols }, (_, i) => neighborIndexes(i, rows, cols));
}

// 旗子可能插错。只有从已开数字推导出的雷，才可从下一轮的约束里扣除。
// 提示与验盘共用此推理过程。这里不能读取 cell.mine 或未开格的数字。
function infer({ board, cols, mines }, near, proven, explain) {
  const groups = [];
  const safe = [];
  const bombs = [];
  const result = { safe, bombs, hint: null };
  const at = (i) => `第${Math.floor(i / cols) + 1}行第${i % cols + 1}列`;

  function conclude(cells, isMine, reason) {
    for (const index of cells) {
      if (isMine) bombs.push(index);
      else safe.push(index);
      if (!explain || result.hint?.kind === 'safe') continue;
      if (isMine && (result.hint || board[index].mark === MARK.FLAG)) continue;
      const undo = board[index].mark === MARK.FLAG ? '请先移除这面误插的旗。' : '';
      result.hint = { index, kind: isMine ? 'mine' : 'safe', reason: reason() + undo };
    }
  }

  let remaining = 0;
  for (let i = 0; i < board.length; i++) {
    if (!board[i].open) {
      if (!proven.has(i)) remaining++;
      continue;
    }
    const cells = [];
    let count = board[i].adjacent;
    for (const n of near[i]) {
      if (proven.has(n)) count--;
      else if (!board[n].open) cells.push(n);
    }
    if (cells.length === 0) continue;
    if (count === 0) {
      conclude(cells, false, () => {
        if (!board[i].adjacent) return `${at(i)}周围没有雷，相邻格都安全。`;
        const positions = near[i].filter((n) => proven.has(n)).map(at);
        const detail = positions.length <= 3 ? `（${positions.join('、')}）` : '';
        return `${at(i)}周围的 ${positions.length} 颗雷已确定${detail}，其余相邻格都安全。`;
      });
    } else if (count === cells.length) {
      conclude(cells, true, () => `${at(i)}周围还差 ${count} 颗雷，只剩 ${count} 个未定格，全部是雷。`);
    } else {
      groups.push({ index: i, cells, count });
    }
  }
  if (safe.length || bombs.length || remaining === 0) return result;

  const left = mines - proven.size;
  // 把整盘看作另一个区域。若一个数字已覆盖全部余雷，区域外就都是安全格。
  if (left === 0 || left === remaining) {
    const unknown = board.flatMap((c, i) => (!c.open && !proven.has(i) ? [i] : []));
    conclude(unknown, left > 0, () => left === 0
      ? '全盘的地雷都已推定，其余格子都安全。'
      : `全盘只剩 ${left} 个未定格，正好还有 ${left} 颗雷。`);
    return result;
  }
  for (const { index, cells, count } of groups) {
    if (remaining <= cells.length) continue;
    const outside = remaining - cells.length;
    const bombsOutside = left - count;
    if (bombsOutside !== 0 && bombsOutside !== outside) continue;
    const unknown = board.flatMap((c, i) => (!c.open && !proven.has(i) && !cells.includes(i) ? [i] : []));
    conclude(unknown, bombsOutside > 0, () => bombsOutside === 0
      ? `${at(index)}周围包含全部 ${left} 颗余雷，外围格子都安全。`
      : `扣除${at(index)}周围的 ${count} 颗雷，外围剩 ${outside} 格、${outside} 颗雷。`);
    return result;
  }

  // 子集法及其重叠推广。A 比 B 多 k 颗雷且 A 独有 k 格时，
  // A 独有格全是雷，B 独有格全安全。只比较共享未定格的两组。
  const owners = new Map();
  for (const group of groups) {
    for (const cell of group.cells) {
      const others = owners.get(cell) ?? [];
      for (const other of others) {
        const a = group.count >= other.count ? group : other;
        const b = a === group ? other : group;
        if (a.cells.find((n) => b.cells.includes(n)) !== cell) continue;
        const diff = a.count - b.count;
        const onlyA = a.cells.filter((n) => !b.cells.includes(n));
        const onlyB = b.cells.filter((n) => !a.cells.includes(n));
        if (diff === onlyA.length || (diff === 0 && !onlyB.length)) {
          const reason = () => diff === 0
            ? `${at(a.index)}和${at(b.index)}的未定范围一大一小，余雷都为 ${a.count}，多出的格子安全。`
            : `${at(a.index)}比${at(b.index)}多 ${diff} 颗余雷，恰好有 ${diff} 格只邻接前者，所以这些格子是雷，后者独有的格子安全。`;
          conclude(onlyA, diff > 0, reason);
          conclude(onlyB, false, reason);
        }
      }
      others.push(group);
      owners.set(cell, others);
    }
  }
  return result;
}

/** 仅使用公开线索。优先提示安全格，没有足够证据时不建议猜测。 */
export function findHint(state) {
  const { board, rows, cols, status } = state;
  if (status === GAME_STATUS.WON || status === GAME_STATUS.LOST || !board.some((c) => c.open)) return null;
  const near = neighborhoods(rows, cols);
  const proven = new Set();
  let mineHint = null;
  for (;;) {
    const { safe, bombs, hint } = infer(state, near, proven, true);
    if (safe.length) return hint;
    mineHint ??= hint;
    if (!bombs.length) return mineHint;
    for (const i of bombs) proven.add(i);
  }
}

function clearByLogic(state, near, safeIndex) {
  const { board, mines } = state;
  const proven = new Set();
  let opened = revealAt(state, safeIndex).opened.length;
  while (opened < board.length - mines) {
    const { safe, bombs } = infer(state, near, proven, false);
    if (!safe.length && !bombs.length) return false;
    for (const i of bombs) proven.add(i);
    for (const i of safe) {
      if (board[i].open) continue;
      const step = revealAt(state, i);
      if (!step.opened.length) return false;
      opened += step.opened.length;
    }
  }
  return true;
}

/** 只有实际通过推理全开的棋盘才会返回。用尽尝试次数返回 null。 */
export function generateSolvable({ rows, cols, mines, safeIndex, rng = Math.random, maxAttempts = 256 }) {
  const total = rows * cols;
  if (![rows, cols, mines, safeIndex, maxAttempts].every(Number.isInteger)
    || rows < 1 || rows > CUSTOM_LIMITS.maxRows || cols < 1 || cols > CUSTOM_LIMITS.maxCols
    || mines < 1 || safeIndex < 0 || safeIndex >= total || maxAttempts < 1) return null;
  const near = neighborhoods(rows, cols);
  if (mines > total - near[safeIndex].length - 1) return null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const board = createBoard(rows, cols);
    placeMines({ board, rows, cols, mines, safeIndex, rng });
    if (clearByLogic({ board, rows, cols, mines }, near, safeIndex)) {
      return board.flatMap((cell, i) => cell.mine ? [i] : []);
    }
  }
  return null;
}
