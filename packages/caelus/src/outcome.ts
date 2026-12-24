export const OK = 'ok'
export const FAILED = 'failed'

/** A fallible step's result as a value. Carries no context about what it was the outcome of. A failure may
 *  carry data as well as its reason: what the step has to show for itself all the same. */
export type Outcome<T = unknown> =
  | { readonly kind: typeof OK; readonly data: T }
  | { readonly kind: typeof FAILED; readonly reason: string; readonly data?: unknown }

export const ok = <T = null>(data: T = null as T): Outcome<T> => ({ kind: OK, data })

/** Without data the outcome has no `data` key. */
export const failed = (reason: string, data?: unknown): Outcome<never> =>
  data === undefined ? { kind: FAILED, reason } : { kind: FAILED, reason, data }

/** A value that arrived from another process as an outcome, or undefined when it is not one. */
export function outcomeOf(value: unknown): Outcome | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { kind, reason, data } = value as { kind?: unknown; reason?: unknown; data?: unknown }
  if (kind === OK) return ok(data)
  if (kind === FAILED && typeof reason === 'string') return failed(reason, data)
  return undefined
}

/** Outcome data as text, the one form every surface shows: a string as-is, other data as JSON, no data as nothing. */
export function render(data: unknown): string {
  if (data == null) return ''
  if (typeof data === 'string') return data
  return JSON.stringify(data)
}
