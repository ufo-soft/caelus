# @ufo-soft/caelus-cli

A caelus registry as a command-line interface. Each command becomes a subcommand and each parameter
an option, all derived from the registry, via [commander](https://github.com/tj/commander.js).

```sh
npm install @ufo-soft/caelus @ufo-soft/caelus-cli
```

```ts
import { cli } from '@ufo-soft/caelus-cli'

process.exitCode = await cli(registry, process.argv.slice(2), 'todo')
```

```sh
$ todo add --text 'write it down'
$ todo --help
```

`cli` resolves to the exit code rather than exiting, so the caller decides what to do with it.

- A `string`, `integer`, or `json` parameter is a `--name <value>` option, required unless the
  parameter is `optional` or has a `default`. An integer is checked and JSON is parsed before the
  handler runs.
- An `enum` limits a string to its values, and an `array` parameter takes several values, after one
  option or by repeating it.
- A `boolean` parameter is a `--name` flag, false when absent. With `default: true` it is
  `--no-name`, true when absent.
- An option given as `-` takes its value from stdin: `todo add --text - < todo.txt`.
- An `ok` outcome prints its data, if any: a string as-is, anything else as JSON.
- A `failed` outcome prints its data, if any, the same way, then its reason to stderr, and exits
  non-zero.

The CLI uses the process's stdin, stdout and stderr unless an `Io` is passed as the fourth argument.
