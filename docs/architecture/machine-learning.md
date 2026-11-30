# Machine learning domain

Verified on Docker Desktop with a logistic regression model, including figures, training logs, scores and tables from concurrent runs.

A plan has a `domain`: `programming` (the default, also for plans made before domains existed) or `machine-learning`. The planner picks it; the domain decides the sandbox image and adds teaching rules to the lesson prompt. `src/lib/plan-domains.ts` maps a plan to its sandbox image (`sandboxEnvironment`).

## Sandbox image `python-ml`

Defined in `server/sandbox.ts` next to the other `ENVS`: `python:3.12-slim` with numpy 2.1, pandas 2.2, scikit-learn 1.5 and matplotlib 3.9, 2 GB of memory. It is built on the first ML lesson (about 1 GB), while the build still has network access; containers have none, so lessons must not download data.

Code exercises of an ML plan carry `environment: "python-ml"`, while `codeLanguage` stays `python` for the editor. Validation, the IDE and the tutor use the environment for Docker and the language for everything else.

The image ships two Python files from `server/ml-helpers.ts` in `/opt/thinkling` (on `PYTHONPATH`):

| Python | Shows up in |
|---|---|
| `plt.show()` (backend `module://thinkling_backend`, also at exit) | Charts tab, PNG per figure |
| `thinkling.report(r2=…, mae=…)` | score cards in the Charts tab |
| `thinkling.log(epoch=…, loss=…, val_loss=…)`, `thinkling.log_model(model)` | Training tab, one chart per value, overfitting warning |
| `thinkling.show(df, "name")` | Data tab, next to the CSV files in the workspace |

For an IDE script run, the server sets `THINKLING_OUT` to a unique directory inside the container. It reads bounded regular files from the directory's archive through Docker and removes the directory after collection. The API returns `artifacts` (`RunArtifacts` in `src/domain.ts`). Manual terminal runs can write to the hidden `.thinkling/` folder in the workspace. Without `thinkling.log`, the Training tab reads scikit-learn's verbose output (`Iteration N, loss = X`).

## IDE

`SandboxIDE.vue` shows the **Run <main file>** button and Output, Charts, Training and Data tabs when the sandbox environment declares a script command. The Data tab parses CSV files in the browser and shows a preview, column statistics with a histogram, and a correlation matrix for up to 32 numeric columns.

## Blocks

Three built-in blocks, each a visualization and an auto-graded exercise (API 1.1):

| Block | The learner | Exercise grades |
|---|---|---|
| `decision-boundary` | rotates and shifts a linear boundary between two classes | accuracy ≥ `targetAccuracy`; targets no line reaches are rejected |
| `gradient-descent` | sets η, steps down a quadratic loss, predicts each step | `goal`: converge within `maxSteps`, oscillate, or diverge |
| `confusion-matrix` | moves a decision threshold over model scores | `minRecall` and `minPrecision`; impossible requirements are rejected |

`linear-regression` (already built in) covers fitting a line and MSE. In exercise mode every block starts its controls at a value that does not already meet the goal.
