export const homeLocales = ['ru', 'en'] as const;

export type HomeLocale = (typeof homeLocales)[number];

export function resolveHomeLocale(value: string | undefined): HomeLocale {
  return value === 'en' ? 'en' : 'ru';
}

export const homeCopy = {
  ru: {
    navigationLabel: 'Основная навигация',
    languageLabel: 'Язык',
    backToTopLabel: 'Boss Battle — наверх',
    nav: ['Как это работает', 'События чата', 'FAQ'],
    title: ['Выпусти босса.', 'Пусть чат его добьёт.'],
    sources: [
      ['Фолловы', 'наносят урон'],
      ['Подписки', 'наносят урон'],
      ['Channel Points', 'наносят урон'],
      ['Донаты', 'наносят урон'],
    ],
    signIn: 'Войти через Twitch',
    replay: 'Повторить заставку',
    apiUnavailable: 'Сервер API не запущен — вход временно недоступен.',
    preview: {
      ariaLabel: 'Следующий босс',
      nextBoss: 'Следующий босс',
      startsSoon: 'Бой скоро начнётся',
      lastHit: 'Последний удар',
      usedPoints: 'использовал Channel Points!',
      tookDamage: 'Босс получил урон!',
      motto: '✣ Твои действия — его конец ✣',
    },
    intro: {
      ariaLabel: 'Заставка Boss Battle',
      skip: 'Удерживайте, чтобы пропустить',
      keys: 'ESC или ENTER',
      level: 'УРОВЕНЬ 12',
      demonAriaLabel: 'Рогатый демон получает урон и погибает',
      hint: 'Четыре события. Один общий враг.',
    },
  },
  en: {
    navigationLabel: 'Main navigation',
    languageLabel: 'Language',
    backToTopLabel: 'Boss Battle — back to top',
    nav: ['How it works', 'Chat events', 'FAQ'],
    title: ['Release the boss.', 'Let chat finish it.'],
    sources: [
      ['Follows', 'deal damage'],
      ['Subscriptions', 'deal damage'],
      ['Channel Points', 'deal damage'],
      ['Donations', 'deal damage'],
    ],
    signIn: 'Sign in with Twitch',
    replay: 'Replay intro',
    apiUnavailable: 'The API is offline — sign-in is temporarily unavailable.',
    preview: {
      ariaLabel: 'Next boss',
      nextBoss: 'Next boss',
      startsSoon: 'Battle starts soon',
      lastHit: 'Last hit',
      usedPoints: 'used Channel Points!',
      tookDamage: 'The boss took damage!',
      motto: '✣ Your actions — its end ✣',
    },
    intro: {
      ariaLabel: 'Boss Battle intro',
      skip: 'Hold to skip',
      keys: 'ESC or ENTER',
      level: 'LEVEL 12',
      demonAriaLabel: 'A horned demon takes damage and dies',
      hint: 'Four events. One shared enemy.',
    },
  },
} as const satisfies Record<HomeLocale, HomeCopy>;

type HomeCopy = Readonly<{
  navigationLabel: string;
  languageLabel: string;
  backToTopLabel: string;
  nav: readonly [string, string, string];
  title: readonly [string, string];
  sources: readonly [
    readonly [string, string],
    readonly [string, string],
    readonly [string, string],
    readonly [string, string],
  ];
  signIn: string;
  replay: string;
  apiUnavailable: string;
  preview: Readonly<{
    ariaLabel: string;
    nextBoss: string;
    startsSoon: string;
    lastHit: string;
    usedPoints: string;
    tookDamage: string;
    motto: string;
  }>;
  intro: Readonly<{
    ariaLabel: string;
    skip: string;
    keys: string;
    level: string;
    demonAriaLabel: string;
    hint: string;
  }>;
}>;
