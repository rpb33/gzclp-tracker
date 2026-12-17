type WakeStatus = 'Screen awake' | 'Screen lock unavailable' | 'Checking screen lock' | 'Screen lock off'

export function setupWakeLock(onStatus: (status: WakeStatus) => void): (enabled: boolean) => void {
  let desired = false
  let lock: WakeLockSentinel | undefined
  let pending = false
  let visibilityRevision = 0

  async function reconcile(): Promise<void> {
    if (!desired || document.visibilityState !== 'visible') {
      const revision = visibilityRevision
      const previous = lock
      lock = undefined
      if (previous && !previous.released) await previous.release().catch(() => {})
      if (revision === visibilityRevision) onStatus(desired ? 'Checking screen lock' : 'Screen lock off')
      return
    }
    if (lock && !lock.released) return
    if (!navigator.wakeLock) {
      onStatus('Screen lock unavailable')
      return
    }
    if (pending) return
    pending = true
    const revision = visibilityRevision
    onStatus('Checking screen lock')
    try {
      const acquired = await navigator.wakeLock.request('screen')
      if (revision !== visibilityRevision || !desired || document.visibilityState !== 'visible') {
        await acquired.release()
        return
      }
      if (acquired.released) {
        onStatus('Screen lock unavailable')
        return
      }
      lock = acquired
      acquired.addEventListener('release', () => {
        if (lock !== acquired) return
        lock = undefined
        onStatus(document.visibilityState === 'visible' ? 'Screen lock unavailable' : 'Checking screen lock')
      }, { once: true })
      onStatus('Screen awake')
    } catch {
      if (revision === visibilityRevision && desired) onStatus('Screen lock unavailable')
    } finally {
      pending = false
      if (revision !== visibilityRevision && desired && document.visibilityState === 'visible') void reconcile()
    }
  }

  document.addEventListener('visibilitychange', () => {
    visibilityRevision++
    void reconcile()
  })
  return enabled => {
    if (desired !== enabled) visibilityRevision++
    desired = enabled
    void reconcile()
  }
}
