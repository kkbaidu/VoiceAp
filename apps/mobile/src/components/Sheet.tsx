import { Modal, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { font, useTheme } from "../lib/theme";
import { Icon, type IconName } from "./Icon";

export interface SheetOption {
  label: string;
  icon: IconName;
  onPress: () => void;
  destructive?: boolean;
}

/** A bottom sheet of actions (the "…" menus). Tapping outside or Cancel closes it. */
export function Sheet({ visible, onClose, title, options }: { visible: boolean; onClose: () => void; title?: string; options: SheetOption[] }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityLabel="Close menu" accessibilityRole="button" onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }} />
      <View
        accessibilityViewIsModal
        style={{ backgroundColor: t.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 8, paddingBottom: insets.bottom + 8 }}
      >
        <View style={{ alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: t.line, marginBottom: 6 }} />
        {title ? <Text style={{ color: t.muted, fontSize: 13, textAlign: "center", paddingVertical: 8 }}>{title}</Text> : null}
        {options.map((o) => (
          <Pressable
            key={o.label}
            accessibilityRole="button"
            onPress={() => { onClose(); setTimeout(o.onPress, 250); }} // let the sheet close before alerts or navigation
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 22, height: 54, backgroundColor: pressed ? t.surface : t.bg })}
          >
            <Icon name={o.icon} size={20} color={o.destructive ? t.danger : t.ink} />
            <Text style={{ color: o.destructive ? t.danger : t.ink, fontSize: 16, fontWeight: font.semibold }}>{o.label}</Text>
          </Pressable>
        ))}
        <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => ({ height: 48, borderRadius: 999, borderWidth: 1, borderColor: t.inputBorder, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}
          >
            <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
