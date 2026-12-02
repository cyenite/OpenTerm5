import { removeWatch, setWatch, watchStore } from '../watch/run-watches';
import { WatchError, type Watch } from '../watch/watch-model';
import { fail, type Args } from './tool-support';

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

export const describeWatch = (watch: Watch) => `${watch.id} "${watch.name}": ${watch.when}, checked at each ${watch.on} close${watch.expires ? `, until ${watch.expires}` : ''}${watch.isRepeating ? ', repeating' : ''}`;

// watch_set: a watch on the running backtest, or with remove, one taken away.
export async function watchSetTool(args: Args) {
  const removing = text(args.remove);
  if (removing) {
    const removed = removeWatch(removing) ?? fail(`There is no watch ${removing}; the list below has the ones set.`);
    return { removed: describeWatch(removed), watching: watchStore.get().watches.map(describeWatch) };
  }
  try {
    const watch = await setWatch({ name: text(args.name) ?? '', when: text(args.when) ?? '', note: text(args.note) ?? '', on: text(args.on), expires: text(args.expires), isRepeating: args.repeat === true });
    return { set: describeWatch(watch), watching: watchStore.get().watches.map(describeWatch), next: 'backtest_advance until "watch" plays on until one of them fires.' };
  } catch (error) {
    if (error instanceof WatchError) fail(error.message);
    throw error;
  }
}
