import type { Mod, Timer } from '../node_modules/@cmodjs/core/mod.js'
import type { OneclaudeState } from './state.js'

// RETRY_MS are the waits before the mod tries again what the proxy did not
// take, doubling from 1 to 16 seconds, as cmod restarts a program, then 16
// seconds on.
export const RETRY_MS = [1000, 2000, 4000, 8000, 16_000]

// retryOf answers what to call at the end of each try, with whether it is
// done. One that is not done runs again after the next of RETRY_MS, and each
// new end replaces the wait of the one before.
export function retryOf(mod: Mod<OneclaudeState>, again: () => void): (isDone: boolean) => void {
  let failures = 0
  let wait: Timer | undefined
  return (isDone) => {
    wait?.stop()
    wait = undefined
    if (isDone) {
      failures = 0
      return
    }
    wait = mod.after(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]!, again)
  }
}
