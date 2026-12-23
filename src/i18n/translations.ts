/**
 * Chọn tiếng Việt hoặc tiếng Anh, nhớ lựa chọn trong localStorage ('celestia_lab_locale_v1').
 * Chữ nằm ở strings.ts.
 */

import { STRINGS } from './strings';

export type Locale = 'vi' | 'en';

const LOCALE_STORAGE_KEY = 'celestia_lab_locale_v1';

export function loadSavedLocale(): Locale {
  try {
    if (typeof localStorage === 'undefined') return 'vi';
    const raw = localStorage.getItem(LOCALE_STORAGE_KEY);
    return raw === 'en' ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
}

export function saveLocale(locale: Locale): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Bỏ qua nếu trình duyệt chặn storage
  }
}

export type TranslationKey = keyof typeof STRINGS;

const pickLocale = (i: 0 | 1): Record<TranslationKey, string> =>
  Object.fromEntries(Object.entries(STRINGS).map(([k, v]) => [k, v[i]])) as Record<
    TranslationKey,
    string
  >;

export const TRANSLATIONS_VI = pickLocale(0);
export const TRANSLATIONS_EN = pickLocale(1);

export const PRESET_TRANSLATIONS_EN: Record<
  string,
  { name: string; tag: string; description: string }
> = {
  'solar-mini': {
    name: 'A small solar system',
    tag: '6 bodies',
    description: 'One star, three planets, a moon that keeps close to Terra and a comet that leaves and always comes back.'
  },
  'binary-stars': {
    name: 'Two suns',
    tag: '4 bodies',
    description: 'Two equal stars lead each other around an empty point. On these planets every day has two sunrises.'
  },
  'figure-eight': {
    name: 'The figure eight',
    tag: '3 bodies',
    description: 'Three stars chase each other along one path shaped like an 8. Nobody knew this was possible until 1993.'
  },
  'lagrange-trojans': {
    name: 'Places that stand still',
    tag: '13 bodies',
    description: 'There are points where the pull of star and planet balance. Asteroids park there, and so does the JWST telescope.'
  },
  'accretion-disk': {
    name: 'Rocks becoming planets',
    tag: '24 bodies',
    description: 'A crowd of rocks circles a star. They bump, stick together and slowly grow.'
  },
  'black-hole-system': {
    name: 'Gargantua, the black hole',
    tag: '19 bodies',
    description: 'A black hole 850 times the mass of a small star. Fly too close and there is no way back.'
  },
  'tidal-disruption': {
    name: 'Pulled into threads',
    tag: '5 bodies',
    description: 'Two planets dive at a black hole. The near side is pulled harder than the far side, and they tear.'
  },
  'binary-black-hole-merger': {
    name: 'Two black holes become one',
    tag: '4 bodies',
    description: 'Two black holes spiral together, each lap faster, until they are one. LIGO first heard this sound in 2015.'
  },
  'galaxy-collision': {
    name: 'Two galaxies meet',
    tag: '1,600 stars',
    description: 'Sixteen hundred stars slide past each other. Almost none of them touch, yet both galaxies are pulled out of shape.'
  }
};

export const MISSION_TRANSLATIONS_EN: Record<
  string,
  { title: string; badge: string; goal: string; hint: string }
> = {
  'habitable-engineer': {
    title: 'A world with water',
    badge: 'Habitable zone',
    goal: 'Add a planet that stays inside the ring where water can be liquid, on a nearly round path.',
    hint: 'The ring shows up when you open the scene. Aim sideways to the star, not at it. If the path is an oval, select the planet and choose “Make it circle”.'
  },
  'gravity-slingshot': {
    title: 'Leave and never return',
    badge: 'Escape speed',
    goal: 'Make one body fly fast enough to leave the system for good.',
    hint: 'Select a planet and keep choosing “Push”. Or add a rock and pull back very far.'
  },
  'symplectic-rewind': {
    title: 'Turn back time',
    badge: 'Reversible',
    goal: 'Run the figure eight backward for a second and a half with almost no error.',
    hint: 'Open the scene, choose “Yoshida 4th order” in Controls, then drag the time wheel to the left.'
  },
  'extreme-astrophysics': {
    title: 'Too close',
    badge: 'Tearing and explosions',
    goal: 'See a world torn apart by a black hole, blow up a star, or crush something into a black hole.',
    hint: 'Open the scene and wait. Or select any body and choose “Explode”.'
  },
  'ligo-gw-hunter': {
    title: 'Hear two black holes merge',
    badge: 'Gravitational waves',
    goal: 'Watch two black holes spiral into one.',
    hint: 'Open the scene, turn sound on and wait for the last laps.'
  }
};

export function t(
  key: TranslationKey,
  locale: Locale,
  params?: Record<string, string | number>
): string {
  const dict = locale === 'en' ? TRANSLATIONS_EN : TRANSLATIONS_VI;
  let text: string = dict[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function getPresetLocalized(
  preset: { id: string; name: string; tag: string; description: string },
  locale: Locale
): { name: string; tag: string; description: string } {
  if (locale === 'en' && PRESET_TRANSLATIONS_EN[preset.id]) {
    return PRESET_TRANSLATIONS_EN[preset.id];
  }
  return { name: preset.name, tag: preset.tag, description: preset.description };
}

export function getMissionLocalized(
  mission: { id: string; title: string; badge: string; goal: string; hint: string },
  locale: Locale
): { title: string; badge: string; goal: string; hint: string } {
  if (locale === 'en' && MISSION_TRANSLATIONS_EN[mission.id]) {
    return MISSION_TRANSLATIONS_EN[mission.id];
  }
  return { title: mission.title, badge: mission.badge, goal: mission.goal, hint: mission.hint };
}

/**
 * Áp bản dịch tĩnh cho toàn bộ DOM có data-i18n*.
 * Lưu ý: KHÔNG gắn data-i18n trực tiếp lên nút chứa SVG icon; chỉ gắn vào <span> chữ bên trong.
 */
export function applyDomTranslations(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;

  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n as TranslationKey;
    if (key in STRINGS) {
      el.textContent = t(key, locale);
    }
  });

  document.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
    const key = el.dataset.i18nTitle as TranslationKey;
    if (key in STRINGS) {
      el.title = t(key, locale);
    }
  });

  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
    const key = el.dataset.i18nAria as TranslationKey;
    if (key in STRINGS) {
      el.setAttribute('aria-label', t(key, locale));
    }
  });

  document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach((el) => {
    const key = el.dataset.i18nPlaceholder as TranslationKey;
    if (key in STRINGS) {
      el.placeholder = t(key, locale);
    }
  });
}
