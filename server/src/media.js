import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { v2 as cloudinary } from 'cloudinary';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { requireAuth } from './auth.js';
import { config, isProduction, root } from './config.js';
import { HttpError, success } from './http.js';
import { model, ref, Schema } from './models.js';

export const MAX_MOMENT_DURATION = 60;

const uploadedMediaSchema = new Schema({
  url: { type: String, required: true, unique: true },
  publicId: String,
  userId: ref('User', { required: true }),
  kind: { type: String, enum: ['image', 'video'], required: true },
  duration: Number,
  createdAt: { type: Date, default: Date.now, expires: 86400 },
});
export const UploadedMedia = model('UploadedMedia', uploadedMediaSchema);

export function mp4DurationSeconds(buffer) {
  if (!buffer || buffer.length < 24 || buffer.toString('ascii', 4, 8) !== 'ftyp') return null;
  let offset = 0;
  const maxScan = Math.min(buffer.length, 4 * 1024 * 1024);
  while (offset + 8 <= maxScan) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (size === 0) break;
    let headerSize = 8;
    if (size === 1 && offset + 16 <= maxScan) {
      size = Number(buffer.readBigUInt64BE(offset + 8));
      headerSize = 16;
    }
    if (size < headerSize || offset + size > buffer.length) break;
    if (type === 'moov') {
      let inner = offset + headerSize;
      const end = offset + size;
      while (inner + 8 <= end) {
        const childSize = buffer.readUInt32BE(inner);
        const childType = buffer.toString('ascii', inner + 4, inner + 8);
        if (childSize < 8 || inner + childSize > end) break;
        if (childType === 'mvhd' && inner + 28 <= end) {
          const version = buffer.readUInt8(inner + 8);
          if (version === 1 && inner + 36 <= end) {
            const timescale = buffer.readUInt32BE(inner + 28);
            const dur = Number(buffer.readBigUInt64BE(inner + 32));
            return timescale > 0 ? dur / timescale : null;
          }
          const timescale = buffer.readUInt32BE(inner + 20);
          const dur = buffer.readUInt32BE(inner + 24);
          return timescale > 0 ? dur / timescale : null;
        }
        inner += childSize;
      }
      return null;
    }
    offset += size;
  }
  return null;
}

const { cloudName, apiKey, apiSecret } = config.cloudinary;
export const hasCloud = Boolean(cloudName && apiKey && apiSecret);
export const uploads = join(root, '.local', 'uploads');

if (hasCloud) {
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
}
export { cloudinary };

export const uploadLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 35,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) =>
    next(new HttpError(429, 'Too many uploads. Try again in a few minutes.', 'RATE_LIMIT')),
});

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_CONCURRENT_UPLOADS = 4;
let activeUploads = 0;

function limitConcurrency(req, res, next) {
  if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
    return next(
      new HttpError(503, 'Too many uploads in progress. Try again in a moment.', 'UPLOAD_BUSY'),
    );
  }
  activeUploads += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    activeUploads = Math.max(0, activeUploads - 1);
  };
  res.once('finish', release);
  res.once('close', release);
  next();
}

