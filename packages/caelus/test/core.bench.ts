import { bench, describe } from 'vitest'

import { validate } from '../src/core.js'
import type { Parameter } from '../src/core.js'

// What a call to validate costs, one case per shape of work. Run with `npm run bench`. To compare two
// versions of the code on one machine: `npm run bench -- --outputJson <file>` on the first, then
// `npm run bench -- --compare <file>` on the second. A difference smaller than the two runs' rme is noise.

const text: Parameter = { name: 'text', type: 'string', description: 'What to add' }
const count: Parameter = { name: 'count', type: 'integer', description: 'How many' }
const loud: Parameter = { name: 'loud', type: 'boolean', description: 'Say more' }
const color: Parameter = { name: 'color', type: 'string', description: 'Which', enum: ['red', 'green'] }
const tags: Parameter = { name: 'tags', type: 'string', description: 'Labels', array: true }
const meta: Parameter = { name: 'meta', type: 'json', description: 'Anything else' }

const primitives = [text, count, loud, color]
const tenTags = Array.from({ length: 10 }, (_, i) => `tag-${i}`)
const thousandTags = Array.from({ length: 1000 }, (_, i) => `tag-${i}`)
const profile = { w: 390, h: 844, touch: true }
const actions = Array.from({ length: 1000 }, (_, i) => ({ type: 'click', selector: `#item-${i}` }))

describe('validate', () => {
  bench('no parameters', () => {
    validate([], {})
  })

  bench('four primitives', () => {
    validate(primitives, { text: 'hi', count: 3, loud: true, color: 'red' })
  })

  bench('a list of 10 strings', () => {
    validate([tags], { tags: tenTags })
  })

  bench('a list of 1,000 strings', () => {
    validate([tags], { tags: thousandTags })
  })

  bench('a small json value', () => {
    validate([meta], { meta: profile })
  })

  bench('a large json value', () => {
    validate([meta], { meta: actions })
  })
})

// a refused call: one arg is of the wrong type, and the others are what the case names
describe('validate, refused', () => {
  bench('four primitives', () => {
    validate(primitives, { text: 'hi', count: 'three', loud: true, color: 'red' })
  })

  bench('a list of 10 strings', () => {
    validate([tags, count], { tags: tenTags, count: 'three' })
  })

  bench('a list of 1,000 strings', () => {
    validate([tags, count], { tags: thousandTags, count: 'three' })
  })

  bench('a large json value', () => {
    validate([meta, count], { meta: actions, count: 'three' })
  })
})
