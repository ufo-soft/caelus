// The app's REST client: one function per endpoint, the way a web app would write it
// before it had ever heard of a command registry.
const base = import.meta.env.VITE_API_URL

async function call(method: string, path: string, body?: object): Promise<number> {
  const json = body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
  const response = await fetch(`${base}${path}`, { method, ...json })
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status}`)
  const { value } = (await response.json()) as { value: number }
  return value
}

// A body goes as it is given: the API validates its own input and refuses what it can't use.
export const counter = {
  current: () => call('GET', '/counter'),
  increment: (body: object = {}) => call('POST', '/counter/increment', body),
  decrement: (body: object = {}) => call('POST', '/counter/decrement', body),
  step: (body: object) => call('POST', '/counter/step', body),
  reset: () => call('DELETE', '/counter'),
}
