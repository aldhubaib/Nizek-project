-- One emoji per person per message. Keep the newest when several exist.
DELETE FROM "MessageReaction" AS older
USING "MessageReaction" AS newer
WHERE older."messageId" = newer."messageId"
  AND older."memberId" = newer."memberId"
  AND (
    older."createdAt" < newer."createdAt"
    OR (older."createdAt" = newer."createdAt" AND older.id < newer.id)
  );

DROP INDEX "MessageReaction_messageId_memberId_emoji_key";

CREATE UNIQUE INDEX "MessageReaction_messageId_memberId_key"
  ON "MessageReaction"("messageId", "memberId");
