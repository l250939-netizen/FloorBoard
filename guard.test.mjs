import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateVersion } from './guard.mts'
test('only the main frame can request a version with no arguments', () => {
  validateVersion(true, [])
  assert.throws(() => validateVersion(false, []))
  assert.throws(() => validateVersion(true, [{}]))
})
