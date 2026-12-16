// #region register
import { z } from 'zod'
import { Registry, failed, ok } from '@ufo-soft/caelus'

const Reminder = z.object({ every: z.enum(['day', 'week']), hour: z.int().min(0).max(23) })

const schema = z.toJSONSchema(Reminder, { target: 'draft-7', io: 'input' })

const reminder = (raw: unknown) => {
  const read = Reminder.safeParse(raw)
  if (read.success) return ok(read.data)
  return failed(read.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '))
}

const registry = new Registry()

registry.register({
  name: 'remind',
  command: {
    description: 'Set a reminder',
    parameters: [{ name: 'reminder', type: 'json', description: 'When to remind', schema }],
  },
  readers: { reminder },
  handler: ({ reminder }) => ok(reminder),
})
// #endregion register

// #region invoke
console.log(await registry.invoke('remind', { reminder: { every: 'day', hour: 9 } }))
console.log(await registry.invoke('remind', { reminder: { every: 'month', hour: 9 } }))
// #endregion invoke
