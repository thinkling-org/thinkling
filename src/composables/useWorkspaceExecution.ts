import { computed, shallowRef } from 'vue'
import type { TestRun } from '../domain.ts'

type ExecutionKind = 'tests' | 'script' | 'preview' | 'terminal'
type Execution = () => Promise<TestRun | null>

export function useWorkspaceExecution(saveWorkspace: () => Promise<void>) {
  const pending = shallowRef<{ kind: ExecutionKind; result: Promise<TestRun | null> } | null>(null)
  const running = computed(() => pending.value?.kind ?? null)

  function execute(kind: ExecutionKind, run: Execution) {
    const result = saveWorkspace()
      .then(run)
      .catch((failure: unknown): TestRun => ({
        results: [], output: '', exitCode: -1,
        compileError: failure instanceof Error ? failure.message : String(failure),
      }))
      .finally(() => { pending.value = null })

    pending.value = { kind, result }
    return result
  }

  return { execute, pending, running }
}
