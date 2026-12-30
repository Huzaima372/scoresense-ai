# 🎓 ScoreSense AI — Student Exam Score Prediction (Task 1)

Web app for Task 1: describe a student with 19 factors (study habits, wellbeing, family,
school) and get a predicted exam score that **updates live**. It shows how each factor compares
with a typical student and which realistic changes would help most. Clean React UI with a
**GitHub** button in the header, on the home page and on the About page.

- **Frontend:** React + Vite → **Vercel**
- **Backend:** FastAPI + scikit-learn → **Render** (free plan friendly)
- **Model and data:** trained and included. **It works as soon as it's deployed.**

```
scoresense-ai/
├── backend/
│   ├── app/main.py         /health, /api/meta, /api/predict, /api/model-info
│   ├── app/predictor.py    prediction, per-factor contributions, what-if suggestions
│   ├── app/train.py        python -m app.train  (≈5 s; compares 5 models)
│   ├── data/               StudentPerformanceFactors.csv
│   └── models/             score_model.joblib + model_info.json
├── frontend/               Predict (live), Model and About pages
├── ml/original/            first notebook, script, README and report
└── render.yaml
```

### Try a controlled comparison

Use the [ScoreSense AI project overview](https://aneeqorax.site/work/scoresense-ai/)
to plan a comparison. In the app, keep 18 inputs fixed and change only study hours.
Record both estimates, then reset the form before testing another factor.
The difference describes the model’s response and does not establish cause and effect.

## Results (same 80/20 split as the notebook: 1,322 test students)

| Model | MAE (points) | RMSE | R² | Within ±1 point | 5-fold CV MAE |
|---|---|---|---|---|---|
| Linear regression, one-hot (original setup) | 0.452 | 1.804 | 0.770 | 98.6% | 0.487 |
| Polynomial degree 2 + ridge | 0.563 | 1.847 | 0.759 | 92.4% | 0.620 |
| Gradient boosting | 0.821 | 1.970 | 0.725 | 75.5% | 0.833 |
| Linear regression, ordered levels | 0.446 | 1.800 | 0.771 | 99.0% | 0.483 |
| **Robust linear (Huber), used by the app** | **0.406** | **1.800** | **0.771** | **99.2%** | **0.444** |

**Why R² is "only" 0.77:** 7 of the 1,322 test students scored about 24 points higher than
any of their factors explain. Without them, the model's R² is **0.990** and 99.8% of
predictions are within ±1 point. Those few big misses dominate RMSE and R². The robust
(Huber) fit keeps them from pulling the model.

### What was fixed from the first version

| First version | Now |
|---|---|
| README table: linear RMSE 2.05 / R² 0.74, polynomial 1.89 / 0.75, **"Final choice: Polynomial"** | The notebook itself showed linear 1.80 / 0.770 beats polynomial 1.89 / 0.747. Confirmed above, linear-family model used |
| "Drop Participation" ablation actually dropped `Extracurricular_Activities` | Correct labels; contributions computed per factor |
| README features `StudyHours`, `FamilyIncome` (numeric), `Preparation` don't exist | Real feature names |
| Imputation and scaling fitted on all rows before the split | Done inside a pipeline fitted on training data |
| Low/Medium/High one-hot encoded | Ordered levels 0/1/2 (slightly better, simpler to explain) |
| Only R²/RMSE | MAE in exam points, share within ±1, cross-validation, outlier analysis |

## Deploy

1. **GitHub:** `git init && git add . && git commit -m "ScoreSense AI"`, then push to a new repository.
2. **Render:** <https://dashboard.render.com> → **New → Blueprint** → choose the repo → **Apply**.
   Check `https://scoresense-api.onrender.com/health` → `"model_loaded": true`.
   (Manual: Root Directory `backend`, Build `pip install -r requirements.txt`, Start
   `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, env `PYTHON_VERSION=3.12.8`.)
3. **Vercel:** <https://vercel.com/new> → import the repo → **Root Directory `frontend`** →
   env `VITE_API_URL=https://scoresense-api.onrender.com` and optionally
   `VITE_GITHUB_URL` (the GitHub buttons; default `https://github.com/Huzaima372`) → **Deploy**.
4. On Render set `ALLOWED_ORIGINS=https://your-app.vercel.app`.

> Keep `scikit-learn==1.9.1`, or retrain with `python -m app.train` after changing it.

## API

```bash
curl -X POST https://scoresense-api.onrender.com/api/predict -H "Content-Type: application/json" -d '{
  "Hours_Studied": 20, "Attendance": 80, "Sleep_Hours": 7, "Previous_Scores": 75, "Tutoring_Sessions": 1,
  "Physical_Activity": 3, "Parental_Involvement": "Medium", "Access_to_Resources": "Medium",
  "Motivation_Level": "Medium", "Family_Income": "Low", "Teacher_Quality": "Medium",
  "Parental_Education_Level": "High School", "Distance_from_Home": "Near", "Extracurricular_Activities": "Yes",
  "Internet_Access": "Yes", "School_Type": "Public", "Peer_Influence": "Positive",
  "Learning_Disabilities": "No", "Gender": "Male"}'
```
→ `score`, `low`/`high` (95% of typical students fall within this band), `percentile`,
`contributions` (points vs a typical student) and `suggestions` (ranked gains).

## Run locally
```bash
cd backend && python -m venv venv && source venv/bin/activate && pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
cd frontend && cp .env.example .env && npm install && npm run dev
```

**Note:** an educational dataset with cleaner relationships than real life. Effects are
associations in this data, not proof that a change causes a better score.
