import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface DocumentStorage {
  put(bytes: Buffer): Promise<{ key: string; sha256: string }>;
  get(key: string): Promise<Buffer>;
}
export const storageRoot = () =>
  process.env.DOCUMENTS_PATH ?? path.resolve("data/documents");
export const storage: DocumentStorage = {
  async put(bytes) {
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const key = `${sha256}.blob`;
    await mkdir(storageRoot(), { recursive: true });
    try {
      await writeFile(path.join(storageRoot(), key), bytes, {
        flag: "wx",
        mode: 0o600,
      });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    return { key, sha256 };
  },
  async get(key) {
    if (!/^[a-f0-9]{64}\.blob$/.test(key))
      throw new Error("Invalid storage key");
    return readFile(path.join(storageRoot(), key));
  },
};
