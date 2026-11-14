# Implementation plan

Status: draft 0.1

## Основной актуальный план — 2026-10-11

[Единый план до запуска на русском](production-roadmap.ru.md) задаёт текущую
очерёдность, весь обязательный объём и условия активации. Разделы ниже — история
и детализация, не самостоятельный конкурирующий план. Новое решение владельца:
заранее закончить платёжные адаптеры и весь финансовый sandbox-путь, оставляя
боевые деньги выключенными до подключения ИП/провайдеров и отдельной приёмки.
Прежнее ограничение «только заглушки, адаптеры потом» этим решением уточнено.

## Дополнение к плану: команда сервиса и публичная информация — 2026-10-03

Это обязательные блоки до закрытой беты, а не уже реализованные функции.
Админка команды Boss Battle отделена от дашборда стримера и его модераторов.
Наличие инструментов для стримеров и зрителей не означает завершения этих
интерфейсов или готовности административной части.

### Админка владельца и сотрудников Boss Battle

2026-10-11: добавлена вкладка чтения очереди общей библиотеки для владельца и
служебной роли `content`, отдельный GET API и повторная проверка активных прав
в транзакции. По 25 заявок, только метаданные, без приватных медиа. Одобрение,
отклонение, предпросмотр и журнал решений ещё не реализованы в служебной админке.
Проверки HTTP и интерфейса выполнены с подменами зависимостей; PostgreSQL-приёмка
этого этапа остаётся до восстановления локальной БД. Реальные права не выдавались.

Обновление после восстановления Docker 2026-10-11: 6 PostgreSQL-проверок очереди
прошли на отдельной тестовой БД. Development миграция 0037 применена после dump;
API/worker снова работают, БД/Redis/MinIO healthy. Браузерная приёмка служебной
очереди ещё впереди. Актуальный checkpoint и дальнейший порядок — в едином плане.

Начат серверный фундамент: отдельные служебные роли в БД, проверка текущих прав
на каждом запросе и защищённый `GET /api/v1/admin/access`. Реализованы серверные
чтение роли/версии и назначение/отзыв владельцем с причиной, подтверждением,
транзакционным аудитом и защитой последнего активного владельца. Добавлена
постраничная серверная выдача аудита владельцу с фильтром по аккаунту.
Добавлен отдельный пиксельный `/admin`: серверная проверка доступа, загрузка
аккаунта по UUID, смена/отзыв роли с причиной и подтверждением, журнал с фильтром
и курсорными страницами. При отказе в доступе интерфейс скрывает данные и
блокирует действия; неудачная смена прав требует новой загрузки аккаунта.
Добавлен базовый обзор сервиса для владельца и аналитика: период 1–90 дней UTC,
регистрации, текущие аккаунты/стримерский доступ/бои, входящие события по источнику
и состоянию обработки, таблица и CSV. Симулятор выделен отдельно, приватные
сообщения/токены/тексты ошибок не выдаются, финансовых показателей нет.
Добавлен поиск аккаунтов для владельца и поддержки: UUID или начало имени,
адреса страницы и Twitch-логина, по 25 результатов с серверной перепроверкой прав.
Вкладка «Пользователи» не выдаёт прав автоматически и не содержит секретов.
Основа блокировки/восстановления в БД добавлена: отдельная версия статуса,
транзакционный аудит причины, удаление сессий, защита владельцев и гонок.
HTTP-чтение для владельца/поддержки и подтверждённое изменение для владельца
добавлены с проверкой Origin и версий. Форма подтверждения добавлена во вкладку
«Пользователи»: причина, сброс подтверждения при правках, повторная загрузка
после результата или ошибки; поддержка видит состояние без права изменения.
Демо-проверка в браузере выполнена без реальных изменений. Добавлен журнал
блокировок/восстановлений для владельца: серверный фильтр по аккаунту, курсорные
страницы, причины и авторы решений. Приёмка с реальным владельцем ещё впереди;
Добавлен серверный список инвайтов для владельца и вкладка в админке: состояние,
срок и использование, по 25 записей UUID, без выдачи кодов или хешей.
Серверные создание и отзыв добавлены с подтверждением, причиной, проверкой Origin
и транзакционным аудитом (миграция 0037). Код генерирует сервер; в БД только хеш,
повторно получить код из списка нельзя. Отзыв не снимает уже выданный доступ.
Формы создания/отзыва добавлены: причина, срок, явное подтверждение и однократный
показ кода без сохранения в браузере. Правки и повторная загрузка снимают
подтверждение; после неопределённой ошибки новая операция заблокирована до
успешного чтения списка. Демо-приёмка выдачи, скрытия кода, отзыва, ошибки сети и
пагинации 25+2 выполнена без БД. Журнал инвайтов и приёмка с реальным владельцем
ещё впереди; миграция 0037 пока применена только к тестовой БД.
Серверное чтение журнала выдачи/отзыва реализовано: активный владелец, фильтр по
инвайту, курсор по времени/UUID, без секретов. Проверены 28 PostgreSQL-тестов
инвайтов и 175 HTTP-тестов админки. Интерфейс журнала подключён для владельца:
фильтр UUID, автор, причина, действие, срок и страницы по 25 записей. Демо-приёмка
25+2 страниц, фильтра и буквального отображения HTML-причины выполнена; реальные
права, миграция и приёмка работающего API остаются впереди.
Автоматических назначений нет. Первоначальное назначение владельца, расширенные
отчёты/диагностика и остальные служебные операции ещё не сделаны. Приёмка с реальным владельцем
остаётся после отдельно подтверждённого назначения; демо не выдаёт прав.
Подробности: [Service administration](architecture/service-administration.md).

