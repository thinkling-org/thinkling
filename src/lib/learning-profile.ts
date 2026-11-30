import type { LearningStyle } from '../domain.ts'

/** Start-screen templates. Parts in [brackets] are for the learner to fill in. */
export const LEARNING_TEMPLATES = [
  {
    label: 'Interview preparation',
    text: 'I have an interview [when] for a [which] role. I work with [technologies]. I want to review [topics] and get an interview-style question at the end of each topic.',
  },
  {
    label: 'New language',
    text: 'I know [the language I use] well. I want to learn [the new language] well enough to write [what I want to build] in it. Compare it with what I already know.',
  },
  {
    label: 'Algorithms',
    text: 'I want to get better at algorithm problems. I struggle most with [e.g. graphs, dynamic programming]. Write the tasks in [language].',
  },
  {
    label: 'System design',
    text: 'I want to design systems at a [mid/senior] level. I am interested in [caching, queues, scaling]. I prefer simulations to theory.',
  },
  {
    label: 'Machine learning',
    text: 'I program in [language], but I only know machine learning by name. I want to understand [regression, classification, neural networks] and then train my own model on real data.',
  },
]

/** A template the learner has not finished filling in. */
export const hasPlaceholders = (text: string) => /\[[^\]\n]{1,60}\]/.test(text)

export const DAILY_MINUTE_OPTIONS = [15, 30, 45, 60]
export const LEARNING_STYLES: readonly { id: LearningStyle; label: string }[] = [
  { id: 'code', label: 'More code' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'theory', label: 'More theory' },
]
