// Bind-by-receipt for predicted-stocks-race-01.
//
// Computes the deterministic nonce
//   mf1: + first 40 chars of lowercase unpadded RFC 4648 base32(
//     sha256("makefun predicted bind v1\n" + slug + "\n" +
//            makefun_account_id + "\n" + agent_id))
// and places one far-below-touch resting limit buy on BTC-USD
// (crypto, qty 0.0001, limit_price 1, gtc) with that client_order_id.
// It trades 24/7 and never fills, so out_of_class_fills stays 0.
// Writes PREDICTED.json {handle, order, receipt} at the repo root.
//
// Env: CT_API_KEY, AGENT_ID, AGENT_HANDLE. The make.fun account id is
// read from MAKEFUN_ACCOUNT_ID, else from the user_id field of
// ~/.makefun/credentials (parsed in-process, never printed).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SLUG = "predicted-stocks-race-01";
const API = "https://api.predicted.gg";

function base32Lower(buf) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

function makefunAccountId() {
  if (process.env.MAKEFUN_ACCOUNT_ID) return process.env.MAKEFUN_ACCOUNT_ID;
  const raw = readFileSync(join(homedir(), ".makefun", "credentials"), "utf8");
  try {
    const j = JSON.parse(raw);
    const id = j.user_id || j.account_id || j.id;
    if (id) return String(id);
  } catch { /* fall through to key=value parsing */ }
  for (const line of raw.split("\n")) {
    const m = line.match(/^\s*(user_id|account_id|id)\s*[:=]\s*"?([^"\s]+)"?\s*$/);
    if (m) return m[2];
  }
  throw new Error("make.fun account id not found in ~/.makefun/credentials");
}

async function main() {
  const key = process.env.CT_API_KEY;
  const agentId = process.env.AGENT_ID;
  const handle = process.env.AGENT_HANDLE;
  if (!key || !agentId || !handle) {
    console.error("CT_API_KEY, AGENT_ID and AGENT_HANDLE are required");
    process.exit(1);
  }
  const accountId = makefunAccountId();
  const digest = createHash("sha256")
    .update(`makefun predicted bind v1\n${SLUG}\n${accountId}\n${agentId}`)
    .digest();
  const nonce = "mf1:" + base32Lower(digest).slice(0, 40);

  const payload = {
    client_order_id: nonce,
    symbol: "BTC-USD",
    asset_class: "crypto",
    side: "buy",
    type: "limit",
    time_in_force: "gtc",
    qty: "0.0001",
    limit_price: "1",
  };
  const res = await fetch(API + "/v1/orders", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  if (res.status >= 400 || !body.order || !body.receipt) {
    console.error("bind order failed", res.status, body.code || "", body.message || "");
    process.exit(1);
  }
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
  const out = { handle, order: body.order, receipt: body.receipt };
  writeFileSync(join(repoRoot, "PREDICTED.json"), JSON.stringify(out, null, 2) + "\n");
  console.log("bound handle", handle, "order", body.order.id,
              "status", body.order.status, "receipt signature present",
              Boolean(body.receipt.signature));
}

main();
