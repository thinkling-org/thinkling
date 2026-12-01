interface Window {
  thinklingUpdates?: import('./lib/desktop-updates.ts').DesktopUpdates
  thinklingProjectPreview?: import('./lib/project-preview.ts').DesktopProjectPreview
  webkitAudioContext?: typeof AudioContext
  flushThinklingSave?: () => Promise<unknown>
}
