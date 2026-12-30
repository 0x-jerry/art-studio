import type { ChatConversation } from "../chat/history";
import { NEW_CHAT_TITLE } from "../chat/history";
import { ConfirmDialog } from "./ConfirmDialog";

export interface ChatDeleteDialogProps {
  target: ChatConversation | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ChatDeleteDialog({ target, busy, onConfirm, onCancel }: ChatDeleteDialogProps) {
  return (
    <ConfirmDialog
      open={target !== null}
      title="Delete chat?"
      description={
        target
          ? `This permanently removes "${target.title || NEW_CHAT_TITLE}" and its messages.`
          : ""
      }
      confirmLabel="Delete"
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
