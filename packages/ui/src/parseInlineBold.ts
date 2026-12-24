export interface InlineBoldSegment {
  text: string;
  bold: boolean;
}

const BOLD_PATTERN = /\*\*([\s\S]+?)\*\*/g;

export function parseInlineBold(text: string): InlineBoldSegment[] {
  const segments: InlineBoldSegment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(BOLD_PATTERN)) {
    const start = match.index;
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), bold: false });
    }
    segments.push({ text: match[1], bold: true });
    cursor = start + match[0].length;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), bold: false });
  }

  return segments;
}
