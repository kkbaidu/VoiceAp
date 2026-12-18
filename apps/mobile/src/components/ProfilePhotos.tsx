import { Text, View } from "react-native";
import { Image } from "expo-image";
import type { ProfilePhoto } from "../lib/moderation";
import { useTheme } from "../lib/theme";
import { imageSource } from "./Photos";

/** Someone's profile photo and banner at a size moderators can judge. */
export function ProfilePhotos({ photos }: { photos: ProfilePhoto[] }) {
  const t = useTheme();
  return (
    <View style={{ gap: 12 }}>
      {photos.map((p) => {
        const label = p.purpose === "avatar" ? "Profile photo" : "Banner";
        return (
          <View key={p.id} style={{ gap: 4 }}>
            <Image {...imageSource(p.url)} contentFit="cover" accessible accessibilityRole="image" accessibilityLabel={label}
              style={[{ borderRadius: 12, backgroundColor: t.surface }, p.purpose === "avatar" ? { width: 160, height: 160 } : { width: "100%", aspectRatio: 3 }]} />
            <Text style={{ color: t.muted, fontSize: 13 }}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}
