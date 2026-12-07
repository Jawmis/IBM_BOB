import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  renameSync,
} from "node:fs";
import path from "node:path";

export type AiSettings = {
  provider: "mock" | "openai" | "gemini";
  openaiKey?: string;
  geminiKey?: string;
};
const root = () => process.env.SETTINGS_PATH ?? path.resolve("data/settings");
function key() {
  mkdirSync(root(), { recursive: true });
  const file = path.join(root(), "key");
  try {
    writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  return readFileSync(file);
}
export function readSettings(): AiSettings {
  const file = path.join(root(), "ai.enc");
  if (existsSync(file)) {
    const packed = readFileSync(file);
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key(),
      packed.subarray(0, 12),
    );
    decipher.setAuthTag(packed.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([
        decipher.update(packed.subarray(28)),
        decipher.final(),
      ]).toString(),
    );
  }
  return {
    provider: (process.env.LLM_PROVIDER ?? "mock") as AiSettings["provider"],
    openaiKey: process.env.OPENAI_API_KEY,
    geminiKey: process.env.GEMINI_API_KEY,
  };
}
export function writeSettings(settings: AiSettings) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(settings)),
    cipher.final(),
  ]);
  const file = path.join(root(), "ai.enc");
  const temp = file + ".tmp";
  writeFileSync(temp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), {
    mode: 0o600,
  });
  renameSync(temp, file);
}
