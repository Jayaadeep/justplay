import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { requireAuth } from './auth.js';
import { config, isProduction, root } from './config.js';
import { HttpError, success } from './http.js';

const { cloudName, apiKey, apiSecret } = config.cloudinary;
export const hasCloud = Boolean(cloudName && apiKey && apiSecret);
export const uploads = join(root, '.local', 'uploads');

if (hasCloud)
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
export { cloudinary };

export const uploadLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 35,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) =>
    next(new HttpError(429, 'Too many uploads. Try again in a few minutes.', 'RATE_LIMIT')),
});

const signatures = {
  jpg: (data) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff,
  png: (data) => data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  webp: (data) =>
    data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP',
};

const videoSignatures = {
  mp4: (data) => data.length >= 12 && data.toString('ascii', 4, 8) === 'ftyp',
  webm: (data) =>
    data.length >= 4 &&
    data[0] === 0x1a &&
    data[1] === 0x45 &&
    data[2] === 0xdf &&
    data[3] === 0xa3,
};

async function saveLocal(buffer, extension) {
  if (isProduction) throw new HttpError(503, 'Media uploads are temporarily unavailable.');
  await mkdir(uploads, { recursive: true });
  const filename = randomUUID() + '.' + extension;
  await writeFile(join(uploads, filename), buffer, { flag: 'wx' });
  return '/uploads/' + filename;
}

export function mediaRouter() {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 },
  });
  const videoUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 100 * 1024 * 1024, files: 1, fields: 0 },
  });
  router.post('/image', uploadLimit, requireAuth, upload.single('image'), async (req, res) => {
    const file = req.file;
    const extension = file && Object.keys(signatures).find((kind) => signatures[kind](file.buffer));
    if (!extension) throw new HttpError(422, 'Choose a JPEG, PNG, or WebP image.');
    if (hasCloud) {
      const result = await new Promise((resolve, reject) => {
        cloudinary.uploader
          .upload_stream(
            {
              folder: 'just-play/images',
              resource_type: 'image',
              transformation: [
                { width: 640, height: 640, crop: 'limit', quality: 'auto', fetch_format: 'auto' },
              ],
            },
            (error, data) => (error ? reject(error) : resolve(data)),
          )
          .end(file.buffer);
      });
      return success(res, { url: result.secure_url }, 201);
    }
    success(res, { url: await saveLocal(file.buffer, extension) }, 201);
  });
  router.post('/video', uploadLimit, requireAuth, videoUpload.single('video'), async (req, res) => {
    const file = req.file;
    const extension =
      file && Object.keys(videoSignatures).find((kind) => videoSignatures[kind](file.buffer));
    if (!extension) throw new HttpError(422, 'Choose an MP4, MOV, or WebM video.');
    if (hasCloud) {
      const result = await new Promise((resolve, reject) => {
        cloudinary.uploader
          .upload_stream(
            {
              folder: 'just-play/videos',
              resource_type: 'video',
            },
            (error, data) => (error ? reject(error) : resolve(data)),
          )
          .end(file.buffer);
      });
      return success(res, { url: result.secure_url }, 201);
    }
    success(res, { url: await saveLocal(file.buffer, extension) }, 201);
  });
  return router;
}