- Отдельный служебный интерфейс в общем дизайне, с серверной проверкой прав.
  Владелец назначает и отзывает доступ сотрудников. Раздельные права для
  поддержки, проверки контента, отчётов и управления сервисом; сотрудникам
  выдаётся только необходимый доступ. Модератор стримера не получает эти права.
- Обзор сервиса: регистрации, стримеры, активность, события, ошибки и состояние
  интеграций за выбранный период. Отчёты и выгрузки с фильтрами и понятным
  определением показателей, без фиктивных финансовых данных.
- Управление пользователями и стримерами: поиск, роли, инвайты, блокировки,
  причины решений и восстановление доступа. Изменения прав и блокировки
  требуют подтверждения и сохраняются в журнале действий.
- Проверка общей библиотеки, жалобы на контент и пользователей, причины
  отклонения и очередь обращений в поддержку. Не путать это с фильтрацией
  сообщений конкретного стримера.
- Диагностика доставки событий и OBS, очередей и ошибок обработки без показа
  токенов и секретов. Повторная обработка допускается только с защитой от
  повторного урона и финансовых операций.
- Финансовый раздел пока показывает отключённые провайдеры и существующий
  внутренний учёт с явным разделением тестовых данных и реальных операций.
  Настоящие платежи, выплаты, возвраты и финансовая сверка включаются позднее.
- Аудит служебных действий: кто, когда, что изменил и по какой причине.
  Проверки отказа в доступе, отзыва прав и ограничения персональных данных.
  Поддержка не получает неограниченный доступ к приватным сообщениям или деньгам.

### Документация, помощь и контакты на сайте

