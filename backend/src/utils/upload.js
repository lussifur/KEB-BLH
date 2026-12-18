import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';
import { AppError } from './helpers.js';

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB per image

export const PUBLIC_DIR = path.join(env.uploadDir, 'public');
export const PRIVATE_DIR = path.join(env.uploadDir, 'private');
await fs.mkdir(PUBLIC_DIR, { recursive: true });
await fs.mkdir(PRIVATE_DIR, { recursive: true });

const memory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 60, fieldSize: 20_000 },
});

/** multipart parser for one optional file field; text fields land in req.body. */
export const uploadSingle = (field) => (req, res, next) => {
  memory.single(field)(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError(413, 'Image is too large (maximum 4 MB).', 'FILE_TOO_LARGE'));
    }
    if (err instanceof multer.MulterError) {
      return next(new AppError(400, 'Invalid upload.', 'BAD_UPLOAD'));
    }
    return next(err);
  });
};

/** Identify an image by its magic bytes (never trust the client's MIME type or filename). */
function detectImageExt(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 12 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png';
  }
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'webp';
  }
  return null;
}

/**
 * Validate and store an uploaded image.
 * visibility 'public'  -> served at /uploads/public/<name>
 * visibility 'private' -> never served statically (members' & applicants' photos)
 * Returns { rel, url } where rel is the path relative to the upload root.
 */
export async function saveImage(file, visibility) {
  const ext = detectImageExt(file.buffer);
  if (!ext) throw new AppError(400, 'Please upload a JPG, PNG or WebP image.', 'BAD_IMAGE');
  const dir = visibility === 'public' ? PUBLIC_DIR : PRIVATE_DIR;
  const name = `${crypto.randomUUID()}.${ext}`;
  await fs.writeFile(path.join(dir, name), file.buffer, { flag: 'wx' });
  return { rel: `${visibility}/${name}`, url: visibility === 'public' ? `/uploads/public/${name}` : null };
}

/** Absolute path for a stored rel path, refusing anything outside the upload root. */
export function resolveStored(rel) {
  const abs = path.resolve(env.uploadDir, rel);
  if (!abs.startsWith(path.resolve(env.uploadDir) + path.sep)) throw new AppError(400, 'Invalid file path.');
  return abs;
}

/** Delete a stored file; missing files are ignored. `rel` may also be a /uploads/public/... URL. */
export async function removeStored(relOrUrl) {
  if (!relOrUrl) return;
  const rel = relOrUrl.startsWith('/uploads/') ? relOrUrl.replace('/uploads/', '') : relOrUrl;
  try {
    await fs.unlink(resolveStored(rel));
  } catch {
    /* already gone */
  }
}

export const MIME_BY_EXT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Send a stored (private) image to an already-authorised caller. Never cached by shared caches. */
export async function sendStoredImage(res, rel) {
  if (!rel) throw new AppError(404, 'No photo on file.', 'NOT_FOUND');
  let buf;
  try {
    buf = await fs.readFile(resolveStored(rel));
  } catch {
    throw new AppError(404, 'No photo on file.', 'NOT_FOUND');
  }
  const ext = path.extname(rel).slice(1).toLowerCase();
  res.set({
    'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(buf);
}
