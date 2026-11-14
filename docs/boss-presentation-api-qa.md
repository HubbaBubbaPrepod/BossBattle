# Saved boss presentation / remote test checkpoint

Verified on 2026-10-03 by `apps/api/test/boss-presentation.e2e-spec.ts`, using the
dedicated `boss_presentation_realtime_test` database, real session cookies, unmodified API guards,
the actual Nest application and an authenticated Socket.IO overlay connection.
No OAuth login or real OBS instance was operated. Development accounts and their
bosses were not edited. Test fixture rows are scoped to generated streamer IDs
and removed after the test; `_test` database naming is required.

Three end-to-end scenarios prove:

- An anonymous user cannot create personal bosses (401), and an ordinary member
  cannot use streamer functionality (403).
- A streamer creates a boss through HTTP and reads the complete appearance back:
  character layers, HP document, geometry, event-only visibility and placement.
  Another streamer cannot read its private boss (404).
- A public overlay bootstrap receives the persisted appearance. An HTTP edit
  updates its active snapshot and creates a durable settings-refresh outbox event.
  The test seeds depleted HP at 925/1000 before editing: changing future base HP
  to 2000 preserves the current HP, maximum HP, battle ID, level, sequence and
  combat version. This seeded HP is not a live donation/points event.
- A stale editor version is rejected (409). Clearing appearance layers removes
  them from overlay bootstrap without restoring HP.
- The real boss-test HTTP endpoint reports one delivered client, and the socket
  receives distinct `hit` and `death` envelopes with the complete unsaved
  appearance. Neither command changes the battle snapshot.
- Saving through HTTP creates a new durable refresh event. The actual worker
  claims it, writes its envelope into the Redis stream, publishes it, and marks
  the DB event published on its first attempt. The actual API Redis subscriber
  forwards that exact event ID to the authenticated overlay socket. Subsequent
  bootstrap reads the saved character/HP layers and event-only placement while
  HP remains 925. No gateway broadcast or worker publication is mocked.

The worker scenario refuses to run if unrelated pending events exist in its test
database. Redis stream storage uses DB 15; Pub/Sub channels remain globally scoped
by the generated streamer IDs. Cleanup deletes only those IDs' entries created
during the run. Existing development services are neither stopped nor restarted.

Not proved here: live Twitch points/donations, browser refresh/save/upload actions
through a signed-in editor, or
visual/audio playback in the OBS application. Those remain separate gates.

Prepare the suite's DB using the existing `db:prepare-test` command with
`TEST_DATABASE_URL` pointing to `boss_presentation_realtime_test`. Then run
`pnpm --filter @boss-battle/api exec vitest run --config
vitest.config.e2e.ts test/boss-presentation.e2e-spec.ts` (3 passed).
