import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'

/** The counter refused a change that would take it below zero. Says where the counter stands, and how many
 *  of its steps a step took before the refused one. Answers a request itself, as a 409. */
export default class BelowZeroException extends Exception {
  static status = 409

  constructor(
    message: string,
    public stands: { value: number; applied?: number },
  ) {
    super(message)
  }

  async handle(error: this, { response }: HttpContext) {
    response.status(error.status).send({ message: error.message, ...error.stands })
  }
}
