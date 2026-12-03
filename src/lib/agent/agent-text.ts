// Models answer in light Markdown: paragraphs, headings, lists and tables, with bold, italics and
// code inside them.

export type TextBlock =
  | { kind: 'heading' | 'paragraph'; text: string }
  // `start` is the number the reply gave its first item: a numbered list broken up by bullets
  // under each item comes as several lists, and each must carry on from the one before.
  | { kind: 'list'; isOrdered: boolean; start: number; items: string[] }
  | { kind: 'table'; header: string[]; rows: string[][] };

const tableCells = (line: string) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
const isTableRule = (line: string) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line);

export function textBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const bullet = /^(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (line.startsWith('|') && line.endsWith('|') && line.length > 1) {
      flush();
      if (isTableRule(line)) continue;
      if (last?.kind === 'table') last.rows.push(tableCells(line));
      else blocks.push({ kind: 'table', header: tableCells(line), rows: [] });
      continue;
    }
    if (!line) flush();
    else if (heading) {
      flush();
      blocks.push({ kind: 'heading', text: heading[1] });
    } else if (bullet) {
      flush();
      const isOrdered = !!bullet[1];
      if (last?.kind === 'list' && last.isOrdered === isOrdered) last.items.push(bullet[2]);
      else blocks.push({ kind: 'list', isOrdered, start: isOrdered ? Number(bullet[1]) : 1, items: [bullet[2]] });
    } else paragraph.push(line);
  }
  flush();
  return blocks;
}

export type InlinePart = { kind: 'text' | 'bold' | 'italic' | 'code'; text: string };

// Underscores only make italics at word edges, so tool names such as remove_agent_drawings stay whole.
const inlineMark = /(\*\*[^*]+\*\*|`[^`]+`|(?<![\w])_[^_\s](?:[^_]*[^_\s])?_(?![\w]))/g;

export function inlineParts(text: string): InlinePart[] {
  return text.split(inlineMark).filter(Boolean).map((part): InlinePart => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return { kind: 'bold', text: part.slice(2, -2) };
    if (/^`[^`]+`$/.test(part)) return { kind: 'code', text: part.slice(1, -1) };
    if (/^_.+_$/.test(part) && part.length > 2) return { kind: 'italic', text: part.slice(1, -1) };
    return { kind: 'text', text: part };
  });
}

