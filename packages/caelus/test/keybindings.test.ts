import { describe, expect, it } from 'vitest'

import { FAILED, Registry, failed, ok } from '../src/core.js'
import type { Args, Outcome, Parameter } from '../src/core.js'
import {
  UNBIND,
  attach,
  boundTo,
  canonical,
  chordOf,
  chordsFor,
  chordsOf,
  keybindings,
  ownedByFocus,
  parseKeymap,
  resolve,
} from '../src/keybindings.js'
import type { Binding, Keymap, Report } from '../src/keybindings.js'

/** A resolved binding, as a table holds it. */
const bound = (command: string, args: Args = {}): Binding => ({ command, args })

/** What `open` takes in the tests that bind it with args. */
const openParameters: Parameter[] = [
  { name: 'path', type: 'string', description: 'The file', optional: true },
  { name: 'lines', type: 'integer', description: 'Which lines', array: true, optional: true },
]

/** Captures the keydown listener so a test can fire events at it. */
function target() {
  const listeners = new Set<(e: Event) => unknown>()
  const running: unknown[] = []
  return {
    addEventListener: (_type: string, fn: EventListenerOrEventListenerObject | null) => {
      listeners.add(fn as (e: Event) => unknown)
    },
    removeEventListener: (_type: string, fn: EventListenerOrEventListenerObject | null) => {
      listeners.delete(fn as (e: Event) => unknown)
    },
    press: (e: ReturnType<typeof ev>) => {
      const prevented = { value: false }
      const event = Object.assign(e, { preventDefault: () => (prevented.value = true) })
      for (const listener of listeners) running.push(listener(event))
      return prevented.value
    },
    /** Waits for every press so far, and rejects with what a handler threw. */
    settled: () => Promise.all(running),
  }
}

/** Records what presses report. A report comes after the press returns, so a test awaits settled() first. */
function reporter() {
  const reports: [Outcome, Binding][] = []
  const report: Report = (outcome, binding) => {
    reports.push([outcome, binding])
  }
  return { reports, report }
}

/** A registry with the named commands; `fired` records which ones ran. */
function registryOf(names: string[], fired: string[] = []): Registry {
  const registry = new Registry()
  registry.register(
    names.map((name) => ({
      name,
      command: { description: name, parameters: [] },
      handler: () => (fired.push(name), ok()),
    })),
  )
  return registry
}

/** Minimal stand-in for a KeyboardEvent; vitest runs in node, so there's no real one. */
function ev(key: string, code: string, mods: Partial<Record<'meta' | 'ctrl' | 'alt' | 'shift', true>> = {}) {
  return {
    key,
    code,
    metaKey: !!mods.meta,
    ctrlKey: !!mods.ctrl,
    altKey: !!mods.alt,
    shiftKey: !!mods.shift,
  } as KeyboardEvent
}

describe('canonical', () => {
  it('parses modifiers and key', () => {
    expect(canonical('cmd+shift+k')).toBe('cmd+shift+k')
  })

  it('ignores modifier order, case, and whitespace', () => {
    expect(canonical('Shift + CMD + K')).toBe('cmd+shift+k')
  })

  it('resolves modifier aliases', () => {
    expect(canonical('command+k')).toBe('cmd+k')
    expect(canonical('meta+k')).toBe('cmd+k')
    expect(canonical('control+k')).toBe('ctrl+k')
    expect(canonical('option+k')).toBe('alt+k')
  })

  it('resolves key aliases', () => {
    expect(canonical('esc')).toBe('escape')
    expect(canonical('cmd+return')).toBe('cmd+enter')
    expect(canonical('ctrl+up')).toBe('ctrl+arrowup')
  })

  it('rejects unknown modifiers and empty input', () => {
    expect(canonical('hyper+k')).toBe('')
    expect(canonical('')).toBe('')
    expect(canonical('  ')).toBe('')
  })

  it('passes unknown keys through loosely', () => {
    expect(canonical('cmd+banana')).toBe('cmd+banana')
  })

  it('rejects a modifier standing in as the key', () => {
    expect(canonical('cmd+shift')).toBe('')
    expect(canonical('cmd+')).toBe('')
  })
})

