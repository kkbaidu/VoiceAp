import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { assetUrl } from "../lib/media";
import type { PostMedia } from "../lib/types";
import { useTheme } from "../lib/theme";
import { Icon } from "./Icon";

/** Moderators' signed links (with a token) show hidden photos, so those aren't kept on the phone. */
export const imageSource = (url: string) => ({ source: { uri: assetUrl(url) }, cachePolicy: url.includes("?token=") ? ("none" as const) : ("disk" as const) });

const label = (m: PostMedia, i: number, n: number) => m.alt || (n > 1 ? `Photo ${i + 1} of ${n}, no description` : "Photo, no description");

/**
 * Photos on a voice. One photo keeps its shape (within limits); two to four share a grid.
 * Feeds load the small version; tapping opens the full one.
 */
export function Photos({ media, tappable = true }: { media: PostMedia[]; tappable?: boolean }) {
  const t = useTheme();
  const [open, setOpen] = useState<number | null>(null);
  if (!media.length) return null;
  const n = media.length;

  const cell = (i: number, style: object) => {
    const m = media[i]!;
    const image = (
      <Image
        {...imageSource(m.url)}
        contentFit="cover"
        transition={150}
        recyclingKey={m.id}
        accessible={!tappable}
        accessibilityLabel={label(m, i, n)}
        style={{ flex: 1, backgroundColor: t.surface }}
      />
    );
    if (!tappable) return <View key={m.id} style={style}>{image}</View>;
    return (
      <Pressable key={m.id} accessibilityRole="imagebutton" accessibilityLabel={label(m, i, n)} accessibilityHint="Opens the photo" onPress={() => setOpen(i)} style={style}>
        {image}
      </Pressable>
    );
  };

  const ratio = n === 1 ? Math.min(Math.max(media[0]!.width / media[0]!.height, 0.8), 2) : 16 / 10;
  const half = { flex: 1 };
  return (
    <>
      <View style={{ marginTop: 10, width: "100%", aspectRatio: ratio, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: t.line, flexDirection: "row", gap: 2 }}>
        {n === 1 ? cell(0, half) : n === 2 ? [cell(0, half), cell(1, half)] : (
          <>
            <View style={{ flex: 1, gap: 2 }}>{n === 3 ? cell(0, half) : [cell(0, half), cell(2, half)]}</View>
            <View style={{ flex: 1, gap: 2 }}>{n === 3 ? [cell(1, half), cell(2, half)] : [cell(1, half), cell(3, half)]}</View>
          </>
        )}
      </View>
      {open !== null ? <Viewer media={media} start={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** Full-screen photos: swipe between them, pinch to zoom (iOS), description underneath. */
function Viewer({ media, start, onClose }: { media: PostMedia[]; start: number; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [at, setAt] = useState(start);
  const alt = media[at]?.alt;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: "#000000" }}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: start * width, y: 0 }}
          onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / width))}
        >
          {media.map((m, i) => (
            <ScrollView key={m.id} style={{ width, height }} contentContainerStyle={{ width, height }} maximumZoomScale={4} centerContent showsVerticalScrollIndicator={false}>
              <Image
                {...imageSource(m.fullUrl)}
                placeholder={{ uri: assetUrl(m.url) }}
                placeholderContentFit="contain"
                contentFit="contain"
                accessible
                accessibilityRole="image"
                accessibilityLabel={label(m, i, media.length)}
                style={{ width, height }}
              />
            </ScrollView>
          ))}
        </ScrollView>
        <Pressable accessibilityRole="button" accessibilityLabel="Close photo" onPress={onClose}
          style={{ position: "absolute", left: 12, top: insets.top + 4, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}>
          <Icon name="close" size={18} color="#FFFFFF" />
        </Pressable>
        {alt ? (
          <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: insets.bottom + 16, backgroundColor: "rgba(0,0,0,0.65)" }}>
            <Text style={{ color: "#FFFFFF", fontSize: 15, lineHeight: 21 }}>{alt}</Text>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
