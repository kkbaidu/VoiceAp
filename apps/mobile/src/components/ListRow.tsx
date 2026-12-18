import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { font, useTheme } from "../lib/theme";
import { Icon, type IconName } from "./Icon";

/** A tappable settings-style row with an icon, a label and an optional detail. */
export function ListRow({ icon, label, detail, onPress, destructive, right }: {
  icon: IconName; label: string; detail?: string; onPress: () => void; destructive?: boolean; right?: ReactNode;
}) {
  const t = useTheme();
  const color = destructive ? t.danger : t.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, minHeight: 56, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: pressed ? t.surface : t.bg })}
    >
      <Icon name={icon} size={20} color={color} />
      <View style={{ flex: 1 }}>
        <Text style={{ color, fontSize: 16, fontWeight: font.semibold }}>{label}</Text>
        {detail ? <Text style={{ color: t.muted, fontSize: 14, marginTop: 2 }}>{detail}</Text> : null}
      </View>
      {right ?? (destructive ? null : <Icon name="chevron" size={14} color={t.muted} />)}
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Text accessibilityRole="header" style={{ color: t.muted, fontSize: 13, fontWeight: font.heavy, textTransform: "uppercase", letterSpacing: 0.6, paddingHorizontal: 16, paddingTop: 22, paddingBottom: 8 }}>
      {children}
    </Text>
  );
}

export function PageHeader({ title, back }: { title: string; back: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, height: 52, borderBottomWidth: 1, borderBottomColor: t.line }}>
      {back}
      <Text accessibilityRole="header" numberOfLines={1} style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy, flex: 1 }}>{title}</Text>
    </View>
  );
}
