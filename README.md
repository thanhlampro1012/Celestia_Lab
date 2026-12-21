# Celestia Lab — 3D N-Body Astrophysics Sandbox (v5.1.1)

[![CI](https://github.com/thanhlampro1012/Celestia_Lab/actions/workflows/ci.yml/badge.svg)](https://github.com/thanhlampro1012/Celestia_Lab/actions/workflows/ci.yml)
[![Deploy to GitHub Pages](https://github.com/thanhlampro1012/Celestia_Lab/actions/workflows/deploy.yml/badge.svg)](https://github.com/thanhlampro1012/Celestia_Lab/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8.svg)](LICENSE)

**Live Demo:** https://thanhlampro1012.github.io/Celestia_Lab/

Phòng thí nghiệm mô phỏng vật lý thiên văn 3D chạy mượt 60 FPS trực tiếp trên trình duyệt, tích hợp **Fixed-Timestep Symplectic Integrators (Velocity Verlet Bậc 2 & Yoshida Bậc 4 + Implicit Midpoint GR)**, **Exact-Bounds Barnes-Hut Octree `O(N log N)` trong Web Worker**, **Thuyết Tương Đối Rộng 1PN (ISCO thực) + Bức xạ Sóng Hấp Dẫn 2.5PN Peters–Mathews (LIGO)**, **Giới hạn Roche & TDE**, **Hệ Quy Chiếu Đồng Quay L1–L5**, **Hohmann $\Delta v$ Transfer Studio**, **17 Custom GLSL Shaders + Adaptive Quality Tiers**, **Âm thanh 3D Doppler + LIGO Chirp**, cùng trải nghiệm **Song ngữ VI/EN 100%**, **Chế độ Explorer / Pro Lab**, **Onboarding Tour 3 bước** và **Playwright E2E Smoke Tests**.

## Điểm mới ở v5.1.1 (Release Polish & Hardening)
- **Song ngữ VI / EN phủ kín 100%:** Hoàn thiện dịch toàn bộ 15 phím tắt trong Help Modal, nhãn `aria-label` của các nhóm điều khiển, badges/nút trong Body List, mọi Toast động (bao gồm `videoRecorder.ts`, `reverse`, `GR/GW/TDE/HZ/Synodic/Co-Rotating/Vectors/Shaders/Octree`, URL Share) và định dạng số theo locale.
- **Sửa lỗi tương tác thực chiến:** Cô lập phím `Escape` và mũi tên của Onboarding Tour khỏi app nền (`stopImmediatePropagation`), đóng Tour khi bật Zen Mode, cập nhật DOM label trực tiếp thay vì ghi đè `innerHTML` trên nút Play/Reverse/Spawn.
- **Sẵn sàng phát hành công khai:** Bổ sung `LICENSE` (MIT), `public/favicon.svg`, `public/manifest.webmanifest`, ảnh preview OpenGraph `public/og-cover.png` (`1200×630`), thẻ SEO/OG/Twitter trong `index.html`, và workflow tự động deploy GitHub Pages (`.github/workflows/deploy.yml`).
- **Kiểm thử mở rộng:** 47 unit/integration tests (`Vitest`) + **8/8 E2E smoke tests** trên Chromium thật (`Playwright`), runtime production `0` vulnerabilities (`npm audit --omit=dev`).

## Điểm mới ở v5.1 (Ổn định hóa & Sẵn sàng phát hành)
- **Kiến trúc module hóa sạch sẽ:** Tách `src/render/scene.ts` (3,333 → 1,955 dòng) thành `geometryBuilders.ts`, `bodyVisualFactory.ts`, `scientificOverlays.ts`; tách `src/main.ts` (3,255 → 2,625 dòng) sang `src/app/{domRefs,commandItems,studioActions,missionsController,inspectorController}.ts`.
- **Song ngữ VI / EN toàn diện (`src/i18n/translations.ts`):** 1 nút chuyển ngôn ngữ ngay trên thanh tiêu đề (lưu `localStorage`), dịch đầy đủ HUD, 9 presets, 5 missions, Telemetry placeholder, Command Palette, Body Inspector, Help Modal & Tour.
- **Chế độ `Explorer` ↔ `Pro Lab` (`src/ui/workspaceMode.ts`):** Mặc định mở ở `Explorer` gọn nhẹ cho người mới; 1 click (hoặc tự bật khi mở nhiệm vụ chuyên sâu) chuyển sang `Pro Lab` mở toàn bộ GR 1PN, 2.5PN GW, Yoshida 4, Hohmann $\Delta v$, Telemetry Studio & Bookmarks.
- **Onboarding Tour 3 bước (`src/ui/onboardingTour.ts`):** Tự hiển thị lần đầu (bỏ qua khi có `#sys=` hoặc `?notour=1`), spotlight nhẹ không che đen 3D viewport, có nút xem lại trong Help Modal & `Ctrl+K`.
- **Kiểm thử tự động hai tầng + CI:** 47 unit/integration tests (`Vitest`) + 6 E2E smoke tests trên trình duyệt thật (`Playwright` Chromium + WebGL SwiftShader) + GitHub Actions CI (`.github/workflows/ci.yml`).

## Tính năng vật lý & đồ họa lõi
- **Động cơ vật lý thiên văn trong Web Worker:**
  - **Velocity Verlet (Bậc 2)** & **Yoshida (Bậc 4)** + **Implicit Midpoint Kick** bảo toàn **Tua ngược thời gian (`dt < 0`)** kể cả khi bật GR 1PN trên hệ nhiều vật ($N > 2$) và **Adaptive Close-Encounter Substepping**.
  - **GR 1PN** (ISCO thực gần $3R_s$, đối xứng $M_1 + M_2$) + **2.5PN Peters–Mathews GW Inspiral** tính trực tiếp sóng tứ cực $h_+(t), h_\times(t)$ và xung *Merger Ringdown*.
  - **Barnes-Hut Octree 3D `O(N log N)`** (`MAX_TREE_DEPTH=40`, exact float64 bounds, BFS `exportBounds`) + **Worker Delta Static Buffer Transfer**.
  - **Synodic L1–L5, Hill/Roche Shells, Camera Đồng Quay** và bộ hoạch định **Hohmann / Bi-Elliptic $\Delta v$ Transfer** (preview 3D & nút **Đốt $\Delta v_1$**).
  - **Live Keplerian Orbital Elements** ($a, e, i, T, r_p, r_a, R_{\text{Hill}}$), **3D PE/AP**, **Vùng Sự Sống (Habitable Zone & Frost Line)**.
- **9 kịch bản thiên văn Zero-COM:**
  1. Hệ Mặt Trời Thu Nhỏ (*Mini Solar System*)
  2. Hệ Sao Đôi (*Binary Stars*)
  3. Bài toán 3 Vật Hình Số 8 (*3-Body Figure-8*, Yoshida 4)
  4. Điểm Lagrange L4/L5 Trojan (*JWST-X* tại L2)
  5. Đĩa Bồi Tụ 24 thiên thể (*Accretion Disk*)
  6. Hố Đen Gargantua (*GR 1PN • Jets*)
  7. Xé Toạc Thủy Triều (*Tidal Disruption / TDE*)
  8. Sáp Nhập Hố Đen Đôi (*Binary Black Hole Merger — LIGO 2.5PN*)
  9. Va Chạm 2 Thiên Hà Xoắn Ốc (*1,600 Stars • BH*)
- **17 Custom GLSL Shaders & Studio:** Spacetime GW Ripples, Stellar Limb Darkening, GPU-Instanced Coronal Loops, 12k GPU Keplerian Asteroid Belt, Soft Eclipse Shadows, HalfFloat Baked Nebula CubeMap, Quality Tiers (`Eco` / `Balanced` / `Ultra`) + DRS, Telemetry Studio 3 chế độ + CSV, Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), Scene Bookmarks, `Ctrl+K` Command Palette, `.celestia.json` v5, Quay Video WebM/MP4 60fps kèm âm thanh 3D, PNG snapshot sạch, Zen Mode (`H`) và URL Share v2.

## Chạy nhanh & kiểm thử
```powershell
npm.cmd install
npm.cmd run dev          # Chạy dev server (Vite)
npm.cmd test             # Unit & integration tests (Vitest — 47 tests)
npm.cmd run build        # Kiểm tra TypeScript + build production
npm.cmd run test:e2e     # E2E smoke tests trên Chromium thật (Playwright — 6 tests)
```

Xem chi tiết kiến trúc kỹ thuật tại [`docs/PRD_AND_ARCHITECTURE.md`](docs/PRD_AND_ARCHITECTURE.md).
