/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, test, vi } from 'vitest'

import createMigrate from '../src/createMigrate'
import type { MigrationRollbackRecord } from '../src/types'

const persistedState = (version: number, rest: Record<string, any> = {}): any => ({
  ...rest,
  _persist: { version, rehydrated: false },
})

test('runs sync migrations in version order', async () => {
  const migrate = createMigrate({
    1: (state: any) => ({ ...state, steps: [...state.steps, 1] }),
    0: (state: any) => ({ ...state, steps: [...state.steps, 0] }),
  })
  const result: any = await migrate(persistedState(-1, { steps: [] }), 1)
  expect(result.steps).toStrictEqual([0, 1])
})

test('awaits async migrations before running the next one', async () => {
  const migrate = createMigrate({
    0: async (state: any) => {
      await new Promise(resolve => setTimeout(resolve, 10))
      return { ...state, a: 1 }
    },
    1: (state: any) => ({ ...state, b: state.a + 1 }),
    2: async (state: any) => ({ ...state, c: state.b + 1 }),
  })
  const result: any = await migrate(persistedState(-1), 2)
  expect(result.a).toBe(1)
  expect(result.b).toBe(2)
  expect(result.c).toBe(3)
})

test('only runs migrations newer than the inbound version', async () => {
  const migrate = createMigrate({
    0: async (state: any) => ({ ...state, ran: [...state.ran, 0] }),
    1: async (state: any) => ({ ...state, ran: [...state.ran, 1] }),
    2: async (state: any) => ({ ...state, ran: [...state.ran, 2] }),
  })
  const result: any = await migrate(persistedState(0, { ran: [] }), 2)
  expect(result.ran).toStrictEqual([1, 2])
})

test('rejects when a sync migration throws', async () => {
  const migrate = createMigrate({
    0: () => {
      throw new Error('sync failure')
    },
  })
  await expect(migrate(persistedState(-1), 0)).rejects.toThrow('sync failure')
})

test('rejects when an async migration rejects', async () => {
  const migrate = createMigrate({
    0: async () => {
      throw new Error('async failure')
    },
  })
  await expect(migrate(persistedState(-1), 0)).rejects.toThrow('async failure')
})

test('resolves undefined when there is no inbound state', async () => {
  const migrate = createMigrate({ 0: async (state: any) => state })
  expect(await migrate(undefined, 0)).toBeUndefined()
})

test('returns state unchanged when versions match', async () => {
  const state = persistedState(1, { a: 1 })
  const migrate = createMigrate({ 1: async () => ({ replaced: true }) as any })
  expect(await migrate(state, 1)).toBe(state)
})

test('rollbackOnError restores the last snapshot and its version when a step fails', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const records: MigrationRollbackRecord[] = []
  const migrate = createMigrate(
    {
      0: (state: any) => ({ ...state, a: 1 }),
      // mutates the object handed to it in place: without a snapshot that
      // half-applied change would survive the failure
      1: (state: any) => {
        state.b = 2
        throw new Error('boom')
      },
      2: (state: any) => ({ ...state, c: 3 }),
    },
    { rollbackOnError: true, onRollback: record => records.push(record) }
  )

  const result: any = await migrate(persistedState(-1, { a: 0 }), 2)

  // step 0's completed change is kept, step 1's in-place mutation is gone
  expect(result.a).toBe(1)
  expect(result.b).toBeUndefined()
  expect(result.c).toBeUndefined()
  // the version stays at the last completed step, so step 1 runs again next
  // launch instead of being skipped
  expect(result._persist.version).toBe(0)
  expect(records).toStrictEqual([
    { version: 1, restoredVersion: 0, error: new Error('boom') },
  ])
  // the failure is reported, not swallowed
  expect(errorSpy).toHaveBeenCalledOnce()
  errorSpy.mockRestore()
})

test('a rolled-back migration resumes from the failed step on the next run', async () => {
  let shouldThrow = true
  const migrate = createMigrate(
    {
      0: (state: any) => ({ ...state, steps: [...state.steps, 0] }),
      1: (state: any) => {
        if (shouldThrow) throw new Error('temporary')
        return { ...state, steps: [...state.steps, 1] }
      },
      2: (state: any) => ({ ...state, steps: [...state.steps, 2] }),
    },
    { rollbackOnError: true }
  )

  const first: any = await migrate(persistedState(-1, { steps: [] }), 2)
  expect(first._persist.version).toBe(0)
  expect(first.steps).toStrictEqual([0])

  // relaunch with the state that was persisted after the rollback
  shouldThrow = false
  const second: any = await migrate(first, 2)
  expect(second.steps).toStrictEqual([0, 1, 2])
  expect(second._persist.version).toBe(2)
})

test('writes the current version back after every step succeeds', async () => {
  const migrate = createMigrate({
    0: (state: any) => ({ ...state, a: 1 }),
    1: (state: any) => ({ ...state, b: 2 }),
  })
  const result: any = await migrate(persistedState(-1), 1)
  expect(result.a).toBe(1)
  expect(result.b).toBe(2)
  expect(result._persist.version).toBe(1)
})

test('rollbackOnError false keeps rejecting instead of rolling back', async () => {
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  const onRollback = vi.fn()
  const migrate = createMigrate(
    {
      0: (state: any) => ({ ...state, a: 1 }),
      1: () => {
        throw new Error('still fatal')
      },
    },
    { rollbackOnError: false, onRollback }
  )

  await expect(migrate(persistedState(-1), 1)).rejects.toThrow('still fatal')
  expect(onRollback).not.toHaveBeenCalled()
  expect(errorSpy).not.toHaveBeenCalled()
  errorSpy.mockRestore()
})
