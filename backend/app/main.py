"""ScoreSense AI — FastAPI service that predicts a student's exam score and explains it."""
from __future__ import annotations

import json
import logging
import os
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .predictor import Predictor

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
ORIGINS = [o.strip().rstrip("/") for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]

app = FastAPI(title="ScoreSense AI API", version="1.0.0", description="Student exam score prediction (educational).")
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_origin_regex=os.getenv("ALLOWED_ORIGIN_REGEX") or None,
                   allow_credentials=False, allow_methods=["GET", "POST", "OPTIONS"], allow_headers=["*"])
predictor = Predictor()


@app.on_event("startup")
def startup() -> None:
    predictor.load()


LMH = Literal["Low", "Medium", "High"]
YN = Literal["No", "Yes"]


class Student(BaseModel):
    Hours_Studied: int = Field(ge=0, le=60)
    Attendance: int = Field(ge=0, le=100)
    Sleep_Hours: int = Field(ge=3, le=12)
    Previous_Scores: int = Field(ge=0, le=100)
    Tutoring_Sessions: int = Field(ge=0, le=10)
    Physical_Activity: int = Field(ge=0, le=10)
    Parental_Involvement: LMH
    Access_to_Resources: LMH
    Motivation_Level: LMH
    Family_Income: LMH
    Teacher_Quality: LMH
    Parental_Education_Level: Literal["High School", "College", "Postgraduate"]
    Distance_from_Home: Literal["Near", "Moderate", "Far"]
    Extracurricular_Activities: YN
    Internet_Access: YN
    School_Type: Literal["Public", "Private"]
    Peer_Influence: Literal["Negative", "Neutral", "Positive"]
    Learning_Disabilities: YN
    Gender: Literal["Male", "Female"]


def require_ready() -> None:
    if not predictor.ready:
        raise HTTPException(status_code=503, detail=predictor.error or "Model not available.")


@app.get("/")
def root():
    return {"name": "ScoreSense AI API", "docs": "/docs", "health": "/health"}


@app.get("/health")
@app.get("/api/health")
def health():
    return {"status": "ok", "model_loaded": predictor.ready, "error": predictor.error}


@app.get("/api/meta")
def meta():
    require_ready()
    return predictor.meta()


@app.get("/api/model-info")
def model_info():
    require_ready()
    info = json.loads(json.dumps(predictor.info))
    info.pop("score_percentiles", None)
    return info


@app.post("/api/predict")
def predict(student: Student):
    require_ready()
    return predictor.predict(student.model_dump())
