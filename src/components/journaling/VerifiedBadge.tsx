import { verifiedSources, type VerifiedSource } from '../../../shared/journaling';
import { Glyph } from '../ui/Glyph';

interface VerifiedBadgeProps {
  source: VerifiedSource | null;
}

export function VerifiedBadge({ source }: VerifiedBadgeProps) {
  const verified = verifiedSources.find((item) => item.key === source);
  if (!verified) return null;
  return <span className="wverified" role="img" title={`${verified.label}: ${verified.detail}`} aria-label={`${verified.label}: ${verified.detail}`}><Glyph name="check" size={12} isBold /></span>;
}
