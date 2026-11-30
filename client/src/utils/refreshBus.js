/**
 * refreshBus.js — Centralized Automatic Data Refresh Bus
 *
 * Dispatches and listens for data mutation events across all modules in the application.
 * When any create, update, delete, approve, reject, payment, or financial operation
 * completes successfully on the backend, a debounced notification is emitted.
 *
 * This triggers automatic, seamless re-fetching of all affected records, tables,
 * dropdowns, balances, and summary cards without requiring a manual browser refresh.
 */

let mutationTimer = null

/**
 * Notify the application that data has been mutated on the server.
 * Uses an 80ms debounce so rapid consecutive mutations (e.g. batch deletions)
 * collapse into a single unified refresh cycle, preventing duplicate network calls.
 *
 * @param {Object} details - { endpoint, method, ... }
 */
export function notifyDataMutation(details = {}) {
  if (typeof window === 'undefined') return
  if (mutationTimer) {
    clearTimeout(mutationTimer)
  }
  mutationTimer = setTimeout(() => {
    mutationTimer = null
    try {
      window.dispatchEvent(
        new CustomEvent('app:data-mutation', {
          detail: {
            timestamp: Date.now(),
            ...details,
          },
        })
      )
    } catch (err) {
      console.warn('[refreshBus] failed to dispatch data mutation event:', err)
    }
  }, 80)
}
