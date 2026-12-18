import { Text, View } from "react-native";
import { Redirect, router } from "expo-router";
import { nextStep, useAuth } from "../lib/auth";
import { Unreachable } from "../components/Unreachable";
import { font, useTheme } from "../lib/theme";
import { Button, Loading, Screen, s } from "../components/ui";

/** Welcome screen (design: Main). Signed-in users skip straight to where they left off. */
export default function Welcome() {
  const auth = useAuth();
  const t = useTheme();
  if (auth.status === "loading") return <Loading />;
  if (auth.status === "unreachable") return <Unreachable />;
  if (auth.status === "signedIn") return <Redirect href={nextStep(auth)} />;

  return (
    <Screen>
      <View style={[s.pad, { justifyContent: "space-between", paddingTop: 48 }]}>
        <View>
          <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: "#2F4A75", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: "#B79A64", fontSize: 26, fontWeight: font.heavy }}>V</Text>
          </View>
          <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 40, lineHeight: 44, fontWeight: font.heavy, marginTop: 36, letterSpacing: -0.5 }}>
            Your campus.{"\n"}Your voice.
          </Text>
          <Text style={{ color: t.muted, fontSize: 17, lineHeight: 25, marginTop: 14 }}>
            VoiceAp <Text style={{ color: t.gold, fontWeight: font.heavy }}>UG</Text> is where verified University of Ghana students and staff talk about what's happening on campus.
          </Text>
        </View>
        <View style={{ gap: 10 }}>
          <Button title="Create account" onPress={() => router.push("/signup")} />
          <Button title="I already have an account" variant="outline" onPress={() => router.push("/login")} />
          <Text style={{ color: t.muted, fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 6 }}>
            You'll verify your UG email next. Other people never see it.
          </Text>
        </View>
      </View>
    </Screen>
  );
}
