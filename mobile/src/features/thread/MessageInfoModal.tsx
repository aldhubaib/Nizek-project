import { useMemo } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassView } from "expo-glass-effect";
import { Ionicons } from "@expo/vector-icons";
import type { Message, ReplyPreview } from "@/lib/types";
import { formatDayChip, formatReceiptTime } from "@/lib/format";
import {
  messageReceiptBreakdown,
  receiptFor,
  type PeerReads,
  type ReceiptEntry,
} from "@/lib/read-receipts";
import { colors, memberColor, radius, space, type } from "@/theme";
import { liquidGlass } from "@/components/liquid-glass";
import { Avatar } from "@/components/Avatar";
import { Ticks } from "@/components/Ticks";
import { MessageBubble } from "./MessageBubble";

const NOOP = () => {};

type Props = {
  message: Message | null;
  replyTo: Message | ReplyPreview | null;
  memberId: string;
  peerMemberIds: string[];
  memberNames: Record<string, string>;
  memberAvatars: Record<string, string | null>;
  peerReads: PeerReads;
  peerDeliveries: PeerReads;
  onClose: () => void;
};

/**
 * WhatsApp-style Message Info screen for an outgoing message. Reads live
 * `peerReads` and `peerDeliveries` from the thread so rows move from
 * DELIVERED TO -> READ BY in real time while open.
 */
export function MessageInfoModal({
  message,
  replyTo,
  memberId,
  peerMemberIds,
  memberNames,
  memberAvatars,
  peerReads,
  peerDeliveries,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const visible = Boolean(message);

  const breakdown = useMemo(() => {
    if (!message) return { readBy: [], deliveredTo: [], pendingCount: 0 };
    return messageReceiptBreakdown({
      createdAt: message.createdAt,
      peerMemberIds,
      peerReads,
      peerDeliveries,
    });
  }, [message, peerMemberIds, peerReads, peerDeliveries]);

  const liveReceipt = message
    ? receiptFor(peerReads, peerDeliveries, message.createdAt, peerMemberIds.length)
    : "sent";

  const backButton = (
    <Pressable
      onPress={onClose}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="Back"
      style={styles.backHit}
    >
      {liquidGlass() ? (
        <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={styles.backCircle}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </GlassView>
      ) : (
        <View style={[styles.backCircle, styles.backSolid]}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </View>
      )}
    </Pressable>
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          {backButton}
          <Text style={styles.title}>Message info</Text>
          <View style={styles.backHit} />
        </View>

        {message ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.previewArea}>
              <View style={styles.dayWrap}>
                <View style={styles.dayBadge}>
                  <Text style={styles.dayText}>{formatDayChip(message.createdAt)}</Text>
                </View>
              </View>
              <View pointerEvents="none">
                <MessageBubble
                  message={message}
                  outgoing
                  showAuthor={false}
                  tail
                  replyTo={replyTo}
                  receipt={liveReceipt}
                  memberId={memberId}
                  onLongPress={NOOP}
                  onPressReply={NOOP}
                  onPressReaction={NOOP}
                  onOpenMedia={NOOP}
                />
              </View>
            </View>

            <View style={styles.divider} />

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Ticks state="read" size={14} />
                <Text style={styles.sectionLabel}>READ BY</Text>
              </View>
              <ReceiptCard
                entries={breakdown.readBy}
                emptyLabel="Not read yet"
                memberNames={memberNames}
                memberAvatars={memberAvatars}
              />
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Ticks state="delivered" size={14} />
                <Text style={styles.sectionLabel}>DELIVERED TO</Text>
              </View>
              <ReceiptCard
                entries={breakdown.deliveredTo}
                emptyLabel={breakdown.readBy.length > 0 && breakdown.pendingCount === 0 ? "Everyone has read this message" : "Not delivered yet"}
                memberNames={memberNames}
                memberAvatars={memberAvatars}
              />
              {breakdown.pendingCount > 0 ? (
                <Text style={styles.remaining}>
                  {breakdown.pendingCount} {breakdown.pendingCount === 1 ? "person" : "people"} not yet reached
                </Text>
              ) : null}
            </View>
          </ScrollView>
        ) : null}
      </View>
    </Modal>
  );
}

function ReceiptCard({
  entries,
  emptyLabel,
  memberNames,
  memberAvatars,
}: {
  entries: ReceiptEntry[];
  emptyLabel: string;
  memberNames: Record<string, string>;
  memberAvatars: Record<string, string | null>;
}) {
  const knownEntries = entries.filter((entry) => Boolean(memberNames[entry.memberId]?.trim()));
  if (knownEntries.length === 0) {
    return (
      <View style={styles.card}>
        <View style={styles.emptyRow}>
          <Text style={styles.emptyText}>{emptyLabel}</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      {knownEntries.map((entry, idx) => {
        const name = memberNames[entry.memberId]!.trim();
        const avatarUrl = memberAvatars[entry.memberId] ?? null;
        return (
          <View key={entry.memberId}>
            {idx > 0 ? <View style={styles.rowSeparator} /> : null}
            <View style={styles.row}>
              <Avatar uri={avatarUrl} name={name} color={memberColor(entry.memberId)} size={36} />
              <Text style={styles.rowName} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.rowTime}>{formatReceiptTime(entry.at)}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.md,
  },
  backHit: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  backCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  backSolid: { backgroundColor: colors.surface },
  title: { ...type.title, color: colors.textPrimary },
  scroll: { flex: 1 },
  previewArea: { paddingTop: space.md, paddingBottom: space.lg },
  dayWrap: { alignItems: "center", marginBottom: space.md },
  dayBadge: {
    backgroundColor: colors.dateChipBg,
    paddingHorizontal: space.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  dayText: { ...type.caption, color: colors.dateChipText, fontWeight: "500" },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
    marginBottom: space.lg,
  },
  section: { paddingHorizontal: space.lg, marginBottom: space.xl },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginBottom: space.sm,
    paddingHorizontal: space.xs,
  },
  sectionLabel: {
    ...type.caption,
    color: colors.textSecondary,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: 11,
  },
  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
    marginLeft: space.md + 36 + space.md,
  },
  rowName: { ...type.body, color: colors.textPrimary, flex: 1 },
  rowTime: { ...type.footnote, color: colors.textSecondary },
  emptyRow: { paddingHorizontal: space.md, paddingVertical: 14 },
  emptyText: { ...type.subhead, color: colors.textSecondary },
  remaining: {
    ...type.footnote,
    color: colors.textSecondary,
    marginTop: space.sm,
    paddingHorizontal: space.xs,
  },
});