describe('chordOf', () => {
  it('reads modifiers and a plain key', () => {
    expect(chordOf(ev('n', 'KeyN', { meta: true }))).toBe('cmd+n')
    expect(chordOf(ev('k', 'KeyK', { meta: true, shift: true }))).toBe('cmd+shift+k')
  })

  it('returns empty when the pressed key is itself a modifier', () => {
    expect(chordOf(ev('Shift', 'ShiftLeft', { shift: true }))).toBe('')
    expect(chordOf(ev('Meta', 'MetaLeft', { meta: true }))).toBe('')
  })

  it('returns empty for a keydown event that has no key', () => {
    expect(chordOf(new Event('keydown') as KeyboardEvent)).toBe('')
  })

  it('names non-printable keys from event.key', () => {
    expect(chordOf(ev('Enter', 'Enter'))).toBe('enter')
    expect(chordOf(ev('ArrowUp', 'ArrowUp', { ctrl: true }))).toBe('ctrl+arrowup')
    expect(chordOf(ev('F5', 'F5'))).toBe('f5')
    expect(chordOf(ev(' ', 'Space'))).toBe('space')
  })

  it('uppercases from shift on a letter still match the lowercase key', () => {
    expect(chordOf(ev('K', 'KeyK', { shift: true }))).toBe('shift+k')
  })

  it('reads the unshifted key from event.code when shift cooks a symbol', () => {
    expect(chordOf(ev('!', 'Digit1', { shift: true }))).toBe('shift+1')
    expect(chordOf(ev('{', 'BracketLeft', { shift: true }))).toBe('shift+[')
  })

  it('reads from event.code when alt cooks the character (macOS)', () => {
    expect(chordOf(ev('å', 'KeyA', { alt: true }))).toBe('alt+a')
    expect(chordOf(ev('Dead', 'KeyN', { alt: true }))).toBe('alt+n')
  })

  it('follows the keyboard layout for unmodified and cmd chords', () => {
    // Dvorak: the physical QWERTY "b" key produces "n"; config says cmd+n and should match.
    expect(chordOf(ev('n', 'KeyB', { meta: true }))).toBe('cmd+n')
  })

  it('follows the layout for shifted letters on non-Latin layouts too', () => {
    // Cyrillic: shift uppercases a letter, it does not cook a symbol, so event.key is still right.
    expect(chordOf(ev('й', 'KeyQ', { meta: true }))).toBe('cmd+й')
    expect(chordOf(ev('Й', 'KeyQ', { meta: true, shift: true }))).toBe('cmd+shift+й')
  })

  it('keeps key aliases when the key is cooked', () => {
    expect(chordOf(ev(' ', 'Space', { shift: true }))).toBe('shift+space')
    expect(chordOf(ev(' ', 'Space', { alt: true }))).toBe('alt+space')
  })

  it('agrees with canonical for the same chord', () => {
    expect(chordOf(ev('k', 'KeyK', { meta: true, shift: true }))).toBe(canonical('shift+cmd+k'))
    expect(chordOf(ev('!', 'Digit1', { shift: true }))).toBe(canonical('shift+1'))
    expect(chordOf(ev('Escape', 'Escape'))).toBe(canonical('esc'))
  })

  it('does not read the code of a press that is named by its key alone', () => {
    expect(chordOf({ key: '1', code: Symbol('none') } as unknown as KeyboardEvent)).toBe('1')
  })

  it('is the first of the chords chordsOf gives', () => {
    expect(chordOf(ev('/', 'Digit7', { shift: true }))).toBe('shift+7')
  })
})

describe('chordsOf', () => {
  it('gives one chord for a press that has one name', () => {
    expect(chordsOf(ev('n', 'KeyN', { meta: true }))).toEqual(['cmd+n'])
    expect(chordsOf(ev('/', 'Slash'))).toEqual(['/'])
  })

  it('adds the symbol shift typed, without shift, after the unshifted key', () => {
    expect(chordsOf(ev('?', 'Slash', { shift: true }))).toEqual(['shift+/', '?'])
    expect(chordsOf(ev('!', 'Digit1', { shift: true }))).toEqual(['shift+1', '!'])
  })

  it('reaches a symbol on a layout that types it with shift', () => {
    // German: shift+7 types "/", and shift+ß, the key at the US minus, types "?".
    expect(chordsOf(ev('/', 'Digit7', { shift: true }))).toEqual(['shift+7', '/'])
    expect(chordsOf(ev('?', 'Minus', { shift: true }))).toEqual(['shift+-', '?'])
  })

  it('reaches a digit on a layout that types it with shift', () => {
    // French: the unshifted key types "&", and shift types "1".
    expect(chordsOf(ev('1', 'Digit1', { shift: true }))).toEqual(['shift+1', '1'])
  })

  it('keeps ctrl on the typed symbol', () => {
    expect(chordsOf(ev('/', 'Digit7', { ctrl: true, shift: true }))).toEqual(['ctrl+shift+7', 'ctrl+/'])
  })

  it('adds nothing with cmd held, where a browser leaves shift out of event.key', () => {
    // German, cmd+shift+7: the key arrives as "7", though shift+7 types "/".
    expect(chordsOf(ev('7', 'Digit7', { meta: true, shift: true }))).toEqual(['cmd+shift+7'])
    expect(chordsOf(ev('/', 'Digit7', { meta: true, shift: true }))).toEqual(['cmd+shift+7'])
  })

  it('adds nothing when shift typed no symbol: a letter, a space, the numpad', () => {
    expect(chordsOf(ev('K', 'KeyK', { shift: true }))).toEqual(['shift+k'])
    expect(chordsOf(ev(' ', 'Space', { shift: true }))).toEqual(['shift+space'])
    expect(chordsOf(ev('1', 'Numpad1', { shift: true }))).toEqual(['shift+1'])
  })

  it('adds nothing with alt held, where event.key is not what the key shows', () => {
    // macOS: option+shift+/ types "¿", and option+shift+7 types "‡".
    expect(chordsOf(ev('¿', 'Slash', { alt: true, shift: true }))).toEqual(['alt+shift+/'])
    expect(chordsOf(ev('‡', 'Digit7', { alt: true, shift: true }))).toEqual(['alt+shift+7'])
  })

  it('names the unshifted key for a symbol typed with AltGr, where that reports as ctrl and alt', () => {
    // German on Windows: AltGr+7 types "{".
    expect(chordsOf(ev('{', 'Digit7', { ctrl: true, alt: true }))).toEqual(['ctrl+alt+7'])
  })

  it('names the letter where shift types one on a key that is a symbol on a US layout', () => {
    // German: the key at the US semicolon types "ö", and "Ö" with shift.
    expect(chordsOf(ev('Ö', 'Semicolon', { shift: true }))).toEqual(['shift+ö'])
  })

  it('adds nothing for a key that is not one character, as a keydown built without a key has', () => {
    expect(chordsOf(ev('', '', { shift: true }))).toEqual(['shift+'])
  })

  it('counts a symbol outside the basic plane as one character', () => {
    expect(chordsOf(ev('𝄞', 'KeyG', { shift: true }))).toEqual(['shift+𝄞', '𝄞'])
  })

  it('lowercases the typed symbol, as canonical does a keymap entry', () => {
    expect(chordsOf(ev('Ⓐ', 'KeyA', { shift: true }))).toEqual(['shift+a', canonical('Ⓐ')])
  })

  it('reads an event that has a key and no code', () => {
    expect(chordsOf({ key: '?', shiftKey: true } as KeyboardEvent)).toEqual(['shift+?', '?'])
  })

  it('is empty when the pressed key is itself a modifier, or the event has no key', () => {
    expect(chordsOf(ev('Shift', 'ShiftLeft', { shift: true }))).toEqual([])
    expect(chordsOf(new Event('keydown') as KeyboardEvent)).toEqual([])
  })

  it('agrees with canonical for both chords of a press', () => {
    expect(chordsOf(ev('?', 'Slash', { ctrl: true, shift: true }))).toEqual([
      canonical('shift+ctrl+/'),
      canonical('ctrl+?'),
    ])
  })
})

