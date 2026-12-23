import { expect, test, type Page } from '@playwright/test';

const VI_ACCENTS =
  /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđĐ]/;

let errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1280, height: 800 });
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

const noSideScroll = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

async function openMenuItem(page: Page, id: string): Promise<void> {
  await page.locator('#btn-more').click();
  await page.locator(id).click();
}

async function openBoard(page: Page, pro = false): Promise<void> {
  await page.locator('#btn-toggle-sidebar').click();
  await expect(page.locator('#sidebar')).toBeVisible();
  if (pro) await page.locator('#btn-mode-toggle').click();
}

test('mở lên là thấy cảnh, không tràn ngang', async ({ page }) => {
  await page.goto('/?notour=1');
  const canvas = page.locator('#viewport canvas');
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  const box = await canvas.boundingBox();
  expect(box!.width).toBeGreaterThan(200);
  expect(box!.height).toBeGreaterThan(200);
  await expect(page.locator('#scene-name')).toHaveText('Hệ mặt trời thu nhỏ');
  await expect(page.locator('#say-line')).not.toBeEmpty();
  expect(await noSideScroll(page)).toBe(true);
});

test('người mới được chỉ từng việc, làm xong thì lần sau không chỉ nữa', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const say = page.locator('#say-line');
  await expect(say).toContainText('Kéo', { timeout: 15_000 });
  const first = await say.innerText();

  await page.mouse.move(700, 250);
  await page.mouse.down();
  await page.mouse.move(860, 290, { steps: 6 });
  await page.mouse.up();
  await expect(say).not.toHaveText(first);
  const second = await say.innerText();

  await page.locator('#time-wheel').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await expect(say).not.toHaveText(second);
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');

  await page.locator('.orb[data-hr="rocky"]').click();
  await page.mouse.move(820, 330);
  await page.mouse.down();
  await page.mouse.move(870, 300, { steps: 6 });
  await page.mouse.up();

  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('celestia_lab_tour_done_v1')))
    .not.toBeNull();
  await page.reload();
  await expect(page.locator('#scene-name')).not.toBeEmpty();
  await expect(say).not.toHaveText(first);
});

test('bánh xe thời gian: nhanh lên, đứng yên, quay ngược', async ({ page }) => {
  await page.goto('/?notour=1');
  const wheel = page.locator('#time-wheel');
  const play = page.locator('#btn-play');
  await expect(wheel).toHaveAttribute('aria-valuenow', '1');
  await wheel.focus();
  await page.keyboard.press('ArrowRight');
  await expect(wheel).toHaveAttribute('aria-valuenow', '2');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await expect(wheel).toHaveAttribute('aria-valuenow', '-0.5');
  await page.keyboard.press('Space');
  await expect(play).toHaveAttribute('data-playing', 'false');
  await page.keyboard.press('Space');
  await expect(play).toHaveAttribute('data-playing', 'true');
});

test('đổi cảnh từ danh sách, tên và lời dẫn đổi theo', async ({ page }) => {
  await page.goto('/?notour=1');
  await page.locator('#btn-programme').click();
  await expect(page.locator('#preset-list button')).toHaveCount(9);
  await page.locator('#preset-list button', { hasText: 'Hai hố đen nhập làm một' }).click();
  await expect(page.locator('#scene-name')).toHaveText('Hai hố đen nhập làm một');
  await expect(page.locator('#programme')).toBeHidden();
});

test('thả một vật vào cảnh, rồi lùi một bước', async ({ page }) => {
  await page.goto('/?notour=1');
  await openBoard(page);
  const bodies = page.locator('#body-list .body-select-btn');
  await expect(bodies.first()).toBeVisible({ timeout: 10_000 });
  const before = await bodies.count();
  await page.locator('#btn-close-sidebar').click();
  await page.locator('.orb[data-hr="rocky"]').click();
  await page.mouse.move(820, 330);
  await page.mouse.down();
  await page.mouse.move(870, 300, { steps: 6 });
  await page.mouse.up();
  await openBoard(page);
  await expect(bodies).toHaveCount(before + 1);
  await page.locator('#btn-undo').click();
  await expect(bodies).toHaveCount(before);
});