Начат публичный `/faq/help`, доступный без сессии/API: 12 разделов, поиск по словам,
RU/EN, навигация к настройкам, предупреждения о секретных ссылках и отключённых
деньгах. Добавлены ссылки с главной и FAQ. Демо-проверены русский/английский поиск
и пустой результат; 12 тестов помощи/главной, типизация и линтер прошли.
Это базовые инструкции, не полный закрытый блок: подробные руководства по
редакторам, правила/конфиденциальность, журнал обновлений, утверждённые контакты,
рабочие обращения и защищённые инструкции сотрудникам ещё нужны.
Добавлены сверенные с редактором инструкции по слоям HP-бара, полному сбросу
шаблона, видимости персонажа, реакции только на удар и тестам в OBS. Обнаружен
отдельный риск: Twitch-логины становятся publicSlug без резервирования служебных
маршрутов. По решению владельца страницы стримеров всегда `/ник`, без суффиксов
и `/u`. Помощь перенесена в `/faq/help` без перенаправления с `/help`, чтобы не
занимать ник help. Админка планируется на отдельном домене, с сохранением проверки
прав; другие корневые служебные адреса ещё требуют проверки конфликтов.
Под «документацией» владелец в первую очередь подразумевает юридические документы:
политику конфиденциальности, правила использования и правила контента. Помощь
остаётся дополнительным разделом; не подменяет эти обязательные документы.
Добавлены отдельные публичные проекты `/faq/legal/privacy`, `/faq/legal/terms`
и `/faq/legal/content`, общий список и ссылки с главной, FAQ и помощи.
Все явно не утверждены и закрыты от индексации; новые корневые адреса не заняты.
Реквизиты, контакты, сроки хранения, юридическая сверка и английская версия
остаются обязательными до выпуска. Подготовка не включает реальные деньги.
Чеклист: [Подготовка юридических документов](product/legal-publication-checklist.md).
Добавлена кнопка выхода в общем личном кабинете: POST существующего logout,
очистка кэшированных ссылок boss-bar/alerts/leaderboard в браузере без удаления
настроек виджетов, полная навигация после подтверждённого результата. Ошибки
сети/хранилища не подменяются успехом. Ключи OBS не отзываются. Проверены
22 теста аккаунта/документов, типизация и линтер; живой браузерный сценарий
и межвкладочная синхронизация ещё не подтверждены.
Серверный logout теперь требует точный Origin сайта до удаления сессии;
ответы logout/session не кэшируются. 16 тестов авторизации, включая реальный
Nest HTTP-слой с тестовым хранилищем, прошли; проверены cookie, 401 после выхода,
отказы Origin и отсутствие успеха при ошибке удаления. Сборка, типизация и
линтер API прошли. Это не приёмка реального OAuth или браузера.
На этой проверке локальный Docker Engine оказался выключен: PostgreSQL-тест
сессии не смог подключиться к 55432. Запуск существующего Docker Desktop
инициирован без установки/удаления данных; подтверждение готовности контейнеров
и повторный PostgreSQL-тест остаются впереди. API на 3001 пока не запущен,
изменение logout не считается развёрнутым только по факту сборки.
Уточнение диагностики: Docker Desktop 4.73.0 упал при инициализации Inference
Manager на `AppData/Local/Docker/run/dockerInference` (ошибка доступа к runtime
socket/reparse point). В журнале подтверждены `backend crashed` и остановка
движков; зависшие собственные CLI-проверки остановлены. Factory reset,
удаление runtime-объектов/томов и системные изменения не выполнялись.
Восстановление Docker и живого API ещё требует отдельного решения.
Параллельно закрыт OAuth open-redirect: обратные слеши, управляющие символы,
внешние/двойные начальные слеши в returnTo заменяются на /dashboard при старте
и повторно перед callback-redirect. 39 тестов авторизации прошли; реальные
OAuth/OBS/БД-сценарии этим не подтверждаются.
Добавлена межвкладочная сигнализация выхода через BroadcastChannel без хранения
сообщений/токенов: только тип, версия и исход очистки. Приватные оболочки
дашборда/пользователя/каталога/админки снимают дочерний интерфейс и проходят
повторный вход через главную; при отказе очистки остаётся предупреждение.
Возврат приватной страницы из back/forward cache также ведёт через свежую
проверку сессии. OBS и публичные страницы не подписаны на сигнал.
Кэш ссылок повторно очищается после ответа logout. Живая браузерная приёмка
двух вкладок, восстановление Docker и фактическая проверка OBS остаются впереди.
132 теста аккаунта/канала/админки прошли, включая доставку двум независимым
нативным BroadcastChannel-подписчикам в Node, очистку после обновления ссылки
во время logout, malformed-сообщения, cleanup и back/forward restore. Типизация
и линтер прошли; Node-доставка не подменяет браузерную приёмку.

- Публичный центр помощи с навигацией и поиском: начало работы, получение
  инвайта, создание и импорт боссов, редакторы, OBS, Twitch/Channel Points,
  оповещения, топы, зритель-босс, модерация и решение типичных проблем.
- Для каждого виджета: как получить ссылку, безопасно добавить источник в OBS,
  задать размер и положение в OBS, отправить тест и проверить подключение.
  Ссылки с токенами нельзя публиковать в документации или обращениях.
- Обновлённые «Как это работает» и FAQ, контакты поддержки и обращения
  из интерфейса. Адреса почты и ссылки на каналы утверждает владелец;
  не выдумывать контакты и не публиковать неработающие формы.