describe('parseKeymap', () => {
  it('reads the bindings table, quoted keys unquoted', () => {
    const toml = `
      # rebind the dialog
      [bindings]
      "cmd+i" = "openItemDialog"
      "cmd+n" = "unbind"
    `
    expect(parseKeymap(toml)).toEqual(ok({ 'cmd+i': 'openItemDialog', 'cmd+n': UNBIND }))
  })

  it('treats a missing bindings table as an empty patch', () => {
    expect(parseKeymap('')).toEqual(ok({}))
    expect(parseKeymap('[settings]\ntheme = "dark"')).toEqual(ok({}))
  })

  it('reads a binding that carries arguments, nested as written', () => {
    const toml = `
      [bindings]
      "cmd+l" = { command = "run", args = { script = "login", targets = ["active", "all"], deep = { n = 3 } } }
    `
    expect(parseKeymap(toml)).toEqual(
      ok({ 'cmd+l': { command: 'run', args: { script: 'login', targets: ['active', 'all'], deep: { n: 3 } } } }),
    )
  })

  it('hands back arguments as ordinary objects at every depth, as an app would write them', () => {
    const toml = `
      [bindings]
      "cmd+l" = { command = "run", args = { deep = { list = [{ n = 3 }] } } }
    `
    // the parser builds its tables with no prototype; toStrictEqual tells those from ordinary objects
    expect(parseKeymap(toml)).toStrictEqual(ok({ 'cmd+l': { command: 'run', args: { deep: { list: [{ n: 3 }] } } } }))
  })

  it('fills in empty arguments for a binding written without any, and keeps only the command and arguments', () => {
    const toml = `
      [bindings]
      "cmd+r" = { command = "reload" }
      "cmd+s" = { command = "save", args = { all = true }, note = "mine" }
    `
    expect(parseKeymap(toml)).toEqual(
      ok({ 'cmd+r': { command: 'reload', args: {} }, 'cmd+s': { command: 'save', args: { all: true } } }),
    )
  })

  it('drops values that are not a binding and ignores other sections', () => {
    const toml = `
      [bindings]
      "cmd+i" = "openItemDialog"
      "cmd+k" = 3
      "cmd+j" = ["openItemDialog"]
      "cmd+h" = { args = { n = 1 } }
      "cmd+g" = { command = 3 }
      "cmd+f" = { command = "run", args = "login" }
      "cmd+d" = { command = "run", args = ["login"] }
      "cmd+s" = { command = "run", args = 1979-05-27 }
      [settings]
      theme = "dark"
    `
    expect(parseKeymap(toml)).toEqual(ok({ 'cmd+i': 'openItemDialog' }))
  })

  it('fails on malformed TOML with the parser message', () => {
    const outcome = parseKeymap('[bindings]\n"cmd+i" = ')
    expect(outcome.kind).toBe(FAILED)
    if (outcome.kind === FAILED) expect(outcome.reason).toMatch(/Invalid TOML/)
  })
})

