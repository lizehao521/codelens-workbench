import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: agent.verify', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('agent.verify')
    expect(result.passed).toBe(true)
  })
})
