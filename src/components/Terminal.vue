<script setup lang="ts">
import { t } from '../lib/i18n.ts'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { terminalUrl } from '../lib/sandbox.ts'
import { UiButton } from './ui/index.ts'

const props = defineProps({ wsId: { type: String, required: true }, active: { type: Boolean, default: true } })
const el = ref(null)
const status = ref('connecting') // connecting | open | closed
let term = null
let fit = null
let sock: WebSocket | null = null
let ro = null
const queuedCommands: string[] = []

function send(obj) {
  if (sock?.readyState === 1) sock.send(JSON.stringify(obj))
}

function connect() {
  status.value = 'connecting'
  const connection = new WebSocket(terminalUrl(props.wsId))
  sock = connection
  connection.onopen = () => {
    if (sock !== connection) return
    status.value = 'open'
    doFit()
    for (const command of queuedCommands.splice(0)) send({ t: 'i', d: command })
  }
  connection.onmessage = ({ data }) => {
    if (sock === connection) term.write(typeof data === 'string' ? data : '')
  }
  connection.onclose = () => {
    if (sock !== connection) return
    status.value = 'closed'
    term?.write(t('\r\n\u001b[90m[session ended — click “Reconnect”]\u001b[0m\r\n'))
  }
}

function doFit() {
  if (!fit || !el.value?.offsetParent) return
  try {
    fit.fit()
    send({ t: 'r', c: term.cols, r: term.rows })
  } catch {}
}

/** Run an IDE command as soon as the terminal connection can accept it. */
function run(command: string) {
  const input = `${command}\r`
  if (sock?.readyState === 1) send({ t: 'i', d: input })
  else queuedCommands.push(input)
  term?.focus()
}

onMounted(() => {
  term = new Terminal({
    fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', Consolas, monospace",
    fontSize: 14,
    lineHeight: 1.25,
    cursorBlink: true,
    scrollback: 5000,
    allowProposedApi: false,
    theme: {
      background: '#0B0D0F',
      foreground: '#D5DADE',
      cursor: '#6FE0CA',
      selectionBackground: '#1E4A42',
      black: '#15181B',
      red: '#FF5A6E',
      green: '#3DDC84',
      yellow: '#FFC93C',
      blue: '#82AAFF',
      magenta: '#C4A7FF',
      cyan: '#89DDFF',
      white: '#D5DADE',
      brightBlack: '#6E777E',
      brightRed: '#FF9AA8',
      brightGreen: '#7CF2B0',
      brightYellow: '#FFD27A',
      brightBlue: '#93C5FD',
      brightMagenta: '#D3C9FF',
      brightCyan: '#A5F3FC',
      brightWhite: '#F2F4F5',
    },
  })
  fit = new FitAddon()
  term.loadAddon(fit)
  term.open(el.value)
  term.onData((d) => send({ t: 'i', d }))
  ro = new ResizeObserver(() => doFit())
  ro.observe(el.value)
  connect()
})

watch(
  () => props.active,
  (a) => a && setTimeout(() => (doFit(), term?.focus()), 30),
)

onBeforeUnmount(() => {
  ro?.disconnect()
  const connection = sock
  sock = null
  try {
    connection?.close()
  } catch {}
  term?.dispose()
})

defineExpose({ run })
</script>

<template>
  <div class="term-wrap">
    <div ref="el" class="term" />
    <UiButton v-if="status === 'closed'" size="sm" class="reconnect" @click="term.clear(); connect()">{{ t('Reconnect') }}</UiButton>
  </div>
</template>

<style scoped>
.term-wrap {
  position: relative;
  height: 100%;
  background: #0b0d0f;
}
.term {
  position: absolute;
  inset: 6px 4px 4px 10px;
}
.reconnect {
  position: absolute;
  right: 12px;
  top: 10px;
}
.term :deep(.xterm-viewport) {
  scrollbar-width: thin;
  scrollbar-color: #2c3237 transparent;
}
</style>
