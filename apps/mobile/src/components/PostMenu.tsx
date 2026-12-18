import { Alert } from "react-native";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { confirmBlock, mute, openReport } from "../lib/safety";
import { confirmStopSharing } from "../lib/share";
import type { Update } from "../lib/useFeed";
import type { Post } from "../lib/types";
import { Sheet, type SheetOption } from "./Sheet";

/**
 * The "…" menu on a voice. Yours: make it members-only, or delete it. Someone else's: report, mute or block them.
 * `onHideAuthor` drops their voices from the list you're looking at; `onDeleted` drops this one.
 */
export function PostMenu({ post, onClose, onHideAuthor, onDeleted, update }: {
  post: Post | null;
  onClose: () => void;
  onHideAuthor: (authorId: string) => void;
  onDeleted: (postId: string) => void;
  update: Update;
}) {
  const { me } = useAuth();
  if (!post) return <Sheet visible={false} onClose={onClose} options={[]} />;
  const author = post.author;
  const mine = me?.id === author.id;

  const options: SheetOption[] = mine
    ? [...(post.canShare ? [{
        label: "Make members-only", icon: "lock" as const,
        onPress: async () => { if (await confirmStopSharing(post)) update(post.id, (p) => ({ ...p, canShare: false })); },
      }] : []), {
        label: "Delete voice", icon: "trash", destructive: true,
        onPress: () => Alert.alert("Delete this voice?", "It will be removed for everyone. You can't undo this.", [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: async () => { await api("DELETE", `/posts/${post.id}`).catch(() => {}); onDeleted(post.id); } },
        ]),
      }]
    : [
        { label: "Report voice", icon: "flag", onPress: () => openReport({ type: "post", id: post.id, author }) },
        { label: `Mute @${author.handle}`, icon: "mute", onPress: async () => { if (await mute(author)) onHideAuthor(author.id); } },
        { label: `Block @${author.handle}`, icon: "block", destructive: true, onPress: async () => { if (await confirmBlock(author)) onHideAuthor(author.id); } },
      ];

  return <Sheet visible onClose={onClose} options={options} />;
}
