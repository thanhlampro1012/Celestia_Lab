/**
 * Xây dựng danh sách lệnh song ngữ VI / EN cho Command Palette (Ctrl+K).
 */

import { getPresetLocalized, t, type Locale } from '../i18n/translations';
import { CELESTIA_PRESETS } from '../physics/presets';
import type { RenderQualityTier } from '../render/scene';
import type { CommandPaletteItem } from '../ui/commandPalette';

export interface CommandItemsDeps {
  getLocale: () => Locale;
  isProMode: () => boolean;
  isPlaying: () => boolean;
  isReverseTime: () => boolean;
  isZenMode: () => boolean;
  isRecording: () => boolean;
  isRelativityChecked: () => boolean;
  isGwChecked: () => boolean;
  isSynodicChecked: () => boolean;
  isCoRotatingChecked: () => boolean;
  isAsteroidBeltChecked: () => boolean;
  listBookmarks: () => Array<{ id: string; name: string; bodyCount: number }>;
  listTopBodies: () => Array<{ id: string; name: string; mass: number; speed: number }>;
  formatBodyMass: (mass: number) => string;
  onLoadPreset: (presetId: string, presetName: string) => void;
  onLoadBookmark: (id: string, name: string) => void;
  onFocusBody: (id: string) => void;
  onTogglePlay: () => void;
  onToggleReverse: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleRelativity: () => void;
  onToggleGw: () => void;
  onToggleSynodic: () => void;
  onToggleCoRotating: () => void;
  onToggleAsteroidBelt: () => void;
  onSetQualityTier: (tier: RenderQualityTier) => void;
  onExportCsv: () => void;
  onSnapshot: () => void;
  onToggleRecord: () => void;
  onToggleZen: () => void;
  onToggleLanguage: () => void;
  onToggleWorkspaceMode: () => void;
  onReplayTour: () => void;
}

