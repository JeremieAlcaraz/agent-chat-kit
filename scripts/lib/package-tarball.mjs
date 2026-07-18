import { createHash } from "node:crypto";
import { lstat, mkdtemp, readFile, readdir, readlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { x as extractTarball } from "tar";

async function collectEntries(directory, relative = "") {
  const entries = [];
  const names = (await readdir(path.join(directory, relative))).toSorted();
  for (const name of names) {
    const entryRelative = path.posix.join(relative.replaceAll(path.sep, "/"), name);
    const entryPath = path.join(directory, entryRelative);
    const details = await lstat(entryPath);
    if (details.isDirectory()) {
      entries.push(...await collectEntries(directory, entryRelative));
    } else if (details.isSymbolicLink()) {
      entries.push({ path: entryRelative, type: "link", content: await readlink(entryPath) });
    } else if (details.isFile()) {
      entries.push({ path: entryRelative, type: "file", content: await readFile(entryPath) });
    }
  }
  return entries;
}

/** Hash package paths and contents while ignoring tar/gzip metadata and platform file modes. */
export async function packageContentDigest(tarballPath) {
  const directory = await mkdtemp(path.join(tmpdir(), "package-content-"));
  try {
    await extractTarball({ file: tarballPath, cwd: directory, strict: true });
    const entries = await collectEntries(directory);
    const hash = createHash("sha512");
    for (const entry of entries) {
      hash.update(entry.type);
      hash.update("\0");
      hash.update(entry.path);
      hash.update("\0");
      hash.update(entry.content);
      hash.update("\0");
    }
    return `sha512-${hash.digest("base64")}`;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
