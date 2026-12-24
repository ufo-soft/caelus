import { FAILED, failed, ok } from './outcome.js'
import type { Outcome } from './outcome.js'
import type { Args } from './parameters.js'

/** An app's check of what one arg means: the value the handler receives in its place, or why it is wrong. */
export type Reader = (raw: unknown) => Outcome | Promise<Outcome>

/** Readers by the name of the parameter each one reads. */
export type Readers = Readonly<Record<string, Reader>>

/** The args, with each one that has a reader replaced by what its reader returned. An arg left out is not
 *  read. Stops at the first failure, which keeps its data and has its reason prefixed with the arg's name. */
export async function readArgs(readers: Readers, args: Args): Promise<Outcome<Args>> {
  let read = args
  for (const [name, reader] of Object.entries(readers)) {
    if (!Object.hasOwn(args, name)) continue
    const outcome = await reader(args[name])
    if (outcome.kind === FAILED) return failed(`${name}: ${outcome.reason}`, outcome.data)
    read = { ...read, [name]: outcome.data }
  }
  return ok(read)
}
