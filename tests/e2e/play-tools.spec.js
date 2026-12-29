import { expect, test } from '@playwright/test';

const cell = (page, index) => page.locator('#board .cell').nth(index);

async function read(page, key) {
  return page.evaluate((key) => {
    const value = JSON.parse(localStorage.getItem('classic-minesweeper:' + key));
    return value?.v === 1 ? value.data : null;
  }, key);
}

async function command(page, id) {
  await page.locator('[data-menu="game"] .menu__button').click();
  await page.locator(`[data-item="${id}"]`).click();
}

async function start(page, timeout = 5000) {
  await cell(page, 40).click();
  await expect.poll(async () => (await read(page, 'active'))?.firstIndex, { timeout }).toBe(40);
  return read(page, 'active');
}

async function load(page, random) {
  // 固定普通模式的首盘，避免碰巧首开即胜。无猜模式使用独立 Worker 的随机源。
  await page.addInitScript((constant) => {
    Math.random = () => constant;
  }, random);
  await page.goto('/');
  await expect(page.locator('#board .cell')).toHaveCount(81);
}

test.beforeEach(async ({ page }) => load(page, 0.173));

test('插旗后刷新自动续局，恢复时遮住棋盘，暂停和继续不改变布局', async ({ page }) => {
  const first = await start(page);
  const flag = first.mineIndexes[0];
  await cell(page, flag).click({ button: 'right' });
  await expect(cell(page, flag)).toHaveClass(/cell--flag/);
  // 不等待定时存盘，直接刷新验证离开页面时能保留最后一次操作。
  await page.reload();
  const cover = page.locator('#boardCover');
  await expect(cover).toBeVisible();
  await expect(page.locator('#board')).toHaveClass(/concealed/);
  await page.keyboard.press('p');
  await expect(cover).toBeHidden();
  await expect(cell(page, flag)).toHaveClass(/cell--flag/);
  await expect(cell(page, 40)).toHaveClass(/cell--open/);
  await page.locator('#pauseToggle').click();
  await expect(cover).toBeVisible();
  await page.keyboard.press('p');
  await expect(cover).toBeHidden();
  const active = await read(page, 'active');
  expect(active.mineIndexes).toEqual(first.mineIndexes);
  expect(active.actions.map((a) => a.type)).toEqual(['open', 'mark']);
  expect(active.elapsedMs).toBeGreaterThanOrEqual(first.elapsedMs);
  await page.keyboard.press('F2');
  await expect(page.locator('#board .cell--open')).toHaveCount(0);
  await page.reload();
  await expect(cover).toBeHidden();
  await expect(page.locator('#board .cell--closed')).toHaveCount(81);
  await expect(page.locator('#board .cell--flag')).toHaveCount(0);
});

test('原局重玩固定首格与雷区，清空上局标记，练习局不重复计成绩', async ({ page }) => {
  const first = await start(page);
  await cell(page, first.mineIndexes[1]).click({ button: 'right' });
  await cell(page, first.mineIndexes[0]).click();
  await expect.poll(async () => (await read(page, 'records'))?.stats.lost).toBe(1);
  await page.keyboard.press('Control+r');
  await expect.poll(async () => (await read(page, 'active'))?.practice).toBe(true);
  const retry = await read(page, 'active');
  expect(retry.firstIndex).toBe(first.firstIndex);
  expect(retry.mineIndexes).toEqual(first.mineIndexes);
  await expect(page.locator('#board .cell--flag')).toHaveCount(0);
  await expect(cell(page, 40)).toHaveClass(/cell--open/);
  await cell(page, first.mineIndexes[0]).click();
  await expect(page.locator('#board .cell--exploded')).toHaveCount(1);
  await page.reload();
  expect((await read(page, 'records')).stats.played).toBe(1);
});

test('终局回放可逐步前进、倒退、拖到结尾并播放，成绩不重复写入', async ({ page }) => {
  const first = await start(page);
  await cell(page, first.mineIndexes[1]).click({ button: 'right' });
  await cell(page, first.mineIndexes[0]).click();
  await expect.poll(async () => (await read(page, 'lastReplay'))?.status).toBe('lost');
  await expect.poll(async () => (await read(page, 'records'))?.stats.played).toBe(1);
  await page.reload();
  await command(page, 'game.replay');
  const replay = page.locator('.replay-board');
  const controls = page.locator('.replay-controls');
  await expect(replay.locator('.cell--closed')).toHaveCount(81);
  await controls.getByText('下一步').click();
  await expect(replay.locator('.cell--open')).not.toHaveCount(0);
  await controls.getByText('下一步').click();
  await expect(replay.locator('.cell--flag')).toHaveCount(1);
  await controls.getByText('上一步').click();
  await expect(replay.locator('.cell--flag')).toHaveCount(0);
  await page.locator('.replay-slider').press('End');
  await expect(page.locator('.replay-caption')).toContainText('触雷');
  await expect(replay.locator('.cell--exploded')).toHaveCount(1);
  await controls.getByText('播放').click();
  await expect(page.locator('.replay-controls')).toContainText('暂停');
  await expect(page.locator('.replay-caption')).toContainText('3/3');
  await page.keyboard.press('Escape');
  await expect(replay).toHaveCount(0);
  expect((await read(page, 'records')).stats.played).toBe(1);
});

