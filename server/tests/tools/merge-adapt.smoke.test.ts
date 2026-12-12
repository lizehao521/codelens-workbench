import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: merge.adapt', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('merge.adapt')
    expect(result.passed).toBe(true)
  })
})
