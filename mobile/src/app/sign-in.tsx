import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { authClient, signInWithGoogle } from "@/lib/auth-client";
import { API_URL } from "@/lib/config";
import { colors, radius, space, type } from "@/theme";

const NOT_REGISTERED =
  "This Google account is not registered in the Nizek panel. Ask an admin to add you, then try again.";

export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const { data: session, isPending } = authClient.useSession();
  const params = useLocalSearchParams<{ error?: string }>();
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localAccount, setLocalAccount] = useState<{ email: string; name: string | null } | null>(null);
  // Set once the user acts; until then an OAuth error deep link (?error=…) shows.
  const [dismissedParamError, setDismissedParamError] = useState(false);

  const paramError = params.error && !dismissedParamError ? friendlyError(String(params.error)) : null;
  const error = localError ?? paramError;

  useEffect(() => {
    if (!__DEV__) return;
    let cancelled = false;
    authClient
      .$fetch<{ email?: string; name?: string | null }>("/dev-sign-in")
      .then((result) => {
        if (cancelled || result.error || !result.data?.email) return;
        setLocalAccount({ email: result.data.email, name: result.data.name ?? null });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!isPending && session?.user) return <Redirect href="/" />;

  const onLocal = async () => {
    setLocalError(null);
    setDismissedParamError(true);
    setBusy(true);
    try {
      const result = await authClient.$fetch("/dev-sign-in", { method: "POST", body: {} });
      if (result.error) {
        setLocalError(result.error.message ?? "Local sign-in failed");
        return;
      }
      await authClient.getSession();
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : "Local sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  const onGoogle = async () => {
    setLocalError(null);
    setDismissedParamError(true);
    setBusy(true);
    try {
      const result = await signInWithGoogle();
      if (!result.ok) setLocalError(result.error ? friendlyError(result.error) : NOT_REGISTERED);
    } catch (e) {
      setLocalError(friendlyError(e instanceof Error ? e.message : "Sign-in failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + space.xxxl, paddingBottom: insets.bottom + space.xl }]}>
      <View style={styles.hero}>
        <View style={styles.logo}>
          <Ionicons name="chatbubbles" size={44} color={colors.primaryText} />
        </View>
        <Text style={styles.title}>Nizek</Text>
        <Text style={styles.subtitle}>Team chat for projects, clients and announcements.</Text>
      </View>

      <View style={styles.footer}>
        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <Pressable
          onPress={onGoogle}
          disabled={busy || isPending}
          accessibilityRole="button"
          accessibilityLabel="Continue with Google"
          style={({ pressed }) => [styles.google, (pressed || busy) && styles.googlePressed]}
        >
          {busy ? (
            <ActivityIndicator color={colors.primaryText} />
          ) : (
            <>
              <Ionicons name="logo-google" size={20} color={colors.primaryText} />
              <Text style={styles.googleText}>Continue with Google</Text>
            </>
          )}
        </Pressable>

        {localAccount ? (
          <Pressable
            onPress={onLocal}
            disabled={busy || isPending}
            accessibilityRole="button"
            accessibilityLabel={`Continue as ${localAccount.name ?? localAccount.email}`}
            style={({ pressed }) => [styles.local, (pressed || busy) && styles.googlePressed]}
          >
            <Text style={styles.localText}>Continue as {localAccount.name ?? localAccount.email}</Text>
          </Pressable>
        ) : null}

        <Text style={styles.hint}>Only accounts added in the Nizek panel can sign in.</Text>
        {__DEV__ ? <Text style={styles.server}>Server: {API_URL}</Text> : null}
      </View>
    </View>
  );
}

function friendlyError(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes("restricted") || m.includes("forbidden") || m.includes("approved")) return NOT_REGISTERED;
  if (m.includes("blocked")) return "This account is blocked. Contact an admin.";
  if (m.includes("network") || m.includes("reach")) return "Can't reach the server. Check your connection.";
  return raw.replace(/_/g, " ");
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen, paddingHorizontal: space.xxl, justifyContent: "space-between" },
  hero: { alignItems: "center", marginTop: space.xxxl * 2, gap: space.md },
  logo: {
    width: 88,
    height: 88,
    borderRadius: 24,
    backgroundColor: colors.primaryStrong,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.sm,
  },
  title: { ...type.largeTitle, color: colors.textPrimary },
  subtitle: { ...type.subhead, color: colors.textSecondary, textAlign: "center", lineHeight: 21, maxWidth: 280 },
  footer: { gap: space.md },
  google: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    height: 52,
    borderRadius: radius.lg,
    backgroundColor: colors.textPrimary,
  },
  googlePressed: { opacity: 0.8 },
  googleText: { ...type.button, color: colors.primaryText },
  local: {
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceElevated,
  },
  localText: { ...type.button, color: colors.textPrimary },
  hint: { ...type.footnote, color: colors.textSecondary, textAlign: "center" },
  server: { ...type.caption, color: colors.textTertiary, textAlign: "center" },
  errorBox: {
    flexDirection: "row",
    gap: space.sm,
    alignItems: "flex-start",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space.md,
  },
  errorText: { ...type.footnote, color: colors.textPrimary, flex: 1, lineHeight: 18 },
});
