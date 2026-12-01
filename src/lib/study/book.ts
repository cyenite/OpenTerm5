import { bookSections, exitWords, setupStates, type StudyBook } from '../../../shared/study';

const date = (time: number) => new Date(time).toISOString().slice(0, 10);
const qText = (q: number | null) => (q === null ? 'no q' : `q ${q.toFixed(3)}${q <= 0.1 ? ', a discovery' : ''}`);

// A book as text for the agent: notes in reading order, then each setup with its conditions and the
// evidence measured when it was written.
export function describeBook(book: StudyBook): string {
  const lines = [`Book of ${book.symbol} ${book.timeframe} on ${book.server}, version ${book.version}, updated ${date(book.updatedAt)}.`];
  for (const section of bookSections) {
    const note = book.notes.find((candidate) => candidate.section === section.key);
    if (note) lines.push(`${section.label}: ${note.text}`);
  }
  for (const state of setupStates) {
    const setups = book.setups.filter((setup) => setup.state === state.key);
    if (!setups.length) continue;
    lines.push(`${state.label} setups:`);
    for (const setup of setups) {
      const trade = setup.side ? `; ${setup.side}, stop "${setup.stop}"${setup.target ? `, target "${setup.target}"` : ''}, ${exitWords(setup.holdDays)}` : '';
      lines.push(`  ${setup.name}: ${setup.description}${setup.retiredBecause ? ` (retired: ${setup.retiredBecause})` : ''}`);
      lines.push(`    when "${setup.when}"${setup.then ? `; then "${setup.then}"` : ''}${trade}`);
      lines.push(`    measured ${date(setup.evidence.measuredAt)} over ${setup.evidence.days} days (${setup.evidence.events} events): ${qText(setup.evidence.q)} among ${setup.evidence.tests} tests; ${setup.evidence.agreeing} of ${setup.evidence.periods} periods agree`);
      for (const modifier of setup.modifiers) lines.push(`    modifier ${modifier.text}${modifier.note ? ` (${modifier.note})` : ''}`);
    }
  }
  if (!book.setups.length) lines.push('No setups yet.');
  return lines.join('\n');
}
