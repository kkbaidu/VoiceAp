import { forwardRef, type ReactNode } from "react";
import {
  ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance,
  type TextInputProps, type ViewStyle,
} from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { router } from "expo-router";
import type { Affiliation } from "@voiceap/shared";
import { assetUrl } from "../lib/media";
import { font, useTheme } from "../lib/theme";

export function Screen({ children, edges = ["top", "bottom"], style }: { children: ReactNode; edges?: Edge[]; style?: ViewStyle }) {
  const t = useTheme();
  return <SafeAreaView edges={edges} style={[{ flex: 1, backgroundColor: t.bg }, style]}>{children}</SafeAreaView>;
}

export function Button({
  title, onPress, variant = "primary", loading, disabled, compact,
}: { title: string; onPress: () => void; variant?: "primary" | "outline" | "text" | "danger"; loading?: boolean; disabled?: boolean; compact?: boolean }) {
  const t = useTheme();
  const off = disabled || loading;
  const bg = variant === "primary" ? t.primary : "transparent";
  const fg = variant === "primary" ? t.onPrimary : variant === "outline" ? t.ink : variant === "danger" ? t.danger : t.link;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        s.button,
        { backgroundColor: bg, opacity: off ? 0.5 : pressed ? 0.85 : 1 },
        variant === "outline" && { borderWidth: 1, borderColor: t.inputBorder },
        variant === "danger" && { borderWidth: 1, borderColor: t.danger },
        variant === "text" && { height: 44 },
        compact && { height: 40, paddingHorizontal: 18 },
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text numberOfLines={1} style={[s.buttonText, { color: fg }, variant === "text" && { fontSize: 15, fontWeight: font.semibold }, compact && { fontSize: 15 }]}>{title}</Text>}
    </Pressable>
  );
}

export const Field = forwardRef<TextInputInstance, TextInputProps & { label: string; error?: string; hint?: ReactNode }>(
  function Field({ label, error, hint, style, ...props }, ref) {
    const t = useTheme();
    return (
      <View style={{ marginTop: 18 }}>
        <Text style={[s.label, { color: t.ink }]}>{label}</Text>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          placeholderTextColor={t.muted}
          style={[s.input, { color: t.ink, borderColor: error ? t.danger : t.inputBorder, backgroundColor: t.bg }, style]}
          {...props}
        />
        {error ? <Text style={[s.small, { color: t.danger }]}>{error}</Text> : hint ? <View style={{ marginTop: 8 }}>{hint}</View> : null}
      </View>
    );
  },
);

export function ErrorBox({ message }: { message?: string | null }) {
  const t = useTheme();
  if (!message) return null;
  return (
    <View accessibilityRole="alert" style={[s.box, { backgroundColor: t.bg, borderColor: t.danger, borderWidth: 1 }]}>
      <Text style={{ color: t.danger, fontSize: 14, lineHeight: 20 }}>{message}</Text>
    </View>
  );
}

export function Note({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[s.box, { backgroundColor: t.note }]}>
      <Text style={{ color: t.noteInk, fontSize: 14, lineHeight: 20 }}>{children}</Text>
    </View>
  );
}

/** Back button + "Step n of 3" + progress bars, as in the onboarding designs. */
export function StepHeader({ step, back = true }: { step: 1 | 2 | 3; back?: boolean }) {
  const t = useTheme();
  return (
    <View>
      <View style={s.stepTop}>
        {back ? <BackButton /> : <View style={{ width: 44 }} />}
        <Text style={{ color: t.muted, fontSize: 14, fontWeight: font.semibold }}>Step {step} of 3</Text>
      </View>
      <View style={{ flexDirection: "row", gap: 6, marginTop: 4 }} accessibilityElementsHidden>
        {[1, 2, 3].map((i) => (
          <View key={i} style={{ flex: 1, height: 4, borderRadius: 4, backgroundColor: i <= step ? t.primary : t.line }} />
        ))}
      </View>
    </View>
  );
}

export function BackButton() {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8} style={s.iconButton}>
      <Text style={{ color: t.ink, fontSize: 30, lineHeight: 32, marginTop: -4 }}>‹</Text>
    </Pressable>
  );
}

export function Title({ children, sub }: { children: string; sub?: string }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: 28, marginBottom: 4 }}>
      <Text accessibilityRole="header" style={[s.title, { color: t.ink }]}>{children}</Text>
      {sub ? <Text style={{ color: t.muted, fontSize: 16, lineHeight: 24, marginTop: 8 }}>{sub}</Text> : null}
    </View>
  );
}

const AVATAR_COLORS = [
  ["#B79A64", "#0F1419"], ["#2F4A75", "#FFFFFF"], ["#3D6B5A", "#FFFFFF"], ["#7A4E8C", "#FFFFFF"], ["#A0522D", "#FFFFFF"],
] as const;

/** Someone's photo, or their initials on a colour picked from their id. */
export function Avatar({ name, seed, url, size = 42 }: { name: string; seed: string; url?: string | null; size?: number }) {
  if (url) {
    return <Image accessibilityElementsHidden source={{ uri: assetUrl(url) }} contentFit="cover" recyclingKey={url} style={{ width: size, height: size, borderRadius: size / 2 }} />;
  }
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [bg, ink] = AVATAR_COLORS[h % AVATAR_COLORS.length]!;
  return (
    <View accessibilityElementsHidden style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: ink, fontWeight: font.heavy, fontSize: size * 0.34 }}>{initials}</Text>
    </View>
  );
}

const BADGE_LABEL: Record<Affiliation, string> = { student: "Student", staff: "Staff", alumni: "Alumni", guest: "Guest" };

export function Badge({ affiliation }: { affiliation: Affiliation | null }) {
  const t = useTheme();
  if (!affiliation) return null;
  const c = affiliation === "staff" ? t.staff : t.student;
  return (
    <View style={{ backgroundColor: c.bg, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
      <Text style={{ color: c.ink, fontSize: 11, fontWeight: font.bold }}>{BADGE_LABEL[affiliation]}</Text>
    </View>
  );
}

export function Loading() {
  const t = useTheme();
  return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.bg }}><ActivityIndicator color={t.primary} /></View>;
}

export const s = StyleSheet.create({
  button: { height: 52, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  buttonText: { fontSize: 17, fontWeight: font.heavy },
  label: { fontSize: 15, fontWeight: font.bold },
  input: { marginTop: 8, height: 52, borderWidth: 2, borderRadius: 12, paddingHorizontal: 14, fontSize: 16 },
  small: { marginTop: 8, fontSize: 14, fontWeight: font.semibold },
  box: { marginTop: 20, padding: 14, borderRadius: 12 },
  stepTop: { height: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginLeft: -10 },
  title: { fontSize: 30, lineHeight: 34, fontWeight: font.heavy, letterSpacing: -0.3 },
  pad: { flex: 1, paddingHorizontal: 24, paddingBottom: 16 },
});
