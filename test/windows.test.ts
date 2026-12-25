import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, missingSteps, type Copy } from '../editor/src/windows.ts';

const at = (src: string, past: string[] = [], future: string[] = [], more: Partial<Copy> = {}): Copy => ({ src, past, future, look: null, name: 'a', ...more });
const agreed = { src: 'a', look: null, name: 'a' };

test('a copy that contains the stored text in its history is newer, and the other way round older', () => {
  assert.equal(compare(at('b', ['a']), at('a'), agreed), 'newer');
  assert.equal(compare(at('a', [], ['b']), at('b', ['a']), { ...agreed, src: 'b' }), 'newer', 'undone here');
  assert.equal(compare(at('a'), at('b', ['a']), agreed), 'older');
  // undone in one window: the other, unchanged since, follows; one that changed since does not
  assert.equal(compare(at('b', ['a']), at('a', [], ['b']), { ...agreed, src: 'b' }), 'older');
  assert.equal(compare(at('b', ['a']), at('a', [], ['b']), agreed), 'newer');
  assert.equal(compare(at('a'), at('a'), agreed), 'newer');
});

test('copies changed apart are kept apart, also when one replaced the other\'s diagram', () => {
  assert.equal(compare(at('c', ['a']), at('b', ['a']), agreed), 'apart');
  assert.equal(compare(at('mine'), at('another diagram'), agreed), 'apart');
  // stored by a window from before versions were compared: an old text without this one in its history
  assert.equal(compare(at('b', ['a']), at('x', []), agreed), 'apart');
});

test('steps only the stored version has are found, so that storing over it can keep them', () => {
  assert.deepEqual(missingSteps(at('c', ['a']), at('c', ['a', 'b'])), ['b']);
  assert.deepEqual(missingSteps(at('c', ['a', 'b']), at('b', ['a'])), []);
  assert.deepEqual(missingSteps(at('a', [], ['b']), at('b', ['a'])), []);
});

test('a new diagram with nothing drawn in it gives way', () => {
  assert.equal(compare(at('\n'), at('\n'), agreed), 'newer', 'the same in both windows: nothing to take');
  assert.equal(compare(at('\n', [], [], { name: 'mine' }), at('checkout'), agreed), 'apart');
  assert.equal(compare(at('\n'), at('checkout'), agreed), 'older');
  assert.equal(compare(at('\n', [], ['drawn']), at('checkout'), agreed), 'apart');
});

test('a look or a name changed in one window is not put back by the other', () => {
  const shade = { look: 'look shade' };
  assert.equal(compare(at('a'), at('a', [], [], shade), agreed), 'older');
  assert.equal(compare(at('a', [], [], shade), at('a'), agreed), 'newer');
  assert.equal(compare(at('a', [], [], { look: 'look mine' }), at('a', [], [], shade), agreed), 'apart');
  assert.equal(compare(at('b', ['a']), at('a', [], [], shade), agreed), 'apart', 'a text edit here, a look there');
  assert.equal(compare(at('a', [], [], shade), at('b', ['a']), agreed), 'apart', 'a look here, a text edit there');
  assert.equal(compare(at('a'), at('a', [], [], { name: 'renamed' }), agreed), 'older');
  // a look file is read from disk by both windows
  assert.equal(compare(at('b', ['a'], [], { lookFile: {} }), at('a', [], [], shade), agreed), 'newer');
});
