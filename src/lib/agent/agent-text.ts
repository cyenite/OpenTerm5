// Models answer in light Markdown: paragraphs, headings and lists are split out here, and the
// inline marks (bold, italics, code) are left to the component.

export type TextBlock = { kind: 'heading' | 'paragraph'; text: string } | { kind: 'list'; isOrdered: boolean; items: string[] };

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
    if (!line) flush();
    else if (heading) {
      flush();
      blocks.push({ kind: 'heading', text: heading[1] });
    } else if (bullet) {
      flush();
      const isOrdered = !!bullet[1];
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'list' && last.isOrdered === isOrdered) last.items.push(bullet[2]);
      else blocks.push({ kind: 'list', isOrdered, items: [bullet[2]] });
    } else paragraph.push(line);
  }
  flush();
  return blocks;
}