test('无猜模式由首点生成，周围九宫格安全，状态栏显示模式', async ({ page }) => {
  await command(page, 'game.noGuess');
  const active = await start(page, 8000);
  expect(active.verified).toBe(true);
  await expect(page.locator('#boardCover')).toBeHidden();
  await expect(page.locator('#statusText')).toContainText('无猜');
  for (const index of [30, 31, 32, 39, 40, 41, 48, 49, 50]) {
    await expect(cell(page, index)).toHaveClass(/cell--open/);
  }
});

test('H 给出有依据的提示，不替玩家开格或插旗', async ({ page }) => {
  const initial = await start(page);
  const opened = await page.locator('#board .cell--open').count();
  await page.keyboard.press('h');
  const hint = page.locator('#board .hint-target');
  await expect(hint).toHaveCount(1);
  await expect(hint).toHaveAttribute('title', /安全/);
  await expect.poll(async () => (await read(page, 'active'))?.practice).toBe(true);
  const index = Number(await hint.getAttribute('data-index'));
  expect(initial.mineIndexes).not.toContain(index);
  await expect(page.locator('#board .cell--open')).toHaveCount(opened);
  await expect(page.locator('#board .cell--flag')).toHaveCount(0);
  await page.keyboard.press('F2');
  await expect(hint).toHaveCount(0);
});

test('收藏自定义棋盘，刷新后可直接开局、去重和移除', async ({ page }) => {
  await command(page, 'difficulty.custom');
  await page.locator('#custom-rows').fill('8');
  await page.locator('#custom-cols').fill('14');
  await page.locator('#custom-mines').fill('18');
  await page.getByRole('button', { name: '开始游戏' }).click();
  await command(page, 'game.favorites');
  const add = page.getByRole('button', { name: '收藏当前难度' });
  await add.click();
  await expect(add).toBeDisabled();
  await page.keyboard.press('Escape');
  await command(page, 'difficulty.beginner');
  await page.reload();
  await expect(page.locator('#board .cell')).toHaveCount(81);
  await command(page, 'game.favorites');
  await page.getByRole('button', { name: '14 × 8 · 18 雷', exact: true }).click();
  await expect(page.locator('#board .cell')).toHaveCount(112);
  await expect(page.locator('#mineCounter')).toHaveAttribute('data-value', '018');
  await command(page, 'game.favorites');
  await page.getByRole('button', { name: /^移除/ }).click();
  await expect(page.locator('.favorite-row')).toHaveCount(0);
  await expect(add).toBeEnabled();
});

test('先开两个标签页，A 获胜后 B 失败，刷新仍保留两局、最佳成绩和成就', async ({ page, context }) => {
  const other = await context.newPage();
  await load(other, 0.41);
  await page.bringToFront();
  const first = await start(page);
  for (let i = 0; i < 81; i++) {
    if (!first.mineIndexes.includes(i) && await cell(page, i).evaluate(el => el.classList.contains('cell--closed'))) {
      await cell(page, i).click();
    }
  }
  await expect.poll(async () => (await read(page, 'records'))?.stats.won).toBe(1);
  await expect.poll(async () => (await read(page, 'achievements'))?.unlocked.first_win).toBeTruthy();
  await other.bringToFront();
  const second = await start(other);
  await cell(other, second.mineIndexes[0]).click();
  await expect.poll(async () => (await read(other, 'records'))?.stats.lost).toBe(1);
  await expect.poll(async () => (await read(other, 'achievements'))?.progress.games).toBe(2);
  await other.reload();
  const records = await read(other, 'records');
  expect(records.stats).toMatchObject({ played: 2, won: 1, lost: 1 });
  expect(records.best.beginner).toBeTruthy();
  expect(records.history).toHaveLength(2);
  expect((await read(other, 'achievements')).unlocked.first_win).toBeTruthy();
});

test('同一盘被新标签页恢复后，旧标签不能重复计分或覆盖它', async ({ page, context }) => {
  const first = await start(page);
  const latest = await context.newPage();
  await load(latest, 0.41);
  await expect(latest.locator('#boardCover')).toBeVisible();
  const claim = await read(latest, 'active');
  expect(claim.owner).not.toBe(first.owner);
  await page.bringToFront();
  await cell(page, first.mineIndexes[0]).click();
  await expect(page.locator('#board .cell--exploded')).toHaveCount(1);
  expect((await read(page, 'active')).owner).toBe(claim.owner);
  expect(await read(page, 'records')).toBeNull();
  await latest.bringToFront();
  await latest.keyboard.press('p');
  await cell(latest, first.mineIndexes[0]).click();
  await expect.poll(async () => (await read(latest, 'records'))?.stats.played).toBe(1);
  expect(await read(page, 'active')).toBeNull();
});
