"""Exam-score predictions, per-factor contributions and what-if suggestions."""
from __future__ import annotations

import bisect
import json
from pathlib import Path

import joblib
import pandas as pd

MODELS = Path(__file__).resolve().parents[1] / "models"

LABELS = {
    "Hours_Studied": "Hours studied per week", "Attendance": "Attendance (%)", "Sleep_Hours": "Sleep per night (h)",
    "Previous_Scores": "Previous exam score", "Tutoring_Sessions": "Tutoring sessions per month",
    "Physical_Activity": "Physical activity (h/week)", "Parental_Involvement": "Parental involvement",
    "Access_to_Resources": "Access to resources", "Motivation_Level": "Motivation", "Family_Income": "Family income",
    "Teacher_Quality": "Teacher quality", "Parental_Education_Level": "Parents' education", "Distance_from_Home": "Distance from home",
    "Extracurricular_Activities": "Extracurricular activities", "Internet_Access": "Internet access", "School_Type": "School type",
    "Peer_Influence": "Peer influence", "Learning_Disabilities": "Learning disabilities", "Gender": "Gender",
}
# Things a student (or school/family) can change, with a realistic step, for suggestions.
ACTIONS = [
    ("Hours_Studied", +5, "Study 5 more hours per week"),
    ("Attendance", +10, "Attend 10% more classes"),
    ("Tutoring_Sessions", +2, "Add 2 tutoring sessions per month"),
    ("Sleep_Hours", +1, "Sleep 1 more hour"),
    ("Physical_Activity", +1, "1 more hour of exercise per week"),
    ("Motivation_Level", "up", "Raise motivation one level"),
    ("Parental_Involvement", "up", "More parental involvement"),
    ("Access_to_Resources", "up", "Better access to resources"),
    ("Extracurricular_Activities", "Yes", "Join an extracurricular activity"),
    ("Internet_Access", "Yes", "Get internet access"),
]


class Predictor:
    def __init__(self, model_dir: Path = MODELS) -> None:
        self.dir = model_dir
        self.model = None
        self.info: dict = {}
        self.error: str | None = None

    @property
    def ready(self) -> bool:
        return self.model is not None

    def load(self) -> None:
        try:
            self.info = json.loads((self.dir / "model_info.json").read_text())
            self.model = joblib.load(self.dir / "score_model.joblib")
        except FileNotFoundError:
            self.error = "Model files missing. Run `python -m app.train` in backend/."
        except Exception as exc:
            self.error = f"Could not load the model: {exc}"

    def _frame(self, rows: list[dict]) -> pd.DataFrame:
        feats = self.info["numeric"] + list(self.info["ordinal"]) + list(self.info["nominal"])
        return pd.DataFrame(rows)[feats]

    def _score(self, rows: list[dict]) -> list[float]:
        return [float(v) for v in self.model.predict(self._frame(rows))]

    def _step(self, student: dict, field: str, change):
        new = dict(student)
        if field in self.info["numeric"]:
            r = self.info["ranges"][field]
            new[field] = min(max(student[field] + change, r["min"]), max(r["max"], student[field] + change if field == "Hours_Studied" else r["max"]))
            if field == "Attendance":
                new[field] = min(new[field], 100)
        elif field in self.info["ordinal"]:
            levels = self.info["ordinal"][field]
            i = levels.index(student[field])
            if i == len(levels) - 1:
                return None
            new[field] = levels[i + 1]
        else:
            new[field] = change
        return None if new == student else new

    def predict(self, student: dict) -> dict:
        typical = self.info["typical"]
        feats = list(student)
        variants = [student] + [{**student, f: typical[f]} for f in feats]
        actions = [(label, self._step(student, f, ch)) for f, ch, label in ACTIONS]
        actions = [(label, s) for label, s in actions if s]
        scores = self._score(variants + [s for _, s in actions] + [typical])
        score, rest = scores[0], scores[1:]
        per_feature, action_scores, typical_score = rest[: len(feats)], rest[len(feats): -1], rest[-1]

        contributions = sorted(
            ({"field": f, "label": LABELS.get(f, f), "value": student[f], "typical": typical[f],
              "points": round(score - s, 2)} for f, s in zip(feats, per_feature)),
            key=lambda c: -abs(c["points"]))
        suggestions = sorted(({"action": label, "gain": round(s - score, 2)} for (label, _), s in zip(actions, action_scores)),
                             key=lambda a: -a["gain"])
        pct = self.info["score_percentiles"]
        band = self.info["interval_points"]
        shown = min(max(score, 0), 100)
        return {
            "score": round(shown, 1),
            "low": round(max(shown - band, 0), 1), "high": round(min(shown + band, 100), 1),
            "percentile": int(bisect.bisect_left(pct, score)),
            "typical_score": round(typical_score, 1),
            "contributions": [c for c in contributions if abs(c["points"]) >= 0.05][:10],
            "suggestions": [s for s in suggestions if s["gain"] >= 0.05][:5],
            "model_name": self.info["models"][self.info["model"]]["name"],
        }

    def meta(self) -> dict:
        i = self.info
        return {"numeric": i["numeric"], "ordinal": i["ordinal"], "nominal": i["nominal"], "ranges": i["ranges"],
                "typical": i["typical"], "labels": LABELS}