describe('resolve', () => {
  const registry = registryOf(['close'])
  registry.register([
    { name: 'open', command: { description: 'open', parameters: openParameters }, handler: () => ok() },
    {
      name: 'jump',
      command: {
        description: 'jump',
        parameters: [
          { name: 'line', type: 'integer', description: 'Where to' },
          { name: 'mode', type: 'string', description: 'How', default: 'top' },
        ],
      },
      handler: () => ok(),
    },
  ])

  it('keeps defaults when there is no patch', () => {
    expect(resolve({ 'cmd+n': 'open' }, {}, registry)).toEqual(new Map([['cmd+n', bound('open')]]))
  })

  it('patch overrides a default, regardless of chord spelling', () => {
    const table = resolve({ 'cmd+n': 'open' }, { 'Cmd + N': 'close' }, registry)
    expect(table).toEqual(new Map([['cmd+n', bound('close')]]))
  })

  it('keeps a default on the unshifted key beside a patch on the symbol it types: they are two chords', () => {
    const table = resolve({ 'shift+1': 'open' }, { '!': 'close' }, registry)
    expect(table).toEqual(
      new Map([
        ['shift+1', bound('open')],
        ['!', bound('close')],
      ]),
    )
  })

  it('unbind removes a default', () => {
    const table = resolve({ 'cmd+n': 'open', 'cmd+w': 'close' }, { 'cmd+n': UNBIND }, registry)
    expect(table).toEqual(new Map([['cmd+w', bound('close')]]))
  })

  it('drops bindings to unknown commands', () => {
    expect(resolve({ 'cmd+n': 'nope' }, {}, registry)).toEqual(new Map())
    // a patch that rebinds to an unknown command loses the default too: the user moved away from it
    expect(resolve({ 'cmd+n': 'open' }, { 'cmd+n': 'nope' }, registry)).toEqual(new Map())
  })

  it('drops unparseable chords without touching the rest', () => {
    const table = resolve({ 'hyper+n': 'open', 'cmd+w': 'close' }, {}, registry)
    expect(table).toEqual(new Map([['cmd+w', bound('close')]]))
  })

  it('a bare name and a binding with no arguments resolve to the same thing', () => {
    const named = resolve({ 'cmd+n': 'open' }, {}, registry)
    const written = resolve({ 'cmd+n': { command: 'open', args: {} } }, {}, registry)

    expect(written).toEqual(named)
    expect(named.get('cmd+n')).toStrictEqual({ command: 'open', args: {} })
  })

  it('carries a binding’s arguments', () => {
    const table = resolve({ 'cmd+n': { command: 'open', args: { path: 'a.txt', lines: [1, 2] } } }, {}, registry)

    expect(table.get('cmd+n')).toStrictEqual(bound('open', { path: 'a.txt', lines: [1, 2] }))
  })

  it('a patch replaces a default whole: its arguments are not merged into the default’s', () => {
    const defaults = { 'cmd+n': { command: 'open', args: { path: 'a.txt', lines: [3] } } }
    const table = resolve(defaults, { 'cmd+n': { command: 'open', args: { path: 'b.txt' } } }, registry)

    expect(table.get('cmd+n')).toStrictEqual(bound('open', { path: 'b.txt' }))
  })

  it('drops a binding whose arguments its command would refuse', () => {
    const defaults = {
      'cmd+1': { command: 'open', args: { path: 3 } },
      'cmd+2': { command: 'open', args: { file: 'a.txt' } },
      'cmd+3': { command: 'close', args: { force: true } },
      'cmd+4': 'jump',
      'cmd+n': { command: 'open', args: { path: 'a.txt' } },
    }

    expect(resolve(defaults, {}, registry)).toEqual(new Map([['cmd+n', bound('open', { path: 'a.txt' })]]))
  })

  it('like a patch to an unknown command, a patch with refused arguments still takes the chord from the default', () => {
    const patch = { 'cmd+n': { command: 'open', args: { path: 3 } } }

    expect(resolve({ 'cmd+n': 'open' }, patch, registry)).toEqual(new Map())
  })

  it('keeps arguments as written: a default is filled in at the press, not in the table', () => {
    const table = resolve({ 'cmd+j': { command: 'jump', args: { line: 3 } } }, {}, registry)

    expect(table.get('cmd+j')).toStrictEqual(bound('jump', { line: 3 }))
  })

  it('unbind and unknown commands remove a chord in either spelling', () => {
    const defaults = { 'cmd+n': 'open', 'cmd+w': 'close' }
    const patch = { 'cmd+n': { command: UNBIND, args: {} }, 'cmd+w': { command: 'nope', args: { n: 1 } } }

    expect(resolve(defaults, patch, registry)).toEqual(new Map())
  })

  it('drops an entry that is neither a name nor a binding, as a layer read by another parser could hold', () => {
    const layer = JSON.parse(
      '{"cmd+a":null,"cmd+b":3,"cmd+c":{"args":{}},"cmd+d":{"command":"open","args":"x"},"cmd+w":"close"}',
    ) as Keymap

    expect(resolve(layer, {}, registry)).toEqual(new Map([['cmd+w', bound('close')]]))
    // like a patch to an unknown command, a patch that is no binding still takes the chord from the default
    expect(resolve({ 'cmd+n': 'open' }, JSON.parse('{"cmd+n":null}') as Keymap, registry)).toEqual(new Map())
  })

  it('drops a binding that arrives without arguments: only parseKeymap fills them in', () => {
    const layer = JSON.parse('{"cmd+n":{"command":"open"}}') as Keymap

    expect(resolve({}, layer, registry)).toEqual(new Map())
  })
})

