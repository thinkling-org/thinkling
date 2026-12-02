<script setup lang="ts">
import { onUnmounted, watchEffect } from 'vue'
import { useRouter } from 'vue-router'
import { UiButton, UiCard, UiSpinner } from './components/ui/index.ts'
import { useApp } from './stores/app.ts'
import Dictation from './components/Dictation.vue'
import GlossaryPopover from './components/GlossaryPopover.vue'
import { configureSfx } from './lib/sfx.ts'
import { useDesktopUpdates } from './stores/updates.ts'
import UpdatePrompt from './components/UpdatePrompt.vue'
import { t, uiLocale } from './lib/i18n.ts'

const app = useApp()
const router = useRouter()
// Screen readers, hyphenation and CJK glyph selection follow the page language.
watchEffect(() => { document.documentElement.lang = uiLocale() })
const disconnectUpdates = useDesktopUpdates().connect()
onUnmounted(disconnectUpdates)
watchEffect(() => configureSfx({ sound: app.settings.sound !== false, volume: app.settings.volume ?? 0.6 }), { flush: 'sync' })

async function retryLoadingState() {
  await app.load()
  if (app.loaded) await router.replace('/')
}
</script>

<template>
  <main v-if="!app.loaded" class="state-recovery">
    <UiCard v-if="app.loadFailed" class="state-error">
      <h1 role="alert">{{ t('Couldn\'t load saved state') }}</h1>
      <UiButton variant="primary" @click="retryLoadingState">{{ t('Try again') }}</UiButton>
    </UiCard>
    <UiSpinner v-else :label="t('Loading…')" />
  </main>
  <template v-else>
    <RouterView :key="$route.fullPath" />
    <Dictation v-if="app.status?.features?.dictation !== false" />
    <GlossaryPopover />
    <UpdatePrompt />
  </template>
</template>

<style scoped>
.state-recovery {
  display: grid;
  min-height: 100dvh;
  place-items: center;
  padding: 1.5rem;
}
.state-error {
  display: grid;
  justify-items: start;
  gap: 1rem;
  padding: 1.5rem;
}
</style>
