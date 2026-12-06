import { Platform } from "react-native";
import { requireOptionalNativeModule, type EventSubscription } from "expo";

export type PastedImageEvent = {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
};

type NativeImagePasteModuleType = {
  addListener(eventName: "onImagePasted", listener: (event: PastedImageEvent) => void): EventSubscription;
};

const nativeModule =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<NativeImagePasteModuleType>("NativeImagePaste")
    : null;

/**
 * Listens for images pasted via the native iOS edit callout menu inside a
 * React Native TextInput (`Paste` right next to `Copy | Select | Select All`).
 */
export function addNativeImagePasteListener(
  listener: (event: PastedImageEvent) => void,
): { remove: () => void } {
  if (!nativeModule) {
    return { remove: () => {} };
  }
  return nativeModule.addListener("onImagePasted", listener);
}