- Информация о Boss Battle, журнал обновлений и понятные ссылки в шапке/подвале.
  Правила сервиса, конфиденциальность и правила контента должны быть доступны;
  финансовые условия и сведения оператора уточняются до включения денег.
- Пользовательские инструкции на русском и английском в рамках существующей
  локализации. Отдельные внутренние инструкции сотрудникам: поддержка,
  проверка контента, инциденты, отчёты и восстановление после сбоев.
- Приёмка: ссылки не ведут в пустоту, инструкции соответствуют текущему UI,
  публичная помощь доступна без входа, служебные инструкции защищены правами.

### Обновлённый порядок работ

1. Отключённые платёжные заготовки и устранение ошибочной DA-схемы.
2. Редактор боссов и HP-bar.
3. OBS-виджеты, оповещения и топы.
4. Стримерская модерация.
5. Зритель-босс.
6. Дашборд и публичная страница стримера.
7. Вход, инвайты и реальные Twitch-события.
8. Админка владельца и сотрудников Boss Battle.
9. Twitch Extension.
10. Публичная документация, контакты и внутренние инструкции. Инструкции
    писать по мере завершения функций; здесь закрыть полноту и актуальность.
11. Production-инфраструктура, безопасность и закрытая бета без денег.
12. Позднее — согласование и включение настоящих платежей и выплат.

## Current delivery scope — 2026-10-03

Donation commission checkpoint: migration 0033 sets 12% for new accounts and
upgrades untouched legacy 10% revision-1 policies, preserving custom/revised
policies and frozen financial snapshots. Applied to local development and test
databases; live payments remain disabled.

Runtime progress: the API no longer registers DA ingestion routes or receiver
services; the account UI no longer offers DA intake. Newly processed queued DA
events are ignored without damage. Disabled streamer-guarded payment integration
boundaries expose YooKassa/Yuno plans and payout-only DA, rejecting money operations
without network/ledger activity. The payout page labels the phase disabled and
keeps payout buttons disabled regardless of saved capability rows. Existing data
is retained. The domain now has a pure integer commission-cover estimate with
exact requested net and damage independent of the surcharge; legacy persisted
quote rounding is unchanged. Public preview API now reads the published page,
active battle and saved commission policy without financial writes or payment
accounts. The donor form now requests that preview, offers commission cover and
displays gross/fee/net with unchanged damage. Input changes reset the estimate and
the payment button stays disabled. Frozen checkout snapshot integration, real adapters and financial acceptance remain unfinished;
this checkpoint does not finish the payment skeleton stage.

The latest user decision takes precedence over the historical checkpoints below:
finish all non-payment functionality first, including frontend, editors, moderation,
viewer bosses, identity/invites, Twitch events/Channel Points, OBS, Twitch Extension
and operational readiness. Real money processing is deferred, not cancelled.

Prepare disabled integration boundaries and truthful UI states for:

- YooKassa: planned Russian card/SBP checkout and separately approved payouts;
- Yuno: planned foreign payment routing, subject to merchant/provider eligibility;
- DonationAlerts: proposed payout destination only, subject to a confirmed transfer
  mechanism. Do not receive/read DonationAlerts donations or messages.

Placeholders must perform no external payment/payout calls, create no successful
financial transactions, credit no spendable balance and grant no provider
capabilities. Existing credentials must not automatically enable money flows.
Unsupported operations must return an explicit unavailable state. Keep combat
tests separate from financial records and make their test status visible.

Implement provider-independent commission previews and contracts for checkout,
payout, refund and status handling without pretending to implement undocumented
provider APIs. The donor-cover option covers donation commission only; payout
commission is separate, and the surcharge must not increase damage. Provider
contracts, live credentials, real settlements and live-money acceptance tests are
outside this delivery phase.

Immediate sequence: disable obsolete DonationAlerts intake, prepare the disabled
provider boundaries/UI, then close the editor/OBS, moderation, public-page and
Twitch gaps. Check each finished slice; payment-provider approval must not block
unrelated non-payment development. This scope is not yet implemented merely by
being recorded here.

## Current gap checkpoint — 2026-10-02

