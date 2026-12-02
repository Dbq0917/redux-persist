# Redux Persist Migration Example

`persistReducer` has a general purpose "migrate" config which will be called after getting stored state but before actually reconciling with the reducer. It can be any function which takes state as an argument and returns a promise to return a new state object.

Redux Persist ships with `createMigrate`, which creates a migration from any version of stored state to the current version. Each step can be synchronous or `async`.

Redux Persist runs every migration whose version is above the version of the stored state, up to the current `version`, in ascending order, and uses the result as the state to rehydrate. So whenever you change the shape of persisted state and want to keep your users' existing data, add a migration for the new version and increase `version` in the persist config.

### When a migration step fails

By default, one throwing step rejects the whole migration. redux-persist then
leaves the stored state alone (writes for that key stay off for the session),
and every step runs again on the next launch.

Pass `rollbackOnError: true` to keep the last usable state instead. Before
each step `createMigrate` snapshots the state; if a step throws or rejects,
the state is restored to the snapshot taken before it and returned with
`_persist.version` left at the last completed step. The error is not
swallowed: it is written to `console.error`, and an `onRollback` callback can
collect a record of the failure. On the next launch migration resumes from the
failed step rather than restarting at the first one, and once every step
succeeds the version is written back to the current `version`.

```js
const migrate = createMigrate(migrations, {
  rollbackOnError: true,
  onRollback: ({ version, restoredVersion, error }) => {
    // send the failed step, the version rolled back to and the error
    // to your own logging, for example
  },
})
```

The rollback record is `{ version, restoredVersion, error }`: `version` is the
step that failed and `restoredVersion` is the version the returned state is
valid for. With `rollbackOnError` omitted or `false`, failures still reject as
before.

### Example with createMigrate
```js
import { createMigrate, persistReducer, persistStore } from 'redux-persist'
import storage from 'redux-persist/storage'

const migrations = {
  0: (state) => {
    // migration clear out device state
    return {
      ...state,
      device: undefined   
    }
  },
  // Async functions are allowed
  1: async (state) => {
    // migration to keep only device state
    return {
      device: state.device
    }
  }
}

const persistConfig = {
  key: 'primary',
  version: 1,
  storage,
  migrate: createMigrate(migrations, { debug: false }),
}

const finalReducer = persistReducer(persistConfig, reducer)

export default function configureStore() {
  let store = createStore(finalReducer)
  let persistor = persistStore(store)
  return { store, persistor }
}
```

### Alternative
The migrate method can be any function with which returns a promise of new state. 
```js
const persistConfig = {
  key: 'primary',
  version: 1,
  storage,
  migrate: (state) => {
    console.log('Migration Running!')
    return Promise.resolve(state)
  }
}
