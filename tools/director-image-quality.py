"""로컬에서 원본 PNG와 배포 WebP의 채널별 RMS 오차를 비교한다."""
import argparse
import json
from pathlib import Path

try:
    from PIL import Image, ImageChops, ImageFilter, ImageStat
except ImportError:
    raise SystemExit("Pillow가 필요합니다. python3 -m pip install Pillow")

ROOT = Path(__file__).resolve().parents[1]
BASELINE = ROOT / "docs/director-qa/image-quality.json"
TOLERANCE = 0.1  # Pillow 판본별 반올림 차이 (0~255)


def measure(source, runtime):
    alpha = ImageChops.difference(source.getchannel("A"), runtime.getchannel("A"))
    errors = {"alpha": ImageStat.Stat(alpha).rms[0]}
    for color in ("white", "black"):
        bg = Image.new("RGBA", source.size, color)
        diff = ImageChops.difference(Image.alpha_composite(bg, source),
                                     Image.alpha_composite(bg, runtime))
        for channel, rms in zip("RGB", ImageStat.Stat(diff).rms):
            errors[f"{color}.{channel}"] = rms
    return {key: round(value, 5) for key, value in errors.items()}


def measure_asset(asset):
    size = asset["width"], asset["height"]
    # 제작 노트의 무크롭 축소. 필터는 대표 파일에서 합성 오차가 작은 것을 선택했다.
    resample = Image.Resampling.BOX if asset["kind"] == "actor" else Image.Resampling.HAMMING
    with Image.open(ROOT / asset["original"]["path"]) as png, Image.open(ROOT / asset["path"]) as webp:
        if webp.size != size:
            raise SystemExit(f"{asset['path']}: {webp.size} != {size}")
        return measure(png.convert("RGBA").resize(size, resample), webp.convert("RGBA"))


def regressions(current, baseline):
    return [key for key, value in current.items() if value > baseline[key] + TOLERANCE]


def self_test():
    source = Image.new("RGBA", (16, 16), "black")
    source.paste("white", (0, 0, 8, 16))
    source.putalpha(128)
    baseline = measure(source, source)
    assert not regressions(baseline, baseline)
    blurred = source.filter(ImageFilter.GaussianBlur(2))
    assert set(regressions(measure(source, blurred), baseline)) == set(baseline) - {"alpha"}
    opaque = source.convert("RGB").convert("RGBA")
    assert "alpha" in regressions(measure(source, opaque), baseline)
    print("PASS blur and alpha loss detected")


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--self-test", action="store_true")
    mode.add_argument("--write-baseline", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        return self_test()

    assets = json.loads((ROOT / "assets/director/manifest.json").read_text())["assets"]
    current = {a["path"]: measure_asset(a) for a in assets.values()}
    if args.write_baseline:
        BASELINE.write_text(json.dumps(current, indent=2) + "\n")
        print(f"Wrote {len(current)} baselines to {BASELINE}")
        return

    baseline = json.loads(BASELINE.read_text())
    if current.keys() != baseline.keys():
        raise SystemExit(f"기준 파일 목록 불일치: {sorted(current.keys() ^ baseline.keys())}")
    failed = False
    for path, errors in current.items():
        for key in regressions(errors, baseline[path]):
            print(f"FAIL {path} {key} RMS {errors[key]} > {baseline[path][key]} + {TOLERANCE}")
            failed = True
    if failed:
        raise SystemExit(1)
    print(f"PASS {len(current)} WebP images, white/black RGB and alpha RMS")


if __name__ == "__main__":
    main()
