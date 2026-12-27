// The startup check (the bundled boot-md hook) tells the agent to end with NO_REPLY when
// nothing needs attention, but starts the turn as an ordinary command, whose reply is
// "result-required". On nova every quiet startup check on Codex therefore did its work,
// answered NO_REPLY, was judged to lack a final answer, failed finalization (the hook
// stores no prompt, so the evidence is rejected: "finalization context is unavailable")
// and ran again on the fallback model.
// Start the turn with its reply optional, which is what its prompt says.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const [root, version] = process.argv.slice(2);
const atLeast = (version, minimum) => { const a = String(version).split(".").map(Number), b = minimum.split(".").map(Number); for (let i = 0; i < b.length; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; return true; };
assert(root && version, "usage: patch-boot-check-silent-reply.mjs <root> <version>");
const receipt = path.join(root, ".boot-check-silent-reply-hotfix.json");
const id = "openclaw-nix-boot-check-silent-reply-v1";
// Qualified from this release on; earlier pinned releases keep upstream's behaviour.
if (!atLeast(version, "2026.12.20")) {
  fs.writeFileSync(receipt, JSON.stringify({ id, upstreamVersion: version, patchedFiles: [] }, null, 2) + "\n");
  console.log(`Boot check: not patched on ${version}`);
  process.exit(0);
}

const name = "bundled/boot-md/handler.js";
const file = path.join(root, "dist", name);
const text = fs.readFileSync(file, "utf8");
const count = (needle) => text.split(needle).length - 1;
const anchor = "deliver:false,suppressPromptPersistence:true,onSessionIdChanged:";
assert.equal(count(anchor), 1, "boot check's agent command moved");
assert.equal(count("agentCommandFromSystem({"), 1, "boot check starts more than one agent command");
assert.equal(count("replyExpectation"), 0, "upstream now sets the boot check's reply expectation; drop this patch");
assert(text.includes("If nothing needs attention, reply with exactly ${SILENT_REPLY_TOKEN}"), "boot check's prompt no longer asks for a silent reply");
fs.writeFileSync(file, text.replace(anchor, `deliver:false,replyExpectation:\`optional\`,/* ${id} */suppressPromptPersistence:true,onSessionIdChanged:`));

fs.writeFileSync(receipt, JSON.stringify({ id, upstreamVersion: version, patchedFiles: [name] }, null, 2) + "\n");
console.log("Boot check: a NO_REPLY answer ends the startup check");
