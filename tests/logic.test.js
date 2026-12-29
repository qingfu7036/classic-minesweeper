import { describe, expect, it } from 'vitest';
import { findHint, generateSolvable } from '../src/game/logic.js';
import { DIFFICULTIES, MARK } from '../src/game/config.js';
import { neighborIndexes } from '../src/game/boardGenerator.js';
import { revealAt } from '../src/game/reveal.js';
import { makeState, seededRng } from './helpers.js';

function position(rows, cols, mines, opened) {
  const state = makeState(rows, cols, mines);
  for (const i of opened) state.board[i].open = true;
  return state;
}

describe('推理提示', () => {
  it('左右各一种可能时不猜，也不信任玩家插的旗', () => {
    for (const mine of [0, 2]) {
      const state = position(1, 3, [mine], [1]);
      state.board[2].mark = MARK.FLAG;
      expect(findHint(state)).toBeNull();
    }
  });

  it('识别误插旗，先提示可开的安全格', () => {
    const state = position(2, 3, [2], [0]);
    state.board[1].mark = MARK.FLAG;
    const before = structuredClone(state);
    expect(findHint(state)).toMatchObject({ index: 1, kind: 'safe', reason: expect.stringContaining('误插') });
    expect(state).toEqual(before);
  });

  it('未开格的雷位和数字完全不参与推理', () => {
    const state = position(2, 4, [4, 7], [0, 1]);
    for (const cell of state.board) {
      const hidden = { get() { throw new Error('读取了隐藏信息'); } };
      Object.defineProperty(cell, 'mine', hidden);
      if (!cell.open) Object.defineProperty(cell, 'adjacent', hidden);
    }
    // 左上角覆盖的两格与相邻数字覆盖的四格都只含一雷，差集安全。
    expect(findHint(state)).toMatchObject({ kind: 'safe', index: 2, reason: expect.stringContaining('范围') });
  });

  it('先推定雷，再用该结论找出安全格', () => {
    const state = position(2, 4, [4, 6, 7], [0, 1, 2]);
    expect(findHint(state)).toMatchObject({ kind: 'safe', index: 5 });
  });

  it('本地数字覆盖所有剩余地雷时提示区域外的格子', () => {
    expect(findHint(position(1, 5, [0], [1]))).toMatchObject({ kind: 'safe', index: 3 });
  });

  it('可提示确定的雷，不重复提示已正确标记的雷', () => {
    const state = position(1, 5, [1, 3], [0]);
    expect(findHint(state)).toMatchObject({ kind: 'mine', index: 1 });
    state.board[1].mark = MARK.FLAG;
    expect(findHint(state)).toBeNull();
  });

  it('所有 2×4 布局的每个安全开格子集都不会得到错误提示', () => {
    const indexes = Array.from({ length: 8 }, (_, i) => i);
    let checked = 0;
    for (let mask = 1; mask < 255; mask++) {
      const state = makeState(2, 4, indexes.filter((i) => mask & (1 << i)));
      const safe = 255 ^ mask;
      for (let shown = (safe - 1) & safe; shown; shown = (shown - 1) & safe) {
        for (const i of indexes) state.board[i].open = Boolean(shown & (1 << i));
        const hint = findHint(state);
        if (!hint) continue;
        const target = state.board[hint.index];
        if (target.open || target.mine !== (hint.kind === 'mine')) {
          throw new Error(JSON.stringify({ mask, shown, hint }));
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('无猜布雷', () => {
  it.each(Object.values(DIFFICULTIES))('$label 从首点只靠公开提示就能通关', ({ rows, cols, mines }) => {
    const safeIndex = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
    const layout = generateSolvable({ rows, cols, mines, safeIndex, rng: seededRng(19) });
    expect(layout).toHaveLength(mines);
    expect(new Set(layout).size).toBe(mines);
    const state = makeState(rows, cols, layout);
    for (const i of [safeIndex, ...neighborIndexes(safeIndex, rows, cols)]) {
      expect(state.board[i].mine).toBe(false);
    }
    let remaining = rows * cols - mines - revealAt(state, safeIndex).opened.length;
    while (remaining > 0) {
      const hint = findHint(state);
      expect(hint?.kind).toBe('safe');
      const { opened } = revealAt(state, hint.index);
      expect(opened.length).toBeGreaterThan(0);
      remaining -= opened.length;
    }
    expect(remaining).toBe(0);
  });

  it('尝试次数耗尽后不使用未经验证的棋盘', () => {
    const args = { rows: 9, cols: 9, mines: 10, safeIndex: 0 };
    expect(generateSolvable({ ...args, maxAttempts: 0 })).toBeNull();
    expect(generateSolvable({ ...args, maxAttempts: 1, rng: seededRng(4) })).toBeNull();
    expect(generateSolvable({ ...args, safeIndex: -1 })).toBeNull();
    expect(generateSolvable({ ...args, mines: 80 })).toBeNull();
  });
});