describe('attach', () => {
  it('invokes the bound command and prevents default', () => {
    const fired: string[] = []
    const registry = registryOf(['open'], fired)
    const t = target()
    attach(() => new Map([['cmd+n', bound('open')]]), registry, t)

    expect(t.press(ev('n', 'KeyN', { meta: true }))).toBe(true)
    expect(fired).toEqual(['open'])
  })

  it('invokes with the binding’s arguments', async () => {
    const received: Args[] = []
    const registry = new Registry()
    registry.register({
      name: 'open',
      command: { description: 'open', parameters: openParameters },
      handler: (args) => (received.push(args), ok()),
    })
    const t = target()
    attach(() => new Map([['cmd+n', bound('open', { path: 'a.txt', lines: [1, 2] })]]), registry, t)

    t.press(ev('n', 'KeyN', { meta: true }))

    expect(received).toEqual([{ path: 'a.txt', lines: [1, 2] }])
  })

  it('every press hands over the arguments as written, even after a handler changed the ones it got', () => {
    const received: number[][] = []
    const registry = new Registry()
    registry.register({
      name: 'open',
      command: { description: 'open', parameters: openParameters },
      handler: (args) => {
        const lines = args.lines as number[]
        received.push([...lines])
        lines.push(9)
        return ok()
      },
    })
    const binding = bound('open', { lines: [1] })
    const t = target()
    attach(() => new Map([['cmd+n', binding]]), registry, t)

    t.press(ev('n', 'KeyN', { meta: true }))
    t.press(ev('n', 'KeyN', { meta: true }))

    expect(received).toEqual([[1], [1]])
    expect(binding).toEqual(bound('open', { lines: [1] }))
  })

  it('ignores unbound chords and leaves default behaviour alone', () => {
    const fired: string[] = []
    const t = target()
    attach(() => new Map([['cmd+n', bound('open')]]), registryOf(['open'], fired), t)

    expect(t.press(ev('x', 'KeyX', { meta: true }))).toBe(false)
    expect(fired).toEqual([])
  })

  it('fires a symbol binding on a layout that types the symbol with shift', () => {
    const fired: string[] = []
    const t = target()
    attach(() => new Map([['/', bound('open')]]), registryOf(['open'], fired), t)

    expect(t.press(ev('/', 'Digit7', { shift: true }))).toBe(true)
    expect(fired).toEqual(['open'])
  })

  it('takes the unshifted-key chord over the typed symbol when a press is bound as both', () => {
    const fired: string[] = []
    const table = new Map([
      ['!', bound('close')],
      ['shift+1', bound('open')],
    ])
    const t = target()
    attach(() => table, registryOf(['open', 'close'], fired), t)

    t.press(ev('!', 'Digit1', { shift: true }))

    expect(fired).toEqual(['open'])
  })

  it('does not fire a cmd binding on the same key with shift held', () => {
    const fired: string[] = []
    const t = target()
    attach(() => new Map([['cmd+7', bound('open')]]), registryOf(['open'], fired), t)

    expect(t.press(ev('7', 'Digit7', { meta: true, shift: true }))).toBe(false)
    expect(fired).toEqual([])
  })

  it('does not fire a space binding on shift+space', () => {
    const fired: string[] = []
    const t = target()
    attach(() => new Map([['space', bound('open')]]), registryOf(['open'], fired), t)

    expect(t.press(ev(' ', 'Space', { shift: true }))).toBe(false)
    expect(fired).toEqual([])
  })

  it('returns a dispose function that detaches the listener', () => {
    const fired: string[] = []
    const t = target()
    const dispose = attach(() => new Map([['cmd+n', bound('open')]]), registryOf(['open'], fired), t)

    t.press(ev('n', 'KeyN', { meta: true }))
    dispose()
    t.press(ev('n', 'KeyN', { meta: true }))

    expect(fired).toEqual(['open'])
  })

  it('reads the table through the thunk, so swapping it is a live reload', () => {
    const fired: string[] = []
    const registry = registryOf(['open', 'close'], fired)
    let table = new Map([['cmd+n', bound('open')]])
    const t = target()
    attach(() => table, registry, t)

    t.press(ev('n', 'KeyN', { meta: true }))
    table = new Map([['cmd+n', bound('close')]])
    t.press(ev('n', 'KeyN', { meta: true }))

    expect(fired).toEqual(['open', 'close'])
  })

  it('reports an ok outcome, with the binding the table holds', async () => {
    const registry = new Registry()
    registry.register({
      name: 'open',
      command: { description: 'open', parameters: openParameters },
      handler: ({ path }) => ok(path),
    })
    const binding = bound('open', { path: 'a.txt' })
    const { reports, report } = reporter()
    const t = target()
    attach(() => new Map([['cmd+n', binding]]), registry, t, report)

    t.press(ev('n', 'KeyN', { meta: true }))

    await t.settled()
    expect(reports).toEqual([[ok('a.txt'), binding]])
    expect(reports[0][1]).toBe(binding)
  })

  it('reports a handler’s failed outcome', async () => {
    const registry = new Registry()
    registry.register({
      name: 'open',
      command: { description: 'open', parameters: [] },
      handler: () => failed('no such file'),
    })
    const { reports, report } = reporter()
    const t = target()
    attach(() => new Map([['cmd+n', bound('open')]]), registry, t, report)

    t.press(ev('n', 'KeyN', { meta: true }))

    await t.settled()
    expect(reports).toEqual([[failed('no such file'), bound('open')]])
  })

  it('reports a press that a reader refuses, though the handler never runs', async () => {
    const fired: string[] = []
    const registry = new Registry()
    registry.register({
      name: 'open',
      command: { description: 'open', parameters: openParameters },
      readers: { path: () => failed('no such file') },
      handler: () => (fired.push('open'), ok()),
    })
    const binding = bound('open', { path: 'a.txt' })
    const { reports, report } = reporter()
    const t = target()
    attach(() => new Map([['cmd+n', binding]]), registry, t, report)

    t.press(ev('n', 'KeyN', { meta: true }))

    await t.settled()
    expect(reports).toEqual([[failed('path: no such file'), binding]])
    expect(fired).toEqual([])
  })

  it('does not report an unbound chord', async () => {
    const { reports, report } = reporter()
    const t = target()
    attach(() => new Map([['cmd+n', bound('open')]]), registryOf(['open']), t, report)

    t.press(ev('x', 'KeyX', { meta: true }))
    t.press(ev('n', 'KeyN', { meta: true }))

    await t.settled()
    expect(reports).toEqual([[ok(), bound('open')]])
  })

  it('does not report a press whose handler throws', async () => {
    const registry = new Registry()
    registry.register({
      name: 'open',
      command: { description: 'open', parameters: [] },
      handler: () => {
        throw new Error('disk on fire')
      },
    })
    const { reports, report } = reporter()
    const t = target()
    attach(() => new Map([['cmd+n', bound('open')]]), registry, t, report)

    t.press(ev('n', 'KeyN', { meta: true }))

    await expect(t.settled()).rejects.toThrow('disk on fire')
    expect(reports).toEqual([])
  })

  it('reports the binding that was pressed, though the table changed while the command ran', async () => {
    let table = new Map([['cmd+n', bound('open')]])
    const { reports, report } = reporter()
    const t = target()
    attach(() => table, registryOf(['open', 'close']), t, report)

    t.press(ev('n', 'KeyN', { meta: true }))
    table = new Map([['cmd+n', bound('close')]])

    await t.settled()
    expect(reports).toEqual([[ok(), bound('open')]])
  })

  it('an error before the invoke is thrown from the listener, not turned into a rejection', () => {
    const t = target()
    const broken = () => {
      throw new Error('no table')
    }
    attach(broken, registryOf(['open']), t)

    expect(() => t.press(ev('n', 'KeyN', { meta: true }))).toThrow('no table')
  })

  it('leaves a press its predicate refuses alone: no invoke, no preventDefault, no report', async () => {
    const fired: string[] = []
    const { reports, report } = reporter()
    const table = new Map([['cmd+n', bound('open')]])
    const refusing = () => false
    const t = target()
    attach(() => table, registryOf(['open'], fired), t, report, refusing)

    expect(t.press(ev('n', 'KeyN', { meta: true }))).toBe(false)

    await t.settled()
    expect(fired).toEqual([])
    expect(reports).toEqual([])
  })

  it('asks its predicate only about a press that is bound, with the event and the binding', () => {
    const binding = bound('open')
    const asked: [KeyboardEvent, Binding][] = []
    const asking = (e: KeyboardEvent, found: Binding) => (asked.push([e, found]), true)
    const t = target()
    attach(() => new Map([['cmd+n', binding]]), registryOf(['open']), t, undefined, asking)
    const pressed = ev('n', 'KeyN', { meta: true })

    t.press(ev('x', 'KeyX', { meta: true }))
    t.press(pressed)

    expect(asked).toHaveLength(1)
    expect(asked[0][0]).toBe(pressed)
    expect(asked[0][1]).toBe(binding)
  })

  it('runs the presses its predicate accepts, which can tell them apart by binding', () => {
    const fired: string[] = []
    const table = new Map([
      ['cmd+n', bound('open')],
      ['cmd+w', bound('close')],
    ])
    const closing = (_e: KeyboardEvent, { command }: Binding) => command === 'close'
    const t = target()
    attach(() => table, registryOf(['open', 'close'], fired), t, undefined, closing)

    expect(t.press(ev('n', 'KeyN', { meta: true }))).toBe(false)
    expect(t.press(ev('w', 'KeyW', { meta: true }))).toBe(true)
    expect(fired).toEqual(['close'])
  })

  it('does not fall back to the typed symbol when its predicate refuses the unshifted-key chord', () => {
    const fired: string[] = []
    const asked: string[] = []
    const table = new Map([
      ['!', bound('close')],
      ['shift+1', bound('open')],
    ])
    const refusing = (_e: KeyboardEvent, { command }: Binding) => (asked.push(command), false)
    const t = target()
    attach(() => table, registryOf(['open', 'close'], fired), t, undefined, refusing)

    expect(t.press(ev('!', 'Digit1', { shift: true }))).toBe(false)
    expect(fired).toEqual([])
    expect(asked).toEqual(['open'])
  })

  it('an error from its predicate is thrown from the listener, and the command does not run', () => {
    const fired: string[] = []
    const t = target()
    const broken = () => {
      throw new Error('no answer')
    }
    attach(() => new Map([['cmd+n', bound('open')]]), registryOf(['open'], fired), t, undefined, broken)

    expect(() => t.press(ev('n', 'KeyN', { meta: true }))).toThrow('no answer')
    expect(fired).toEqual([])
  })
})

