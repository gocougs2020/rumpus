import { describe, expect, it } from 'vitest';
import { digits, readDetails, type Detail } from '../src/ui/dictate';

const told = (s: string, asked: Detail | null = null) => readDetails(s, asked);
/** What a short answer means, once nothing else on the page has made sense of it. */
const answer = (s: string, asked: Detail | null) => readDetails(s, asked, true);

describe('numbers said out loud', () => {
  it('become digits, and stay apart when they were', () => {
    expect(digits('seven')).toBe('7');
    expect(digits('forty five')).toBe('45');
    expect(digits('a hundred and thirty four')).toBe('134');
    expect(digits('one hundred twenty')).toBe('120');
    expect(digits('four foot five')).toBe('4 foot 5');
    expect(digits('five eleven')).toBe('5 11');
    expect(digits('one thirty four')).toBe('1 34');
    expect(digits('twenty ten')).toBe('20 10');
  });
});

describe('filling in the details out loud', () => {
  it('takes a name, spoken or spelt', () => {
    expect(told('My name is Sam.')).toEqual({ name: 'Sam' });
    expect(told('my name is mary jane')).toEqual({ name: 'Mary Jane' });
    expect(told('name Alex')).toEqual({ name: 'Alex' });
    expect(told("they call me Zoë")).toEqual({ name: 'Zoë' });
    expect(told('my name is S A M')).toEqual({ name: 'Sam' });
    expect(told('my name is J-O')).toEqual({ name: 'Jo' });
    expect(told("I'm Sam", 'name')).toEqual({ name: 'Sam' });
    expect(answer('Sam', 'name')).toEqual({ name: 'Sam' });
    expect(answer('s a m', 'name')).toEqual({ name: 'Sam' });
  });

  it('does not take talk in the room for a name', () => {
    for (const s of ['okay', 'what is this', 'hello there', 'look at me', '7', "I'm ready", 'come over here']) expect(answer(s, 'name')).toBeNull();
    // Without a word to say so, a name is only a name when it was asked for.
    expect(told('Sam', 'name')).toBeNull();
    expect(answer('Sam', 'age')).toBeNull();
    expect(answer('Sam', null)).toBeNull();
  });

  it('takes an age', () => {
    for (const s of ["I'm 7", 'I am seven years old', 'age seven', 'seven years old', 'I’m seven and a half years old']) expect(told(s)).toEqual({ age: 7 });
    expect(answer('seven', 'age')).toEqual({ age: 7 });
    expect(answer('um, 42', 'age')).toEqual({ age: 42 });
    expect(answer('two hundred', 'age')).toBeNull();
  });

  it('takes a height in feet or in centimetres, the many ways it can be written down', () => {
    for (const s of ['four foot five', '4 ft 5', "4'5", `4'5"`, '4’5”', 'I am 4 feet 5 inches tall', 'for foot five', 'height four five', 'height 45']) expect(told(s), s).toEqual({ height: 135 });
    expect(told("5'11")).toEqual({ height: 180 });
    expect(told('six foot')).toEqual({ height: 183 });
    for (const s of ['134 cm', '134 centimetres', 'a hundred and thirty four centimeters', '1.34 m', '1 metre 34', 'one metre thirty four']) expect(told(s), s).toEqual({ height: 134 });
    expect(told('fifty three inches')).toEqual({ height: 135 });
    for (const [s, cm] of [['4 5', 135], ['45', 135], ['511', 180], ['five eleven', 180], ['134', 134], ['one thirty four', 134], ['six', 183]] as const) expect(answer(s, 'height'), s).toEqual({ height: cm });
    expect(answer('nine hundred', 'height')).toBeNull();
  });

  it('takes the throwing hand', () => {
    for (const s of ['right handed', 'right-handed', 'I throw with my right', 'my right hand', 'righty']) expect(told(s), s).toEqual({ hand: 'right' });
    expect(told("I'm left-handed")).toEqual({ hand: 'left' });
    expect(answer('left', 'hand')).toEqual({ hand: 'left' });
    expect(answer('not sure', 'hand')).toEqual({ hand: '' });
    expect(answer('all right', 'hand')).toBeNull();
    expect(answer('left', 'age')).toBeNull();
  });

  it('takes several at once', () => {
    expect(told("My name is Sam, I'm seven years old, four foot five and right-handed")).toEqual({ name: 'Sam', age: 7, height: 135, hand: 'right' });
    expect(told('my name is Ada and I am 34', 'name')).toEqual({ name: 'Ada', age: 34 });
  });

  it('can skip one, empty one, or go back to one', () => {
    expect(told('skip')).toEqual({ skip: true });
    expect(told("I'd rather not say", 'age')).toEqual({ skip: true });
    expect(told('clear my age')).toEqual({ clear: 'age' });
    expect(told('change the name')).toEqual({ go: 'name' });
    expect(told('throwing hand')).toEqual({ go: 'hand' });
  });
});
