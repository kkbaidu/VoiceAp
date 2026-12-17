import { useAuth } from "../../lib/auth";
import { ProfileView } from "../../components/ProfileView";
import { Loading } from "../../components/ui";

/** The Profile tab: your own profile. */
export default function Me() {
  const { me } = useAuth();
  if (!me) return <Loading />;
  return <ProfileView handle={me.handle} showBack={false} />;
}
