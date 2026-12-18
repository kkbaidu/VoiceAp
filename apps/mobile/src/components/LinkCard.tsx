import { Alert, Pressable, Text, View } from "react-native";
import { Image } from "expo-image";
import * as WebBrowser from "expo-web-browser";
import type { PostLink } from "../lib/types";
import { font, useTheme } from "../lib/theme";
import { Icon } from "./Icon";
import { imageSource } from "./Photos";

/** Opens a web page over the app, so closing it brings people back to where they were. */
export function openLink(url: string) {
  WebBrowser.openBrowserAsync(url).catch(() => Alert.alert("Couldn't open this link", url));
}

/** What a link leads to. The site's name is always shown, since a page can give itself any title. */
export function LinkCard({ link, tappable = true }: { link: PostLink | null | undefined; tappable?: boolean }) {
  const t = useTheme();
  if (!link) return null;
  return (
    <Pressable
      disabled={!tappable}
      accessibilityRole={tappable ? "link" : undefined}
      accessibilityLabel={`Link to ${link.host}: ${link.title}`}
      accessibilityHint={tappable ? "Opens the page" : undefined}
      onPress={() => openLink(link.url)}
      style={({ pressed }) => ({ marginTop: 10, borderWidth: 1, borderColor: t.line, borderRadius: 14, overflow: "hidden", backgroundColor: pressed ? t.surface : t.bg })}
    >
      {link.imageUrl ? (
        <Image {...imageSource(link.imageUrl)} contentFit="cover" transition={150} recyclingKey={link.imageUrl} accessible={false}
          style={{ width: "100%", aspectRatio: 800 / 420, backgroundColor: t.surface }} />
      ) : null}
      <View style={{ padding: 12, gap: 3 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Icon name="link" size={12} color={t.muted} />
          <Text numberOfLines={1} ellipsizeMode="head" style={{ color: t.muted, fontSize: 13, flexShrink: 1 }}>{link.host}</Text>
        </View>
        <Text numberOfLines={2} style={{ color: t.ink, fontSize: 15, lineHeight: 20, fontWeight: font.semibold }}>{link.title}</Text>
        {link.description && !link.imageUrl ? <Text numberOfLines={2} style={{ color: t.muted, fontSize: 14, lineHeight: 19 }}>{link.description}</Text> : null}
      </View>
    </Pressable>
  );
}
