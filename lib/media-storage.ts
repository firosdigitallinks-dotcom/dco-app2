import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const validKey = /^[a-f0-9-]+\.(jpg|png|webp)$/i;
const mimeTypes: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

function defaultUploadDirectory() {
  return path.resolve(path.join(process.cwd(), "storage", "uploads"));
}

function configuredUploadDirectory() {
  const configured = process.env.UPLOAD_DIR?.trim();
  return path.resolve(configured || defaultUploadDirectory());
}

function safePathIn(directory: string, key: string) {
  if (!validKey.test(key)) throw new Error("Invalid media key.");
  return path.join(directory, key);
}

export async function saveUploadedImage(key: string, bytes: ArrayBuffer) {
  const primary = configuredUploadDirectory();
  try {
    await mkdir(primary, { recursive: true, mode: 0o750 });
    await writeFile(safePathIn(primary, key), Buffer.from(bytes), { mode: 0o640 });
    return;
  } catch (error) {
    const fallback = defaultUploadDirectory();
    if (primary === fallback) throw error;
    console.warn("UPLOAD_DIR unavailable, falling back to local storage:", error);
    await mkdir(fallback, { recursive: true, mode: 0o750 });
    await writeFile(safePathIn(fallback, key), Buffer.from(bytes), { mode: 0o640 });
  }
}

export async function readUploadedImage(key: string) {
  const primaryPath = safePathIn(configuredUploadDirectory(), key);
  const fallbackPath = safePathIn(defaultUploadDirectory(), key);
  try {
    const body = await readFile(primaryPath);
    return {
      body,
      contentType: mimeTypes[path.extname(primaryPath).toLowerCase()] || "application/octet-stream",
    };
  } catch (error) {
    if (primaryPath === fallbackPath) throw error;
    const body = await readFile(fallbackPath);
    return {
      body,
      contentType: mimeTypes[path.extname(fallbackPath).toLowerCase()] || "application/octet-stream",
    };
  }
}
