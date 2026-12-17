import { useLocalSearchParams } from "expo-router";
import { MembersOnly } from "../../components/Guard";
import { ProfileView } from "../../components/ProfileView";

export default function Page() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  return <MembersOnly><ProfileView handle={handle} showBack /></MembersOnly>;
}
