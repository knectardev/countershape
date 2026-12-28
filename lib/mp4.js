// Puts encoded H.264 frames in an MP4 file, with the index first so that a player can start at once. Pictures only, no sound.
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const u16 = (...list) => list.flatMap((v) => [(v >>> 8) & 255, v & 255]);
const u32 = (...list) => list.flatMap((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const join = (parts) => { const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const box = (type, ...parts) => { const inner = join(parts); return join([u32(inner.length + 8), text(type), inner]); };
const full = (type, version, flags, ...parts) => box(type, [version, ...u32(flags).slice(1)], ...parts);
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
const TICKS = 512; // of the clock for each frame

// How a player turns the numbers back into colors, in the words of WebCodecs and the numbers of the standard.
const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 }, TRANSFER = { bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 13, pq: 16, hlg: 18 }, SPACE = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };
const colr = (c) => (c && c.matrix in SPACE ? box('colr', text('nclx'), u16(PRIMARIES[c.primaries] ?? 2, TRANSFER[c.transfer] ?? 2, SPACE[c.matrix]), [c.fullRange ? 128 : 0]) : []);

// Neighbors that are the same share a row: [how many, value].
const runs = (list) => list.reduce((rows, v) => { if (rows.at(-1)?.[1] === v) rows.at(-1)[0]++; else rows.push([1, v]); return rows; }, []);
const table = (rows) => [...u32(rows.length), ...rows.flatMap((row) => u32(...row))];

// `frames` come in the order in which they were encoded: { data, key, at }, where `at` is the place of the frame in the film.
// Gives the file in pieces, so that the pictures are not copied once more.
export function mp4({ width, height, fps, avcC, color, frames }) {
  const clock = fps * TICKS, length = frames.length * TICKS, ms = Math.round((frames.length * 1000) / fps);
  const late = Math.max(0, ...frames.map((f, i) => i - f.at)), shifts = frames.map((f, i) => (f.at - i + late) * TICKS), mixed = shifts.some(Boolean); // some encoders send a frame before one that is shown earlier
  const ftyp = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'));
  const moov = (from) => box('moov',
    full('mvhd', 0, 0, u32(0, 0, 1000, ms, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, u32(0, 0, 0, 0, 0, 0, 2)),
    box('trak',
      full('tkhd', 0, 3, u32(0, 0, 1, 0, ms, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width * 65536, height * 65536)),
      late ? box('edts', full('elst', 0, 0, u32(1, ms, late * TICKS, 0x10000))) : [],
      box('mdia',
        full('mdhd', 0, 0, u32(0, 0, clock, length), u16(0x55c4, 0)),
        full('hdlr', 0, 0, u32(0), text('vide'), u32(0, 0, 0), text('Countershape\0')),
        box('minf',
          full('vmhd', 0, 1, u16(0, 0, 0, 0)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl',
            full('stsd', 0, 0, u32(1), box('avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box('avcC', avcC), colr(color))),
            full('stts', 0, 0, table([[frames.length, TICKS]])),
            mixed ? full('ctts', 0, 0, table(runs(shifts))) : [],
            full('stss', 0, 0, table(frames.flatMap((f, i) => (f.key ? [[i + 1]] : [])))),
            full('stsc', 0, 0, u32(1, 1, frames.length, 1)),
            full('stsz', 0, 0, u32(0, frames.length), frames.flatMap((f) => u32(f.data.length))),
            full('stco', 0, 0, u32(1, from)))))));
  const from = ftyp.length + moov(0).length + 8;
  return [ftyp, moov(from), new Uint8Array([...u32(frames.reduce((sum, f) => sum + f.data.length, 8)), ...text('mdat')]), ...frames.map((f) => f.data)];
}
