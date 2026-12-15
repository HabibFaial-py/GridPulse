"""Build strictly complete local days of whole-meter interval-average kW."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd
from download import FILES

ZONE = "Asia/Karachi"


def local_time(series):
    return pd.to_datetime(series, format="mixed", errors="coerce").dt.tz_localize(ZONE)


def aggregate(frame, house, city):
    times = local_time(frame.iloc[:, 0])
    values = pd.to_numeric(frame.iloc[:, 1], errors="coerce")
    bad_time = times.isna() | (times != times.dt.floor("min"))
    duplicated = times.duplicated(keep=False)
    invalid = ~np.isfinite(values) | (values < 0)
    # Zero imports could reflect interrupted supply. Exclude the entire affected day.
    good = ~(bad_time | duplicated | invalid | (values == 0))
    kw = pd.Series(values[good].to_numpy(), index=times[good]).sort_index()
    bins = kw.resample("30min", origin="start_day").agg(["count", "mean"])
    complete = bins.loc[bins["count"] == 30, "mean"]
    days = complete.index.normalize()
    complete = complete[complete.groupby(days).transform("size") == 48]
    retained = kw[kw.index.normalize().isin(complete.index.normalize())]
    np.testing.assert_allclose(complete.sum() / 2, retained.sum() / 60, rtol=1e-10)
    start, end = times.min(), times.max()
    quality = {
        "house": house,
        "city": city,
        "rows": len(frame),
        "start": str(start),
        "end": str(end),
        "malformed": int(bad_time.sum()),
        "duplicates": int(duplicated.sum()),
        "missing_minutes": int((end - start).total_seconds() / 60)
        + 1
        - times.nunique(),
        "invalid": int(invalid.sum()),
        "zeros": int((values == 0).sum()),
        "retained_days": len(complete) // 48,
    }
    result = complete.rename("kw").to_frame()
    result.index.name = "time"
    return result.assign(house=house, city=city), quality


def prepare(root, dataset):
    raw = root / "raw"
    out = root / dataset
    out.mkdir(exist_ok=True)
    profiles, report = [], {}
    for url in FILES[dataset]:
        path = raw / url.split("/")[-1]
        with path.open("rb") as f:
            report[path.name] = hashlib.file_digest(f, "sha256").hexdigest()
    households = []
    if dataset == "precon":
        archive = raw / "precon-house-1-10.rar"
        metadata = pd.read_csv(raw / "metadata.csv")
        if (
            report[archive.name]
            != "f1ff41a605896f5903707f5f1eee9d6deae316692bf7c44f748999941cd5d6ee"
        ):
            raise ValueError(
                "PRECON archive changed. Review schema and provenance first."
            )
        for i in range(1, 32):
            if i == 21:
                archive = raw / "precon-house-21-31.rar"
                if (
                    report[archive.name]
                    != "1ae0ab04f337ed8e5b0ade2af3b87d03646dfab25c26ee40012a6f65c4bb1812"
                ):
                    raise ValueError("Review changed PRECON test archive")
            if i == 11:
                archive = raw / "precon-house-11-20.rar"
                if (
                    report[archive.name]
                    != "ba239d89d0710735c88605cfc6d26c7f588692909435d759da5c6ce8902e3e26"
                ):
                    raise ValueError("Review changed PRECON holdout archive")
            if f"House {i}" not in metadata["Website Name"].values:
                raise ValueError("Missing PRECON metadata")
            with subprocess.Popen(
                ["tar", "-xOf", str(archive), f"House{i}.csv"], stdout=subprocess.PIPE
            ) as proc:
                frame = pd.read_csv(proc.stdout, usecols=["Date_Time", "Usage_kW"])
            if proc.returncode:
                raise ValueError(
                    "Use Windows tar or libarchive bsdtar with RAR support"
                )
            table, quality = aggregate(
                frame[["Date_Time", "Usage_kW"]], i, "Pakistan-unspecified"
            )
            households.append(quality)
            profiles.append(table)
    else:
        metadata = pd.read_excel(raw / "metadata_ultimate.xlsx").set_index("House")
        weather = pd.read_csv(raw / "Karachi.csv")
        weather.index = local_time(weather.datetime)
        weather = weather[["Temperature", "Humidity"]].apply(
            pd.to_numeric, errors="coerce"
        )
        weather = weather[~weather.index.duplicated(keep=False)].dropna()
        for i in range(31, 37):
            city = metadata.loc[f"House#{i}", "City"]
            if city.strip() != "Karachi":
                raise ValueError("City mismatch")
            frame = pd.read_csv(
                raw / f"karachi_House{i}.csv", usecols=["datetime", "Usage (kW)"]
            )
            table, quality = aggregate(frame[["datetime", "Usage (kW)"]], i, city)
            table = table.join(weather, on=table.index.floor("h")).drop(
                columns="key_0", errors="ignore"
            )
            quality["weather_gaps"] = int(table.Temperature.isna().sum())
            households.append(quality)
            profiles.append(table)
    report["households"] = households
    pd.concat(profiles).to_csv(out / "profiles.csv")
    (out / "quality.json").write_text(json.dumps(report, indent=2))
    print(pd.DataFrame(households).to_string(index=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("dataset", choices=FILES)
    args = parser.parse_args()
    prepare(args.root, args.dataset)
