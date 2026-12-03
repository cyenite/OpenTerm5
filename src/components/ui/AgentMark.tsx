import { useId } from 'react';

interface AgentMarkProps {
  size?: number;
}

// The AI agent's own mark: a large and a small spark in one gradient (teal through the accent to
// purple and pink). It is the only multi-colour icon in the shell, so the agent's button and panel
// are found at a glance. The colours are theme tokens, so it follows light and dark themes.
export function AgentMark({ size = 18 }: AgentMarkProps) {
  const id = useId();
  return (
    <svg className="agent-mark" width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="2" y1="16" x2="16" y2="2" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: 'var(--teal)' }} />
          <stop offset="0.38" style={{ stopColor: 'var(--accent-ink)' }} />
          <stop offset="0.72" style={{ stopColor: 'var(--purple)' }} />
          <stop offset="1" style={{ stopColor: 'var(--pink)' }} />
        </linearGradient>
      </defs>
      <path fill={`url(#${id})`} d="M7.6 2.2c.5 3.3 1.9 4.7 5.2 5.2.4.1.4.6 0 .7-3.3.5-4.7 1.9-5.2 5.2-.1.4-.6.4-.7 0-.5-3.3-1.9-4.7-5.2-5.2-.4-.1-.4-.6 0-.7 3.3-.5 4.7-1.9 5.2-5.2.1-.4.6-.4.7 0z" />
      <path fill={`url(#${id})`} d="M14.1 10.9c.25 1.6.95 2.3 2.55 2.55.25.05.25.4 0 .45-1.6.25-2.3.95-2.55 2.55-.05.25-.4.25-.45 0-.25-1.6-.95-2.3-2.55-2.55-.25-.05-.25-.4 0-.45 1.6-.25 2.3-.95 2.55-2.55.05-.25.4-.25.45 0z" />
    </svg>
  );
}
