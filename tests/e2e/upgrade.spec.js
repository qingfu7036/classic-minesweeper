import { expect, test } from '@playwright/test';

const cell = (page, index) => page.locator('#board .cell').nth(index);
const menu = (page, id) => page.locator(`[data-menu="${id}"] .menu__button`);

async function start(page, { desktop = false } = {}) {
  await page.addInitScript((isDesktop) => {
    // 固定洗牌，初级首开 40 后，数字 30 邻接雷 38 和安全格 20。
    Math.random = () => 0.25;
    localStorage.setItem('classic-minesweeper:settings', JSON.stringify({ v: 1, data: { soundEnabled: false } }));
    if (isDesktop) window.desktop = { isDesktop: true, fitWindow: async () => true };
  }, desktop);
  await page.goto('/');
  await expect(page.locator('#board .cell')).toHaveCount(81);
}

async function point(page, index) {
  const rect = await cell(page, index).boundingBox();
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

async function custom(page) {
  await menu(page, 'game').click();
  await page.locator('[data-item="difficulty.custom"]').click();
  await expect(page.locator('#custom-rows')).toBeVisible();
}

test('在 1 旁插错旗，单独右击数字也不会误开雷', async ({ page }) => {
  await start(page);
  await cell(page, 40).click();
  await expect(cell(page, 30)).toHaveText('1');
  await cell(page, 20).click({ button: 'right' });
  await expect(cell(page, 20)).toHaveClass(/cell--flag/);
  const count = await page.locator('.cell--open').count();
  await cell(page, 30).click({ button: 'right' });
  await expect(page.locator('.cell--open')).toHaveCount(count);
  await expect(page.locator('.cell--exploded')).toHaveCount(0);
  await expect(cell(page, 38)).toHaveClass(/cell--closed/);
});

test('数字格内移动 1 像素，松开左键仍可快速开格', async ({ page }) => {
  await start(page);
  await cell(page, 40).click();
  await cell(page, 38).click({ button: 'right' });
  await expect(cell(page, 20)).toHaveClass(/cell--closed/);
  const { x, y } = await point(page, 30);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 1, y);
  await page.mouse.up();
  await expect(cell(page, 20)).toHaveClass(/cell--open/);
  await expect(page.locator('.cell--exploded')).toHaveCount(0);
});

test('按住左键时按 F2，新局不继承旧的松键动作', async ({ page }) => {
  await start(page);
  await cell(page, 0).click({ button: 'right' });
  const { x, y } = await point(page, 40);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.keyboard.press('F2');
  await expect(page.locator('.cell--flag')).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('.cell--open')).toHaveCount(0);
  await expect(page.locator('#timeCounter')).toHaveAttribute('data-value', '000');
});

test('棋盘外松开右键后，再次经过同一格仍可标记', async ({ page }) => {
  await start(page);
  const [a, b, c] = await Promise.all([0, 1, 2].map((i) => point(page, i)));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(b.x, b.y);
  await page.mouse.move(b.x, b.y - 28);
  await page.mouse.up({ button: 'right' });
  await expect(cell(page, 1)).toHaveClass(/cell--flag/);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(b.x, b.y);
  await page.mouse.up({ button: 'right' });
  await expect(cell(page, 1)).toHaveClass(/cell--question/);
  await expect(page.locator('.cell--flag')).toHaveCount(2);
});

test('方向键在边缘不会换行或跳列', async ({ page }) => {
  await start(page);
  await page.locator('#board').focus();
  for (const [key, expected] of [['Home', 0], ['ArrowDown', 9], ['ArrowLeft', 9], ['ArrowRight', 10],
    ['ArrowUp', 1], ['ArrowUp', 1], ['End', 80], ['ArrowRight', 80], ['ArrowDown', 80]]) {
    await page.keyboard.press(key);
    await expect(cell(page, expected)).toHaveClass(/cell--cursor/);
  }
});

test('初级桌面窄窗的菜单与自定义按钮完整可见', async ({ page }) => {
  await page.setViewportSize({ width: 172, height: 284 });
  await start(page, { desktop: true });
  for (const id of ['game', 'settings', 'help']) {
    await menu(page, id).click();
    const popup = page.locator('.menu.is-open .menu__popup');
    const rect = await popup.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(172);
    expect(rect.y + rect.height).toBeLessThanOrEqual(284);
    await page.keyboard.press('Escape');
  }
  await custom(page);
  const frame = await page.locator('.dialog').boundingBox();
  for (const button of await page.locator('.dialog__footer .btn').all()) {
    const rect = await button.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(Math.max(0, frame.x));
    expect(rect.x + rect.width).toBeLessThanOrEqual(Math.min(172, frame.x + frame.width));
    expect(rect.y + rect.height).toBeLessThanOrEqual(284);
  }
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.locator('.dialog')).toHaveCount(0);
});

test('拒绝范围内的小数，不可静默取整', async ({ page }) => {
  await start(page);
  await custom(page);
  await page.locator('#custom-rows').fill('9.9');
  await page.locator('#custom-cols').fill('9.8');
  await page.locator('#custom-mines').fill('10.5');
  await page.getByRole('button', { name: '开始游戏' }).click();
  await expect(page.locator('.dialog')).toBeVisible();
  for (const field of ['rows', 'cols', 'mines']) {
    await expect(page.locator(`#custom-${field}-error`)).toContainText('整数');
  }
});

test('四位数余雷在插旗后同步更新显示和读屏标签', async ({ page }) => {
  await start(page);
  await custom(page);
  await page.locator('#custom-rows').fill('40');
  await page.locator('#custom-cols').fill('60');
  await page.locator('#custom-mines').fill('1200');
  await page.getByRole('button', { name: '开始游戏' }).click();
  const counter = page.locator('#mineCounter');
  await expect(counter).toHaveAttribute('data-value', '1200');
  await cell(page, 0).click({ button: 'right' });
  await expect(counter).toHaveAttribute('data-value', '1199');
  await expect(counter).toHaveAttribute('aria-label', '剩余地雷 1199');
});
