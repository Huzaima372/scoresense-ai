"""Train the exam-score model on Kaggle's Student Performance Factors data.

    python -m app.train          # from backend/ (≈5 s)

Findings that shaped the model:
  * Plain linear relationships fit this data almost perfectly: 99% of test predictions are
    within ±1 point. Polynomial terms and gradient boosting are WORSE (see model_info.json).
  * R² (~0.77) is dragged down by a handful of students (~0.5%) whose scores are ~24 points
    higher than every feature predicts. A robust (Huber) linear model ignores those
    outliers while fitting, which gives the smallest typical error.
  * Low/Medium/High answers are encoded as ordered levels (0, 1, 2).
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import HuberRegressor, LinearRegression, RidgeCV
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, OrdinalEncoder, PolynomialFeatures, StandardScaler

BASE = Path(__file__).resolve().parents[1]
DATA = BASE / "data" / "StudentPerformanceFactors.csv"
MODELS = BASE / "models"
TARGET = "Exam_Score"
SEED = 42

NUMERIC = ["Hours_Studied", "Attendance", "Sleep_Hours", "Previous_Scores", "Tutoring_Sessions", "Physical_Activity"]
ORDINAL = {
    "Parental_Involvement": ["Low", "Medium", "High"],
    "Access_to_Resources": ["Low", "Medium", "High"],
    "Motivation_Level": ["Low", "Medium", "High"],
    "Family_Income": ["Low", "Medium", "High"],
    "Teacher_Quality": ["Low", "Medium", "High"],
    "Parental_Education_Level": ["High School", "College", "Postgraduate"],
    "Distance_from_Home": ["Near", "Moderate", "Far"],
}
NOMINAL = {
    "Extracurricular_Activities": ["No", "Yes"], "Internet_Access": ["No", "Yes"],
    "School_Type": ["Public", "Private"], "Peer_Influence": ["Negative", "Neutral", "Positive"],
    "Learning_Disabilities": ["No", "Yes"], "Gender": ["Male", "Female"],
}
FEATURES = NUMERIC + list(ORDINAL) + list(NOMINAL)


def preprocessor(onehot_levels: bool = False) -> ColumnTransformer:
    levels = (Pipeline([("imp", SimpleImputer(strategy="most_frequent")), ("enc", OneHotEncoder(drop="first"))])
              if onehot_levels else
              Pipeline([("imp", SimpleImputer(strategy="most_frequent")),
                        ("enc", OrdinalEncoder(categories=list(ORDINAL.values()))), ("sc", StandardScaler())]))
    return ColumnTransformer([
        ("num", Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())]), NUMERIC),
        ("ord", levels, list(ORDINAL)),
        ("nom", Pipeline([("imp", SimpleImputer(strategy="most_frequent")),
                          ("enc", OneHotEncoder(categories=list(NOMINAL.values()), drop="first"))]), list(NOMINAL)),
    ])


CANDIDATES = {
    "linear_onehot": ("Linear regression (original notebook setup)", lambda: Pipeline([("p", preprocessor(True)), ("m", LinearRegression())])),
    "polynomial": ("Polynomial (degree 2) + ridge", lambda: Pipeline([("p", preprocessor()), ("poly", PolynomialFeatures(2, include_bias=False)),
                                                                       ("m", RidgeCV(alphas=np.logspace(-2, 3, 20)))])),
    "boosting": ("Gradient boosting", lambda: Pipeline([("p", preprocessor()), ("m", HistGradientBoostingRegressor(random_state=SEED))])),
    "linear": ("Linear regression (ordered levels)", lambda: Pipeline([("p", preprocessor()), ("m", LinearRegression())])),
    "huber": ("Robust linear regression (Huber)", lambda: Pipeline([("p", preprocessor()), ("m", HuberRegressor(max_iter=2000))])),
}


def scores(y, p) -> dict:
    err = np.abs(np.asarray(y) - p)
    return {
        "mae": round(float(mean_absolute_error(y, p)), 3),
        "rmse": round(float(np.sqrt(mean_squared_error(y, p))), 3),
        "r2": round(float(r2_score(y, p)), 4),
        "within_1": round(float((err <= 1).mean()), 4),
        "within_2": round(float((err <= 2).mean()), 4),
        "median_abs_error": round(float(np.median(err)), 3),
    }


def train() -> dict:
    t0 = time.time()
    df = pd.read_csv(DATA)
    X, y = df[FEATURES], df[TARGET].astype(float)
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, random_state=SEED)  # same split as the notebook

    results, preds = {}, {}
    for key, (name, make) in CANDIDATES.items():
        m = make().fit(X_tr, y_tr)
        preds[key] = m.predict(X_te)
        cv = cross_val_score(make(), X, y, cv=KFold(5, shuffle=True, random_state=SEED), scoring="neg_mean_absolute_error")
        results[key] = {"name": name, "test": scores(y_te, preds[key]), "cv_mae": round(float(-cv.mean()), 3)}

    err = np.abs(y_te.to_numpy() - preds["huber"])
    anomalies = err > 3
    results["huber"]["test_without_anomalies"] = scores(y_te[~anomalies], preds["huber"][~anomalies])
    q90 = float(np.quantile(err[~anomalies], 0.95))  # 95% of normal students are within ±q90 points

    final = CANDIDATES["huber"][1]().fit(X, y)
    MODELS.mkdir(parents=True, exist_ok=True)
    joblib.dump(final, MODELS / "score_model.joblib")

    # "typical student" = most common answer / median, used for what-if and contributions
    typical = {c: (float(df[c].median()) if c in NUMERIC else df[c].mode().iat[0]) for c in FEATURES}
    ranges = {c: {"min": int(df[c].min()), "max": int(df[c].max())} for c in NUMERIC}
    info = {
        "model": "huber", "models": results, "interval_points": round(q90, 2),
        "anomalies": {"count_test": int(anomalies.sum()), "test_size": int(len(y_te)),
                      "mean_extra_points": round(float((y_te.to_numpy() - preds["huber"])[anomalies].mean()), 1)},
        "typical": typical, "ranges": ranges, "ordinal": ORDINAL, "nominal": NOMINAL, "numeric": NUMERIC,
        "dataset": {"rows": int(len(df)), "missing": {k: int(v) for k, v in df.isna().sum().items() if v},
                    "score_mean": round(float(y.mean()), 2), "score_std": round(float(y.std()), 2),
                    "score_min": int(y.min()), "score_max": int(y.max()), "source": "Kaggle: Student Performance Factors"},
        "original_notebook": {"linear": {"rmse": 1.804, "r2": 0.7696}, "polynomial": {"rmse": 1.891, "r2": 0.7471},
                              "readme_claimed": {"linear": {"rmse": 2.05, "r2": 0.74}, "polynomial": {"rmse": 1.89, "r2": 0.75}}},
        "score_percentiles": [round(float(v), 2) for v in np.percentile(y, np.arange(101))],
        "sklearn_version": sklearn.__version__,
        "trained_at": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()),
        "trained_in_seconds": round(time.time() - t0, 1),
    }
    (MODELS / "model_info.json").write_text(json.dumps(info, indent=2))
    for k, r in results.items():
        print(f"{r['name']:46s} MAE {r['test']['mae']:.3f}  RMSE {r['test']['rmse']:.3f}  R2 {r['test']['r2']:.4f}  ±1pt {r['test']['within_1']:.3f}  CV MAE {r['cv_mae']:.3f}")
    print("Huber without the", int(anomalies.sum()), "anomalous students:", results["huber"]["test_without_anomalies"], "| 95% band ±", round(q90, 2))
    return info


if __name__ == "__main__":
    train()
