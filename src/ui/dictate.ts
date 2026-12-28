/** The things about a player that can be said out loud, in the order they are asked for. */
export type Detail = 'name' | 'age' | 'height' | 'hand';
export const DETAILS: readonly Detail[] = ['name', 'age', 'height', 'hand'];

/** What was made of something a player said about themselves. */
export interface Told {
  name?: string;
  age?: number;
  /** In centimetres. */
  height?: number;
  hand?: 'left' | 'right' | '';
  /** They would rather not say this one. */
  skip?: true;
  /** Which one to empty. */
  clear?: Detail;
  /** Which one they want to say again. */
  go?: Detail;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** "One hundred and thirty four" as "134", and "four foot five" as "4 foot 5". Numbers said one after another stay apart. */
export function digits(text: string): string {
  const out: string[] = [];
  let sum = -1, last = '';
  const flush = () => { if (sum >= 0) out.push(String(sum)); sum = -1; last = ''; };
  const words = text.split(/\s+/).filter(Boolean);
  words.forEach((w, i) => {
    const one = ONES.indexOf(w), ten = TENS.indexOf(w);
    if (ten >= 0) { if (last !== 'hundred') flush(); sum = Math.max(0, sum) + (ten + 2) * 10; last = 'ten'; }
    else if (one >= 0) { if (!(last === 'hundred' || (last === 'ten' && one > 0 && one < 10))) flush(); sum = Math.max(0, sum) + one; last = 'one'; }
    else if (w === 'hundred') { sum = (sum > 0 ? sum : 1) * 100; last = 'hundred'; }
    else if (w === 'a' && words[i + 1] === 'hundred') return;
    else if (w === 'and' && last === 'hundred') return;
    else { flush(); out.push(w); }
  });
  flush();
  return out.join(' ');
}

const foot = (feet: number, inches: number) => (feet >= 1 && feet <= 8 && inches < 12 ? Math.round((feet * 12 + inches) * 2.54) : NaN);
const sensible = (cm: number) => (cm >= 50 && cm <= 250 ? Math.round(cm) : undefined);

/** A height with its units in it, anywhere in what was said. */
function heightIn(s: string): number | undefined {
  const feet = /\b(\d) ?(?:'|foot|feet|ft)(?: ?(?:and )?(\d{1,2})\b)?/.exec(s);
  if (feet) return sensible(foot(Number(feet[1]), Number(feet[2] ?? 0)));
  const cm = /\b(\d{2,3})(?:\.\d+)? ?(?:cm|centimet(?:re|er)s?)\b/.exec(s) ?? /\b1 (\d\d) ?(?:cm|centimet(?:re|er)s?)\b/.exec(s);
  if (cm) return sensible(Number(cm[1]) < 100 && /\b1 \d\d/.test(cm[0]) ? 100 + Number(cm[1]) : Number(cm[1]));
  const metres = /\b([12])(?:\.| point | )(\d{1,2})(?: (\d))? ?(?:m|met(?:re|er)s?)\b/.exec(s) ?? /\b([12]) ?(?:m|met(?:re|er)s?)\b(?: (?:and )?(\d{1,2})\b)?/.exec(s);
  if (metres) return sensible(Number(metres[1]) * 100 + Number(`${metres[2] ?? '0'}${metres[3] ?? ''}`.padEnd(2, '0')));
  const inches = /\b(\d{2}) ?(?:inches|inch)\b/.exec(s);
  return inches ? sensible(Number(inches[1]) * 2.54) : undefined;
}
/** A height said as numbers alone: "four five" and "45" are 4 ft 5, "511" is 5 ft 11, and "134" and "one thirty four" are centimetres. */
function heightOf(n: string): number | undefined {
  const two = /^(\d) (\d{1,2})$/.exec(n);
  if (two) return Number(two[1]) === 1 ? sensible(100 + Number(two[2])) : sensible(foot(Number(two[1]), Number(two[2])));
  const m = /^([12])\.(\d{1,2})$/.exec(n);
  if (m) return sensible(Number(n) * 100);
  if (!/^\d{1,3}$/.test(n)) return undefined;
  const v = Number(n);
  if (n.length === 3 && v <= 250) return sensible(v);
  if (n.length === 2 && v >= 80) return sensible(v);
  return sensible(foot(Number(n[0]), Number(n.slice(1) || 0)));
}

const handIn = (s: string): 'left' | 'right' | undefined => {
  const m = /\b(left|right)(?: ?hand(?:ed|er)?| ?arm|y)\b|\b(left|right)ie\b|\b(?:throw|throws|bat) (?:with )?(?:my |the )?(left|right)\b/.exec(s);
  return (m?.[1] ?? m?.[2] ?? m?.[3]) as 'left' | 'right' | undefined;
};

/** Words that are never somebody's name, and that end one. */
const NOT_NAMES = new Set('a an and age aged am are as at back be but bye can clear come did do does dont done eight five for four from get go going good got hand handed have he hello help her here hey hi him his home how i id if im in is it its just know left let like listen look me mine my name next nice nine no not now of off oh ok okay on one or our out over please ready right save say scan see seven she six skip so some sorry stand start stop sure ten thank thanks that the their them then there they this three to too two um uh up us wait want was we well what when where which who why will with yeah yes you your years year old tall'.split(' '));
const capital = (w: string) => w.split('-').map((p) => p && p[0].toUpperCase() + p.slice(1)).join('-');
/** Someone's name from the start of what was said, up to two words of it. "S A M" is spelt out. */
function nameFrom(rest: string): string | undefined {
  const words = rest.split(' ').filter(Boolean), letters: string[] = [];
  for (const w of words) { if (/^[a-z]$/.test(w) || /^[a-z](-[a-z])+$/.test(w)) letters.push(...w.split('-')); else break; }
  if (letters.length > 1) return capital(letters.join('')).slice(0, 16);
  const name: string[] = [];
  for (const w of words) { if (name.length === 2 || NOT_NAMES.has(w) || !/^\p{L}[\p{L}-]+$/u.test(w)) break; name.push(capital(w)); }
  const said = name.join(' ');
  return said ? (said.length > 16 ? name[0].slice(0, 16) : said) : undefined;
}

const ABOUT: Record<string, Detail> = { name: 'name', age: 'age', height: 'height', hand: 'hand', 'throwing hand': 'hand' };

/**
 * Reads what somebody says about themselves, one thing or several at a time: "my name is Sam",
 * "I'm seven", "four foot five", "I throw right-handed".
 * @param asked what the page has just asked for, which is what a short answer is about.
 * @param bare accept a short answer, with nothing in it to say what it is.
 * @returns null when it wasn't about any of this.
 */
export function readDetails(heard: string, asked: Detail | null, bare = false): Told | null {
  const lower = heard.toLowerCase().replace(/[’‘`]/g, "'").replace(/[”“]/g, '"').trim();
  // Feet and inches are written 4'5", which is the only place an apostrophe says anything.
  const s = digits(lower.replace(/(\d)\s*'\s*(\d{0,2})\s*(?:"|'')?/g, '$1 foot $2').replace(/'/g, '').replace(/(\d)\s*½/g, '$1').replace(/[^\p{L}\d.\- ]+/gu, ' ').replace(/\.(?!\d)/g, ' ').replace(/([a-z]{2,})-(?=[a-z]{2,})/g, '$1 ').replace(/\bfor (?=foot|feet|ft)/g, '4 ')).replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (/^(skip|next|pass|none|skip (it|this|that|this one|that one)|next one|leave (it|that) (blank|empty|out)|(id )?rather not( say)?|no thanks)$/.test(s)) return { skip: true };
  const clear = /^(?:clear|empty|remove|forget|delete) (?:the |my )?(name|age|height|throwing hand|hand)$/.exec(s);
  if (clear) return { clear: ABOUT[clear[1]] };
  const go = /^(?:change |fix |edit |set |back to )?(?:the |my )?(name|age|height|throwing hand|hand)$/.exec(s);
  if (go) return { go: ABOUT[go[1]] };

  const told: Told = {};
  const named = /\b(?:my name is|my names|the names|name is|call me|im called|i am called|they call me)\b (.+)$/.exec(s) ?? /^name (.+)$/.exec(s) ?? (asked === 'name' ? /^(?:hi |hello |hey )?(?:im|i am|this is|its|it is) (.+)$/.exec(s) : null);
  const name = named && nameFrom(named[1]);
  if (name) told.name = name;
  const height = heightIn(s) ?? heightOf(/\b(?:height|tall)(?: is)? ((?:\d+(?:\.\d+)?)(?: \d{1,2})?)$/.exec(s)?.[1] ?? /\b((?:\d+(?:\.\d+)?)(?: \d{1,2})?) tall\b/.exec(s)?.[1] ?? '');
  if (height) told.height = height;
  const age = /\b(\d{1,3})(?: and a half)? years?\b/.exec(s) ?? /\bage(?:d| is)? (\d{1,3})\b/.exec(s) ?? /\b(?:im|i am) (\d{1,3})\b(?! ?(?:foot|feet|ft|cm|cent|m\b|met|inch|tall|\d|\.))/.exec(s);
  if (age && Number(age[1]) >= 1 && Number(age[1]) <= 120) told.age = Number(age[1]);
  const hand = handIn(s);
  if (hand) told.hand = hand;
  if (Object.keys(told).length || !bare) return Object.keys(told).length ? told : null;

  // Nothing says what it is, so it can only be the answer to what was asked.
  const short = s.replace(/^(?:um |uh |er |oh |well |its |it is |just |about |im |i am )+/, '').replace(/ (?:please|thanks|thank you|and a half)$/, '');
  if (asked === 'name' && short.split(' ').length <= (/^[a-z]( [a-z])+$/.test(short) ? 16 : 2)) { const only = nameFrom(short); if (only && (only.split(' ').length === short.split(' ').length || /^[a-z]( [a-z])+$/.test(short))) return { name: only }; }
  if (asked === 'age' && /^\d{1,3}$/.test(short) && Number(short) >= 1 && Number(short) <= 120) return { age: Number(short) };
  if (asked === 'height') { const tall = heightOf(short); if (tall) return { height: tall }; }
  if (asked === 'hand') {
    const m = /^(?:my |the |with my |with the )?(left|right)(?: one)?$/.exec(short);
    if (m) return { hand: m[1] as 'left' | 'right' };
    if (/^(?:not sure|either|both|both hands|either one|i dont know|dont know|no idea)$/.test(short)) return { hand: '' };
  }
  return null;
}
