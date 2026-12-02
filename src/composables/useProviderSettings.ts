import { onScopeDispose, shallowRef } from 'vue'
import { ai } from '../lib/api.ts'
import { useApp } from '../stores/app.ts'
import type { ProviderId } from '../domain.ts'

export function useProviderSettings() {
  const app = useApp()
  const savingProvider = shallowRef(false)
  const providerSaveFailed = shallowRef(false)
  const testing = shallowRef(false)
  const testResult = shallowRef<{ ok: boolean; text: string } | null>(null)
  let connectionTest: AbortController | null = null

  function cancelTest() {
    connectionTest?.abort()
    connectionTest = null
    testing.value = false
    testResult.value = null
  }

  async function chooseProvider(id: ProviderId) {
    if (savingProvider.value || app.settings.provider === id) return
    cancelTest()
    savingProvider.value = true
    providerSaveFailed.value = false
    const { provider, model, effort, prefs } = app.settings
    try {
      app.switchProvider(id)
      await app.saveNow()
      void app.refreshStatus()
    } catch {
      Object.assign(app.settings, { provider, model, effort, prefs })
      providerSaveFailed.value = true
    } finally {
      savingProvider.value = false
    }
  }

  async function testConnection() {
    if (testing.value || savingProvider.value) return
    const controller = new AbortController()
    const startedAt = Date.now()
    connectionTest = controller
    testing.value = true
    testResult.value = null
    try {
      await app.saveNow()
      if (controller.signal.aborted) return
      const data = await ai<{ message: string }>('ping', {}, { signal: controller.signal })
      if (controller.signal.aborted) return
      const seconds = ((Date.now() - startedAt) / 1000).toFixed(1)
      testResult.value = { ok: true, text: `${data.message} (${seconds} s)` }
    } catch (error) {
      if (!controller.signal.aborted) testResult.value = { ok: false, text: error.message }
    } finally {
      if (connectionTest === controller) {
        connectionTest = null
        testing.value = false
      }
    }
  }

  onScopeDispose(cancelTest)

  return { chooseProvider, savingProvider, providerSaveFailed, testConnection, testing, testResult }
}
