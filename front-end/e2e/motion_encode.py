from pathlib import Path
import subprocess as sp
import json
import sys


def encode(src, dest):
    data = json.loads((src / "times.json").read_text())
    ts = data["frames"]
    f = src / "frames.txt"
    order = sorted(range(len(ts)), key=ts.__getitem__)
    ts = sorted(ts)
    with f.open("w") as stream:
        for i, t in enumerate(ts):
            duration = max(0.001, ts[i + 1] - t) if i + 1 < len(ts) else 0.25
            print(
                f"file '{order[i]:05}.jpg'\noption framerate 1000\nduration {duration:.6f}",
                file=stream,
            )
        print(f"file '{order[i]:05}.jpg'\noption framerate 1000", file=stream)
    sp.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(f),
            "-vf",
            "format=yuv420p",
            "-fps_mode",
            "vfr",
            "-c:v",
            "libx264",
            "-threads",
            "2",
            "-crf",
            "17",
            "-preset",
            "veryfast",
            "-movflags",
            "+faststart",
            str(dest),
        ],
        check=True,
    )


if __name__ == "__main__":
    for name in sys.argv[1:]:
        src = Path(name)
        encode(src, src.with_suffix(".mp4"))
