# PRD & Kiến trúc Kỹ thuật — Celestia Lab (v5.1)

## 1. Mục tiêu sản phẩm
Xây dựng phòng thí nghiệm mô phỏng vật lý thiên văn 3D chạy mượt 60fps ngay trên trình duyệt (zero-backend SPA, chỉ 1 runtime dependency duy nhất là `three`), kết hợp độ chính xác Toán–Vật lý số học, Tương đối rộng GR 1PN & Sóng hấp dẫn LIGO 2.5PN, Đồ họa WebGL2/GLSL, Web Audio API và trải nghiệm thân thiện cho cả người mới (`Explorer`) lẫn chuyên sâu (`Pro Lab`, song ngữ VI/EN).

## 2. Kiến trúc hệ thống (v5.1)
```text
src/
├── app/
│   ├── domRefs.ts            # Tham chiếu DOM tập trung (strict typed)
│   ├── commandItems.ts       # Command Palette items song ngữ VI/EN (bao gồm đổi ngôn ngữ, mode, replay tour)
│   ├── studioActions.ts      # Bookmarks UI, CSV export & PNG snapshot helper
│   ├── missionsController.ts # Học viện 5 Lab Missions, WAI-ARIA tabs, huy chương & auto-Pro
│   └── inspectorController.ts# Body Inspector, Keplerian HUD, Hohmann Transfer & slider rAF throttle
├── i18n/
│   └── translations.ts       # Từ điển song ngữ VI/EN, 9 presets, 5 missions & DOM translator
├── physics/
│   ├── barnesHut.ts          # Barnes-Hut Octree 3D O(N log N) SoA (MAX_TREE_DEPTH=40, exact float64 bounds)
│   ├── nbody.ts              # Verlet 2 + Yoshida 4 + Implicit Midpoint GR 1PN (ISCO 0.25 R_s) + 2.5PN GW + TDE + Impulse Burn
│   ├── orbitalElements.ts    # 6 tham số Keplerian, Habitable Zone & Synodic L1–L5 Newton-Raphson + Hill/Roche
│   ├── maneuverPlanner.ts    # Hoạch định Hohmann / Bi-Elliptic & Directional Delta-V Burn
│   ├── predictor.ts          # Dự đoán quỹ đạo 80 bước (Barnes-Hut nền N > 48, GR 1PN, Yoshida4, cảnh báo Roche)
│   ├── presets.ts            # 9 kịch bản Zero-COM
│   ├── workerProtocol.ts     # Transferable TypedArrays + Delta Static Buffer Transfer + gwTelemetry
│   ├── simWorker.ts          # Web Worker vật lý song song 0-GC
│   └── simulationEngine.ts   # Điều phối Worker (race guard, O(1) lookup, fallback đồng bộ)
├── render/
│   ├── shaders.ts            # 17 Custom GLSL Shaders
│   ├── geometryBuilders.ts   # Procedural geometries & canvas textures (Jets, Arrows, Coronal Loops, L1–L5, Glow)
│   ├── bodyVisualFactory.ts  # Tạo/cập nhật in-place/giải phóng visual 3D cho Hành tinh, Sao & Hố đen
│   ├── scientificOverlays.ts # Gravity Well 2.5PN, HZ, Octree Wireframe, Vectors, Apsides, L1–L5, Maneuver, Coronal Loops & 12k Asteroid Belt
│   └── scene.ts              # WebGL2 Composer/MSAA/DRS, HalfFloat Nebula CubeMap, Co-Rotating Camera, Debris/Shockwaves & Snapshot
├── audio/
│   └── spaceAudio.ts         # Spatial 3D Doppler + LIGO GW Chirp + Music of the Spheres + MediaStreamAudioDestinationNode
├── lab/
│   └── missions.ts           # Định nghĩa & đánh giá 5 nhiệm vụ song ngữ VI/EN + Huy chương
├── state/
│   ├── urlCodec.ts           # URL Hash v2 (cờ gw 2.5PN, round5, chống XSS)
│   ├── labSnapshot.ts        # Xuất/Nhập .celestia.json v5 (tương thích v4, tới 3.000 vật)
│   └── historyStore.ts       # Undo/Redo Stack & Scene Bookmarks
├── ui/
│   ├── icons.ts              # Bộ SVG icon accessible
│   ├── telemetryChart.ts     # Telemetry Studio 3 chế độ (Energy / GW Strain / Phase-Space) + CSV + song ngữ
│   ├── videoRecorder.ts      # Quay video WebM/MP4 60fps mux âm thanh 3D
│   ├── commandPalette.ts     # Command Palette (Ctrl+K) fuzzy VI/EN & ARIA combobox
│   ├── workspaceMode.ts      # Chuyển chế độ Explorer / Pro Lab (persist localStorage)
│   └── onboardingTour.ts     # Onboarding Tour 3 bước (spotlight ring, skip/back/next, persist localStorage)
├── style.css                 # Deep-space glassmorphism HUD, Explorer/Pro rules, Tour, mobile <=1020px/820px & 44px touch targets
└── main.ts                   # Vòng lặp mô phỏng Fixed-Timestep, nối controllers, i18n & shortcuts
e2e/
└── smoke.spec.ts             # 6 kịch bản Playwright E2E trên Chromium thật (WebGL SwiftShader)
```

