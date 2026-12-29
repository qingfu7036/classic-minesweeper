import { describe, expect, it } from 'vitest';
import { createGameEngine, GAME_EVENT, replayFrame } from '../src/game/gameEngine.js';
import { createClock, seededRng } from './helpers.js';

function create(seed = 1) {
  const clock = createClock();
  const game = createGameEngine({ now: clock.now, rng: seededRng(seed) });
  return { game, clock };
}

function finishSafely(game) {
  game.state.board.forEach((cell, index) => {
    if (!cell.mine && !cell.open) game.open(index);
  });
}

describe('计时和断点续局', () => {
  it('暂停时禁止改动，累计时间不含暂停与离线时间', () => {
    const { game, clock } = create();
    expect(game.pause()).toBe(false);
    game.open(40);
    clock.advance(2100);
    expect(game.pause()).toBe(true);
    const frozen = game.snapshot();
    clock.advance(90_000);
    expect(game.pause()).toBe(false);
    expect(game.isLocked()).toBe(true);
    expect(game.mark(0).status).toBe('locked');
    expect(game.chord(31).status).toBe('locked');
    expect(game.open(21).status).toBe('locked');
    expect(game.snapshot()).toEqual(frozen);
    expect(game.resume()).toBe(true);
    expect(game.resume()).toBe(false);
    clock.advance(260);
    const saved = JSON.parse(JSON.stringify(game.snapshot()));
    const other = create(77);
    other.clock.advance(3600_000);
    const events = [];
    other.game.subscribe(({ type }) => events.push(type));
    expect(other.game.restore(saved)).toBe(true);
    expect(events).toEqual([GAME_EVENT.NEW, GAME_EVENT.STATE]);
    expect(other.game.paused).toBe(true);
    expect(other.game.state.board).toEqual(game.state.board);
    other.clock.advance(1650);
    expect(other.game.getElapsedMs()).toBe(2360);
    other.game.resume();
    other.clock.advance(30);
    other.game.open(saved.mineIndexes[0]);
    expect(other.game.getElapsedMs()).toBe(2390);
    expect(other.game.pause()).toBe(false);
    expect(other.game.restore(other.game.snapshot())).toBe(false);
    expect(events.filter((e) => e === GAME_EVENT.FINISHED)).toHaveLength(1);
  });

  it('首点前插旗和中途切换问号设置可恢复，快照是独立副本', () => {
    const { game } = create();
    game.mark(21);
    game.mark(21);
    game.mark(30);
    const ready = game.snapshot();
    const other = create();
    expect(other.game.restore(ready)).toBe(true);
    expect(other.game.paused).toBe(false);
    expect(other.game.state.board).toEqual(game.state.board);
    game.open(40);
    game.setOptions({ allowQuestion: false });
    game.mark(30);
    game.mark(21);
    game.setPractice();
    const saved = game.snapshot();
    expect(other.game.restore(saved)).toBe(true);
    expect(other.game.state.board).toEqual(game.state.board);
    expect(other.game.state.misflags).toBe(game.state.misflags);
    expect(other.game.state.practice).toBe(true);
    expect(other.game.getOptions().allowQuestion).toBe(true);
    saved.actions[0].index = 42;
    saved.mineIndexes[0] = -1;
    saved.config.rows = -1;
    expect(other.game.snapshot()).toEqual({ ...game.snapshot(), paused: true });
  });

  it('无效布局和损坏的历史不能部分覆写正在玩的局', () => {
    const { game, clock } = create();
    for (const layout of [[0], new Array(10).fill(0), [0, 1, 2, 3, 4, 5, 6, 7, 8, 31]]) {
      expect(game.open(40, layout).status).toBe('ignored');
      expect(game.state.minesPlaced).toBe(false);
      expect(game.snapshot().actions).toEqual([]);
    }
    game.open(40);
    clock.advance(100);
    game.mark(21);
    const original = game.snapshot();
    const broken = [
      null, {}, { version: 2 }, { firstIndex: 41 }, { firstIndex: -1 }, { elapsedMs: 99 },
      { paused: 1 }, { config: { ...original.config, cols: 5 } },
      { config: { ...original.config, id: 'custom', custom: true, rows: 99999 } },
      { mineIndexes: new Array(10).fill(22) }, { mineIndexes: [40, ...original.mineIndexes.slice(1)] },
      { actions: [{ type: 'open', index: 40, at: 1 }] },
      { actions: [...original.actions, original.actions[0]] },
      { actions: [...original.actions, { type: 'open', index: 40, at: 100 }] },
      { actions: [...original.actions, { type: 'open', index: -1, at: 100 }] },
      { actions: [...original.actions, { type: 'random', index: 6, at: 100 }] },
      { actions: Array(50_001) },
    ];
    for (const change of broken) {
      const invalid = change === null || Object.keys(change).length === 0 ? change : { ...original, ...change };
      expect(game.restore(invalid)).toBe(false);
      expect(game.replay(invalid)).toBe(false);
      expect(replayFrame(invalid)).toBeNull();
      expect(game.snapshot()).toEqual(original);
    }
  });
});

