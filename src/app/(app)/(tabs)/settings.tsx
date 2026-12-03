import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { signOut } from "@/lib/auth-client";
import { API_URL, APP_VERSION } from "@/lib/config";
import { colors, memberColor, radius, space, type } from "@/theme";
import { Avatar } from "@/components/Avatar";
import { useMe } from "@/features/session/me";
import { usePush } from "@/features/push/PushProvider";
import type { PushStatus } from "@/features/push/notifications";
import { useRealtime } from "@/realtime/centrifugo";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";

/** Profile + sign out. Profile details are managed in the panel. */
export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const voiceBarInset = useVoiceBarInset();
  const me = useMe();
  const rt = useRealtime();

  const confirmSignOut = () => {
    Alert.alert("Log out?", "You'll need to sign in with Google again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Log out",
        style: "destructive",
        onPress: () => void signOut(),
      },
    ]);
  };

  const roleLabel = me.user.systemRole.charAt(0) + me.user.systemRole.slice(1).toLowerCase();
  const host = API_URL.replace(/^https?:\/\//, "");

  const push = usePush();
  const notifications = describePush(push.status);
  const onNotificationsPress = () => {
    if (push.status === "undetermined") {
      void push.request();
    } else if (push.status === "denied") {
      // iOS and Android both land on this app's notification settings.
      void Linking.openSettings().then(() => undefined, () => undefined);
    } else if (push.status === "error") {
      void push.refresh();
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingTop: insets.top + voiceBarInset, paddingBottom: space.xxl }}
    >
      <View style={styles.navBar}>
        <Text style={styles.largeTitle}>Settings</Text>
      </View>

      <View style={styles.group}>
        <View style={styles.profile}>
          <Avatar uri={me.user.imageUrl} name={me.user.name} size={64} color={memberColor(me.user.id)} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {me.user.name}
            </Text>
            <Text style={styles.email} numberOfLines={1}>
              {me.user.email}
            </Text>
          </View>
        </View>
      </View>

      <Text style={styles.groupLabel}>ACCOUNT</Text>
      <View style={styles.group}>
        <Row icon="person-outline" label="Role" value={roleLabel} />
        <Separator />
        <Row icon="logo-google" label="Signed in with" value="Google" />
        <Separator />
        <Row
          icon={rt?.connected ? "radio-outline" : "cloud-offline-outline"}
          label="Live updates"
          value={rt?.enabled ? (rt.connected ? "Connected" : "Reconnecting…") : "Off"}
          valueTint={rt?.connected ? colors.primaryStrong : colors.textSecondary}
        />
        <Separator />
        <Pressable
          onPress={onNotificationsPress}
          disabled={!notifications.actionable}
          accessibilityRole="button"
          style={({ pressed }) => [styles.row, pressed && notifications.actionable && styles.rowPressed]}
        >
          <Ionicons
            name={notifications.icon}
            size={22}
            color={colors.textSecondary}
            style={styles.rowIcon}
          />
          <Text style={styles.rowLabel}>Notifications</Text>
          <Text style={[styles.rowValue, { color: notifications.tint }]} numberOfLines={1}>
            {notifications.label}
          </Text>
          {notifications.actionable ? (
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} style={{ marginLeft: 6 }} />
          ) : null}
        </Pressable>
      </View>

      <Text style={styles.hint}>
        {notifications.hint ?? "Your name and photo come from the Nizek panel. Change them there."}
      </Text>

      <View style={styles.group}>
        <Pressable
          onPress={() => void Linking.openURL(`${API_URL}/privacy`)}
          accessibilityRole="link"
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        >
          <Ionicons name="document-text-outline" size={22} color={colors.textSecondary} style={styles.rowIcon} />
          <Text style={styles.rowLabel}>Privacy policy</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
        </Pressable>
      </View>

      <View style={styles.group}>
        <Pressable
          onPress={confirmSignOut}
          accessibilityRole="button"
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        >
          <Ionicons name="log-out-outline" size={22} color={colors.danger} style={styles.rowIcon} />
          <Text style={[styles.rowLabel, { color: colors.danger }]}>Log out</Text>
        </Pressable>
      </View>

      <Text style={styles.footer}>
        NizekOS {APP_VERSION}
        {"\n"}
        {host}
      </Text>
    </ScrollView>
  );
}

function describePush(status: PushStatus): {
  label: string;
  tint: string;
  icon: keyof typeof Ionicons.glyphMap;
  actionable: boolean;
  hint: string | null;
} {
  switch (status) {
    case "granted":
      return { label: "On", tint: colors.primaryStrong, icon: "notifications-outline", actionable: false, hint: null };
    case "undetermined":
      return {
        label: "Turn on",
        tint: colors.primary,
        icon: "notifications-outline",
        actionable: true,
        hint: "Turn on notifications to hear about new messages when the app is closed.",
      };
    case "denied":
      return {
        label: "Off",
        tint: colors.danger,
        icon: "notifications-off-outline",
        actionable: true,
        hint: "Notifications are blocked for NizekOS. Tap to open the phone's settings and allow them.",
      };
    case "unsupported":
      return {
        label: "Unavailable",
        tint: colors.textSecondary,
        icon: "notifications-off-outline",
        actionable: false,
        hint: "Push notifications are not available on this device.",
      };
    case "not-configured":
      return {
        label: "Not set up",
        tint: colors.warning,
        icon: "notifications-off-outline",
        actionable: false,
        hint: "Push notifications are not enabled for this build yet.",
      };
    case "error":
    default:
      return {
        label: "Retry",
        tint: colors.warning,
        icon: "alert-circle-outline",
        actionable: true,
        hint: "Could not register this phone for notifications. Check the connection and tap to retry.",
      };
  }
}

function Row({
  icon,
  label,
  value,
  valueTint,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  valueTint?: string;
}) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={22} color={colors.textSecondary} style={styles.rowIcon} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, valueTint ? { color: valueTint } : null]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  navBar: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md },
  largeTitle: { ...type.largeTitle, color: colors.textPrimary },
  group: {
    marginHorizontal: space.lg,
    marginBottom: space.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  groupLabel: {
    ...type.footnote,
    color: colors.textSecondary,
    marginHorizontal: space.xxxl,
    marginBottom: 6,
  },
  profile: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md },
  name: { fontSize: 22, fontWeight: "600", color: colors.textPrimary },
  email: { ...type.subhead, color: colors.textSecondary, marginTop: 2 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: space.md },
  rowPressed: { backgroundColor: colors.surfaceElevated },
  rowIcon: { width: 32 },
  rowLabel: { ...type.body, color: colors.textPrimary, flex: 1 },
  rowValue: { ...type.body, color: colors.textSecondary, maxWidth: "50%" },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 44 },
  hint: { ...type.footnote, color: colors.textSecondary, marginHorizontal: space.xxxl, marginTop: -space.md, marginBottom: space.xl },
  footer: { ...type.footnote, color: colors.textTertiary, textAlign: "center", lineHeight: 18, marginTop: space.sm },
});