test('bàn máy: công cụ chuyên sâu chỉ hiện khi bật', async ({ page }) => {
  await page.goto('/?notour=1');
  const app = page.locator('#app');
  await openBoard(page);
  await expect(app).toHaveAttribute('data-workspace-mode', 'explorer');
  await expect(page.locator('#chk-relativity')).toBeHidden();
  await expect(page.locator('#energy-chart')).toBeHidden();
  await page.locator('#btn-mode-toggle').click();
  await expect(app).toHaveAttribute('data-workspace-mode', 'pro');
  await expect(page.locator('#chk-relativity')).toBeVisible();
  await expect(page.locator('#energy-chart')).toBeVisible();
  await page.locator('#btn-mode-toggle').click();
  await expect(page.locator('#chk-relativity')).toBeHidden();
});

test('tiếng Anh trọn vẹn, tìm nhanh ra đúng cảnh, đổi lại được', async ({ page }) => {
  await page.goto('/?notour=1');
  await openMenuItem(page, '#btn-lang-toggle');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#scene-name')).toHaveText('A small solar system');

  await page.keyboard.press('Control+k');
  await page.locator('#cmd-input').fill('LIGO');
  await expect(page.locator('#cmd-list')).toContainText('Two black holes become one');
  await page.keyboard.press('Escape');
  await expect(page.locator('#cmd-modal')).toBeHidden();

  await openMenuItem(page, '#btn-help');
  await expect(page.locator('#help-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#help-modal')).toBeHidden();

  await openBoard(page, true);
  await page.locator('#chk-relativity').click();
  await expect(page.locator('#toast')).not.toBeEmpty();
  // Quét cả chữ lẫn nhãn đọc màn hình, trừ tên ngôn ngữ kia
  const left = await page.evaluate(() => {
    const out: string[] = [];
    const walk = document.createTreeWalker(document.getElementById('app')!, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) out.push(walk.currentNode.textContent ?? '');
    document.querySelectorAll('#app *').forEach((el) => {
      for (const a of ['aria-label', 'title', 'placeholder']) out.push(el.getAttribute(a) ?? '');
    });
    return out.filter((s) => s.trim() && s.trim() !== 'Tiếng Việt');
  });
  expect(left.filter((s) => VI_ACCENTS.test(s))).toEqual([]);

  await page.locator('#btn-close-sidebar').click();
  await openMenuItem(page, '#btn-lang-toggle');
  await expect(page.locator('#scene-name')).toHaveText('Hệ mặt trời thu nhỏ');
});

test('chọn một hành tinh, xem trước đường bay, đẩy rồi lùi lại', async ({ page }) => {
  await page.goto('/?notour=1');
  await openBoard(page, true);
  await page.locator('#body-list .body-select-btn').nth(1).click();
  await expect(page.locator('#body-inspector')).toBeVisible();
  await expect(page.locator('#insp-kepler-box')).toBeVisible();
  const preview = page.locator('#insp-hohmann-preview');
  await preview.click();
  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#insp-hohmann-burn').click();
  await expect(page.locator('#btn-undo')).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(page.locator('#btn-redo')).toBeEnabled();
});

test('thử thách mở bằng phím L, đổi tab, đóng bằng Esc', async ({ page }) => {
  await page.goto('/?notour=1');
  await page.keyboard.press('l');
  await expect(page.locator('#mission-card')).toBeVisible();
  await page.locator('#mission-tab-2').click();
  await expect(page.locator('#mission-tab-2')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#mission-card')).toBeHidden();
});

test('các cỡ màn hình: thanh trên không đè nhau, không tràn, bàn máy mở đóng được', async ({ page }) => {
  await page.goto('/?notour=1');
  for (const width of [320, 390, 700, 800, 841, 1024, 1241, 1366, 1721]) {
    await page.setViewportSize({ width, height: 800 });
    const box = await page.evaluate(() => {
      const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      return {
        markRight: rect('.wordmark').right,
        actionsLeft: rect('.top-actions').left,
        actionsRight: rect('.top-actions').right,
        barRight: rect('.top-bar').right
      };
    });
    // Dưới 350px tên chỉ còn cho trình đọc màn hình, không vẽ ra nữa
    if (width >= 350) expect(box.markRight, `tên ở ${width}px`).toBeLessThanOrEqual(box.actionsLeft);
    expect(box.actionsRight, `cụm nút ở ${width}px`).toBeLessThanOrEqual(box.barRight);
    expect(await noSideScroll(page), `tràn ngang ở ${width}px`).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoard(page);
  expect(await noSideScroll(page)).toBe(true);
  await page.locator('#btn-close-sidebar').click();
  await expect(page.locator('#btn-toggle-sidebar')).toHaveAttribute('aria-expanded', 'false');
});