export function buildCommandPaletteItems(deps: CommandItemsDeps): CommandPaletteItem[] {
  const locale = deps.getLocale();
  const en = locale === 'en';
  const items: CommandPaletteItem[] = [];

  for (const preset of CELESTIA_PRESETS) {
    const loc = getPresetLocalized(preset, locale);
    items.push({
      id: `preset:${preset.id}`,
      category: t('cmd.catPreset', locale),
      title: loc.name,
      subtitle: loc.tag,
      keywords: `${preset.name} ${loc.description}`,
      run: () => deps.onLoadPreset(preset.id, loc.name)
    });
  }

  for (const bm of deps.listBookmarks()) {
    items.push({
      id: `bm:${bm.id}`,
      category: t('cmd.catBookmark', locale),
      title: en ? `Load bookmark: ${bm.name}` : `Nạp mốc: ${bm.name}`,
      subtitle: en ? `${bm.bodyCount} bodies` : `${bm.bodyCount} thiên thể`,
      run: () => deps.onLoadBookmark(bm.id, bm.name)
    });
  }

  for (const body of deps.listTopBodies()) {
    items.push({
      id: `body:${body.id}`,
      category: t('cmd.catBody', locale),
      title: en ? `Fly to ${body.name}` : `Bay tới ${body.name}`,
      subtitle: `m=${deps.formatBodyMass(body.mass)} • v=${body.speed.toFixed(1)}`,
      run: () => deps.onFocusBody(body.id)
    });
  }

  const actions: CommandPaletteItem[] = [
    {
      id: 'act:lang',
      category: t('cmd.catSystem', locale),
      title: en ? 'Switch language to Tiếng Việt' : 'Chuyển ngôn ngữ sang English',
      keywords: 'language ngon ngu english vietnamese vi en',
      run: () => deps.onToggleLanguage()
    },
    {
      id: 'act:workspace-mode',
      category: t('cmd.catSystem', locale),
      title: deps.isProMode()
        ? en
          ? 'Switch to Explorer Mode (Simplified)'
          : 'Chuyển sang chế độ Khám phá (Tối giản)'
        : en
          ? 'Switch to Pro Lab Mode (All Physics & Tools)'
          : 'Bật chế độ Pro Lab (Đầy đủ công cụ)',
      keywords: 'mode explorer pro lab chuyen che do',
      run: () => deps.onToggleWorkspaceMode()
    },
    {
      id: 'act:tour',
      category: t('cmd.catSystem', locale),
      title: en ? 'Replay 3-Step Onboarding Tour' : 'Xem lại Tour hướng dẫn 3 bước',
      keywords: 'tour guide help huong dan',
      run: () => deps.onReplayTour()
    },
    {
      id: 'act:play',
      category: t('cmd.catControl', locale),
      title: deps.isPlaying()
        ? en
          ? 'Pause Simulation'
          : 'Tạm dừng mô phỏng'
        : en
          ? 'Resume Simulation'
          : 'Chạy tiếp mô phỏng',
      shortcut: 'Space',
      run: () => deps.onTogglePlay()
    },
    {
      id: 'act:reverse',
      category: t('cmd.catControl', locale),
      title: deps.isReverseTime()
        ? en
          ? 'Resume Forward Time'
          : 'Chuyển thời gian chạy thuận'
        : en
          ? 'Enable Symplectic Time Rewind'
          : 'Bật Tua ngược thời gian (Symplectic)',
      shortcut: 'T',
      run: () => deps.onToggleReverse()
    },
    {
      id: 'act:undo',
      category: t('cmd.catHistory', locale),
      title: en ? 'Undo Previous State' : 'Hoàn tác trạng thái trước (Undo)',
      shortcut: 'Ctrl+Z',
      run: () => deps.onUndo()
    },
    {
      id: 'act:redo',
      category: t('cmd.catHistory', locale),
      title: en ? 'Redo State' : 'Làm lại trạng thái (Redo)',
      shortcut: 'Ctrl+Y',
      run: () => deps.onRedo()
    },
    {
      id: 'act:gr',
      category: t('cmd.catPhysics', locale),
      title: en
        ? `${deps.isRelativityChecked() ? 'Disable' : 'Enable'} GR 1PN Precession`
        : `${deps.isRelativityChecked() ? 'Tắt' : 'Bật'} Tương đối rộng GR 1PN`,
      shortcut: 'G',
      run: () => deps.onToggleRelativity()
    },
    {
      id: 'act:gw',
      category: t('cmd.catPhysics', locale),
      title: en
        ? `${deps.isGwChecked() ? 'Disable' : 'Enable'} 2.5PN Gravitational Waves (LIGO)`
        : `${deps.isGwChecked() ? 'Tắt' : 'Bật'} Sóng hấp dẫn 2.5PN (LIGO Inspiral)`,
      run: () => deps.onToggleGw()
    },
    {
      id: 'act:synodic',
      category: t('cmd.catDisplay', locale),
      title: en
        ? `${deps.isSynodicChecked() ? 'Hide' : 'Show'} Lagrange L1–L5, Hill & Roche 3D`
        : `${deps.isSynodicChecked() ? 'Ẩn' : 'Hiện'} Điểm Lagrange L1–L5, Hill & Roche 3D`,
      run: () => deps.onToggleSynodic()
    },
    {
      id: 'act:corotating',
      category: t('cmd.catCamera', locale),
      title: en
        ? `${deps.isCoRotatingChecked() ? 'Disable' : 'Enable'} Co-Rotating Frame`
        : `${deps.isCoRotatingChecked() ? 'Tắt' : 'Bật'} Hệ Quy Chiếu Đồng Quay (Co-Rotating)`,
      run: () => deps.onToggleCoRotating()
    },
    {
      id: 'act:asteroid',
      category: t('cmd.catDisplay', locale),
      title: en
        ? `${deps.isAsteroidBeltChecked() ? 'Hide' : 'Show'} 3D Asteroid Belt (GPU)`
        : `${deps.isAsteroidBeltChecked() ? 'Ẩn' : 'Hiện'} Vành đai Tiểu hành tinh 3D (GPU)`,
      run: () => deps.onToggleAsteroidBelt()
    },
    {
      id: 'act:quality-eco',
      category: t('cmd.catGraphics', locale),
      title: en ? 'Graphics Quality: Eco (Battery / Mobile)' : 'Chất lượng đồ họa: Eco (Tiết kiệm pin / Mobile)',
      run: () => deps.onSetQualityTier('eco')
    },
    {
      id: 'act:quality-balanced',
      category: t('cmd.catGraphics', locale),
      title: en ? 'Graphics Quality: Balanced (60 FPS)' : 'Chất lượng đồ họa: Balanced (Cân bằng 60 FPS)',
      run: () => deps.onSetQualityTier('balanced')
    },
    {
      id: 'act:quality-ultra',
      category: t('cmd.catGraphics', locale),
      title: en
        ? 'Graphics Quality: Ultra (MSAA 4× + 12k Asteroids)'
        : 'Chất lượng đồ họa: Ultra (MSAA 4× + 12k tiểu hành tinh)',
      run: () => deps.onSetQualityTier('ultra')
    },
    {
      id: 'act:csv',
      category: t('cmd.catStudio', locale),
      title: en ? 'Export Telemetry as CSV' : 'Xuất dữ liệu Telemetry dạng CSV',
      run: () => deps.onExportCsv()
    },
    {
      id: 'act:snapshot',
      category: t('cmd.catStudio', locale),
      title: en ? 'Capture Clean 3D Snapshot (PNG)' : 'Chụp ảnh khung hình 3D sạch (PNG)',
      run: () => deps.onSnapshot()
    },
    {
      id: 'act:record',
      category: t('cmd.catStudio', locale),
      title: deps.isRecording()
        ? en
          ? 'Stop Video Recording'
          : 'Dừng quay video'
        : en
          ? 'Record WebM/MP4 60fps Video (+ Audio)'
          : 'Quay video WebM/MP4 60fps (+ âm thanh)',
      run: () => deps.onToggleRecord()
    },
    {
      id: 'act:zen',
      category: t('cmd.catCamera', locale),
      title: deps.isZenMode()
        ? en
          ? 'Exit Zen Mode'
          : 'Thoát chế độ Zen'
        : en
          ? 'Enter Zen / Cinema Mode'
          : 'Bật chế độ Zen / Rạp chiếu',
      shortcut: 'H',
      run: () => deps.onToggleZen()
    }
  ];

  return [...actions, ...items];
}
