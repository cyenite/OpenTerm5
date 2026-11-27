import assert from 'node:assert/strict';
import test from 'node:test';
import { textBlocks } from './agent-text';

test('paragraphs, headings and lists are split out of a reply', () => {
  const text = '## Levels\nSupport sits at\n**1.0845**.\n\n- First\n- Second\n1. One\n2) Two\n\nDone.';
  assert.deepEqual(textBlocks(text), [
    { kind: 'heading', text: 'Levels' },
    { kind: 'paragraph', text: 'Support sits at **1.0845**.' },
    { kind: 'list', isOrdered: false, items: ['First', 'Second'] },
    { kind: 'list', isOrdered: true, items: ['One', 'Two'] },
    { kind: 'paragraph', text: 'Done.' },
  ]);
});

test('an empty reply has no blocks', () => {
  assert.deepEqual(textBlocks(''), []);
  assert.deepEqual(textBlocks('\n\n'), []);
});
