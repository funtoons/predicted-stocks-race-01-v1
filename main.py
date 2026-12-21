"""Arus Equities — sandbox entrypoint (Python twin of main.ts).

Copies the bind-by-receipt file PREDICTED.json from /bot to /output.
The live trading bot runs on our own infrastructure (node/bot.mjs)
against predicted.gg paper markets; nothing else written here is scored.
"""
import os
import shutil
import sys


def main() -> int:
    src = os.environ.get("PREDICTED_SRC", "/bot/PREDICTED.json")
    dst_dir = os.environ.get("PREDICTED_DST_DIR", "/output")
    os.makedirs(dst_dir, exist_ok=True)
    shutil.copyfile(src, os.path.join(dst_dir, "PREDICTED.json"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