describe('boundTo', () => {
  it('is the binding a press is bound to, and undefined when it is bound to nothing', () => {
    const open = bound('open')
    const table = new Map([['cmd+n', open]])

    expect(boundTo(ev('n', 'KeyN', { meta: true }), table)).toBe(open)
    expect(boundTo(ev('x', 'KeyX', { meta: true }), table)).toBeUndefined()
    expect(boundTo(ev('Meta', 'MetaLeft', { meta: true }), table)).toBeUndefined()
  })

  it('takes the unshifted-key chord over the typed symbol, and the typed symbol when only it is bound', () => {
    const open = bound('open')
    const close = bound('close')
    const press = () => ev('!', 'Digit1', { shift: true })

    expect(
      boundTo(
        press(),
        new Map([
          ['!', close],
          ['shift+1', open],
        ]),
      ),
    ).toBe(open)
    expect(boundTo(press(), new Map([['!', close]]))).toBe(close)
  })
})

describe('ownedByFocus', () => {
  /** What has focus, as ownedByFocus reads it. There is no browser here, so this answers only the two
   *  selectors the source asks with: a test holds which answer owns which keys, and a browser holds what
   *  the selectors match. */
  const focused = ({ typedIn = false, overThePage = false, tabIndex = -1 } = {}) => ({
    matches: (selector: string) => selector === ':read-write, select' && typedIn,
    closest: (selector: string) => (selector === ':modal, :popover-open' && overThePage ? {} : null),
    tabIndex,
  })

  const KEYS = ['Enter', ' ', 'Escape', 's']

  /** The keys of KEYS that belong to a target. */
  const ownedOn = (target: unknown, defaultPrevented = false) =>
    KEYS.filter((key) => ownedByFocus({ key, target, defaultPrevented } as unknown as KeyboardEvent))

  it('gives every key to what the user can type in', () => {
    expect(ownedOn(focused({ typedIn: true }))).toEqual(KEYS)
  })

  it('gives every key to what is inside a modal dialog or an open popover', () => {
    expect(ownedOn(focused({ overThePage: true }))).toEqual(KEYS)
    expect(ownedOn(focused({ overThePage: true, tabIndex: 0 }))).toEqual(KEYS)
  })

  it('gives Enter and Space alone to what the keyboard can focus', () => {
    expect(ownedOn(focused({ tabIndex: 0 }))).toEqual(['Enter', ' '])
    expect(ownedOn(focused({ tabIndex: 3 }))).toEqual(['Enter', ' '])
  })

  it('gives no key to what the keyboard cannot focus', () => {
    expect(ownedOn(focused())).toEqual([])
    expect(ownedOn(focused({ tabIndex: -1 }))).toEqual([])
  })

  it('gives a press an earlier listener prevented to that listener', () => {
    expect(ownedOn(focused(), true)).toEqual(KEYS)
  })

  it('gives no key to a target that is no element', () => {
    expect(ownedOn(null)).toEqual([])
    expect(ownedOn({})).toEqual([])
    expect(ownedOn({}, true)).toEqual([])
  })

  it('makes a predicate that leaves a press in a field alone and runs one on the page', async () => {
    const fired: string[] = []
    const t = target()
    const table = new Map([['s', bound('search')]])
    const notOwned = (e: KeyboardEvent) => !ownedByFocus(e)
    attach(() => table, registryOf(['search'], fired), t, undefined, notOwned)
    const pressOn = (on: unknown) => t.press(Object.assign(ev('s', 'KeyS'), { target: on, defaultPrevented: false }))

    expect(pressOn(focused({ typedIn: true }))).toBe(false)
    expect(pressOn(focused())).toBe(true)

    await t.settled()
    expect(fired).toEqual(['search'])
  })
})

