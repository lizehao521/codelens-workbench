import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: calc.evaluate', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('calc.evaluate')
    expect(result.passed).toBe(true)
  })
})
