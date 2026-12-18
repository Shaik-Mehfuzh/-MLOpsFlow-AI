import os
import time
import joblib
import mlflow
import numpy as np
import pandas as pd
from scipy.stats import ks_2samp
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingClassifier, GradientBoostingRegressor, RandomForestClassifier, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import accuracy_score, f1_score, mean_absolute_error, mean_squared_error, r2_score, roc_auc_score
from sklearn.model_selection import StratifiedKFold, KFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor

try:
    from xgboost import XGBClassifier, XGBRegressor
    HAS_XGBOOST = True
except ImportError:
    HAS_XGBOOST = False

MLFLOW_TRACKING_URI = os.getenv("MLFLOW_TRACKING_URI", "sqlite:///./data/mlflow.db")
mlflow.set_tracking_uri(MLFLOW_TRACKING_URI)


def profile_dataframe(df: pd.DataFrame) -> dict:
    duplicate_count = int(df.duplicated().sum())
    missing_total = int(df.isna().sum().sum())
    columns = []
    for col in df.columns:
        series = df[col]
        is_num = pd.api.types.is_numeric_dtype(series)
        missing_count = int(series.isna().sum())
        info = {
            "name": col,
            "inferredType": "numerical" if is_num else "categorical",
            "missingCount": missing_count,
            "missingPct": round((missing_count / max(1, len(df))) * 100, 2),
            "uniqueCount": int(series.nunique(dropna=True)),
        }
        if is_num and series.dropna().size > 0:
            info.update({
                "mean": round(float(series.mean()), 4),
                "std": round(float(series.std(ddof=0)), 4),
                "min": round(float(series.min()), 4),
                "max": round(float(series.max()), 4),
                "median": round(float(series.median()), 4),
            })
        columns.append(info)

    suggested_target = df.columns[-1]
    target_is_num = pd.api.types.is_numeric_dtype(df[suggested_target])
    problem_type = "regression" if (target_is_num and df[suggested_target].nunique() > 10) else "classification"

    return {
        "row_count": int(len(df)),
        "col_count": int(len(df.columns)),
        "duplicate_count": duplicate_count,
        "missing_total": missing_total,
        "columns": columns,
        "suggested_target": str(suggested_target),
        "problem_type": problem_type,
    }


def build_preprocessor(X: pd.DataFrame) -> ColumnTransformer:
    num_cols = X.select_dtypes(include=[np.number]).columns.tolist()
    cat_cols = [c for c in X.columns if c not in num_cols]

    transformers = []
    if num_cols:
        transformers.append(
            ("num", Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())]), num_cols)
        )
    if cat_cols:
        transformers.append(
            (
                "cat",
                Pipeline([
                    ("imputer", SimpleImputer(strategy="most_frequent")),
                    ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
                ]),
                cat_cols,
            )
        )
    return ColumnTransformer(transformers=transformers)


def train_and_track(
    df: pd.DataFrame,
    target_column: str,
    problem_type: str,
    algorithms: list[str],
    experiment_name: str,
    artifact_dir: str,
    test_size: float = 0.2,
    cv_folds: int = 3,
) -> list[dict]:
    df_clean = df.dropna(subset=[target_column]).copy()
    X = df_clean.drop(columns=[target_column])
    y = df_clean[target_column]

    stratify = y if problem_type == "classification" and y.nunique() > 1 and y.value_counts().min() >= 2 else None
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=test_size, random_state=42, stratify=stratify)

    candidates = {}
    if problem_type == "classification":
        candidates = {
            "logistic_regression": LogisticRegression(max_iter=500),
            "decision_tree": DecisionTreeClassifier(max_depth=6, random_state=42),
            "random_forest": RandomForestClassifier(n_estimators=100, max_depth=8, random_state=42),
            "gradient_boosting": GradientBoostingClassifier(random_state=42),
        }
        if HAS_XGBOOST:
            candidates["xgboost"] = XGBClassifier(eval_metric="logloss", random_state=42)
        cv = StratifiedKFold(n_splits=cv_folds, shuffle=True, random_state=42)
        scoring = "f1_weighted"
    else:
        candidates = {
            "ridge_regression": Ridge(alpha=1.0),
            "decision_tree_reg": DecisionTreeRegressor(max_depth=6, random_state=42),
            "random_forest_reg": RandomForestRegressor(n_estimators=100, max_depth=8, random_state=42),
            "gradient_boosting_reg": GradientBoostingRegressor(random_state=42),
        }
        if HAS_XGBOOST:
            candidates["xgboost_reg"] = XGBRegressor(random_state=42)
        cv = KFold(n_splits=cv_folds, shuffle=True, random_state=42)
        scoring = "r2"

    mlflow.set_experiment(experiment_name)
    os.makedirs(artifact_dir, exist_ok=True)
    results = []

    for algo_id in algorithms:
        if algo_id not in candidates:
            continue
        t0 = time.perf_counter()
        pipe = Pipeline([("preprocessor", build_preprocessor(X_train)), ("model", candidates[algo_id])])

        with mlflow.start_run(run_name=algo_id) as run:
            cv_scores = cross_val_score(pipe, X_train, y_train, cv=cv, scoring=scoring)
            pipe.fit(X_train, y_train)
            preds = pipe.predict(X_test)

            if problem_type == "classification":
                metrics = {
                    "accuracy": round(float(accuracy_score(y_test, preds)), 4),
                    "f1Score": round(float(f1_score(y_test, preds, average="weighted")), 4),
                    "cvMean": round(float(cv_scores.mean()), 4),
                    "cvStd": round(float(cv_scores.std()), 4),
                }
                if hasattr(pipe, "predict_proba") and y.nunique() == 2:
                    probs = pipe.predict_proba(X_test)[:, 1]
                    metrics["rocAuc"] = round(float(roc_auc_score(y_test, probs)), 4)
            else:
                metrics = {
                    "r2": round(float(r2_score(y_test, preds)), 4),
                    "rmse": round(float(np.sqrt(mean_squared_error(y_test, preds))), 4),
                    "mae": round(float(mean_absolute_error(y_test, preds)), 4),
                    "cvMean": round(float(cv_scores.mean()), 4),
                    "cvStd": round(float(cv_scores.std()), 4),
                }

            mlflow.log_params({"algorithm": algo_id, "test_size": test_size, "cv_folds": cv_folds})
            mlflow.log_metrics({k: v for k, v in metrics.items() if isinstance(v, (int, float))})

            artifact_path = os.path.join(artifact_dir, f"{run.info.run_id}_{algo_id}.joblib")
            joblib.dump(pipe, artifact_path)

            results.append({
                "algorithm": algo_id,
                "mlflow_run_id": run.info.run_id,
                "metrics": metrics,
                "artifact_path": artifact_path,
                "training_time_ms": int((time.perf_counter() - t0) * 1000),
            })

    return results


def detect_numerical_drift(reference: pd.Series, current: pd.Series, p_threshold: float = 0.05) -> dict:
    ref_clean = reference.dropna().astype(float)
    cur_clean = current.dropna().astype(float)
    if len(ref_clean) < 5 or len(cur_clean) < 5:
        return {"drift_detected": False, "p_value": 1.0, "ks_stat": 0.0}
    stat, p_val = ks_2samp(ref_clean, cur_clean)
    return {
        "drift_detected": bool(p_val < p_threshold),
        "p_value": round(float(p_val), 5),
        "ks_stat": round(float(stat), 4),
    }