const signatures = {
  jpg: (data) => data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff,
  png: (data) =>
    data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  webp: (data) =>
    data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP',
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

function createCloudinaryStreamStorage(kind) {
  const sigMap = kind === 'video' ? videoSignatures : signatures;
  const maxBytes = kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  const invalidMsg =
    kind === 'video' ? 'Choose an MP4 or WebM video.' : 'Choose a JPEG, PNG, or WebP image.';
  const options =
    kind === 'video'
      ? { folder: 'just-play/videos', resource_type: 'video' }
      : {
          folder: 'just-play/images',
          resource_type: 'image',
          transformation: [
            { width: 640, height: 640, crop: 'limit', quality: 'auto', fetch_format: 'auto' },
          ],
        };

  return {
    _handleFile(_req, file, callback) {
      let head = Buffer.alloc(0);
      let decided = false;
      let total = 0;
      let pass = null;
      let failed = false;

      const fail = (err) => {
        if (failed) return;
        failed = true;
        file.stream.unpipe();
        pass?.destroy();
        callback(err);
      };

      file.stream.on('data', (chunk) => {
        if (failed) return;
        total += chunk.length;
        if (total > maxBytes) {
          return fail(new HttpError(413, 'That file is too large.', 'FILE_TOO_LARGE'));
        }
        if (!decided) {
          head = Buffer.concat([head, chunk]);
          if (head.length < 12) return;
          const extension = Object.keys(sigMap).find((k) => sigMap[k](head));
          if (!extension) {
            return fail(new HttpError(422, invalidMsg));
          }
          decided = true;
          pass = new PassThrough();
          const up = cloudinary.uploader.upload_stream(options, (error, result) => {
            if (error) return fail(error);
            callback(null, {
              cloudinaryUrl: result.secure_url,
              cloudinaryPublicId: result.public_id,
              duration: typeof result.duration === 'number' ? result.duration : null,
              size: total,
            });
          });
          pass.pipe(up);
          pass.write(head);
          head = Buffer.alloc(0);
        } else {
          pass.write(chunk);
        }
      });

      file.stream.on('end', () => {
        if (failed) return;
        if (!decided) {
          const extension = Object.keys(sigMap).find((k) => sigMap[k](head));
          if (!extension) {
            return fail(new HttpError(422, invalidMsg));
          }
          decided = true;
          const up = cloudinary.uploader.upload_stream(options, (error, result) => {
            if (error) return fail(error);
            callback(null, {
              cloudinaryUrl: result.secure_url,
              cloudinaryPublicId: result.public_id,
              duration: typeof result.duration === 'number' ? result.duration : null,
              size: total,
            });
          });
          up.end(head);
          return;
        }
        pass?.end();
      });

      file.stream.on('error', fail);
    },
    _removeFile(_req, file, callback) {
      if (file?.cloudinaryPublicId && hasCloud) {
        cloudinary.uploader
          .destroy(file.cloudinaryPublicId, { resource_type: kind })
          .catch(() => {});
      }
      callback(null);
    },
  };
}

export async function deleteMomentMedia(moment) {
  if (!moment) return;
  if (hasCloud && moment.cloudinaryPublicId) {
    await cloudinary.uploader
      .destroy(moment.cloudinaryPublicId, { resource_type: 'video' })
      .catch(() => {});
  }
  if (!isProduction && moment.videoUrl?.startsWith('/uploads/')) {
    const file = moment.videoUrl.replace('/uploads/', '');
    if (/^[a-f0-9-]{36}\.(mp4|webm)$/.test(file)) {
      await unlink(join(uploads, file)).catch(() => {});
    }
  }
}

export function mediaRouter() {
  const router = Router();
  const imageUpload = multer({
    storage: hasCloud ? createCloudinaryStreamStorage('image') : multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 },
  });
  const videoUpload = multer({
    storage: hasCloud ? createCloudinaryStreamStorage('video') : multer.memoryStorage(),
    limits: { fileSize: MAX_VIDEO_BYTES, files: 1, fields: 0 },
  });

  router.post(
    '/image',
    uploadLimit,
    limitConcurrency,
    requireAuth,
    imageUpload.single('image'),
    async (req, res) => {
      const file = req.file;
      if (!file) throw new HttpError(422, 'Choose a JPEG, PNG, or WebP image.');
      if (file.cloudinaryUrl) {
        return success(res, { url: file.cloudinaryUrl, publicId: file.cloudinaryPublicId }, 201);
      }
      const extension = Object.keys(signatures).find((kind) => signatures[kind](file.buffer));
      if (!extension) throw new HttpError(422, 'Choose a JPEG, PNG, or WebP image.');
      success(res, { url: await saveLocal(file.buffer, extension) }, 201);
    },
  );

  router.post(
    '/video',
    uploadLimit,
    limitConcurrency,
    requireAuth,
    videoUpload.single('video'),
    async (req, res) => {
      const file = req.file;
      if (!file) throw new HttpError(422, 'Choose an MP4 or WebM video.');
      if (file.cloudinaryUrl) {
        if (typeof file.duration === 'number' && file.duration > MAX_MOMENT_DURATION) {
          await cloudinary.uploader
            .destroy(file.cloudinaryPublicId, { resource_type: 'video' })
            .catch(() => {});
          throw new HttpError(422, 'Moments must be 60 seconds or shorter.', 'VIDEO_TOO_LONG');
        }
        await UploadedMedia.create({
          url: file.cloudinaryUrl,
          publicId: file.cloudinaryPublicId,
          userId: req.userId,
          kind: 'video',
          duration: file.duration ?? null,
        });
        return success(
          res,
          {
            url: file.cloudinaryUrl,
            publicId: file.cloudinaryPublicId,
            duration: file.duration ?? null,
          },
          201,
        );
      }
      const extension = Object.keys(videoSignatures).find((kind) =>
        videoSignatures[kind](file.buffer),
      );
      if (!extension) throw new HttpError(422, 'Choose an MP4 or WebM video.');
      const measuredDuration = extension === 'mp4' ? mp4DurationSeconds(file.buffer) : null;
      if (typeof measuredDuration === 'number' && measuredDuration > MAX_MOMENT_DURATION) {
        throw new HttpError(422, 'Moments must be 60 seconds or shorter.', 'VIDEO_TOO_LONG');
      }
      const url = await saveLocal(file.buffer, extension);
      await UploadedMedia.create({
        url,
        userId: req.userId,
        kind: 'video',
        duration: measuredDuration ?? null,
      });
      success(res, { url, duration: measuredDuration ?? null }, 201);
    },
  );

  return router;
}
