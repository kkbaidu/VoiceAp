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
  more: { ios: "ellipsis", android: "more_horiz" },
  flag: { ios: "flag", android: "flag" },
  block: { ios: "nosign", android: "block" },
  mute: { ios: "speaker.slash", android: "volume_off" },
  unmute: { ios: "speaker.wave.2", android: "volume_up" },
  trash: { ios: "trash", android: "delete" },
  shield: { ios: "checkmark.shield.fill", android: "shield" },
  gear: { ios: "gearshape", android: "settings" },
  chevron: { ios: "chevron.right", android: "chevron_right" },
  close: { ios: "xmark", android: "close" },
  text: { ios: "textformat", android: "text_fields" },
  signout: { ios: "rectangle.portrait.and.arrow.right", android: "logout" },
  revoice: { ios: "arrow.2.squarepath", android: "repeat" },
  quote: { ios: "quote.bubble", android: "format_quote" },
  bookmark: { ios: "bookmark", android: "bookmark_border" },
  bookmarkFill: { ios: "bookmark.fill", android: "bookmark" },
  photo: { ios: "photo.on.rectangle", android: "add_photo_alternate" },
  camera: { ios: "camera.fill", android: "photo_camera" },
  search: { ios: "magnifyingglass", android: "search" },
  bell: { ios: "bell", android: "notifications" },
  share: { ios: "square.and.arrow.up", android: "share" },
  download: { ios: "square.and.arrow.down", android: "download" },
  lock: { ios: "lock", android: "lock" },
  link: { ios: "link", android: "link" },
  mention: { ios: "at", android: "alternate_email" },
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
