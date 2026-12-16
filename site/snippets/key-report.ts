// #region report
import { FAILED, Registry, failed, ok } from '@ufo-soft/caelus'
import { keybindings } from '@ufo-soft/caelus/keybindings'

const lists = ['home', 'work']

const registry = new Registry()
registry.register({
  name: 'openList',
  command: {
    description: 'Open a list',
    parameters: [{ name: 'list', type: 'string', description: 'Which list' }],
  },
  readers: { list: (raw) => (lists.includes(raw as string) ? ok(raw) : failed('no such list')) },
  handler: ({ list }) => ok(list),
})

const kb = keybindings(registry, { 'cmd+l': { command: 'openList', args: { list: 'wrok' } } })

kb.attach(window, (outcome, { command }) => {
  if (outcome.kind === FAILED) console.log(`${command}: ${outcome.reason}`)
})
// #endregion report
