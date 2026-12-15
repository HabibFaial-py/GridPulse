"""Download individual LEI files or the three selected CC0 PRECON bundles."""

import argparse
import hashlib
import shutil
import urllib.request
from pathlib import Path

LEI = "https://web.lums.edu.pk/~eig/gallery/datasets/rewdp/"
PRECON = (
    "https://opendata.com.pk/dataset/87ff73c8-4dd8-4247-9031-b3f1a4ee5cbc/resource/"
)
FILES = {
    "precon": [
        PRECON + "19f7fa4d-bcfd-428b-8644-e181cd2927bf/download/precon-house-1-10.rar",
        PRECON + "8a1d7e4d-f585-4741-8e9a-488e58d95dab/download/precon-house-11-20.rar",
        PRECON + "d778a997-6aa5-4f9b-af2f-1fa4d2ea4b14/download/precon-house-21-31.rar",
        PRECON + "5bf71f89-6e38-4325-b021-d9121400c355/download/metadata.csv",
    ],
    "karachi": [
        LEI + "weather_dataset/Karachi.csv",
        LEI + "metadata_ultimate.xlsx",
        *(LEI + f"Karachi/karachi_House{i}.csv" for i in range(31, 37)),
    ],
}


def download(root, dataset):
    raw = root / "raw"
    raw.mkdir(exist_ok=True, parents=True)
    for url in FILES[dataset]:
        path = raw / url.split("/")[-1]
        if not path.exists():
            temp = path.with_suffix(".part")
            with (
                urllib.request.urlopen(url, timeout=90) as source,
                temp.open("wb") as out,
            ):
                shutil.copyfileobj(source, out)
                size = source.headers.get("Content-Length")
                if size and out.tell() != int(size):
                    raise ValueError(f"Incomplete download from {url}")
            temp.replace(path)
        with path.open("rb") as file:
            print(
                path.name, hashlib.file_digest(file, "sha256").hexdigest(), flush=True
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("dataset", choices=FILES)
    args = parser.parse_args()
    download(args.root, args.dataset)
