import { vi } from "vitest";

(globalThis as { __DEV__?: boolean }).__DEV__ = false;

vi.mock("react-native", () => ({
  Platform: {
    OS: "ios",
    select: <T,>(spec: { ios?: T; default?: T }) => spec.ios ?? spec.default,
  },
  Linking: { openURL: vi.fn() },
  TurboModuleRegistry: { get: () => null },
}));

vi.mock("expo-web-browser", () => ({
  openBrowserAsync: vi.fn(),
  warmUpAsync: vi.fn(),
}));

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: { extra: { variant: "staging" }, version: "0.1.0", scheme: "nizek" },
    nativeBuildVersion: "1",
  },
}));

vi.mock("expo", () => ({
  requireNativeModule: () => ({}),
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

vi.mock("expo-file-system", () => ({
  File: class {},
  Directory: class {},
  Paths: { cache: { uri: "file:///cache" }, document: { uri: "file:///doc" } },
}));

vi.mock("expo-sqlite", () => ({
  openDatabaseSync: vi.fn(() => ({
    execSync: vi.fn(),
    runSync: vi.fn(),
    getFirstSync: vi.fn(() => null),
    getAllSync: vi.fn(() => []),
  })),
}));

vi.mock("expo-modules-core", () => ({
  EventEmitter: class {},
  NativeModule: class {},
  requireNativeModule: vi.fn(() => ({})),
  requireOptionalNativeModule: vi.fn(() => null),
}));

vi.mock("expo-linking", () => ({
  createURL: vi.fn((p: string) => `nizek://${p}`),
  openURL: vi.fn(),
  addEventListener: vi.fn(() => ({ remove: vi.fn() })),
}));

vi.mock("@better-auth/expo/client", () => ({
  expoClient: vi.fn(() => ({ id: "expo", getActions: () => ({}) })),
}));
