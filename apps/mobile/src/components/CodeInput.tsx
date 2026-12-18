import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { OTP_LENGTH } from "@voiceap/shared";
import { font, useTheme } from "../lib/theme";

/** Six boxes for an emailed code. Calls `onDone` when the last digit goes in. */
export function CodeInput({ code, onChange, onDone, busy, label }: { code: string; onChange: (code: string) => void; onDone: (code: string) => void; busy: boolean; label: string }) {
  const t = useTheme();
  const [focused, setFocused] = useState(true);

  // The input stays editable while checking (making it read-only drops focus on iOS); typing is ignored instead.
  const type = (text: string) => {
    if (busy) return;
    const digits = text.replace(/\D/g, "").slice(0, OTP_LENGTH);
    onChange(digits);
    if (digits.length === OTP_LENGTH) onDone(digits);
  };

  // One transparent input lies over the six boxes: taps land on it directly, and paste and code autofill keep working.
  return (
    <View>
      <View style={{ flexDirection: "row", gap: 8 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: OTP_LENGTH }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 58, borderRadius: 12, borderWidth: 2, borderColor: focused && i === code.length ? t.primary : t.inputBorder, alignItems: "center", justifyContent: "center", backgroundColor: t.bg }}>
            <Text style={{ color: t.ink, fontSize: 24, fontWeight: font.heavy }}>{code[i] ?? ""}</Text>
          </View>
        ))}
      </View>
      <TextInput
        value={code}
        onChangeText={type}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={OTP_LENGTH}
        caretHidden
        accessibilityLabel={label}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, color: "transparent", fontSize: 1 }}
      />
    </View>
  );
}
