import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import tar from 'tar-stream'
import { readProjectAssets } from '../../server/project-assets.ts'
import { projectImage, readProjectStarter } from '../../server/project-runtime.ts'
import type { ProjectRecipe } from '../../src/lib/project-recipe.ts'

function archive(files: [string, string | Buffer][]) {
  const pack = tar.pack()
  for (const [name, content] of files) pack.entry({ name }, content)
  pack.finalize()
  return Readable.from(pack)
}

describe('prepared project images', () => {
  it('uses the starter and build settings from the recipe', () => {
    const recipe: ProjectRecipe = {
      toolchain: 'npm', initializer: 'vite', version: 'latest',
      options: ['--template', 'svelte-ts', '--no-interactive'], buildScript: 'build', outputDirectory: 'dist',
    }
    const image = projectImage(recipe, 'USER 1000', 'project-svelte')

    expect(image.starterManifest).toBe('package.json')
    expect(image.preview).toEqual({ command: 'npm run build', outputDirectory: 'dist' })
    expect(image.dockerfile).toContain('"vite@latest","thinkling-starter","--","--template","svelte-ts","--no-interactive"')
    expect(image.dockerfile).toContain('"install","--ignore-scripts"')
  })

  it('puts Composer dependencies in the workspace image and preserves pinned starter versions', () => {
    const recipe: ProjectRecipe = {
      toolchain: 'composer', initializer: 'laravel/laravel', version: '13.0.0',
      options: [], buildScript: '', outputDirectory: '',
    }
    const image = projectImage(recipe, '', 'project-laravel')

    expect(image.starterManifest).toBe('composer.json')
    expect(image.dependencyDirectory).toBe('vendor')
    expect(image.dockerfile).toContain('"laravel/laravel","/opt/thinkling-starter","13.0.0"')
    const latest = projectImage({ ...recipe, version: 'latest' }, '', 'project-laravel')
    expect(latest.dockerfile).toContain('"laravel/laravel","/opt/thinkling-starter"]')
  })

  it('keeps starter text while ignoring dependencies, binary data and case collisions', async () => {
    const starter = await readProjectStarter(archive([
      ['./thinkling-starter/package.json', '{}'],
      ['thinkling-starter/src/App.vue', '<template>Book</template>'],
      ['thinkling-starter/src/app.vue', 'different file'],
      ['thinkling-starter/node_modules/library/index.js', 'dependency'],
      ['thinkling-starter/assets/invalid.txt', Buffer.from([255, 254])],
      ['thinkling-starter/assets/icon.png', Buffer.from([0, 1, 2])],
      ['other/package.json', 'outside the starter'],
    ]))

    expect(starter).toEqual([
      { path: 'package.json', content: '{}' },
      { path: 'src/App.vue', content: '<template>Book</template>' },
    ])
  })

  it('rejects starter archives above the size limit even when draining a skipped file', async () => {
    const oversized = archive([['thinkling-starter/assets/large.png', Buffer.alloc(3_000_001)]])
    await expect(readProjectStarter(oversized)).rejects.toThrow('The project starter exceeds 3 MB.')
  })
})

describe('project preview assets', () => {
  it('keeps supported files from the build directory with their content types', async () => {
    const pixels = Buffer.from([137, 80, 78, 71])
    const files = await readProjectAssets(archive([
      ['./dist/index.html', '<h1>Books</h1>'],
      ['dist/index.html', 'duplicate'],
      ['dist/assets/cover.png', pixels],
      ['dist/assets/app.css', 'h1 { color: teal }'],
      ['dist/.hidden.html', 'hidden'],
      ['dist/report.txt', 'unsupported asset'],
      ['other/index.html', 'outside the build'],
    ]), 'dist')

    expect(files).toEqual([
      { path: 'index.html', mime: 'text/html; charset=utf-8', content: Buffer.from('<h1>Books</h1>') },
      { path: 'assets/cover.png', mime: 'image/png', content: pixels },
      { path: 'assets/app.css', mime: 'text/css; charset=utf-8', content: Buffer.from('h1 { color: teal }') },
    ])
  })

  it('rejects a preview build that exceeds the archive limit', async () => {
    const oversized = archive([['dist/assets/video.gif', Buffer.alloc(16_000_001)]])
    await expect(readProjectAssets(oversized, 'dist')).rejects.toThrow('Project build output exceeds 16 MB')
  })
})
