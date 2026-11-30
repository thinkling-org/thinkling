// Python files baked into the machine learning sandbox image (/opt/thinkling, on PYTHONPATH).
// IDE runs set THINKLING_OUT to a dedicated run directory. Manual runs fall back to .thinkling/.

/** `import thinkling`: training curves, final scores and tables for the IDE. */
export const THINKLING_PY = `"""Thinkling helpers for machine learning lessons.

thinkling.log(epoch=3, loss=0.41, val_loss=0.47)  -> one point of the Training tab
thinkling.log_model(model)                        -> training curve of a fitted scikit-learn model
thinkling.report(r2=0.87, mae=31000)              -> score cards above the charts
thinkling.show(df.head(8), "housing")             -> table in the Data tab
plt.show()                                        -> figure in the Charts tab
"""
import json
import math
import os

__all__ = ["log", "log_model", "report", "show"]


def _dir(*parts):
    path = os.path.join(os.environ.get("THINKLING_OUT") or os.path.join(os.getcwd(), ".thinkling"), *parts)
    os.makedirs(path, exist_ok=True)
    return path


def _number(value):
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def _numbers(values):
    return {str(k): n for k, v in values.items() if (n := _number(v)) is not None}


def _append(name, row):
    with open(os.path.join(_dir(), name), "a", encoding="utf-8") as f:
        f.write(json.dumps(row) + "\\n")


def log(**values):
    """Record one row of the training curve, e.g. log(epoch=3, loss=0.41, val_loss=0.47)."""
    row = _numbers(values)
    if row:
        _append("training.jsonl", row)


def log_model(model):
    """Record the training curve of a fitted scikit-learn model that has loss_curve_ (e.g. MLPRegressor)."""
    losses = list(getattr(model, "loss_curve_", None) or [])
    scores = list(getattr(model, "validation_scores_", None) or [])
    for i, loss in enumerate(losses):
        row = {"epoch": i + 1, "loss": loss}
        if i < len(scores) and scores[i] is not None:
            row["val_score"] = scores[i]
        log(**row)


def report(**scores):
    """Record final scores, shown as cards, e.g. report(r2=0.87, mae=31000)."""
    row = _numbers(scores)
    if row:
        _append("metrics.jsonl", row)


def show(table, name=None, rows=50):
    """Show a pandas DataFrame or Series in the Data tab (first rows only) and print it."""
    import pandas as pd

    frame = table.to_frame() if isinstance(table, pd.Series) else pd.DataFrame(table)
    head = frame.head(rows)
    folder = _dir("tables")
    index = len(os.listdir(folder)) + 1
    label = str(name or f"table {index}")
    safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in label)[:40]
    head.to_csv(os.path.join(folder, f"{index:02d}-{safe}.csv"), index=not isinstance(frame.index, pd.RangeIndex))
    print(head.to_string(max_rows=20))
`

/** MPLBACKEND=module://thinkling_backend: plt.show() and the end of the script save open figures as PNG. */
export const THINKLING_BACKEND_PY = `"""Matplotlib backend that saves shown figures for the Charts tab instead of opening windows."""
import atexit
import os

from matplotlib._pylab_helpers import Gcf
from matplotlib.backend_bases import FigureManagerBase, _Backend
from matplotlib.backends.backend_agg import FigureCanvasAgg

MAX_FIGURES = 12


def _save_all():
    managers = Gcf.get_all_fig_managers()
    if not managers:
        return
    import thinkling

    folder = thinkling._dir("figures")
    for manager in managers:
        index = len(os.listdir(folder)) + 1
        if index > MAX_FIGURES:
            break
        manager.canvas.figure.savefig(os.path.join(folder, f"{index:02d}.png"), dpi=96, bbox_inches="tight", facecolor="white")
    Gcf.destroy_all()


atexit.register(_save_all)


@_Backend.export
class _BackendThinkling(_Backend):
    FigureCanvas = FigureCanvasAgg
    FigureManager = FigureManagerBase

    @staticmethod
    def show(*args, **kwargs):
        _save_all()
`