## 3. Toán học & Thuật toán lõi
- **Gia tốc hấp dẫn làm mềm Plummer ($\varepsilon$):**
  $$\vec{a}_i = G \sum_{j \neq i} m_j \frac{\vec{r}_j - \vec{r}_i}{(|\vec{r}_j - \vec{r}_i|^2 + \varepsilon^2)^{3/2}}$$
- **Fixed-Timestep Symplectic Integrators + Adaptive Close-Encounter Substepping:**
  - Main loop dùng `FIXED_STEP_DT = 0.032`; lõi vật lý chia mịn bước tới 3× khi tiếp cận cực cận ($N \le 120$).
  - Với GR 1PN phụ thuộc vận tốc, Verlet & Yoshida 4 sử dụng **Implicit Midpoint Kick 2 vòng lặp** bảo toàn tính thuận nghịch khi **Tua ngược (`dt < 0`)** trên hệ $N > 2$.
- **Thuyết Tương Đối Rộng 1PN (ISCO thực) & Sóng Hấp Dẫn 2.5PN (LIGO):**
  - Thế tương đối tính đối xứng $M_{\text{tot}} = m_i + m_j$ với bán kính cắt $r_{\text{cut}} = 0.25\,R_s = 0.5\,GM_{\text{tot}}/c^2$:
    $$U_{\text{GR}} = -\frac{G m_i m_j h^2}{c^2 (r^2 + \varepsilon^2 + r_{\text{cut}}^2)^{3/2}}$$
  - Lực phản bức xạ **2.5PN Peters–Mathews** chia theo Newton III + ten-xơ tứ cực $\ddot{I}_{ij} \to h_+(t), h_\times(t)$.
- **Synodic L1–L5 & Hohmann / Bi-Elliptic:** Giải Euler bậc 5 bằng Newton–Raphson (16 vòng), tự đề xuất Bi-Elliptic khi $r_2/r_1 > 11.94$.

## 4. Kiểm chứng chất lượng (v5.1)
- **Unit & Integration Tests (`Vitest`):** 8 files, **47 tests** bao phủ vật lý, Barnes-Hut, GR 1PN, 2.5PN LIGO GW, Synodic L1–L5, Hohmann, JSON v5, Undo/Redo, 17 GLSL Shaders, từ điển song ngữ VI/EN, `geometryBuilders` và Tour helpers.
- **E2E Smoke Tests (`Playwright`):** 6 kịch bản trên Chromium thật (WebGL boot/zero errors, Tour 3 bước, Explorer ↔ Pro Lab, VI ↔ EN + Command Palette, LIGO/Space/Academy/Help workflow, Mobile 390×844).
- **CI (`.github/workflows/ci.yml`):** Tự động chạy `npm ci`, `npm test`, `npm run build` trên mỗi push & pull request vào nhánh `main`.
