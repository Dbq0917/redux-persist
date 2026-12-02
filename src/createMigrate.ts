/* eslint-disable @typescript-eslint/no-explicit-any */
import { DEFAULT_VERSION } from './constants.js'

import type {
  PersistedState,
  MigrationConfig,
  MigrationManifest,
} from './types.js'
import { logRollback, snapshotState } from './migrationSnapshot.js'

export default function createMigrate(
  migrations: MigrationManifest,
  config?: MigrationConfig
): (state: PersistedState, currentVersion: number) => Promise<PersistedState> {
  const { debug } = config || {}
  return async function (
    state: PersistedState,
    currentVersion: number
  ): Promise<PersistedState> {
    if (!state) {
      if (process.env.NODE_ENV !== 'production' && debug)
        console.log('redux-persist: no inbound state, skipping migration')
      return undefined
    }

    const inboundVersion: number =
      state._persist && state._persist.version !== undefined
        ? state._persist.version
        : DEFAULT_VERSION
    if (inboundVersion === currentVersion) {
      if (process.env.NODE_ENV !== 'production' && debug)
        console.log('redux-persist: versions match, noop migration')
      return state
    }
    if (inboundVersion > currentVersion) {
      if (process.env.NODE_ENV !== 'production')
        console.error('redux-persist: downgrading version is not supported')
      return Promise.resolve(state)
    }

    const migrationKeys = Object.keys(migrations)
      .map(ver => parseInt(ver))
      .filter(key => currentVersion >= key && key > inboundVersion)
      .sort((a, b) => a - b)

    if (process.env.NODE_ENV !== 'production' && debug)
      console.log('redux-persist: migrationKeys', migrationKeys)
    let migratedState: any = state
    // The version the state in hand is valid for. It starts at the inbound
    // version and advances only with a step that completes, so a rollback can
    // restore both the state and the version a relaunch will resume from.
    let lastGoodVersion = inboundVersion

    for (const versionKey of migrationKeys) {
      if (process.env.NODE_ENV !== 'production' && debug)
        console.log(
          'redux-persist: running migration for versionKey',
          versionKey
        )
      const snapshot = snapshotState(migratedState)
      try {
        migratedState = await migrations[versionKey](migratedState)
      } catch (error) {
        if (!config || !config.rollbackOnError) throw error
        return logRollback(
          config,
          {
            version: versionKey,
            restoredVersion: lastGoodVersion,
            error,
          },
          restoreVersion(snapshot, lastGoodVersion)
        )
      }
      lastGoodVersion = versionKey
    }

    return restoreVersion(migratedState, currentVersion)
  }
}

// A migration step works on the state shape and usually leaves `_persist`
// untouched, so the version is written back here: the stored version only
// advances once every step up to it has completed.
function restoreVersion(
  state: PersistedState,
  version: number
): PersistedState {
  if (!state || !state._persist) return state
  if (state._persist.version === version) return state
  return {
    ...state,
    _persist: { ...state._persist, version },
  }
}