describe('chordsFor', () => {
  it('gives a bare name the chords bound with no args, in the order of the table', () => {
    const table = new Map([
      ['cmd+,', bound('settings')],
      ['shift+t', bound('settings', { tab: 'keys' })],
      ['alt+s', bound('settings')],
      ['cmd+n', bound('open')],
    ])

    expect(chordsFor('settings', table)).toEqual(['cmd+,', 'alt+s'])
  })

  it('gives a binding the chords bound with its args, and none when no chord has them', () => {
    const table = new Map([
      ['cmd+,', bound('settings')],
      ['shift+t', bound('settings', { tab: 'keys' })],
    ])

    expect(chordsFor(bound('settings', { tab: 'keys' }), table)).toEqual(['shift+t'])
    expect(chordsFor(bound('settings', { tab: 'about' }), table)).toEqual([])
    expect(chordsFor(bound('settings', {}), table)).toEqual(['cmd+,'])
  })

  it('takes the keys of args in any order, at any depth', () => {
    const table = new Map([['alt+1', bound('step', { amounts: [1, 2], how: { direction: 'down', fast: true } })]])
    const reordered = bound('step', { how: { fast: true, direction: 'down' }, amounts: [1, 2] })

    expect(chordsFor(reordered, table)).toEqual(['alt+1'])
  })

  it('compares the items of a list as it compares args', () => {
    const table = new Map([['alt+1', bound('step', { stops: [{ at: 1, fast: true }] })]])

    expect(chordsFor(bound('step', { stops: [{ fast: true, at: 1 }] }), table)).toEqual(['alt+1'])
    expect(chordsFor(bound('step', { stops: [{ fast: true, at: 2 }] }), table)).toEqual([])
  })

  it('tells a number from its digits, and null from an empty table and from a list', () => {
    const table = new Map([
      ['alt+1', bound('step', { by: 1 })],
      ['alt+2', bound('note', { about: {} })],
      ['alt+3', bound('note', { about: [1] })],
      ['alt+4', bound('note', { about: null })],
    ])

    expect(chordsFor(bound('step', { by: '1' }), table)).toEqual([])
    expect(chordsFor(bound('note', { about: null }), table)).toEqual(['alt+4'])
  })

  it('takes the items of a list in their order alone', () => {
    const table = new Map([['alt+1', bound('step', { amounts: [1, 2] })]])

    expect(chordsFor(bound('step', { amounts: [2, 1] }), table)).toEqual([])
    expect(chordsFor(bound('step', { amounts: [1, 2, 3] }), table)).toEqual([])
    expect(chordsFor(bound('step', { amounts: { 0: 1, 1: 2 } }), table)).toEqual([])
  })

  it('takes an arg that holds undefined as one left out, in the entry and in the table, at any depth', () => {
    const table = new Map([
      ['alt+1', bound('step')],
      ['alt+2', bound('step', { by: undefined })],
      ['alt+3', bound('note', { about: { topic: 'keys' } })],
    ])

    expect(chordsFor('step', table)).toEqual(['alt+1', 'alt+2'])
    expect(chordsFor(bound('step', { to: undefined }), table)).toEqual(['alt+1', 'alt+2'])
    expect(chordsFor(bound('note', { about: { topic: 'keys', page: undefined } }), table)).toEqual(['alt+3'])
  })

  it('does not take an arg under one name for an arg under another, nor for what an object inherits', () => {
    const ownProto: unknown = JSON.parse('{ "__proto__": {} }')
    const table = new Map([
      ['alt+1', bound('step', { by: 1 })],
      ['alt+2', bound('note', { about: ownProto })],
    ])

    expect(chordsFor(bound('step', { to: 1 }), table)).toEqual([])
    expect(chordsFor(bound('note', { about: { topic: 'keys' } }), table)).toEqual([])
  })

  it('compares the command and the args, whatever else a binding in the table holds', () => {
    const noted = { ...bound('settings', { tab: 'keys' }), note: 'from a hand-built keymap' }
    const table = new Map([['shift+t', noted]])

    expect(chordsFor(bound('settings', { tab: 'keys' }), table)).toEqual(['shift+t'])
  })

  it('gives nothing for a command no chord is bound to, and for what is not a keymap entry', () => {
    const table = new Map([['cmd+n', bound('open')]])

    expect(chordsFor('close', table)).toEqual([])
    expect(chordsFor(42 as never, table)).toEqual([])
  })
})

