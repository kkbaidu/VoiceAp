import { useColorScheme } from "react-native";

/** VoiceAp UG palette (docs/09-design-system.md). */
const light = {
  bg: "#FFFFFF",
  surface: "#F7F9FB",
  line: "#EFF3F4",
  ink: "#0F1419",
  muted: "#536471",
  primary: "#2F4A75", // UG navy: buttons, active states
  onPrimary: "#FFFFFF",
  link: "#2F4A75",
  gold: "#B79A64",
  tint: "#EEF2F8", // selected card background
  note: "#F3ECDD", // gold-tinted info box
  noteInk: "#3D3118",
  success: "#1E7A4F",
  danger: "#B42318",
  like: "#C2185B",
  revoice: "#1E7A4F", // green, as people expect from reposts
  student: { bg: "#F3ECDD", ink: "#6B5326" },
  staff: { bg: "#E3E9F1", ink: "#2F4A75" },
  inputBorder: "#CFD9E3",
};

export type Theme = typeof light;

/** "Legon night" dark theme. */
const dark: Theme = {
  bg: "#0B1220",
  surface: "#141F33",
  line: "#22324D",
  ink: "#E8ECF2",
  muted: "#9AA8BC",
  primary: "#8EA4C6", // lighter navy so it stays readable on dark; use dark text on it
  onPrimary: "#0B1220",
  link: "#8EA4C6",
  gold: "#D4BF94",
  tint: "#141F33",
  note: "#2A2518",
  noteInk: "#E9DFC6",
  success: "#5CC08A",
  danger: "#F97066",
  like: "#F06292",
  revoice: "#5CC08A",
  student: { bg: "#2A2518", ink: "#D4BF94" },
  staff: { bg: "#182640", ink: "#8EA4C6" },
  inputBorder: "#22324D",
};

export function useTheme(): Theme {
  return useColorScheme() === "dark" ? dark : light;
}

export const font = {
  regular: "400",
  semibold: "600",
  bold: "700",
  heavy: "800",
} as const;
