import { expect, it } from 'vitest';
import config from '../vercel.json';

it('forwards every page of the old address, the front page too', () => {
  // A front page that stays behind can't load its own files, which have moved to another address.
  const [{ source, destination, has }] = config.redirects;
  expect(has).toEqual([{ type: 'host', value: 'rumpus-two.vercel.app' }]);
  for (const path of ['/', '/phone.html', '/assets/index-a1.js']) expect(path.replace(new RegExp(`^${source}$`), destination)).toBe(`https://wobblebops.vercel.app${path}`);
});
