import { describe, it, expect } from 'vitest'
import { smokeTestToolByName } from '../../scripts/smoke-harness'

describe('smoke: fs.glob', () => {
  it('should succeed with minimal valid input', async () => {
    const result = await smokeTestToolByName('fs.glob')
    expect(result.passed).toBe(true)
  })
})
