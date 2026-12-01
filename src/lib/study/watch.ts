// Which of a market's setups armed since its last read. A market's first read since the app started
// takes what is already armed as seen, so starting the app does not replay the day; after that, a new
// trading day starts with nothing seen.
export class ArmingTracker {
  private readonly seen = new Map<string, { readonly day: number; readonly names: ReadonlySet<string> }>();

  newlyArmed(market: string, day: number, armed: readonly string[]): string[] {
    const known = this.seen.get(market);
    const isFirstRead = !known;
    const sameDay = known?.day === day ? known.names : new Set<string>();
    this.seen.set(market, { day, names: new Set([...sameDay, ...armed]) });
    return isFirstRead ? [] : armed.filter((name) => !sameDay.has(name));
  }
}
