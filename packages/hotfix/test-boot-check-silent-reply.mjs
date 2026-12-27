// Behavioural check for patch-boot-check-silent-reply.mjs: with the expectation the
// patched hook passes, the packaged reply rules accept the NO_REPLY its prompt asks for.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [root] = process.argv.slice(2);
const dist = path.join(root, "dist");
const receipt = JSON.parse(fs.readFileSync(path.join(root, ".boot-check-silent-reply-hotfix.json"), "utf8"));
assert.equal(receipt.id, "openclaw-nix-boot-check-silent-reply-v1");
if (receipt.patchedFiles.length === 0) {
  console.log(`Boot check: nothing to test on ${receipt.upstreamVersion}`);
  process.exit(0);
}

const handler = fs.readFileSync(path.join(dist, receipt.patchedFiles[0]), "utf8");
const passed = [...handler.matchAll(/deliver:false,replyExpectation:`([^`]+)`,\/\* openclaw-nix-boot-check-silent-reply-v1 \*\/suppressPromptPersistence:true/g)];
assert.equal(passed.length, 1, "the boot check does not pass its reply expectation");

const chunk = fs.readdirSync(dist).filter((name) => /^reply-completion-.*\.mjs$/.test(name));
assert.equal(chunk.length, 1, "reply rules moved");
const text = fs.readFileSync(path.join(dist, chunk[0]), "utf8");
const exports = /export\s*\{([^}]*)\}/.exec(text)?.[1] ?? "";
const rules = await import(pathToFileURL(path.join(dist, chunk[0])).href);
const rule = (name) => {
  const fn = rules[new RegExp(`\\b${name} as ([\\w$]+)`).exec(exports)?.[1]];
  assert.equal(typeof fn, "function", `${name} is no longer exported`);
  return fn;
};
// The path a command run takes: command options, then the run, then the finished turn.
const outcome = (replyExpectation) => {
  const sessionKey = "agent:main:boot:boot-probe";
  const command = rule("resolveCommandReplyExpectation")({ cfg: {}, sessionKey, opts: { replyExpectation } });
  const run = rule("resolveReplyExpectation")({ config: {}, sessionKey, trigger: "user", terminalReplyExpectation: command });
  return rule("resolveReplyCompletion")(run, "silent").outcome;
};
assert.equal(outcome(passed[0][1]), "silent", "NO_REPLY does not end the boot check");
assert.notEqual(outcome(undefined), "silent", "upstream accepts the boot check's NO_REPLY without the patch; drop it");
console.log("Boot check: NO_REPLY ends the turn");
