export const CHAT_ASPECT_RATIOS = ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"] as const;

export type ChatAspectRatio = (typeof CHAT_ASPECT_RATIOS)[number];

export function appendAspectRatio(text: string, ratio: ChatAspectRatio | ""): string {
  if (!ratio) return text;
  const note = `Aspect ratio: ${ratio}`;
  return text ? `${text}\n\n${note}` : note;
}
