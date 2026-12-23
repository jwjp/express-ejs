// modules/uploader.js

import multer from 'multer';
import path from 'path';
import fs from 'fs/promises';
import createError from 'http-errors';
import crypto from 'crypto';

// Basic configuration
const config = {
  maxSize: 5 * 1024 * 1024, // 5MB
  maxFiles: 10,
  allowedTypes: ['image/jpeg', 'image/png', 'image/gif'],
  uploadPath: 'public/uploads'
};

const extensionsByType = new Map([
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/png', ['.png']],
  ['image/gif', ['.gif']]
]);

// The MIME type is client-supplied, so the stored extension must match it too.
const isAllowedFile = (file, allowedTypes) => {
  const extension = path.extname(file.originalname).toLowerCase();
  return allowedTypes.includes(file.mimetype)
    && (extensionsByType.get(file.mimetype) || []).includes(extension);
};

// Local Storage
const localStorage = (destination) => async (file, customPath) => {
  const safeOriginalName = path.basename(file.originalname).replace(/[^\w.-]/g, '_');
  const filename = `${Date.now()}-${crypto.randomUUID()}-${safeOriginalName}`;
  const fullPath = path.join(destination, customPath);
  const filepath = path.join(fullPath, filename);

  await fs.mkdir(fullPath, { recursive: true });
  await fs.writeFile(filepath, file.buffer);

  return `/${path.relative('public', filepath).replace(/\\/g, '/')}`;
};

// Create uploader. Only local disk is implemented.
const createUploader = ({
                          destination = config.uploadPath,
                          fileSize = config.maxSize,
                          maxFiles = config.maxFiles,
                          allowedTypes = config.allowedTypes,
                          storage = 'local',
                          customPath = ''
                        } = {}) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize, files: maxFiles },
    fileFilter: (req, file, cb) => {
      isAllowedFile(file, allowedTypes)
        ? cb(null, true)
        : cb(createError(400, 'Unsupported file format.'), false);
    }
  });

  const uploadToStorage = localStorage(destination);

  const handleUpload = async (req, res, next) => {
    try {
      if (!req.file && !req.files) return next();

      const selected = storage || 'local';
      if (selected !== 'local') {
        return next(createError(501, `Storage "${selected}" is not available. Set STORAGE_TYPE=local.`));
      }

      const files = req.files || [req.file];
      await Promise.all(
        files.map(async file => {
          file.location = await uploadToStorage(file, customPath);
        })
      );

      next();
    } catch (error) {
      next(error.status ? error : createError(500, 'File upload failed'));
    }
  };

  return {
    single: (fieldName) => [upload.single(fieldName), handleUpload],
    array: (fieldName, maxCount) => [upload.array(fieldName, maxCount), handleUpload]
  };
};

// Uploader
const uploader = {
  profile: createUploader({
    destination: 'public/uploads/profiles',
    fileSize: 1 * 1024 * 1024,
    storage: process.env.STORAGE_TYPE || 'local',
    customPath: 'images/'
  }),

  product: createUploader({
    destination: 'public/uploads/products',
    fileSize: 10 * 1024 * 1024,
    storage: process.env.STORAGE_TYPE || 'local',
    customPath: 'files/'
  }),

  sample: createUploader({
    destination: 'public/uploads/samples',
    fileSize: 2 * 1024 * 1024,
    storage: process.env.STORAGE_TYPE || 'local',
    customPath: 'images/'
  }),

  default: createUploader()
};

export default uploader;
