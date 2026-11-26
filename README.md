# Boss Battle

Сервис интерактивных Twitch-битв с боссами. Текущий репозиторий содержит
согласованную продуктовую/архитектурную документацию и начальный каркас
приложений.

Актуальный полный порядок работ и критерии запуска:
[единый план на русском](docs/production-roadmap.ru.md).

## Требования

- Node.js 24+
- pnpm 11+
- Docker с Docker Compose
- Для серверной озвучки OBS установите eSpeak NG на машине API и добавьте
  `espeak-ng` в `PATH` процесса API. На Debian подходит пакет `espeak-ng`.
  Перезапустите API после установки, чтобы источник узнал о серверной озвучке.

## Локальный запуск

```powershell
Copy-Item .env.example .env
pnpm install
pnpm dev:infra
pnpm dev
```

`pnpm dev` сначала собирает общие пакеты (`domain`, `twitch`, `database`),
которые API и воркер импортируют из `dist`, а затем запускает приложения в
режиме разработки. После изменения исходников общего пакета перезапустите
`pnpm dev`, чтобы приложения получили обновлённую сборку.

- Web: `http://localhost:3000`
- API: `http://localhost:3001`
- MinIO API: `http://localhost:9000`
- MinIO Console: `http://localhost:9001`

Локальные PostgreSQL, Redis и MinIO запускаются через Docker Compose. В
production предполагаются управляемые отказоустойчивые аналоги.

При ошибках Docker `dockerInference` / `Secrets Engine` см.
[инструкцию безопасного восстановления](docs/operations/local-docker-recovery.ru.md).
Она сохраняет служебные каталоги; заводской сброс и удаление томов не требуются.

## Проверки

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm --filter @boss-battle/api test:e2e
pnpm build
```

Интеграционные тесты и API e2e используют одну тестовую БД. Запускайте эти команды последовательно, чтобы очистка таблиц не прервала сценарий e2e.

Integration-тесты автоматически создают и мигрируют отдельную базу
`boss_battle_test`. `TEST_DATABASE_URL` не должен совпадать с `DATABASE_URL`,
потому что тесты очищают таблицы между сценариями.

## Структура

```text
apps/api       NestJS HTTP API
apps/worker    NestJS background worker
apps/web       Next.js dashboard/public/OBS frontend
docs           product and architecture specifications
```

Отдельные shared packages и Twitch Extension будут добавляться на
соответствующих этапах реализации, когда появятся их первые реальные контракты.

Начальная точка архитектуры: [system design](docs/architecture/system-design.md).