describe('原局重玩和逐步回放', () => {
  it('自动开原首格，布局不变，计时、标记与失误清零，重开才生成新盘', () => {
    const { game, clock } = create();
    game.open(40);
    const initial = structuredClone(game.state.board);
    clock.advance(1400);
    game.mark(21);
    game.open(22);
    const saved = game.snapshot();
    expect(saved.status).toBe('lost');
    const events = [];
    game.subscribe(({ type }) => events.push(type));
    expect(game.replay(saved)).toBe(true);
    expect(game.state.board).toEqual(initial);
    expect(game.state.firstIndex).toBe(40);
    expect(game.state.misflags).toBe(0);
    expect(game.state.practice).toBe(true);
    expect(game.getElapsedMs()).toBe(0);
    expect(events).toEqual([GAME_EVENT.NEW, GAME_EVENT.STATE]);
    expect(game.snapshot().actions).toEqual([{ type: 'open', index: 40, at: 0 }]);
    game.reset();
    expect(game.state.practice).toBe(false);
    expect(game.snapshot().mineIndexes).toEqual([]);
    expect(game.replay(game.snapshot())).toBe(false);
  });

  it('逆序查看快速开格失败，不读取未来操作，不干扰进行中的游戏', () => {
    const { game, clock } = create();
    game.open(40);
    clock.advance(1000);
    game.mark(21);
    clock.advance(500);
    expect(game.chord(31).status).toBe('lost');
    const original = game.snapshot();
    const last = replayFrame(original, 3);
    expect(last.status).toBe('lost');
    expect(last.elapsedMs).toBe(1500);
    expect(last.board).toEqual(game.state.board);
    const mid = replayFrame(original, 2);
    expect(mid.elapsedMs).toBe(1000);
    expect(mid.status).toBe('playing');
    expect(mid.flags).toBe(1);
    expect(replayFrame(original, 1).flags).toBe(0);
    expect(replayFrame(original, 0).openedSafe).toBe(0);
    expect(replayFrame(original, -1)).toBeNull();
    expect(replayFrame(original, 4)).toBeNull();
    expect(game.snapshot()).toEqual(original);
  });

  it('手动插完所有旗仍触发锁定通知，所有关键回调均含最新操作', () => {
    const { game } = create();
    const changes = [];
    game.subscribe((event) => changes.push([event, game.snapshot()]));
    game.open(40);
    for (const i of game.snapshot().mineIndexes) {
      game.mark(i);
      expect(changes.at(-1)[1].actions.at(-1)).toMatchObject({ type: 'mark', index: i, mark: 'flag' });
    }
    expect(game.chord(31).status).toBe('opened');
    finishSafely(game);
    expect(game.status).toBe('won');
    expect(changes.at(-3)[0]).toMatchObject({ type: GAME_EVENT.CELLS, indexes: [], reason: 'win' });
    expect(changes.at(-2)[1]).toEqual(game.snapshot());
    expect(changes.at(-1)[1]).toEqual(game.snapshot());
    expect(replayFrame(game.snapshot()).board).toEqual(game.state.board);
  });

  it('首开即胜时，重玩和回放均不会重复计成绩', () => {
    const { game } = create();
    const events = [];
    game.subscribe(({ type }) => events.push(type));
    game.newGame({ rows: 5, cols: 5, mines: 16 });
    expect(game.open(12).status).toBe('won');
    const saved = game.snapshot();
    expect(replayFrame(saved).status).toBe('won');
    expect(game.replay(saved)).toBe(true);
    expect(game.status).toBe('won');
    expect(game.state.practice).toBe(true);
    expect(events.filter((e) => e === GAME_EVENT.FINISHED)).toHaveLength(1);
  });
});
