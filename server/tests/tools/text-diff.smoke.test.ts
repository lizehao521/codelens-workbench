import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: text.diff', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('text.diff')
    expect(result.passed).toBe(true)
  })
})
