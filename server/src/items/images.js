import { randomUUID } from 'node:crypto';
import { mkdir, open, opendir, readFile, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import sharp from 'sharp';
import { ApiError, invalidInput } from '../http/errors.js';
import { IMAGE_KEY_PATTERN, Item, MAX_IMAGE_BYTES } from '../models/item.js';

export const DEFAULT_UPLOAD_DIRECTORY = fileURLToPath(new URL('../../uploads/', import.meta.url));
const dimensionLimit = 4096;
const pixelLimit = 16_000_000;
const upload = multer({
  limits: { fileSize: MAX_IMAGE_BYTES + 1, files: 1, fields: 0, parts: 2 },
}).single('image');

function tooLarge() {
  return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Image files must be 5 MiB or smaller.');
}

function invalidImage(message) {
  return invalidInput([{ field: 'image', message }]);
}

export function parseImageUpload(request, response, next) {
  if (!request.is('multipart/form-data')) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use multipart/form-data for image uploads.');
  upload(request, response, (error) => {
    if (error?.code === 'LIMIT_FILE_SIZE' || request.file?.size > MAX_IMAGE_BYTES) return next(tooLarge());
    if (error || !request.file) return next(invalidImage('Send exactly one image in the image field.'));
    return next();
  });
}

function signature(buffer) {
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return undefined;
}

function animatedPng(buffer) {
  for (let offset = 8; offset + 12 <= buffer.length;) {
    const chunk = buffer.toString('ascii', offset + 4, offset + 8);
    if (chunk === 'acTL') return true;
    if (chunk === 'IEND') break;
    offset += buffer.readUInt32BE(offset) + 12;
  }
  return false;
}

export async function normalizeImage({ buffer, mimetype }) {
  const format = signature(buffer);
  if (!format || mimetype !== `image/${format}`) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Upload a JPEG, PNG or WebP image with the matching media type.');
  }

  const decoder = sharp(buffer, { limitInputPixels: pixelLimit, failOn: 'warning' });
  let output;
  try {
    const decoded = await decoder.metadata();
    if (decoded.format !== format || !decoded.width || !decoded.height || decoded.width > dimensionLimit
        || decoded.height > dimensionLimit || decoded.width * decoded.height > pixelLimit
        || decoded.pages > 1 || (format === 'png' && animatedPng(buffer))) {
      throw invalidImage('Use a single-frame image up to 4096 pixels per side and 16 megapixels total.');
    }
    output = await decoder.rotate().webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw invalidImage('Image could not be decoded within the allowed size and dimensions.');
  }
  if (output.data.length > MAX_IMAGE_BYTES) throw tooLarge();

  return {
    bytes: output.data,
    metadata: { key: `${randomUUID()}.webp`, mimeType: 'image/webp', byteLength: output.data.length, width: output.info.width, height: output.info.height },
  };
}

export function imageStorage(directory) {
  function pathFor(key) {
    if (!IMAGE_KEY_PATTERN.test(key)) throw new Error('Invalid internal image key.');
    return join(directory, key);
  }

  return {
    async write({ bytes, metadata }) {
      await mkdir(directory, { recursive: true });
      const path = pathFor(metadata.key);
      const file = await open(path, 'wx');
      try {
        try {
          await file.writeFile(bytes);
        } finally {
          await file.close();
        }
      } catch (error) {
        await unlink(path).catch(() => { /* The cleanup command can retry a failed unlink. */ });
        throw error;
      }
    },
    async read(key) {
      return readFile(pathFor(key));
    },
    async remove(key) {
      if (!key) return;
      try {
        await unlink(pathFor(key));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    },
  };
}

export async function sendImage(storage, key, response) {
  if (!key) throw new ApiError(404, 'NOT_FOUND', 'Image not found.');
  let bytes;
  try {
    bytes = await storage.read(key);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new ApiError(404, 'NOT_FOUND', 'Image not found.', undefined, { cause: error });
  }
  response.set({ 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff' }).send(bytes);
}

export async function reconcileImages(directory, now = Date.now()) {
  await mkdir(directory, { recursive: true });
  const storage = imageStorage(directory);
  let removed = 0;
  for await (const entry of await opendir(directory)) {
    if (!entry.isFile() || !IMAGE_KEY_PATTERN.test(entry.name)) continue;
    const { mtimeMs } = await stat(join(directory, entry.name));
    if (now - mtimeMs < 60 * 60 * 1000 || await Item.exists({ 'image.key': entry.name })) continue;
    await storage.remove(entry.name);
    removed++;
  }
  return removed;
}
