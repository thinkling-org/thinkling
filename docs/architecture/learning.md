# Learning rules

See the [glossary](../../GLOSSARY.md) for the language used in these rules.

## From learner goal to runnable lesson

1. The learner describes their goal and preferences on Start. The `understand` task drafts a reading for the learner to correct. `plan` and `refinePlan` use that confirmed brief and ask the model to order prerequisites before the tasks that use them. The [learning prompts](../../server/learning-prompts.ts) define those instructions and the JSON schemas for the plan and lesson.
2. The renderer [prepares the study plan](../../src/lib/study-plan.ts). A language plan can explicitly select no project. A project plan stores a validated recipe for a starter, which can be prepared when the learner starts the plan and reused in later lessons. Revision retains completion by matching module and lesson titles and keeps cached content for retained lesson IDs.
3. When a lesson is opened or prefetched, the [app store](../../src/stores/app.ts) chooses the execution mode and sends the lesson focus, relevant completed topics and, for project lessons, starter context. A request is shared for the same lesson in the same plan. If the plan is replaced while a request is running, the old response cannot update the new plan's lesson cache or progress.
4. The renderer [prepares the generated lesson](../../src/lib/generated-lesson.ts) and checks the [lesson sequence](../../src/lib/lesson-flow.ts). A standard guided lesson has 7–9 cards and at least three guided practice tasks. A project-based coding lesson has 4–7 cards and at least two guided coding tasks before an independent code check. Both start with an example. Assessment lessons accept a nonempty sequence of checks on previously taught skills.
5. [Exercise verification](../../src/lib/validate.ts) runs the reference solution and the starter against the generated checks. The solution must pass and the starter must fail. A starter for a browser preview must first compile, then fail an assertion. A mismatch can trigger one model repair followed by another verification. An invalid lesson structure can be regenerated. A runnable exercise whose checks could not be verified remains available with its verification status.

| Learning goal | What the learner sees | End-to-end check |
| --- | --- | --- |
| JavaScript functions | A worked example shows how an expression becomes a return value. Practice and checks use standalone JavaScript with deterministic tests. | [Browser plan and lesson flow](../../tests/e2e/plans.spec.ts) |
| Vue components | A worked example explains a framework mechanism. The code exercise opens actual component files in a prepared project, and the learner can build the preview and verify its behavior. | [Desktop project lesson smoke](../../tests/smoke/vue-lesson.cjs) |

Both scenarios use a fixture response from the model adapter to make the flow reproducible. The language scenario runs the real browser worker, and the project scenario builds the starter and runs its browser checks in Docker and Electron.

After changing the teaching prompts, generate fresh plans with a live provider and read the first worked example before opening the editor. For Vue, check that it explains what the template, script and styles contribute, and that editing the component changes the Chromium preview. For Laravel, follow a request through a route and check its response with the project's local tests. In both paths, the starter should fail a check and the corrected source should pass it.

## Completing a lesson

Completion uses the lesson's status at the end of the session, before progress is updated. Finishing the lesson awards the exercise XP from that session plus a completion bonus.

| Situation | Bonus | Example with 10 exercise XP | What happens to progress |
| --- | --- | --- | --- |
| First completion | 20 XP | 30 XP total | Marks the lesson done, makes the first unfinished lesson current and adds the lesson's flashcards to the deck. |
| Replay | 5 XP | 15 XP total | The lesson stays complete and its flashcards are not added again. |

Both cases count as learning activity for the daily streak. Existing flashcards are deduplicated by their prompt when a lesson adds its cards.

The [completion calculation](../../src/lib/lesson-completion.ts) owns the bonus amounts. The [app store](../../src/stores/app.ts) applies the result to progress and statistics, and the [lesson session](../../src/composables/useLessonSession.ts) shows the same total in the summary. The path buttons display the bonus alone. The intro estimates total XP using the same bonus and the maximum XP estimated for the selected exercises.

The [store tests](../../tests/unit/app-store.test.ts) cover first completion, next-lesson availability and replay. The [browser replay test](../../tests/e2e/interactive-lessons.spec.ts) checks the XP shown in the summary, the persisted XP and the flashcard deck.

## Assessing an answer

| Situation | Feedback and progress |
| --- | --- |
| Guided practice or optional challenge | Shows feedback. Guided practice can be retried or reveal the solution. Neither stage adds XP, a score entry or a mistake flashcard. |
| Knowledge check | The assessment result supplies exercise XP and a score from 0 to 1 for the learning history. A wrong choice or interactive answer can add a mistake flashcard. Open and code feedback can supply a flashcard or weak spot. |
| Legacy warm-up choice | Awards 5 XP for a correct answer or 2 XP for an incorrect answer, without adding a score or flashcard. |
| Skipped check or an open answer marked “I don't know” | Records a zero. For “I don't know”, the reference answer becomes a flashcard when present. An unavailable extension is excluded from scoring and the summary. |
| Code revision | The first assessed attempt contributes its score and XP. Correcting a result that was not yet correct adds 5 XP once. A failed check request leaves that first attempt intact, so retrying the request cannot award first-attempt credit again. |

Choice and interactive results are evaluated locally. Open answers use the model. Project previews use Chromium checks, and container projects use local tests once Thinkling verifies them. The same [project check rule](../../src/lib/project-exercise.ts) drives the exercise button and assessment. Other code exercises use verified tests for guided practice when available, or a model review that also takes available test results into account. [Exercise progress rules](../../src/lib/exercise-assessment.ts) decide what to record. The [assessment session](../../src/composables/useLessonAssessment.ts) applies those decisions and keeps the feedback visible. Exercise XP accumulates for the session and is added to total XP when the lesson is completed.

The lesson summary counts correct knowledge checks for accuracy. It also distinguishes correct checks solved independently from those solved with help. Older exercises without a stage still count toward accuracy under the legacy rules. The [assessment tests](../../tests/unit/lesson-assessment.test.ts) cover practice, assistance and failed requests during code revisions.

## Reviewing flashcards

New flashcards are due immediately. A review starts with up to 30 due cards ordered by due time. Practising the whole deck can also include cards due later.

Each rating updates the card's next review date and adds a score to learning history. `Again` advances the lapse count, awards 1 XP and returns the card to the end of the current queue. `Hard`, `Good` and `Easy` settle the card for this session and award 3 XP. The [review calculation](../../src/lib/srs.ts) makes those decisions. The [app store](../../src/stores/app.ts) saves the next schedule and updates learning progress. The [review session](../../src/composables/useFlashcardReview.ts) updates the queue from the same result. [Scheduling tests](../../tests/unit/srs.test.ts) · [Review E2E](../../tests/e2e/flashcards.spec.ts)
