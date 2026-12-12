import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: tool.forge', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('tool.forge')
    expect(result.passed).toBe(true)
  })
})
