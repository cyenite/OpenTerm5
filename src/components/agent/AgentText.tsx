import { Fragment } from 'react';
import { textBlocks } from '../../lib/agent/agent-text';

interface InlineTextProps {
  text: string;
}

function InlineText({ text }: InlineTextProps) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/g);
  return (
    <>
      {parts.map((part, index) => {
        if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={index}>{part.slice(2, -2)}</strong>;
        if (/^`[^`]+`$/.test(part)) return <code key={index}>{part.slice(1, -1)}</code>;
        if (/^_[^_]+_$/.test(part)) return <em key={index}>{part.slice(1, -1)}</em>;
        return <Fragment key={index}>{part}</Fragment>;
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
        if (block.kind === 'list') {
          const List = block.isOrdered ? 'ol' : 'ul';
          return <List key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}><InlineText text={item} /></li>)}</List>;
        }
        return block.kind === 'heading' ? <h4 key={index}><InlineText text={block.text} /></h4> : <p key={index}><InlineText text={block.text} /></p>;
      })}
    </div>
  );
}
