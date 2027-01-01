# Keybindings

`@ufo-soft/caelus/keybindings` dispatches commands from key chords. The app supplies a keymap of
defaults, the user can supply a keymap in TOML, and one `keydown` listener invokes the command the
pressed chord maps to.

<<< @/snippets/keybindings.ts#setup

`keybindings(registry, defaults, source)` returns a handle. `attach()` adds the listener to `window`
and returns a function that removes it. To listen on another element, pass it to `attach`.

When the pressed chord is in the table, the listener calls `preventDefault()` on the event and
invokes the command with the binding's args. A [predicate](#skipping-presses) can refuse the press
first.

## Bindings

A keymap maps each chord to a command name, or to a binding: the command and the args to invoke it
with. In the defaults above, `cmd+n` invokes `newTodo` with no args, and `cmd+shift+n` invokes it
with `{ priority: 'high' }`.

A command name is the short way to write a binding with no args. The table holds every entry as a
`Binding`, `{ command, args }`.

In a keymap object, a binding always carries `args`. One without them is dropped.

A binding's args are [checked](./commands.md#checking) against the command's parameters when the
table is built. A binding whose args don't fit is dropped. That includes a command name alone, when
the command has a required parameter.

In TOML, a date or time without quotes is not JSON, and neither are `inf`, `-inf`, and `nan`. A
binding that holds one in a [`json` arg](./commands.md#json-args) is dropped. Write a date or time in
quotes.

The table holds the args as the keymap wrote them. A parameter's default is filled in when the chord
is pressed.

## Reporting outcomes

A key press has no caller to return its outcome to. To learn how a press turned out, pass `attach` a
function as its second argument, after the element to listen on:

<<< @/snippets/key-report.ts#report

Pressing `cmd+l` logs:

```txt
openList: list: no such list
```

The listener calls the function after every press that invokes a command, with the outcome and the
binding.
The outcome is `ok` or `failed`, so the function picks out the ones it wants. The binding says which
command the press invoked, and with which args.

[Readers](./commands.md#readers) run at the press, not when the table is built. That is why the
misspelled list above is still in the table.

The function is not called for a chord that is bound to nothing, or for a press a predicate refuses.
It is not called when a handler or a reader throws, either. The error is then an unhandled rejection,
which the browser logs to the console. An error from the function itself is one too.

Presses are reported in the order their commands finish. When presses overlap, a slow one can be
reported after a later one. A command still running when the listener is removed is still reported.

## Skipping presses

The listener runs a bound chord wherever focus is. To say which presses it leaves alone, pass
`attach` a predicate as its third argument, after the report function:

<<< @/snippets/key-accept.ts

In a text field, `/` types a slash and `cmd+s` still saves. `:read-write` is the browser's test for
what the user can type in.

The listener asks the predicate about each press of a bound chord, with the event and the binding,
and invokes the command when it returns true. It does not ask about a chord that is bound to
nothing.

A press the predicate refuses is left alone. The listener does not call `preventDefault()` on it,
invoke its command, or call the report function.

One press can match [two chords](#chords), such as `shift+1` and `!`. The predicate is asked about
the first of them that is bound. When it refuses that binding, the listener does not try the other
chord.

An error the predicate throws is thrown from the listener. The command does not run, and the browser
handles the press as it would with no listener.

### Presses that belong to focus

The listener calls `preventDefault()` on every press of a bound chord. With a fixed keymap of `cmd`
and `ctrl` chords, that seldom shows. It shows once users write their own keymap, because a user can
bind any key:

- With `escape` bound, Escape in an open dialog runs the command, and the dialog stays open.
- With `enter` bound, Enter on a focused button runs the command, and the button is not pressed.
- With `s` bound, the letter cannot be typed in a text field.

Those presses belong to what has focus, and the predicate is where the app says so. Caelus has no
test of its own for them. A browser cannot be asked whether an element will use a key, and which
elements use keys depends on the app: its fields, its dialogs and its component library.

This predicate is a place to start:

<<< @/snippets/key-owned.ts#predicate

| What has focus                                            | Keys the predicate leaves to it |
| --------------------------------------------------------- | ------------------------------- |
| A field the user can type in, or a `<select>`             | Every key                       |
| Anything inside one of the app's dialogs or menus         | Every key                       |
| Anything Tab reaches, such as a button, a link, a checkbox | Enter and Space                 |
| Anything else, such as the page body                      | None                            |

It has three tests, and an app changes each to fit its own page:

- `:read-write` is the browser's test for what the user can type in. It matches a text input, a
  `<textarea>` and editable content, and not a checkbox, a button or a `readonly` input.
- The overlay selector is the app's own list. The browser knows a `<dialog>`. It does not know a
  dialog or a menu that a component library builds: such an element carries a `role`, and a role
  gives it no behavior in the browser.
- `tabIndex` is 0 or more for what Tab reaches, and -1 for the page body and for plain text.

The predicate leaves these cases out, and an app that has one adds a test for it:

- A popover that its button opened. Focus stays on the button, outside the popover, so a bound
  Escape runs its command and the popover stays open.
- A control that uses other keys, such as the arrow keys of a slider or a radio group.
- An element that takes focus with `tabindex="-1"`, such as a button in a toolbar that moves focus
  with the arrow keys. A bound Enter runs its command and the button is not pressed.
- Anything inside a web component's shadow root. The press names the component as its target.
- Enter with `cmd` or `ctrl` held. On a focused button the predicate refuses it, so a chord such as
  `cmd+enter` does not run there.

## The user keymap

The source is any function that returns the user's keymap text, or a promise of it: a file read, a
fetch, a value from storage.

<<< @/snippets/keymap.toml

The `[bindings]` table maps chords to command names or bindings. It is a patch over the defaults: a
chord in both takes the user's entry whole, args included, and a chord only in the defaults stays. A
chord mapped to `unbind` is removed.

A binding is written in braces, with a `command` and its `args`. Leaving `args` out means no
args. A value that is neither a command name nor a binding is ignored, and a document with no
`[bindings]` table is an empty patch.

## Reloading

<<< @/snippets/keybindings.ts#reload

With the keymap above, the resolved table is:

```txt
[
  [ 'cmd+n', { command: 'newTodo', args: {} } ],
  [ 'cmd+shift+n', { command: 'newTodo', args: { priority: 'low' } } ],
  [ 'ctrl+alt+n', { command: 'newTodo', args: {} } ],
  [ 'cmd+/', { command: 'search', args: {} } ]
]
```

The handle starts on the defaults alone. `reload()` reads the source, parses it, and swaps in the
new table. A source that throws, or text that does not parse, is a failed outcome: the previous
table stays, and the reason says what went wrong. When reloads overlap, the latest one wins.

The table is resolved against the registry when it is built: at creation, and on each reload. A
chord whose command is not registered at that moment is dropped, and so is one whose args the
command would refuse. Register commands before calling
`keybindings`, and reload after registering more.

`kb.table` is the current table, a `Map` of chord to binding. A reload replaces it and never
changes it in place.

## Chords

A chord is zero or more modifiers and one key, joined with `+`. Case, spaces, and modifier order do
not matter: every chord is converted to one canonical form before it is compared.

<<< @/snippets/canonical.ts

```txt
cmd+shift+k
ctrl+alt+escape
cmd+arrowup
""
```

The modifiers are `cmd`, `ctrl`, `alt`, and `shift`, always written in that order in canonical
form. `cmd` is the Meta key: Command on macOS, the Windows key on Windows.

| Alias | Canonical |
|---|---|
| `command`, `meta`, `super` | `cmd` |
| `control` | `ctrl` |
| `option`, `opt` | `alt` |
| `esc` | `escape` |
| `return` | `enter` |
| `del` | `delete` |
| `up`, `down`, `left`, `right` | `arrowup`, `arrowdown`, `arrowleft`, `arrowright` |

The space bar is `space`. Other keys use the name the browser gives them, in lowercase: `f1`, `tab`,
`pageup`.

A chord that does not parse is dropped from the table. That covers an unknown modifier, and a
modifier with no key.

A digit or symbol is bound by the character itself: `1`, `/`, `?`. The chord matches the key that
types the character, alone or with Shift. `?` is Shift and `/` on a US layout, and Shift and `ß` on
a German one.

`shift` with a digit or symbol names the unshifted key by its position on a US layout: `shift+1`,
`shift+/`. It matches that key whatever digit or symbol the user's layout types there with Shift.
Where Shift types a letter there, the chord names that letter: Shift and `ö` on a German layout is
`shift+ö`, not `shift+;`.

One press can match both kinds of chord. On a US layout, Shift and `1` is `shift+1` and `!`. When
both are in the table, the press invokes the `shift` chord. They are two chords, so a user keymap
that binds `!` does not replace a default on `shift+1`.

With `alt` or `cmd` held, a keymap names the unshifted key. Write `alt+e`, not the accent Option+E
types on macOS, and `cmd+shift+/`, not `cmd+?`.

## Not supported

- A platform modifier (`mod` for `cmd` on macOS and `ctrl` elsewhere). Bind both chords.
- Chord sequences, such as `cmd+k cmd+s`.
- Focus context. The listener fires wherever focus is, text fields included. An app can pass a
  [predicate](#skipping-presses) that says which presses to skip, and the guide has
  [one to start from](#presses-that-belong-to-focus).
- A second chance for a refused press. When a press matches two chords and a predicate refuses the
  first one bound, the other is not tried.
- Electron menu accelerators.
- The `+` key. `+` joins the parts of a chord, so a chord cannot name it. On a US layout, bind
  `shift+=`.
- Layout-aware `alt` chords. With `alt` held, the key is read by its physical position on a US
  layout, so on other layouts an `alt` chord can name a different character than the key shows. A
  symbol typed with Option on macOS has no chord of its own. Neither has one typed with AltGr where
  that reports as Ctrl and Alt, as on Windows: on a German layout there, AltGr and `7` types `{`,
  and the chord is `ctrl+alt+7`.
- Layout-aware `cmd+shift` chords. With Cmd and Shift held, a digit or symbol key is read by its
  position on a US layout. On a German layout, Cmd and `/` is `cmd+shift+7`.

## Lower-level functions

The handle is built from exported functions an app can use directly: `parseKeymap` reads the TOML,
`canonical` converts a chord string, `chordOf` converts a `KeyboardEvent` to a chord and `chordsOf`
to every chord the press matches, `resolve` merges the two
keymaps into a table, `boundTo` finds the binding a press is bound to in a table, and `attach` adds
the listener. `boundTo` does not ask the predicate.

`chordsFor` reads a table the other way, for a label that shows which chords are bound to a button's
command. It takes a keymap entry and returns every chord bound to that command with those args. With
the defaults alone, `chordsFor('newTodo', kb.table)` is `['cmd+n']`. A command name is a binding with
no args, so `cmd+shift+n` is not one of its chords.

`chordsFor` compares args as the keymap wrote them, with no default filled in. Args that leave a
parameter out and args that give it its default are different args to `chordsFor`, though a press
runs the same thing. An arg that holds `undefined` counts as left out.

See the [API reference](/api/@ufo-soft/caelus/keybindings/) for the signatures.
