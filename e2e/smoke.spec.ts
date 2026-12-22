import { expect, test } from '@playwright/test';

test.describe('Celestia Lab v5.1 — E2E Smoke Tests', () => {
  test('1. Desktop boot, WebGL canvas rendered & zero console/page errors', async ({ page }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?notour=1');

    const canvas = page.locator('#viewport canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(200);
    expect(box!.height).toBeGreaterThan(200);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    );
    expect(overflow).toBe(true);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('2. Onboarding Tour 3 bước tự chạy lần đầu và ghi nhớ sau reload', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();

    const tour = page.locator('#onboarding-tour');
    await expect(tour).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#tour-step-counter')).toContainText('1/3');

    await page.locator('#tour-next').click();
    await expect(page.locator('#tour-step-counter')).toContainText('2/3');

    await page.locator('#tour-next').click();
    await expect(page.locator('#tour-step-counter')).toContainText('3/3');

    await page.locator('#tour-next').click();
    await expect(tour).toBeHidden();

    await page.reload();
    await page.waitForTimeout(800);
    await expect(tour).toBeHidden();
  });

  test('3. Chế độ Explorer ↔ Pro Lab ẩn/hiện đúng các control nâng cao', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?notour=1');

    const app = page.locator('#app');
    await expect(app).toHaveAttribute('data-workspace-mode', 'explorer');
    await expect(page.locator('#explorer-upgrade-banner')).toBeVisible();
    await expect(page.locator('#chk-relativity')).toBeHidden();
    await expect(page.locator('#energy-chart')).toBeHidden();

    await page.locator('#btn-mode-toggle').click();
    await expect(app).toHaveAttribute('data-workspace-mode', 'pro');
    await expect(page.locator('#explorer-upgrade-banner')).toBeHidden();
    await expect(page.locator('#chk-relativity')).toBeVisible();
    await expect(page.locator('#energy-chart')).toBeVisible();

    await page.locator('#btn-mode-toggle').click();
    await expect(app).toHaveAttribute('data-workspace-mode', 'explorer');
    await expect(page.locator('#chk-relativity')).toBeHidden();
  });

  test('4. Song ngữ VI ↔ EN cập nhật DOM, presets và Command Palette', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?notour=1');

    await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
    await expect(page.locator('#preset-list .preset-name').first()).toContainText(
      'Hệ Mặt Trời Thu Nhỏ'
    );

    await page.locator('#btn-lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#preset-list .preset-name').first()).toContainText(
      'Mini Solar System'
    );

    await page.keyboard.press('Control+k');
    const cmdInput = page.locator('#cmd-input');
    await expect(cmdInput).toBeVisible();
    await cmdInput.fill('LIGO');
    await expect(page.locator('#cmd-list')).toContainText('Binary Black Hole Merger (LIGO)');
    await page.keyboard.press('Escape');
    await expect(page.locator('#cmd-modal')).toBeHidden();

    await page.locator('#btn-lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
    await expect(page.locator('#preset-list .preset-name').first()).toContainText(
      'Hệ Mặt Trời Thu Nhỏ'
    );
  });

  test('5. Core workflow: LIGO preset, Pause/Resume Space, Academy (L) & Help replay tour', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?notour=1');

    await page.locator('#btn-mode-toggle').click();
    await page.locator('#preset-list .preset-card', { hasText: 'LIGO' }).click();

    // Pause / Resume qua Space
    await page.locator('#viewport').click({ position: { x: 400, y: 400 } });
    const playBtn = page.locator('#btn-play');
    await expect(playBtn).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await expect(playBtn).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Space');
    await expect(playBtn).toHaveAttribute('aria-pressed', 'true');

    // Mở Academy bằng phím L và đổi tab
    await page.keyboard.press('l');
    await expect(page.locator('#mission-card')).toBeVisible();
    await page.locator('#mission-tab-2').click();
    await expect(page.locator('#mission-tab-2')).toHaveAttribute('aria-selected', 'true');

    // Mở Help bằng nút ? rồi bấm xem lại Tour 3 bước
    await page.locator('#btn-help').click();
    await expect(page.locator('#help-modal')).toBeVisible();
    await page.locator('#btn-restart-tour').click();
    await expect(page.locator('#help-modal')).toBeHidden();
    await expect(page.locator('#onboarding-tour')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#onboarding-tour')).toBeHidden();
  });

  test('6. Mobile responsive 390×844 không tràn ngang và mở/đóng sidebar sạch', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?notour=1');

    await expect(page.locator('#mobile-telemetry')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    );
    expect(overflow).toBe(true);

    const toggle = page.locator('#btn-toggle-sidebar');
    const sidebar = page.locator('#sidebar');
    await expect(sidebar).toBeAttached();
    const initiallyExpanded = await toggle.getAttribute('aria-expanded');
    await toggle.click();
    const afterClick = await toggle.getAttribute('aria-expanded');
    expect(afterClick).not.toBe(initiallyExpanded);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', String(initiallyExpanded));
  });

  test('7. 100% EN native: Help shortcuts, toast & Body List không sót tiếng Việt có dấu', async ({
    page
  }) => {
    const viAccentRegex =
      /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđĐ]/;

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?notour=1');

    await page.locator('#btn-lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    // Kiểm tra 15 phím tắt trong Help Modal
    await page.locator('#btn-help').click();
    await expect(page.locator('#help-modal')).toBeVisible();
    const shortcutText = await page.locator('.shortcut-grid').innerText();
    expect(shortcutText).not.toMatch(viAccentRegex);
    await page.keyboard.press('Escape');
    await expect(page.locator('#help-modal')).toBeHidden();

    // Bật Pro Lab & toggle GR 1PN -> kiểm tra toast thuần tiếng Anh
    await page.locator('#btn-mode-toggle').click();
    await page.locator('#chk-relativity').check();
    const toastText = await page.locator('#toast').innerText();
    expect(toastText.length).toBeGreaterThan(5);
    expect(toastText).not.toMatch(viAccentRegex);

    // Kiểm tra badge & tooltip trong Body List (CSS text-transform: uppercase hiển thị "STAR")
    const bodyListText = await page.locator('#body-list').innerText();
    expect(bodyListText).toMatch(/\bstar\b/i);
    expect(bodyListText).not.toMatch(viAccentRegex);
  });

  test('8. Body Inspector + Hohmann Transfer + Undo + Tour Escape Isolation', async ({ page }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?notour=1');

    await page.locator('#btn-mode-toggle').click();

    // Chọn hành tinh thứ 2 (Ares I / Terra) trong Body List
    const secondBodyBtn = page.locator('#body-list .body-select-btn').nth(1);
    await expect(secondBodyBtn).toBeVisible({ timeout: 10_000 });
    await secondBodyBtn.click();

    await expect(page.locator('#body-inspector')).toBeVisible();
    await expect(page.locator('#insp-kepler-box')).toBeVisible();
    await expect(page.locator('#insp-hohmann-box')).toBeVisible();

    // Bật xem trước 3D rồi đốt Δv₁ và hoàn tác (Undo)
    const previewBtn = page.locator('#insp-hohmann-preview');
    await previewBtn.click();
    await expect(previewBtn).toHaveAttribute('aria-pressed', 'true');

    await page.locator('#insp-hohmann-burn').click();
    const undoBtn = page.locator('#btn-undo');
    await expect(undoBtn).toBeEnabled();
    await undoBtn.click();

    // Kiểm tra cô lập phím Escape của Tour (không làm đóng nhầm Mission Card đang mở)
    await page.keyboard.press('Escape'); // đóng Inspector
    await expect(page.locator('#body-inspector')).toBeHidden();
    await page.keyboard.press('l');
    await expect(page.locator('#mission-card')).toBeVisible();
    await page.locator('#btn-help').click();
    await expect(page.locator('#help-modal')).toBeVisible();
    await page.locator('#btn-restart-tour').click();
    await expect(page.locator('#onboarding-tour')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#onboarding-tour')).toBeHidden();
    await expect(page.locator('#mission-card')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('Thanh trên cùng không đè chữ, không đẩy nút ra ngoài màn hình', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?notour=1');
    for (const width of [320, 390, 700, 800, 841, 1024, 1241, 1366, 1721]) {
      await page.setViewportSize({ width, height: 800 });
      const box = await page.evaluate(() => {
        const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const strip = document.querySelector('.telemetry-strip') as HTMLElement;
        return {
          brandRight: rect('.brand').right,
          actionsLeft: rect('.top-actions').left,
          actionsRight: rect('.top-actions').right,
          barRight: rect('.top-bar').right,
          stripCut: strip.scrollWidth - strip.clientWidth
        };
      });
      expect(box.brandRight, `tên app ở ${width}px`).toBeLessThanOrEqual(box.actionsLeft);
      expect(box.actionsRight, `cụm nút ở ${width}px`).toBeLessThanOrEqual(box.barRight);
      expect(box.stripCut, `chỉ số đo ở ${width}px`).toBeLessThanOrEqual(1);
    }
  });
});
