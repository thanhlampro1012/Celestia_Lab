/**
 * Xây dựng danh sách lệnh song ngữ VI / EN cho ô Tìm nhanh (Ctrl+K).
 */

import { getPresetLocalized, t, type Locale, type TranslationKey } from '../i18n/translations';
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
  const say = (vi: string, en: string): string => (locale === 'en' ? en : vi);
  const cat = (key: TranslationKey): string => t(key, locale);
  const items: CommandPaletteItem[] = [];

  for (const preset of CELESTIA_PRESETS) {
    const loc = getPresetLocalized(preset, locale);
    items.push({
      id: `preset:${preset.id}`,
      category: cat('cmd.catPreset'),
      title: loc.name,
      subtitle: loc.tag,
      keywords: `${preset.name} ${loc.description}`,
      run: () => deps.onLoadPreset(preset.id, loc.name)
    });
  }

  for (const bm of deps.listBookmarks()) {
    items.push({
      id: `bm:${bm.id}`,
      category: cat('cmd.catBookmark'),
      title: say(`Mở "${bm.name}"`, `Open "${bm.name}"`),
      subtitle: t('side.bmCount', locale, { n: bm.bodyCount }),
      run: () => deps.onLoadBookmark(bm.id, bm.name)
    });
  }

  for (const body of deps.listTopBodies()) {
    items.push({
      id: `body:${body.id}`,
      category: cat('cmd.catBody'),
      title: say(`Bay tới ${body.name}`, `Fly to ${body.name}`),
      subtitle: t('body.meta', locale, {
        m: deps.formatBodyMass(body.mass),
        v: body.speed.toFixed(1)
      }),
      run: () => deps.onFocusBody(body.id)
    });
  }

  const toggle = (
    on: boolean,
    vi: string,
    en: string,
    verbs: 'switch' | 'show' = 'switch'
  ): string =>
    verbs === 'show'
      ? say(`${on ? 'Ẩn' : 'Hiện'} ${vi}`, `${on ? 'Hide' : 'Show'} ${en}`)
      : say(`${on ? 'Tắt' : 'Bật'} ${vi}`, `Turn ${on ? 'off' : 'on'} ${en}`);

  const actions: CommandPaletteItem[] = [
    {
      id: 'act:play',
      category: cat('cmd.catControl'),
      title: cat(deps.isPlaying() ? 'wheel.pause' : 'wheel.play'),
      shortcut: 'Space',
      run: () => deps.onTogglePlay()
    },
    {
      id: 'act:reverse',
      category: cat('cmd.catControl'),
      title: deps.isReverseTime()
        ? say('Cho thời gian đi tới', 'Run time forward')
        : say('Quay ngược thời gian', 'Run time backward'),
      shortcut: 'T',
      run: () => deps.onToggleReverse()
    },
    {
      id: 'act:undo',
      category: cat('cmd.catHistory'),
      title: cat('side.undo'),
      shortcut: 'Ctrl Z',
      run: () => deps.onUndo()
    },
    {
      id: 'act:redo',
      category: cat('cmd.catHistory'),
      title: cat('side.redo'),
      shortcut: 'Ctrl Y',
      run: () => deps.onRedo()
    },
    {
      id: 'act:gr',
      category: cat('cmd.catPhysics'),
      title: toggle(deps.isRelativityChecked(), 'luật của Einstein', 'Einstein’s rules'),
      keywords: 'GR relativity tuong doi rong',
      shortcut: 'G',
      run: () => deps.onToggleRelativity()
    },
    {
      id: 'act:gw',
      category: cat('cmd.catPhysics'),
      title: toggle(deps.isGwChecked(), 'sóng hấp dẫn', 'gravitational waves'),
      keywords: 'LIGO GW',
      run: () => deps.onToggleGw()
    },
    {
      id: 'act:synodic',
      category: cat('cmd.catDisplay'),
      title: toggle(deps.isSynodicChecked(), 'các điểm cân bằng', 'the balance points', 'show'),
      keywords: 'Lagrange L1 L2 L4 L5 Hill Roche',
      run: () => deps.onToggleSynodic()
    },
    {
      id: 'act:corotating',
      category: cat('cmd.catCamera'),
      title: deps.isCoRotatingChecked()
        ? say('Thôi xoay cùng hành tinh', 'Stop turning with the planet')
        : say('Xoay cùng nhịp với hành tinh', 'Turn with the planet'),
      run: () => deps.onToggleCoRotating()
    },
    {
      id: 'act:asteroid',
      category: cat('cmd.catDisplay'),
      title: toggle(deps.isAsteroidBeltChecked(), 'vành đai đá', 'the asteroid belt', 'show'),
      run: () => deps.onToggleAsteroidBelt()
    },
    ...(
      [
        ['eco', 'side.qualityEco'],
        ['balanced', 'side.qualityBalanced'],
        ['ultra', 'side.qualityUltra']
      ] as const
    ).map(([tier, key]) => ({
      id: `act:quality-${tier}`,
      category: cat('cmd.catGraphics'),
      title: `${cat('side.quality')}: ${cat(key).toLowerCase()}`,
      keywords: `${tier} quality chat luong`,
      run: () => deps.onSetQualityTier(tier)
    })),
    {
      id: 'act:snapshot',
      category: cat('cmd.catStudio'),
      title: cat('top.snapshot'),
      keywords: 'PNG photo',
      run: () => deps.onSnapshot()
    },
    {
      id: 'act:record',
      category: cat('cmd.catStudio'),
      title: cat(deps.isRecording() ? 'top.recordStop' : 'top.record'),
      keywords: 'video film',
      run: () => deps.onToggleRecord()
    },
    {
      id: 'act:csv',
      category: cat('cmd.catStudio'),
      title: cat('side.exportCsv'),
      run: () => deps.onExportCsv()
    },
    {
      id: 'act:zen',
      category: cat('cmd.catCamera'),
      title: cat(deps.isZenMode() ? 'app.exitZen' : 'top.zen'),
      shortcut: 'H',
      run: () => deps.onToggleZen()
    },
    {
      id: 'act:workspace-mode',
      category: cat('cmd.catSystem'),
      title: cat(deps.isProMode() ? 'top.modePro' : 'top.modeExplorer'),
      keywords: 'pro explorer mode',
      run: () => deps.onToggleWorkspaceMode()
    },
    {
      id: 'act:tour',
      category: cat('cmd.catSystem'),
      title: cat('help.replayTour'),
      keywords: 'tour guide help huong dan',
      run: () => deps.onReplayTour()
    },
    {
      id: 'act:lang',
      category: cat('cmd.catSystem'),
      title: cat('top.langAria'),
      keywords: 'language ngon ngu english tieng viet vi en',
      run: () => deps.onToggleLanguage()
    }
  ];

  return [...items.slice(0, CELESTIA_PRESETS.length), ...actions, ...items.slice(CELESTIA_PRESETS.length)];
}
