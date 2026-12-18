import { Linking, View } from "react-native";
import { Button } from "./ui";

/**
 * People to call when someone may be at risk. TODO before launch: check 112 works on every Ghanaian network, and add
 * UG Counselling and a national helpline once someone has called them (docs/08 §2.4). A wrong number here does harm.
 */
const SUPPORT_CONTACTS = [{ label: "Call 112 (emergency)", phone: "112" }];

export function SupportContacts() {
  return (
    <View style={{ gap: 10 }}>
      {SUPPORT_CONTACTS.map((c) => (
        <Button key={c.phone} variant="outline" title={c.label} onPress={() => { Linking.openURL(`tel:${c.phone}`).catch(() => {}); }} />
      ))}
    </View>
  );
}
