// Client-side 30-minute administrator UI window.
// IMPORTANT: not a replacement for server-side authorization/session enforcement.
export const ADMIN_WINDOW_MS = 30 * 60 * 1000
export const ADMIN_WINDOW_KEY = 'arrow-admin-mfa-window-v1'

export function readAdminWindow(storage, userId, now = Date.now()) {
  if (!storage || !userId) return null
  try {
    const value = JSON.parse(storage.getItem(ADMIN_WINDOW_KEY) || 'null')
    if (!value || value.userId !== userId || !Number.isFinite(value.startedAt) ||
        !Number.isFinite(value.expiresAt) || value.expiresAt !== value.startedAt + ADMIN_WINDOW_MS ||
        now < value.startedAt || now >= value.expiresAt) return null
    return value
  } catch {
    return null
  }
}

export function beginAdminWindow(storage, userId, now = Date.now()) {
  if (!storage || !userId) throw new Error('Admin session storage is unavailable.')
  const existing = readAdminWindow(storage, userId, now)
  if (existing) return existing // Token refresh and repeated MFA must not extend window.
  const value = { userId, startedAt: now, expiresAt: now + ADMIN_WINDOW_MS }
  storage.setItem(ADMIN_WINDOW_KEY, JSON.stringify(value))
  return value
}

export function clearAdminWindow(storage) {
  try { storage?.removeItem(ADMIN_WINDOW_KEY) } catch { /* Fail closed. */ }
}
