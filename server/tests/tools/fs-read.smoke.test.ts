import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: fs.read', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('fs.read')
    expect(result.passed).toBe(true)
  })
})
