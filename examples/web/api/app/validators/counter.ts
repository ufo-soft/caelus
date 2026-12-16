import vine from '@vinejs/vine'

/** The body of an increment or a decrement: how much, more than zero, and one when left out. */
export const adjustmentValidator = vine.create(
  vine.object({ by: vine.number().withoutDecimals().positive().optional() }),
)

/** The body of a step: the size of each, more than zero, and which way, up when left out. */
export const stepValidator = vine.create(
  vine.object({
    amounts: vine.array(vine.number().withoutDecimals().positive()),
    direction: vine.enum(['up', 'down']).optional(),
  }),
)
