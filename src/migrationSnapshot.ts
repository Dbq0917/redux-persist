/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  MigrationConfig,
  MigrationRollbackRecord,
  PersistedState,
} from './types.js'

// A snapshot has to be independent of the state a migration mutates: plain
// objects and arrays are copied recursively, while values a migration is
// expected to treat as opaque (class instances, functions and other
// non-plain values) are kept by reference.
export function snapshotState<T>(state: T): T {
  if (Array.isArray(state)) {
    return state.map(item => snapshotState(item)) as unknown as T
  }
  if (isPlainObject(state)) {
    const copy: Record<string, any> = {}
    for (const key of Object.keys(state)) {
      copy[key] = snapshotState((state as Record<string, any>)[key])
    }
    return copy as T
  }
  return state
}

function isPlainObject(value: unknown): value is Record<string, any> {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

// Records a rollback so the failure is never swallowed: it stays visible in
// the console, and an app can also collect the records via
// `createMigrate`'s `onRollback` config (for example to send them elsewhere).
export function logRollback(
  config: MigrationConfig | undefined,
  record: MigrationRollbackRecord,
  restoredState: PersistedState
): PersistedState {
  if (process.env.NODE_ENV !== 'production')
    console.error('redux-persist: migration rolled back to the last usable state', record)
  if (config && config.onRollback) config.onRollback(record)
  return restoredState
}
