// Arus Equities — sandbox entrypoint.
// Copies the bind-by-receipt file PREDICTED.json from /bot to /output.
// The live trading bot itself runs on our own infrastructure
// (node/bot.mjs) against predicted.gg paper markets; nothing else
// written here is scored.
import { copyFileSync, mkdirSync, existsSync } from "node:fs";

const src = process.env.PREDICTED_SRC ?? "/bot/PREDICTED.json";
const dstDir = process.env.PREDICTED_DST_DIR ?? "/output";
const dst = dstDir + "/PREDICTED.json";

if (!existsSync(dstDir)) mkdirSync(dstDir, { recursive: true });
copyFileSync(src, dst);
