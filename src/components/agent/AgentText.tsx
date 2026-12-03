import { Fragment } from 'react';
import { inlineParts, textBlocks } from '../../lib/agent/agent-text';

interface InlineTextProps {
  text: string;
}

function InlineText({ text }: InlineTextProps) {
  return (
    <>
      {inlineParts(text).map((part, index) => {
        if (part.kind === 'bold') return <strong key={index}>{part.text}</strong>;
        if (part.kind === 'code') return <code key={index}>{part.text}</code>;
        if (part.kind === 'italic') return <em key={index}>{part.text}</em>;
        return <Fragment key={index}>{part.text}</Fragment>;
      })}
    </>
  );
}

interface AgentTextProps {
  text: string;
}

// Rendered as React elements, never as HTML, so a reply cannot inject markup.
export function AgentText({ text }: AgentTextProps) {
  return (
    <div className="agent-text">
      {textBlocks(text).map((block, index) => {
        if (block.kind === 'table') {
          return (
            <div key={index} className="agent-table">
              <table>
                <thead><tr>{block.header.map((cell, cellIndex) => <th key={cellIndex}><InlineText text={cell} /></th>)}</tr></thead>
                <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}><InlineText text={cell} /></td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        if (block.kind === 'list') {
          const items = block.items.map((item, itemIndex) => <li key={itemIndex}><InlineText text={item} /></li>);
          return block.isOrdered ? <ol key={index} start={block.start}>{items}</ol> : <ul key={index}>{items}</ul>;
        }
        return block.kind === 'heading' ? <h4 key={index}><InlineText text={block.text} /></h4> : <p key={index}><InlineText text={block.text} /></p>;
      })}
    </div>
  );
}