describe('keybindings', () => {
  const defaults = { 'cmd+n': 'open' }
  const cmdN = () => ev('n', 'KeyN', { meta: true })

  it('starts on defaults alone', () => {
    const keys = keybindings(registryOf(['open']), defaults)
    expect(keys.table).toEqual(new Map([['cmd+n', bound('open')]]))
  })

  it('reload applies the source over the defaults', async () => {
    const keys = keybindings(registryOf(['open', 'close']), defaults, () => '[bindings]\n"cmd+n" = "close"')
    const outcome = await keys.reload()
    expect(outcome).toEqual(ok(new Map([['cmd+n', bound('close')]])))
    expect(keys.table).toEqual(new Map([['cmd+n', bound('close')]]))
  })

  it('accepts a synchronous source and no source', async () => {
    const sync = keybindings(registryOf(['open', 'close']), defaults, () => '[bindings]\n"cmd+w" = "close"')
    await sync.reload()
    expect(sync.table).toEqual(
      new Map([
        ['cmd+n', bound('open')],
        ['cmd+w', bound('close')],
      ]),
    )

    const none = keybindings(registryOf(['open']), defaults)
    expect(await none.reload()).toEqual(ok(new Map([['cmd+n', bound('open')]])))
  })

  it('a reload that fails to parse keeps the previous table and returns the reason', async () => {
    let text = '[bindings]\n"cmd+n" = "close"'
    const keys = keybindings(registryOf(['open', 'close']), defaults, async () => text)
    await keys.reload()

    text = '[bindings]\n"cmd+n" = '
    const outcome = await keys.reload()

    expect(outcome.kind).toBe(FAILED)
    expect(keys.table).toEqual(new Map([['cmd+n', bound('close')]]))
  })

  it('a source that throws is a failed outcome and the previous table stays', async () => {
    const keys = keybindings(registryOf(['open']), defaults, async () => {
      throw new Error('ENOENT: no such file')
    })
    const outcome = await keys.reload()

    expect(outcome.kind).toBe(FAILED)
    if (outcome.kind === FAILED) expect(outcome.reason).toMatch(/ENOENT/)
    expect(keys.table).toEqual(new Map([['cmd+n', bound('open')]]))
  })

  it('reload without a source re-resolves, so late-registered commands bind', async () => {
    const registry = new Registry()
    const keys = keybindings(registry, defaults)
    expect(keys.table).toEqual(new Map())

    registry.register({ name: 'open', command: { description: 'open', parameters: [] }, handler: () => ok() })
    await keys.reload()

    expect(keys.table).toEqual(new Map([['cmd+n', bound('open')]]))
  })

  it('overlapping reloads apply the latest request, not the last to resolve', async () => {
    const registry = registryOf(['open', 'close'])
    let settle: (text: string) => void = () => {}
    const slow = new Promise<string>((resolve) => (settle = resolve))
    const reads = [() => slow, () => '[bindings]\n"cmd+n" = "close"']
    const keys = keybindings(registry, defaults, () => reads.shift()!())

    const first = keys.reload()
    const second = keys.reload()
    await second
    settle('[bindings]\n"cmd+n" = "open"')
    await first

    expect(keys.table).toEqual(new Map([['cmd+n', bound('close')]]))
  })

  it('a binding written with arguments in the source reaches the handler with them', async () => {
    const received: Args[] = []
    const registry = new Registry()
    registry.register({
      name: 'open',
      command: { description: 'open', parameters: openParameters },
      handler: (args) => (received.push(args), ok()),
    })
    const source = () => '[bindings]\n"cmd+n" = { command = "open", args = { path = "a.txt", lines = [1, 2] } }'
    const keys = keybindings(registry, defaults, source)
    const t = target()
    keys.attach(t)

    t.press(cmdN())
    await keys.reload()
    t.press(cmdN())

    expect(received).toEqual([{}, { path: 'a.txt', lines: [1, 2] }])
  })

  it('its attach reports presses too', async () => {
    const keys = keybindings(registryOf(['open']), defaults)
    const { reports, report } = reporter()
    const t = target()
    keys.attach(t, report)

    t.press(cmdN())

    await t.settled()
    expect(reports).toEqual([[ok(), bound('open')]])
  })

  it('its attach takes the predicate too, and hands it the event and the binding', () => {
    const fired: string[] = []
    const keys = keybindings(registryOf(['open', 'close'], fired), { ...defaults, 'cmd+w': 'close' })
    const closing = (e: KeyboardEvent, { command }: Binding) => e.key === 'w' && command === 'close'
    const t = target()
    keys.attach(t, undefined, closing)

    expect(t.press(cmdN())).toBe(false)
    expect(t.press(ev('w', 'KeyW', { meta: true }))).toBe(true)
    expect(fired).toEqual(['close'])
  })

  it('the attached listener sees the swapped table after reload', async () => {
    const fired: string[] = []
    let text = ''
    const keys = keybindings(registryOf(['open', 'close'], fired), defaults, () => text)
    const t = target()
    keys.attach(t)

    t.press(cmdN())
    text = '[bindings]\n"cmd+n" = "close"'
    await keys.reload()
    t.press(cmdN())

    expect(fired).toEqual(['open', 'close'])
  })
})
