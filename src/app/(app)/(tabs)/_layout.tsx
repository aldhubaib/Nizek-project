import { Platform } from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { NativeTabs } from "expo-router/native-tabs";
import { colors } from "@/theme";
import { useInboxUnreadTotal } from "@/features/inbox/useInbox";

/**
 * System tab bar. On iOS 26 this is Liquid Glass: a floating capsule the
 * system draws, with the selected tab in a pill. Android gets the Material
 * bar from the same component. Do not paint a background over it.
 */
export default function TabsLayout() {
  const unread = useInboxUnreadTotal();
  const badge = unread > 0 ? (unread > 99 ? "99+" : String(unread)) : undefined;

  return (
    <NativeTabs
      tintColor={colors.primary}
      badgeBackgroundColor={colors.primary}
      minimizeBehavior="onScrollDown"
      sidebarAdaptable={false}
      // iOS 26 draws the glass bar itself. Android otherwise follows the
      // system light Material colors, so pin it to the same dark bar as the app.
      backgroundColor={Platform.OS === "android" ? colors.tabBarBg : undefined}
      iconColor={
        Platform.OS === "android" ? { default: colors.textSecondary, selected: colors.primary } : undefined
      }
      labelStyle={
        Platform.OS === "android"
          ? { default: { color: colors.textSecondary }, selected: { color: colors.primary } }
          : undefined
      }
      indicatorColor={Platform.OS === "android" ? colors.surfaceElevated : undefined}
      badgeTextColor={Platform.OS === "android" ? colors.white : undefined}
      rippleColor={Platform.OS === "android" ? "rgba(255,255,255,0.12)" : undefined}
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Chats</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "bubble.left.and.bubble.right", selected: "bubble.left.and.bubble.right.fill" }}
          src={<NativeTabs.Trigger.VectorIcon family={MaterialIcons} name="chat" />}
        />
        {badge ? <NativeTabs.Trigger.Badge>{badge}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="starred">
        <NativeTabs.Trigger.Label>Starred</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "star", selected: "star.fill" }}
          src={<NativeTabs.Trigger.VectorIcon family={MaterialIcons} name="star" />}
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "gearshape", selected: "gearshape.fill" }}
          src={<NativeTabs.Trigger.VectorIcon family={MaterialIcons} name="settings" />}
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
