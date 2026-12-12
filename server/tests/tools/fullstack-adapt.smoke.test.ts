import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: fullstack.adapt', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('fullstack.adapt')
    expect(result.passed).toBe(true)
  })
})
