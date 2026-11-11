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
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Chats</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "bubble.left.and.bubble.right", selected: "bubble.left.and.bubble.right.fill" }}
          md="chat"
        />
        {badge ? <NativeTabs.Trigger.Badge>{badge}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="starred">
        <NativeTabs.Trigger.Label>Starred</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "star", selected: "star.fill" }} md="star" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "gearshape", selected: "gearshape.fill" }} md="settings" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
