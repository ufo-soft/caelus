# @ufo-soft/caelus

Define a command once. Dispatch it from anywhere: a button, a key chord, a
CLI subcommand, an MCP tool call.

A command registry: commands are self-describing runtime objects, so any
surface can project them outward without core knowing that surface exists.

## Core

Zero dependencies. Start reading at `src/core.ts`: it holds the registry, and
exports the rest from the files beside it.

```ts
import { Registry, ok, failed } from '@ufo-soft/caelus'

const registry = new Registry()

registry.register({
  name: 'add',
  command: {
    description: 'Add a todo',
    parameters: [{ name: 'text', type: 'string', description: 'The todo text' }],
  },
  handler: ({ text }) => {
    if (text === '') return failed('text must not be empty')
    store.add(text as string)
    return ok()
  },
})

await registry.invoke('add', { text: 'write it down' })
```

## Keybindings

`@ufo-soft/caelus/keybindings`. Defaults are a plain object, the user patch is
a parsed TOML file, and one `keydown` listener dispatches through the registry.