The shared personal/community boss editor now includes inline HP-bar presets and
layer controls (visibility, fill/track/frame colors, geometry, opacity, stacking,
corners and text), saved in optional `appearance.hpBar`. Preview and OBS share the
renderer; inline styles override assigned templates and clearing restores them.
Presets replace the complete document. Uploaded image layers and fill textures now
support contain/cover/stretch, and HP-bar hit/death reactions support configurable
kind/duration and reduced-motion. The full character-layer editor, critical/heal
routing and authenticated end-to-end OBS verification are still incomplete; this
is not the production gate.

The overall goal is active and is not feature-complete. Operator approval of
community bosses is not streamer moderation. `/dashboard/moderation` now has
persisted message filters (profanity, links, custom literal words/phrases), applied
server-side before confirmed public donor messages enter the hit outbox and OBS.
Private donor originals and battle damage are unchanged. Migration `0028` was
applied locally; five filter unit cases and nine payment pipeline integration
cases passed, including filtered public text/private original and version conflict.

Literal ban words/phrases are now separate from replacement words in the dashboard.
The optional `blockedWords` filter suppresses the whole public donor message before
masking and speech; old JSON documents remain valid without a migration. This is
not semantic topic detection or image/video analysis. Boss editors now store
author-declared content ratings/topics/safety flags. An optional enabled streamer
policy blocks unlabelled/disallowed new starts and personal creation/import, and
skips disallowed entries in the next-boss queue. Active battles are not interrupted;
alert media and viewer-boss appearance are not yet covered by this policy.

Priority work, in order:

1. Complete streamer moderation: forbidden content topics/tags and coverage of
   future external message sources. Persisted custom-word and profanity/link
   filters and scoped trusted moderators are implemented. Streamers grant/revoke
   access by account ID; `/moderation` exposes only public succeeded donation
   messages, masks anonymous names and excludes finance/private message fields.
   Hides are audited and emit durable OBS clear commands (`0029` migration).
   PostgreSQL integration coverage includes no-grant/revoked/cross-channel denial,
   public-only projection, anonymous names, and idempotent hide commands; actual
   OBS playback cancellation remains to be visually verified.
   Apply filtering before public message display and speech playback; do not
   label topic controls effective without content metadata/enforcement.
2. Finish viewer-boss controls: explicit default-off enable setting, candidate
   selection UI, configurable HP and appearance. Candidate persistence and
   accepted-candidate automatic transitions already exist.
   Default-off enable and future HP controls are now implemented (`0030`), with
   versioned settings and server-side gates on proposals, selection and starts.
   Disabling cancels pending candidates but preserves active combat. The dashboard
   now lists available candidates with reasons and expiry, polls every five
   seconds, and selects one through the scoped API without interrupting combat.
   OBS now renders the snapshotted Twitch avatar (or a name initial when unavailable)
   rather than the default demon. Versioned settings now select an owned enabled
   boss as the future viewer's visual template (`0031`): appearance/assets and its
   published HP-bar are copied at start, without copying boss identity/HP/progression.
   Ownership and content moderation are checked on selection and before starts.
   Editing uses the existing boss editor. Template edits, HP-bar publication and
   selection/clearing now refresh current viewer presentation through durable OBS
   commands, preserving identity, HP, combat versions and queue position. Concurrent
   damage/presentation updates have PostgreSQL coverage. Browser renderer QA at
   1920×1080 covers four positions, event-only appearance/hiding, missing/failed
   avatars and distinct zero-HP death frames (`viewer-boss-visual-qa.md`). Actual
   OBS delivery/visual verification remains pending.
3. Unify boss appearance and HP-bar editing with the OBS renderer. Add complete
   layer controls and real presets; publish presentation changes to active OBS
   clients without resetting battle HP. Live appearance, HP-bar assignment/removal
   and publication now refresh active presentation with durable OBS commands.
   HP/damage remain unchanged by presentation edits. The separate HP-bar editor
   is still not a complete unified editor.
4. Finish the public donation page using the observed DonationAlerts/MemeAlerts
   profile-and-form structure in the Boss Battle theme. Asset picker previews
   now preserve image proportions. The public page now places the profile/boss
   alongside the donation form, with a mobile jump link, readable fields and
   proportional images. Public idle artwork/viewer avatars replace the symbolic
   crown, without leaking private identity/audio fields. Browser QA covers Full HD
   and 390px, no horizontal overflow and independent RUB/USD/EUR presets. Full
   idle character layers and inline/published HP documents now use the shared
   editor/OBS renderers on the public page, with inline precedence and legacy
   fallback. OBS event-only hiding is deliberately not applied to this card.
   Live hit/death reactions on the public page and provider checkout remain pending.
