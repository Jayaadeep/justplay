import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth.middleware.js';
import { isProduction } from '../config/env.js';
import { UploadedMedia } from '../models/moment.model.js';
import {
  cloudinary,
  createCloudinaryStreamStorage,
  hasCloud,
  limitConcurrency,
  MAX_IMAGE_BYTES,
  MAX_MOMENT_DURATION,
  MAX_VIDEO_BYTES,
  mp4DurationSeconds,
  saveLocal,
  signatures,
  uploadLimit,
  videoSignatures,
} from '../services/media.service.js';
import { HttpError, success } from '../utils/httpError.js';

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

  const requireMediaStorage = (_req, _res, next) => {
    if (isProduction && !hasCloud) {
      return next(
        new HttpError(503, 'Media uploads require Cloudinary configuration in production.'),
      );
    }
    return next();
  };

  router.post(
    '/image',
    uploadLimit,
    limitConcurrency,
    requireAuth,
    requireMediaStorage,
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
    requireMediaStorage,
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
