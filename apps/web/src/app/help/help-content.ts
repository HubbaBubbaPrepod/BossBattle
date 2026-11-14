import type { HomeLocale } from '../home/home-copy';

export const helpArticles = [
  {
    id: 'start',
    href: '/become-a-streamer',
    ru: [
      'Начало работы и инвайты',
      'После входа доступна общая библиотека. Для функций стримера откройте «Стать стримером» и активируйте полученный инвайт. Код даёт доступ его получателю: не публикуйте его. Автоматическая выдача через Telegram пока не заявлена как работающая.',
    ],
    en: [
      'Getting started and invitations',
      'After signing in you can use the shared library. Open “Become a streamer” and redeem your invitation for streamer features. The code grants access to its recipient: keep it private. Automated Telegram invitation distribution is not currently promised.',
    ],
  },
  {
    id: 'bosses',
    href: '/dashboard/bosses',
    ru: [
      'Боссы и постоянная очередь',
      'Создайте босса или возьмите копию из общей библиотеки. Настройте изображения, HP-бар, состояния удара и смерти в редакторе. В «Мои боссы» включайте и переставляйте противников. Ручной запуск боя не нужен: HP сохраняется между стримами, после смерти включается следующий босс.',
    ],
    en: [
      'Bosses and persistent queue',
      'Create a boss or import a copy from the shared library. Configure images, the HP bar and hit/death states in the editor. Enable and reorder opponents in “My bosses”. No manual start is needed: HP persists between streams and the next boss appears after defeat.',
    ],
  },
  {
    id: 'boss-editor',
    href: '/dashboard/bosses',
    ru: [
      'Редактор босса и HP-бара: пошагово',
      'Откройте «Мои боссы → Редактировать». Во вкладке «HP И УРОВНИ» задайте базовое HP и схему роста; ползунок уровня проверяет расчёт, а не меняет текущий бой. Во вкладке «HP-БАР / СЛОИ» сначала выберите шаблон: это полный сброс слоёв, не добавление поверх старых настроек. Затем выберите слой «Здоровье», «Подложка», «Рамка», текст или декор и измените цвет, изображение, прозрачность и порядок наложения. Для изображения выберите «Целиком, без обрезки», «Заполнить с обрезкой» или «Растянуть». Перемещение слоёв — внутренняя композиция, а размер и положение всего виджета на сцене меняются в OBS. Ползунок HP в предпросмотре не наносит урон. Сохраните босса перед проверкой источника OBS.',
    ],
    en: [
      'Boss and HP-bar editor: step by step',
      'Open “My bosses → Edit”. In “HP and levels”, set base HP and progression; the level preview checks the calculation, not the live battle. In “HP bar / Layers”, choose a preset first: it completely resets layers rather than adding to old settings. Select Health, Track, Frame, text or decoration and change its color, image, opacity and stacking order. For images choose contain, cover or stretch. Layer positioning controls internal composition; move and resize the whole scene widget in OBS. The HP preview slider does not deal damage. Save the boss before checking the OBS source.',
    ],
  },
  {
    id: 'boss-visibility',
    href: '/dashboard/bosses',
    ru: [
      'Скрытие босса и тест удара/смерти в OBS',
      'В редакторе во вкладке OBS выключите «ПОКАЗЫВАТЬ БОССА В OBS», чтобы скрыть персонажа. HP-бар остаётся видимым. Положение персонажа выбирается относительно бара: над, под, слева или справа. Для реакции только на события включите «ПОЯВЛЯТЬСЯ ТОЛЬКО ПРИ УДАРЕ» и время показа от 0,5 до 30 секунд. Повторный удар продлевает показ. Сохраните настройки, затем нажмите «ТЕСТ УДАРА В OBS» или «ТЕСТ СМЕРТИ В OBS». Эти кнопки доступны для личной стримерской копии, а не публикации общей библиотеки. Проверяйте подключённый Browser Source: локальный предпросмотр не подтверждает доставку теста.',
    ],
    en: [
      'Boss visibility and OBS hit/death tests',
      'In the editor’s OBS tab, disable “Show boss in OBS” to hide the character. The HP bar stays visible. Place the character above, below, left or right of the bar. For event-only reactions, enable “Appear only on hit” and set 0.5–30 seconds. Another hit extends visibility. Save, then use “Test hit in OBS” or “Test death in OBS”. These buttons are available for a personal streamer copy, not shared-library publishing. Check the connected Browser source: local preview alone does not confirm test delivery.',
    ],
  },
  {
    id: 'obs',
    href: '/dashboard/bosses#obs-source',
    ru: [
      'Добавить виджет в OBS',
      'Получите ссылку в настройках нужного виджета. В OBS добавьте источник «Браузер», вставьте ссылку и задайте размер 1920×1080. Положение и размер на сцене меняйте в OBS. У боссов одна ссылка на всю очередь, у групп оповещений — свои ссылки. Не публикуйте ссылку: в ней секретный токен.',
    ],
    en: [
      'Add a widget to OBS',
      'Get the URL from the widget settings. Add a Browser source in OBS, paste the URL and set 1920×1080. Adjust its scene size and position in OBS. Bosses share one queue URL; alert groups have separate URLs. Do not publish URLs: they contain secret tokens.',
    ],
  },
  {
    id: 'alerts',
    href: '/dashboard/widgets/alerts',
    ru: [
      'Оповещения и проверка доставки',
      'Настройте группу и вариации по типу события, изображения, звук и текст. Сохраните настройки перед тестом. Добавьте ссылку нужной группы в OBS и отправьте тест из редактора. Если тест не появился, проверьте правильную группу, активность источника, доступность API и соединение виджета. Предпросмотр сам по себе не доказывает доставку в OBS.',
    ],
    en: [
      'Alerts and delivery checks',
      'Configure a group and event variations, images, sound and text. Save before testing. Add the matching group URL to OBS and send a test from the editor. If nothing appears, check the group, active source, API availability and widget connection. An editor preview alone does not prove OBS delivery.',
    ],
  },
  {
    id: 'tops',
    href: '/dashboard/widgets/leaderboard',
    ru: [
      'Топ дамагеров',
      'Создайте отдельные виджеты для нужных периодов и настройте оформление каждого. Несколько топов можно одновременно добавить в OBS отдельными источниками. Проверяйте период и используете ли вы тестовые данные, прежде чем считать предпросмотр реальной статистикой.',
    ],
    en: [
      'Top damage dealers',
      'Create separate widgets for the periods you need and style each one. Add several leaderboards to OBS as separate sources. Check the period and whether sample data is enabled before treating a preview as real statistics.',
    ],
  },
  {
    id: 'twitch',
    href: '/dashboard/account',
    ru: [
      'Twitch и Channel Points',
      'Подключите Twitch в аккаунте стримера. В «Мои боссы → Награды и урон» задайте стоимость в баллах и урон, сохраните и синхронизируйте. Зрители используют награды канала в Twitch. Если награды не работают, проверьте состояние подключения и необходимые разрешения. Баллы не являются покупкой денег через Boss Battle.',
    ],
    en: [
      'Twitch and Channel Points',
      'Connect Twitch in your streamer account. In “My bosses → Rewards and damage”, set point costs and damage, then save and synchronize. Viewers use Twitch channel rewards. If they do not work, check integration health and required permissions. Points are not a purchase of money through Boss Battle.',
    ],
  },
  {
    id: 'viewer-boss',
    href: '/dashboard/bosses#viewer-boss',
    ru: [
      'Режим зрителя-босса',
      'Режим необязателен и по умолчанию выключен. В «Мои боссы» включите его, задайте HP будущих боёв и шаблон оформления. Отключение отменяет ожидающие назначения, но не прерывает активного зрителя-босса. Изменение будущего HP не сбрасывает текущий бой.',
    ],
    en: [
      'Viewer-boss mode',
      'This optional mode is off by default. Enable it in “My bosses”, set HP for future battles and choose an appearance template. Disabling cancels pending assignments but does not interrupt an active viewer boss. Changing future HP does not reset the current battle.',
    ],
  },
  {
    id: 'moderation',
    href: '/dashboard/moderation',
    ru: [
      'Модерация канала',
      'Настройте запрещённые слова и темы, фильтрацию сообщений и доверенных модераторов в стримерской модерации. Это настройки вашего канала, а не админка сотрудников Boss Battle. Не передавайте модераторам свой аккаунт или ссылки виджетов с токенами.',
    ],
    en: [
      'Channel moderation',
      'Configure blocked words/topics, message filtering and trusted moderators in streamer moderation. These settings belong to your channel, not the Boss Battle staff administration. Do not share your account or token-bearing widget URLs with moderators.',
    ],
  },
  {
    id: 'payments',
    href: '/dashboard/donations',
    ru: [
      'Донаты, валюты и выплаты: текущий статус',
      'Настройки сумм, валют, комиссии и урона доступны для подготовки. Реальные приём денег и выплаты пока отключены. YooKassa и Yuno — заготовки интеграций; DonationAlerts рассматривается только как направление выплаты, не источник сообщений. Тест или расчёт суммы не означает реальный платёж.',
    ],
    en: [
      'Donations, currencies and payouts: current status',
      'Amount, currency, commission and damage settings are available for preparation. Real money collection and payouts are currently disabled. YooKassa and Yuno are integration scaffolds; DonationAlerts is considered only as a payout destination, not a message source. A test or quote is not a real payment.',
    ],
  },
  {
    id: 'troubleshooting',
    href: '/dashboard/events',
    ru: [
      'Если урон или виджет не работают',
      'Проверьте API, актуальную ссылку и соединение источника OBS, затем журнал событий. Сравните источник события, правила урона и состояние обработки. Не повторяйте реальные платежи для проверки. Для диагностики запишите время, виджет и текст ошибки; удалите токены, коды инвайтов и персональные данные из скриншотов.',
    ],
    en: [
      'If damage or a widget is not working',
      'Check the API, current URL and OBS source connection, then the event log. Compare the event source, damage rules and processing status. Do not repeat real payments for testing. Record the time, widget and error text; remove tokens, invitation codes and personal data from screenshots.',
    ],
  },
] as const;

export function searchHelp(query: string, locale: HomeLocale) {
  const terms = query
    .normalize('NFKC')
    .toLocaleLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return helpArticles.filter((article) => {
    const text = article[locale]
      .join(' ')
      .normalize('NFKC')
      .toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
