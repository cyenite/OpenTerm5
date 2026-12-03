import assert from 'node:assert/strict';
import test from 'node:test';
import { inlineParts, textBlocks } from './agent-text';

test('paragraphs, headings and lists are split out of a reply', () => {
  const text = '## Levels\nSupport sits at\n**1.0845**.\n\n- First\n- Second\n1. One\n2) Two\n\nDone.';
  assert.deepEqual(textBlocks(text), [
    { kind: 'heading', text: 'Levels' },
    { kind: 'paragraph', text: 'Support sits at **1.0845**.' },
    { kind: 'list', isOrdered: false, start: 1, items: ['First', 'Second'] },
    { kind: 'list', isOrdered: true, start: 1, items: ['One', 'Two'] },
    { kind: 'paragraph', text: 'Done.' },
  ]);
});

test('a numbered list broken up by bullets keeps its numbers', () => {
  const text = '1. Favoured\n- Short at 1.0846\n2. Alternative\n- Wait\n3. Neither';
  assert.deepEqual(textBlocks(text).filter((block) => block.kind === 'list' && block.isOrdered), [
    { kind: 'list', isOrdered: true, start: 1, items: ['Favoured'] },
    { kind: 'list', isOrdered: true, start: 2, items: ['Alternative'] },
    { kind: 'list', isOrdered: true, start: 3, items: ['Neither'] },
  ]);
});

test('tables keep their header and rows, and the rule line is dropped', () => {
  const text = 'Results:\n| # | Side | Result |\n|---|:---:|---:|\n| 1 | Buy | **-1R** |\n| 2 | Sell | +2R |\n\nDone.';
  assert.deepEqual(textBlocks(text), [
    { kind: 'paragraph', text: 'Results:' },
    { kind: 'table', header: ['#', 'Side', 'Result'], rows: [['1', 'Buy', '**-1R**'], ['2', 'Sell', '+2R']] },
    { kind: 'paragraph', text: 'Done.' },
  ]);
});

test('an empty reply has no blocks', () => {
  assert.deepEqual(textBlocks(''), []);
  assert.deepEqual(textBlocks('\n\n'), []);
});

test('bold, code and italics are marked, and snake_case names stay whole', () => {
  assert.deepEqual(inlineParts('Use **1.0845** with `find_levels` or _maybe_ remove_agent_drawings.'), [
    { kind: 'text', text: 'Use ' },
    { kind: 'bold', text: '1.0845' },
    { kind: 'text', text: ' with ' },
    { kind: 'code', text: 'find_levels' },
    { kind: 'text', text: ' or ' },
    { kind: 'italic', text: 'maybe' },
    { kind: 'text', text: ' remove_agent_drawings.' },
  ]);
  assert.deepEqual(inlineParts('a _b_c_ d'), [{ kind: 'text', text: 'a _b_c_ d' }]);
});

