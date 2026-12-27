// The npm worker is a separate, sealed artifact. Use the release's own
// extractor (checks the manifest hash before and after extraction) in scratch.
// Never leave a dist/worker beside it: that would override the shipped bundle.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { constants, createGzip, createZstdDecompress } from "node:zlib";

export async function packedWorker(root) {
  const dist = path.join(root, "dist");
  const artifacts = path.join(dist, "worker-artifacts");
  if (path.basename(path.dirname(fs.realpathSync(root))) !== "node_modules") {
    assert(!fs.existsSync(artifacts), "unexpected packaged worker outside the npm layout");
    return null;
  }
  assert(!fs.existsSync(path.join(dist, "worker")), "unexpected loose worker in npm layout");
  const entries = fs.readdirSync(artifacts, { withFileTypes: true });
  assert.equal(entries.length, 1, "expected one packaged worker archive");
  const [entry] = entries;
  assert(entry.isFile() && /^[a-f0-9]{64}\.tar\.(gz|zst)$/.test(entry.name), "invalid worker archive");
  const load = async (prefix, name) => {
    const files = fs.readdirSync(dist).filter((file) => file.startsWith(prefix) && file.endsWith(".mjs"));
    assert.equal(files.length, 1, `expected one ${prefix} chunk`);
    const file = path.join(dist, files[0]);
    const exports = /export\{([^}]*)\};?\s*$/.exec(fs.readFileSync(file, "utf8"))?.[1];
    const alias = new RegExp(`\\b${name} as ([\\w$]+)`).exec(exports)?.[1];
    assert(alias, `${files[0]} no longer exports ${name}`);
    return (await import(pathToFileURL(file)))[alias];
  };
  const extract = await load("worker-bundle-archive-", "extractWorkerBundleArchive");
  const limits = await load("worker-bundle-limits-", "DEFAULT_WORKER_BUNDLE_ARCHIVE_LIMITS");
  const scratch = fs.mkdtempDisposableSync(path.join(os.tmpdir(), "worker-check-"));
  try {
    // The extractor hashes every file in its destination, so keep the gzip copy outside it.
    using transcode = entry.name.endsWith(".zst") ? fs.mkdtempDisposableSync(path.join(os.tmpdir(), "worker-gzip-")) : null;
    const archivePath = path.join(artifacts, entry.name);
    const tarballPath = transcode ? path.join(transcode.path, "worker.tgz") : archivePath;
    if (transcode) {
      const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
      assert(version.localeCompare("2026.12.21", "en", { numeric: true }) >= 0, "unexpected zstd worker archive");
      await pipeline(fs.createReadStream(archivePath),
        createZstdDecompress({ params: { [constants.ZSTD_d_windowLogMax]: 25 } }),
        createGzip(), fs.createWriteStream(tarballPath));
    }
    await extract({ tarballPath, destination: scratch.path,
      expectedBundleHash: entry.name.slice(0, 64), limits });
    return { ...scratch, archive: `worker-artifacts/${entry.name}`, [Symbol.dispose]: scratch.remove };
  } catch (error) {
    scratch.remove();
    throw error;
  }
}
