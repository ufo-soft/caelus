# Commands

A command is a description and a list of parameters, registered under a name. A handler runs it and
returns an outcome. The registry holds the registrations and dispatches to them by name.

<<< @/snippets/commands.ts#register

## Parameters

Each parameter has a `name`, a `type`, and a `description`. Four more fields are optional:

<<< @/snippets/parameters.ts

| Field | Says |
|---|---|
| `type` | `'string'`, `'integer'`, `'boolean'`, or `'json'`. A `json` arg is any JSON value. |
| `optional` | The arg may be left out. |
| `default` | The value the handler receives when the arg is left out. A parameter with a default is optional. |
| `enum` | The values a `string` arg may take. |
| `array` | The arg is a list of `type`. |

A parameter is required unless it is optional or has a default. A `boolean` always has a default:
`false`, unless `default` says `true`.

`enum` applies to a `string`, and `array` to every type but `boolean`. On any other type they are
ignored.

## Checking

`invoke` checks args against the parameters before the handler runs. Args that don't fit are a failed
outcome, and the handler does not run. For the `add` command under [Parameters](#parameters):

| Args | Reason |
|---|---|
| `{}` | `text: required` |
| `{ text: 'a', due: 'soon' }` | `due: expected an integer` |
| `{ text: 'a', priority: 'urgent' }` | `priority: expected one of low, normal, high` |
| `{ text: 'a', tags: ['docs', 3] }` | `tags: expected a list, each a string` |
| `{ text: 'a', colour: 'red' }` | `colour: not a parameter` |

Args with several problems name each one, separated by `; `.

An arg that is left out takes its parameter's default. With `{ text: 'a' }`, the handler receives
`{ text: 'a', priority: 'normal', top: false }`.

`null` is a value, not a left-out arg. It takes no default, and only a `json` parameter accepts it.

The handler receives a copy of the args. A handler that changes one changes nothing the caller
passed, a keymap holds, or a description declares. A `json` arg is therefore plain data. One that
cannot be copied, such as one holding a function, fails with `details: expected plain data`, and a
class instance arrives as a plain object without its methods.

The args are typed as `Readonly<Record<string, unknown>>`. The types do not
record the check, so a handler casts what it reads. What the check cannot know stays with the handler:
that a string is not empty, that an id exists.

Every surface dispatches through `invoke`, so the check covers a [key chord](./keybindings.md), a
button, and a [forwarder](./forwarding.md). The [CLI](./cli.md) and [MCP](./mcp.md) surfaces also
check before they invoke, with their own messages.

`validate(parameters, args)` is the same check as a function. It returns the checked args as an
outcome and invokes nothing.

## Outcomes

A handler returns an outcome, or a promise of one. Build it with `ok(data)` or `failed(reason)`.

| Outcome | `kind` | Carries |
|---|---|---|
| `ok(data)` | `'ok'` | `data`. `ok()` with no argument carries `null`. |
| `failed(reason)` | `'failed'` | `reason`, a string. |

`OK` and `FAILED` are exported constants for the two kinds.

Return `failed` for anything the caller should see as a failure: bad args, a missing record, a
refused operation. An exception thrown by a handler is not caught. It rejects the promise `invoke`
returns.

## Invoking

<<< @/snippets/commands.ts#invoke

```txt
{ kind: 'ok', data: 1 }
{ kind: 'failed', reason: 'text must not be empty' }
{ kind: 'failed', reason: 'text: required' }
{ kind: 'failed', reason: 'no command named remove' }
```

`invoke(name, args)` always returns a promise, whether the handler is synchronous or not. The first
failure is the handler's own, the second is the check's, and the third is an unknown name. None is an
exception.

## Rendering data

<<< @/snippets/render.ts

```txt
saved
{"count":3}
""
```

Surfaces that show an outcome as text use `render`. A string is shown as it is, anything else as JSON, and `null` or `undefined` as nothing. The CLI
prints this text. The MCP server returns it as the tool result, or `ok` when it is empty.

## The registry

| Method | Does |
|---|---|
| `register(registrations)` | Adds one registration or an array of them. A name registered twice keeps the last one. |
| `retrieve(name)` | Returns the registration for a name, or `undefined`. |
| `all()` | Returns every registration, in the order they were first registered. |
| `invoke(name, args)` | Runs the handler for a name and returns a promise of its outcome. |

## Shared descriptions

When more than one process registers the same commands, describe them once and bind handlers to the
descriptions. Declare the descriptions with `satisfies Commands`:

<<< @/snippets/bind.ts#descriptions

Then pair them with handlers using `bind`:

<<< @/snippets/bind.ts#bind

`bind` returns one registration per description. A description without a handler fails to compile,
and so does a handler written inline for a name that has no description.

The check needs the exact keys. An object annotated as `Commands` has plain `string` keys, and `bind`
rejects it. `satisfies Commands` checks the shape and keeps the keys.

A description file holds data only, so a process that needs the commands but not their handlers can
import it without pulling in the code behind them. That process registers
[forwarders](./forwarding.md) to the same descriptions.

See the [API reference](/api/) for every type and signature.
