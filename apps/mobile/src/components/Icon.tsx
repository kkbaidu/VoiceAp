import { SymbolView } from "expo-symbols";
import type { ColorValue } from "react-native";

/**
 * App icons: SF Symbols on iOS, Material Symbols on Android (both via expo-symbols, included in Expo Go).
 * Add new icons here so both platforms always have a name.
 */
const ICONS = {
  reply: { ios: "bubble.left", android: "chat_bubble" },
  heart: { ios: "heart", android: "favorite" },
  heartFill: { ios: "heart.fill", android: "favorite" },
  follow: { ios: "person.fill.badge.plus", android: "person_add" },
  trending: { ios: "chart.line.uptrend.xyaxis", android: "trending_up" },
  hashtag: { ios: "number", android: "tag" },
  plus: { ios: "plus", android: "add" },
  back: { ios: "chevron.left", android: "arrow_back" },
  check: { ios: "checkmark.seal.fill", android: "verified" },
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 18, color }: { name: IconName; size?: number; color: ColorValue }) {
  return (
    <SymbolView
      // The cast keeps us independent of expo-symbols' exhaustive name unions.
      name={ICONS[name] as never}
      size={size}
      tintColor={color as string}
      weight="medium"
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}