5. Disable the obsolete DonationAlerts OAuth donation receiver and its account UI.
   DonationAlerts is a proposed payout destination, not a source of damage events.
6. Prepare disabled YooKassa/Yuno/payment and payout integration boundaries and
   truthful unavailable states, as specified in the current delivery scope above.
   Real checkout, settlements and provider contracting are deferred.
7. Verify a real Twitch reward redemption end to end: one source event -> one
   recorded hit -> expected HP delta -> OBS boss update and matching alert.
   Use explicitly non-financial tests for donation-style alerts while money flows
   are disabled; do not report those tests as confirmed provider payments.
8. Complete the remaining full-scope identity/invite integrations, Twitch
   Extension and production security/deployment/operations acceptance criteria.

Completed narrow fixes in this checkpoint: personal boss editors use the
dashboard shell/sidebar; uploaded image thumbnails are no longer cropped;
personal boss cards expose the idle image instead of a symbolic icon; OBS has
a default demon and distinct death/hit test HP states. These fixes are not a
claim that the full boss editor, live appearance updates or real payment path
is complete. Frontend/database typechecks and changed-file lint passed (one
Next image-optimization warning); real OBS visual verification is pending.

Payment research sources:

- DonationAlerts public payment terms list bank cards, YooMoney and VKPay, but
  do not identify the underlying card acquirer:
  https://www.donationalerts.com/terms-of-service/payments?cis=1
- MemeAlerts terms say third-party payment services process donations, without
  naming an acquirer: https://memealerts.com/terms
- MemeAlerts support explicitly distinguishes payments through DonationAlerts:
  https://memealerts.com/support
- DonationAlerts integration documentation: https://www.donationalerts.com/apidoc
- YooKassa split payments are a potential Russian platform rail, subject to
  onboarding and business-model approval; not proof of worldwide card coverage:
  https://yookassa.ru/developers/solutions-for-platforms/split-payments/basics

Do not infer a shared acquirer from a familiar payment method or unrelated
search results. Exact merchant eligibility, international acceptance and
beneficiary payout coverage require provider confirmation before selection.

This is a dependency sequence for the full product, not a reduced product scope.
Each stage leaves a runnable, testable vertical slice and establishes contracts
needed by the next stage.

## Stage 0 — decisions and repository foundation

- Review the domain, damage, API, Twitch, payment, and editor specifications.
- Choose package manager, ORM/query layer, test framework, WebSocket library,
  queue, object storage, and deployment target.
- Scaffold the monorepo applications and shared packages.
- Add local PostgreSQL and Redis development infrastructure.
- Define format, lint, typecheck, unit/integration test, and CI commands.
- Establish secret-safe configuration conventions.
- Package each runtime role as an independent OCI image with health, readiness,
  and graceful-shutdown behavior.

Exit: all applications build from a clean checkout; one documented command starts
local infrastructure and applications; the test database lifecycle is
deterministic.

Before public production, configure managed replicas, health checks, rolling
deployment, migration jobs, autoscaling rules, and managed/high-availability
stateful services according to `architecture/distributed-deployment.md`. Add
Helm definitions only when migrating to Kubernetes.

## Stage 1 — identity, bosses, and deterministic battle core

- Twitch streamer login without EventSub yet.
- Streamer, boss, progress, damage profile, battle, hit, and participant storage.
- Boss CRUD and progression calculation.
- Persistent boss runtime and automatic queue transitions.
- Damage engine with a protected development-only simulation adapter.
- Battle snapshot, hit feed, and leaderboard APIs.
- Transaction, concurrency, idempotency, and progression tests.

Exit: simultaneous hits cannot lose HP updates; a boss is defeated once and
advances once; leaderboard rebuild is deterministic; the next enabled boss is
activated automatically and HP survives streamer offline periods.

## Stage 2 — realtime and OBS rendering

- Outbox publisher and Redis-backed realtime fanout.
- Battle snapshot and ordered WebSocket events.
- Overlay access keys and rotation.
- Basic OBS boss bar and leaderboard.
- Reconnect, sequence-gap, stale-client, and Redis-loss handling.
- Browser visual tests at supported OBS resolutions.

