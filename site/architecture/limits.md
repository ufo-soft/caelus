# Known limits

What Caelus does not do, as of this version.

## Commands

- The registry checks the shape of args: that a required one is there, its type, its `enum`, and the
  members of a list. It does not check what a value means. A handler checks that itself.
- The check runs when a command is invoked, and the types do not record it. A handler's args are
  typed `unknown`, and it casts what it reads.
- A `json` parameter is any JSON value. Its structure is not described to an MCP host or in the
  CLI's help, and no surface checks that structure. The CLI checks only that the text parses.
- `enum` on a type other than `string`, and `array` on a `boolean`, are accepted and ignored.
- An outcome is a single value. There is no streaming or progress reporting.

## Keybindings

- No platform modifier (`mod`). Bind the `cmd` and `ctrl` chords separately.
- No chord sequences, such as `cmd+k cmd+s`.
- No focus context: the listener fires wherever focus is, text fields included.
- No Electron menu accelerators.
- `alt` chords are read by physical key position on a US layout.
- The table resolves against the registry when it is built. Commands registered later need a
  `reload()`.
- A binding's args are checked when the chord is pressed, not when the table is built. The listener
  does not report a failed outcome, so a binding whose args don't fit does nothing.

## CLI and MCP

- The CLI has long options only, named after the parameters. There are no positional arguments or
  short flags.
- A list on the CLI is space-separated or written by repeating the option. There is no
  comma-separated form, and no way to pass an empty list: an option given no values is a usage
  error. MCP accepts `[]`.
- A `json` value on the CLI is inline text. It cannot be read from a file or from stdin.
- A parameter whose name starts with `no-` cannot be a CLI option, whatever its type: the CLI reads
  `--no-name` as turning `name` off. `cli()` rejects with an error that names the parameter. MCP
  takes the same parameter as it is.
- An MCP server's tools are the commands registered when `mcp()` is called.

## Forwarding

- `forward` defines no transport. The app writes `send`.
- Outcomes cross processes as JSON, so returned data has to be JSON-safe.
