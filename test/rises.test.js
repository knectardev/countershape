import test from 'node:test'
import assert from 'node:assert/strict'
import { rises } from '../lib/drawing.js'

const shape = (...inside) => ({ phi: Float32Array.from({ length: 6 }, (_, k) => inside.includes(k) ? -1 : 1) })

test('a shape stands one space above what it covers, and separate shapes stay level', () => {
  assert.deepEqual(rises([shape(0, 1), shape(1, 2), shape(2), shape(5)]), [0, 28, 56, 0])
})

test('a tall pile closes up its spaces', () => {
  const heights = rises(Array.from({ length: 13 }, () => shape(0)))
  assert.equal(heights.at(-1), 168)
  assert.ok(heights.every((h, i) => !i || h > heights[i - 1]))
})
