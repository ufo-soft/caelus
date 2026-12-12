import Counter from '#models/counter'

/** The one counter row. Every handler goes through here. */
export default class CounterService {
  async current(): Promise<number> {
    return (await this.row()).value
  }

  async adjust(by: number): Promise<number> {
    await this.row()
    // one statement, so two concurrent adjustments can't both save the same read value
    await Counter.query().where('id', 1).increment('value', by)
    return this.current()
  }

  /** Several adjustments as one, so the row is written once. */
  async step(amounts: readonly number[], direction: 'up' | 'down' = 'up'): Promise<number> {
    const total = amounts.reduce((sum, amount) => sum + amount, 0)
    return this.adjust(direction === 'down' ? -total : total)
  }

  async reset(): Promise<number> {
    const row = await this.row()
    row.value = 0
    await row.save()
    return row.value
  }

  private row(): Promise<Counter> {
    return Counter.firstOrCreate({ id: 1 }, { value: 0 })
  }
}
