"""Day-ahead population and historical benchmarks. Run after prepare.py."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
from download import FILES
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

SPLITS = {
    "precon": (
        list(range(1, 7)),
        list(range(7, 21)),
        list(range(21, 32)),
        "2019-02-01",
        "2019-04-01",
    ),
    "karachi": ([31, 32, 33, 34], [35], [36], "2024-07-01", "2024-09-01"),
}


def features(slot, month, weekend):
    hour = 2 * np.pi * slot / 48
    season = 2 * np.pi * (month - 1) / 12
    return np.column_stack(
        [
            np.sin(hour),
            np.cos(hour),
            np.sin(2 * hour),
            np.cos(2 * hour),
            np.sin(season),
            np.cos(season),
            weekend,
        ]
    )


def metrics(actual, estimate):
    error = estimate - actual
    truth = actual.reshape(-1, 48)
    predicted = estimate.reshape(-1, 48)
    return {
        "mae_kw": np.abs(error).mean(),
        "rmse_kw": np.sqrt(np.mean(error**2)),
        "wape": np.abs(error).sum() / actual.sum() if actual.sum() else None,
        "daily_mae_kwh": np.abs(predicted.sum(axis=1) - truth.sum(axis=1)).mean() / 2,
        "peak_mae_kw": np.abs(predicted.max(axis=1) - truth.max(axis=1)).mean(),
    }


def split(frame, dataset):
    train, valid, test, first, second = SPLITS[dataset]
    days = frame.time.dt.strftime("%Y-%m-%d")
    masks = [
        frame.house.isin(train) & (days < first),
        frame.house.isin(valid) & (days >= first) & (days < second),
        frame.house.isin(test) & (days >= second),
    ]
    previous = None
    seen = set()
    for mask in masks:
        part = frame[mask]
        assert len(part) and not seen.intersection(part.house)
        assert previous is None or previous < part.time.min()
        assert part.groupby(["house", part.time.dt.date]).size().eq(48).all()
        previous = part.time.max()
        seen.update(part.house)
    return [mask.to_numpy() for mask in masks]


def score(frame, prediction, mask):
    return metrics(frame.kw.to_numpy()[mask], prediction[mask])


def benchmark(root, dataset):
    out = root / dataset
    f = pd.read_csv(out / "profiles.csv", parse_dates=["time"]).sort_values(
        ["house", "time"]
    )
    f = f.reset_index(drop=True)
    train, valid, test = split(f, dataset)
    slot = (f.time.dt.hour * 2 + f.time.dt.minute // 30).to_numpy()
    month = f.time.dt.month.to_numpy()
    weekend = (f.time.dt.weekday >= 5).astype(int).to_numpy()
    x = features(slot, month, weekend)
    y = f.kw.to_numpy()
    # Each production feature has a finite domain. Export all predictions as data.
    months, types, slots = np.indices((12, 2, 48)).reshape(3, -1)
    grid = features(slots, months + 1, types)
    tables = {}
    for name, key, indices in [
        ("interval_mean", slot, slots),
        ("weekend_profile", weekend * 48 + slot, types * 48 + slots),
    ]:
        means = f.kw[train].groupby(key[train]).mean()
        tables[name] = means.loc[indices].to_numpy()
    if dataset == "precon":
        tables["interval_median"] = (
            f.kw[train].groupby(slot[train]).median().loc[slots].to_numpy()
        )
    regressors = {
        "ridge": make_pipeline(StandardScaler(), Ridge(alpha=10)),
        "forest": RandomForestRegressor(
            n_estimators=32, max_depth=9, min_samples_leaf=80, random_state=42, n_jobs=1
        ),
        "boost": HistGradientBoostingRegressor(
            max_iter=70,
            max_leaf_nodes=15,
            min_samples_leaf=60,
            early_stopping=False,
            random_state=42,
        ),
    }
    if dataset == "precon":
        regressors["absolute_boost"] = HistGradientBoostingRegressor(
            loss="absolute_error",
            max_iter=60,
            max_leaf_nodes=12,
            min_samples_leaf=100,
            early_stopping=False,
            random_state=42,
        )
    for name, model in regressors.items():
        model.fit(x[train], y[train])
        tables[name] = np.maximum(0, model.predict(grid))
    outputs = {
        name: table.reshape(12, 2, 48)[month - 1, weekend, slot]
        for name, table in tables.items()
    }
    validation = {k: score(f, p, valid) for k, p in outputs.items()}
    # Frozen after the development pilot on houses 1–20, before opening houses 21–31.
    winner = "interval_median" if dataset == "precon" else "interval_mean"
    prediction = outputs[winner]
    # Pool signed calibration residuals by half hour. Keep central value inside band.
    residuals = (y[valid] - prediction[valid]).reshape(-1, 48)
    low, high = np.quantile(residuals, [0.1, 0.9], axis=0)
    low = np.minimum(low, 0)
    high = np.maximum(high, 0)
    test_metrics = {k: score(f, p, test) for k, p in outputs.items()}
    coverage = np.mean(
        (y[test] >= prediction[test] + low[slot[test]])
        & (y[test] <= prediction[test] + high[slot[test]])
    )
    report = {
        "selected": winner,
        "validation": validation,
        "test": test_metrics,
        "coverage": coverage,
        "split": SPLITS[dataset],
        "counts": [int(mask.sum()) for mask in (train, valid, test)],
    }
    for name, group in [("house", f.house), ("month", month)]:
        report[name] = {
            str(k): score(f, prediction, test & (group == k))
            for k in np.unique(group[test])
        }

    # Rolling origins at midnight. Exact date joins prevent bridging missing days.
    index = pd.MultiIndex.from_frame(f[["house", "time"]])
    history = pd.Series(y, index=index)

    def lag(days):
        wanted = pd.MultiIndex.from_arrays([f.house, f.time - pd.Timedelta(days, "D")])
        return history.reindex(wanted).to_numpy()

    prior, week = lag(1), lag(7)
    usable = np.isfinite(prior) & np.isfinite(week)
    lag_features = np.column_stack([x, prior, week])
    historical = make_pipeline(StandardScaler(), Ridge(alpha=10))
    historical.fit(lag_features[train & usable], y[train & usable])
    fitted = np.zeros_like(y)
    fitted[usable] = np.maximum(0, historical.predict(lag_features[usable]))
    report["history"] = {
        label: {
            "count": int(mask.sum()),
            "previous_day": score(f, prior, mask),
            "previous_week": score(f, week, mask),
            "ridge": score(f, fitted, mask),
            "population": score(f, prediction, mask),
        }
        for label, mask in [("validation", valid & usable), ("test", test & usable)]
    }
    if dataset == "karachi":
        # Retrospective sensitivity only. Observations are unavailable at issuance.
        observed = np.column_stack(
            [x, f.Temperature, f.Humidity, np.maximum(0, f.Temperature - 24)]
        )
        model = regressors["boost"].fit(observed[train], y[train])
        report["observed_weather_only"] = score(
            f, np.maximum(0, model.predict(observed)), test
        )

    (out / "metrics.json").write_text(json.dumps(report, indent=2, allow_nan=False))
    np.savez_compressed(
        out / "candidates.npz",
        **tables,
        lag_weights=historical[-1].coef_ / historical[0].scale_,
        lag_intercept=historical[-1].intercept_
        - historical[0].mean_ @ (historical[-1].coef_ / historical[0].scale_),
    )
    quality = json.loads((out / "quality.json").read_text())
    artifact = {
        "version": dataset + "-v2.1",
        "schema": ["slot_0_47"],
        "dataset": dataset,
        "source": FILES[dataset][0],
        "selected": winner,
        "split": SPLITS[dataset],
        "metrics": test_metrics[winner],
        "coverage": coverage,
        "digests": {k: v for k, v in quality.items() if k != "households"},
        "kw": tables[winner][:48].round(8).tolist(),
        "low": low.round(8).tolist(),
        "high": high.round(8).tolist(),
    }
    data = json.dumps(artifact, separators=(",", ":"), allow_nan=False).encode()
    (out / "demand.json").write_bytes(data)
    print(dataset, winner, len(data), hashlib.sha256(data).hexdigest())
    print(report["counts"], report["coverage"])
    for name, values in test_metrics.items():
        print(
            name,
            round(validation[name]["mae_kw"], 4),
            *[round(v, 4) for v in values.values()],
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("dataset", choices=SPLITS)
    args = parser.parse_args()
    with threadpool_limits(limits=1):
        benchmark(args.root, args.dataset)
