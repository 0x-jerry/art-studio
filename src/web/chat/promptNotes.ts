export const CHAT_ASPECT_RATIOS = ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"] as const;

export type ChatAspectRatio = (typeof CHAT_ASPECT_RATIOS)[number];

export function appendPromptNotes(
  text: string,
  notes: {
    ratio: ChatAspectRatio | "";
    workflow: { id: string; name?: string } | null;
    scale: number | "";
  },
): string {
  const parts = [text.trim()];
  if (notes.ratio) parts.push(`Aspect ratio: ${notes.ratio}`);
  if (notes.workflow) {
    const label = notes.workflow.name
      ? `${notes.workflow.id} (${notes.workflow.name})`
      : notes.workflow.id;
    parts.push(`Use workflow: ${label}`);
  }
  if (notes.scale) parts.push(`Steppe upscale: ${notes.scale}×`);
  return parts.filter(Boolean).join("\n\n");
}