Exit: overlays update without reload, recover from disconnect to authoritative
state, work across API instances, and cannot perform mutations.

## Stage 3 — boss bar editor and media pipeline

- Upload quarantine, validation, optimization, object storage, and CDN delivery.
- Simple and advanced layer editor.
- Preview states and animations.
- Draft, publish, revision history, and rollback.
- Original preset families inspired by, but not copied from, references.
- Custom boss image and viewer-avatar bindings.

Exit: published OBS matches preview; drafts never leak live; unsafe media is
rejected; historic battle snapshots remain renderable after edits.

## Stage 4 — Twitch combat integration

- Scope-aware OAuth health.
- EventSub verification, challenge, revocation, inbox, and processing.
- Subscription reconciliation.
- Managed Channel Points reward tiers.
- Follow, direct subscription, resubscription, and gift normalization.
- Twitch CLI integration tests and degraded dashboard states.

Exit: duplicate delivery creates one hit; gifts are not double-counted; deleted
rewards are detected; all enabled Twitch sources update live overlays.

## Stage 5 — public page and first payment rail

- Public-page draft/publish editor.
- Responsive boss state, damage tables, donation form, and payment status.
- Viewer Twitch authentication and anonymous display mode.
- Donation quote and provider-hosted checkout.
- First provider onboarding, fee split, webhook, refund, and reconciliation.
- Transaction operations UI and legal disclosure revisions.

Exit: a real provider test payment creates one transaction and one hit; client
tampering cannot alter money, damage, fees, recipient, or battle; retries are
idempotent; refunds reconcile.

Progress (2026-09-21): the server-authoritative donation quote foundation is
implemented with PostgreSQL persistence, frozen active-battle damage rules,
commission snapshots, five-minute expiry, and optional idempotency keys. Payment
account capability persistence, dashboard-safe listing, and server-side provider
selection by currency are also implemented. The provider-independent transaction
and operation ledgers, legal state transitions, concurrent checkout reservation,
verified-provider success application, public status polling, dashboard history,
and idempotent payment-to-hit pipeline are implemented. Real onboarding and
hosted-checkout adapters, webhook signature adapters, refunds, and reconciliation
remain in this stage.

## Stage 6 — viewer bosses, seasons, and expanded presentation

- Viewer-boss candidates and selection.
- Viewer boss themes and avatar snapshots.
- Top damage, killing blow, random participant, active chatter, and manual modes.
- Seasons and battle/boss/season/lifetime rankings.
- Richer OBS leaderboard layouts and public privacy controls.

Exit: viewer identity survives Twitch profile changes; ineligible accounts are
filtered; rankings rebuild from hits; privacy applies across all surfaces.

## Stage 7 — global payments

- Second connected-account provider adapter.
- Country/currency/provider capability matrix.
- Multi-currency damage configuration.
- Provider-specific onboarding and restrictions.
- Cross-provider reporting, reconciliation, and regional legal review.

Exit: one domain flow works through both providers; unsupported corridors stop
before checkout; rounding and fee allocation pass provider-specific matrices.

## Stage 8 — Twitch Extension

- Extension frontend and backend endpoints.
- Signed Twitch Extension JWT validation.
- Live boss, leaderboard, and personal contribution surfaces.
- Twitch-required configuration/broadcaster views, CSP, and review materials.

Exit: viewer identity cannot be forged; Extension and OBS show the same battle
version; Extension failure does not affect OBS or the public page.

## Stage 9 — production hardening and operations

- Operational dashboards, alerts, SLOs, backup and restore drills.
- Dead-letter handling and controlled replay.
- Payment audit workflows.
- Abuse, fraud, rate-limit, and content moderation controls.
- Retention/export/deletion workflows.
- Load tests and incident runbooks.

Exit: restore and replay cannot duplicate combat or money; declared latency and
availability are measured; operators trace provider event to hit and realtime
publication using correlation IDs.

## Cross-stage tests

- Unit tests for progression, bands, modifiers, and transitions.
- Property tests for HP invariants and non-overlapping money bands.
- PostgreSQL integration tests for transactions and concurrency.
- Contract tests for provider adapters and versioned wire schemas.
- End-to-end tests for setup, battle, viewer action, overlay, and death.
- Visual regression tests for editor and OBS states.
- Security tests for webhooks, replay, ownership, tokens, and uploads.
- Reconciliation tests from provider fixtures and reports.

