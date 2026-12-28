// The MP4 file around the frames of a video.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mp4 } from '../lib/mp4.js';

const INSIDE = new Set(['moov', 'trak', 'edts', 'mdia', 'minf', 'stbl', 'dinf']);
function read(file, from = 0, to = file.length, found = {}) {
  const view = new DataView(file.buffer, file.byteOffset);
  while (from < to) {
    const size = view.getUint32(from), type = String.fromCharCode(...file.slice(from + 4, from + 8));
    assert.ok(size >= 8 && from + size <= to, `${type} stays inside its parent`);
    found[type] = { start: from + 8, numbers: Array.from({ length: (size - 8) >> 2 }, (_, i) => view.getUint32(from + 8 + i * 4)) };
    if (INSIDE.has(type)) read(file, from + 8, from + size, found);
    from += size;
  }
  return found;
}
const film = (order) => {
  const frames = order.map((at, i) => ({ at, key: at === 0, data: new Uint8Array(5 + i).fill(at + 1) }));
  const file = new Uint8Array(Buffer.concat(mp4({ width: 1080, height: 1920, fps: 30, avcC: new Uint8Array([1, 100, 0, 40]), color: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }, frames })));
  return { file, boxes: read(file), frames };
};

test('the index comes first and points at every frame', () => {
  const { file, boxes, frames } = film([0, 1, 2, 3]);
  assert.deepEqual(Object.keys(boxes).filter((k) => ['ftyp', 'moov', 'mdat'].includes(k)), ['ftyp', 'moov', 'mdat']);
  assert.equal(boxes.stco.numbers[2], boxes.mdat.start);
  assert.deepEqual(boxes.stsz.numbers.slice(2), [4, 5, 6, 7, 8]);
  let at = boxes.stco.numbers[2];
  for (const { data } of frames) { assert.deepEqual(file.slice(at, at + data.length), data); at += data.length; }
  assert.equal(at, file.length);
  assert.deepEqual(boxes.stss.numbers.slice(1), [1, 1]);
  assert.deepEqual(boxes.stts.numbers.slice(1), [1, 4, 512]);
  assert.equal(boxes.mdhd.numbers[3], 30 * 512);
  assert.ok(!boxes.ctts && !boxes.elst);
});

test('frames that were encoded out of order are shown in order, from the start', () => {
  const order = [0, 3, 1, 2, 4], { boxes } = film(order), [, rows, ...rest] = boxes.ctts.numbers, shifts = [];
  for (let i = 0; i < rows; i++) for (let k = 0; k < rest[i * 2]; k++) shifts.push(rest[i * 2 + 1]);
  const start = boxes.elst.numbers[3];
  assert.deepEqual(shifts.map((shift, i) => (i * 512 + shift - start) / 512), order);
});
