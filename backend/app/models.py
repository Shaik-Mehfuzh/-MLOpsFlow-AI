from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String, Text
from .database import Base


def utcnow():
    return datetime.now(timezone.utc)


class DatasetORM(Base):
    __tablename__ = "datasets"
    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False)
    filename = Column(String, nullable=False)
    row_count = Column(Integer, nullable=False)
    col_count = Column(Integer, nullable=False)
    duplicate_count = Column(Integer, nullable=False)
    missing_total = Column(Integer, nullable=False)
    target_column = Column(String, nullable=False)
    problem_type = Column(String, nullable=False)
    columns_json = Column(Text, nullable=False)
    file_path = Column(String, nullable=False)
    created_at = Column(DateTime, default=utcnow)


class ExperimentORM(Base):
    __tablename__ = "experiments"
    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False)
    dataset_id = Column(String, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    mlflow_run_id = Column(String, nullable=False)
    target_column = Column(String, nullable=False)
    problem_type = Column(String, nullable=False)
    status = Column(String, default="Completed")
    duration_ms = Column(Integer, nullable=False)
    created_at = Column(DateTime, default=utcnow)


class ModelORM(Base):
    __tablename__ = "models"
    id = Column(String, primary_key=True, index=True)
    experiment_id = Column(String, ForeignKey("experiments.id", ondelete="CASCADE"), nullable=False)
    dataset_id = Column(String, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    name = Column(String, nullable=False)
    version = Column(Integer, nullable=False)
    algorithm = Column(String, nullable=False)
    status = Column(String, default="Staging")
    metrics_json = Column(Text, nullable=False)
    artifact_path = Column(String, nullable=False)
    created_at = Column(DateTime, default=utcnow)


class PredictionLogORM(Base):
    __tablename__ = "prediction_logs"
    id = Column(String, primary_key=True, index=True)
    model_id = Column(String, ForeignKey("models.id", ondelete="CASCADE"), nullable=False)
    input_json = Column(Text, nullable=False)
    prediction_json = Column(Text, nullable=False)
    actual_value = Column(String, nullable=True)
    latency_ms = Column(Float, nullable=False)
    created_at = Column(DateTime, default=utcnow)