## Cross-stage frontend delivery sequence

Frontend work follows `product/frontend-experience.md`; it is not postponed into
one final styling stage. Each backend slice exposes and verifies its real user
states before the next surface is added.

1. Approve the visual token sheet, original demon direction, first-visit
   storyboard, signed-out viewport, dashboard home, and mobile public page.
2. Implement the session-aware root gate, one-time intro, sign-in landing, and
   Russian/English copy structure.
3. Implement the dashboard control-room shell, battle states, boss library, and
   integration-health surfaces against real APIs.
4. Replace the current partial boss-bar editor with the approved three-pane
   editor and add deterministic visual fixtures.
5. Add the public-page editor and mobile donation/quote/checkout experience with
   the first payment rail.
6. Add viewer-boss selection, seasons, and richer leaderboard configuration.
7. Add provider capability/finance views for the global payment stage.
8. Build the Twitch Extension surface and its dashboard configuration as a
   separately packaged frontend.

Current frontend status (2026-09-24): the session-aware root gate, versioned
first-visit intro, reduced-motion/skip paths, portal reveal, responsive
signed-out landing, Twitch sign-in handoff, and persistent Russian/English copy
selection are implemented. The authenticated control-room dashboard now reads
real session, persisted boss, damage-event, transaction, and payment-account
APIs. It now presents 7/14/30-day accounting, a per-day table, recent applied
damage, and the persistent OBS boss without start/stop controls. The first
boss-library slice creates reusable bosses with linear HP progression,
follow/subscription damage, Channel Points tiers, and donation bands. Automated
browser coverage and the remaining boss edit/media states are still required
before sequence item 3 is closed. The ordinary-account community archive now
has persisted drafts, private/approved detail access, rejected-draft editing
and resubmission, catalog search/pagination, a unified community/personal boss
editor, community-to-personal copy entry, and a guarded operator moderation
queue. Boss creation now resolves the channel-wide damage profile instead of
accepting rules inside each boss. Permanent media storage, tags, edit/reorder
flows, and usage signals remain after that.

Realtime widget progress (2026-09-25): the dashboard now configures independent
OBS links for the boss bar, top damage (current boss, rolling seven days, and
lifetime), and on-screen combat events. The combat-event overlay uses its own
revocable key and presence state, queues realtime hit events, supports per-source
visibility, duration, position, damage visibility, and three original pixel
themes. Hit outbox payloads now include a display-safe actor snapshot so overlay
rendering never needs a private dashboard lookup. Animated rank transitions,
source breakdowns, uploaded alert layers/sounds, and automated browser visual
regressions remain before the presentation stages are complete.

Finance UI progress (2026-09-27): donation damage bands now have a dedicated
validated dashboard editor with boundary preview. The payout surface reads real
payment-account capabilities, immutable transaction fee snapshots and provider
operations, while explicitly separating ledger-derived totals from an
authoritative provider balance. A public idempotent checkout-reservation
endpoint now consumes a frozen quote and persists the sanitized donor snapshot
before any provider redirect. Provider onboarding, hosted checkout attachment,
signed webhooks, live balances and payout commands remain blocked on the first
real payment adapter.

Every step includes component states, keyboard behavior, reduced motion,
responsive screenshots, and Playwright coverage before being considered done.

## First implementation slice

Character-editor checkpoint (2026-10-02): personal and community bosses share
saved main-sprite/image/GIF layers and the OBS renderer, including geometry,
opacity, rotation, stacking and state visibility. Character layers now support
direct move/resize gestures and keyboard adjustments in the preview. Numeric
controls remain available; source placement/scaling remains an OBS operation.
This is not completion of the production editor stage: authenticated media/save
and actual OBS delivery QA, visual regression coverage, and remaining advanced
editor behavior still need verification.

After Stage 0 choices, implement this path first:

```text
create first boss
-> automatically create persistent boss runtime
-> submit simulated normalized event
-> transactionally apply hit
-> read snapshot and leaderboard
-> defeat boss
-> verify level advanced once
```

It exercises permanent core contracts without coupling them prematurely to
Twitch, payments, OBS, or a final frontend design.
