UPDATE "streamers" AS "candidate"
SET
  "public_slug" = lower("candidate"."twitch_login"),
  "updated_at" = now(),
  "version" = "candidate"."version" + 1
WHERE
  "candidate"."twitch_login" IS NOT NULL
  AND "candidate"."twitch_login" ~ '^[A-Za-z0-9_]{1,64}$'
  AND "candidate"."public_slug" ~* '^(google|vk|twitch)-([0-9a-f]{12}|[0-9a-f]{8}-[0-9a-f]{3})$'
  AND NOT EXISTS (
    SELECT 1
    FROM "streamers" AS "occupied"
    WHERE
      "occupied"."id" <> "candidate"."id"
      AND lower("occupied"."public_slug") = lower("candidate"."twitch_login")
  );
