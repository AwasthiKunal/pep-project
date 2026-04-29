'use strict';

const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const { PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { v4: uuidv4 } = require('uuid');
const s3Client = require('../config/s3');

const router = express.Router();

// ── Constants ───────────────────────────────────────────────────────────────
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png'];
const BUCKET_NAME = process.env.S3_BUCKET_NAME;
const AWS_REGION = process.env.AWS_REGION || 'us-east-1';

// ── Multer configuration ────────────────────────────────────────────────────
const storage = multer.memoryStorage();

const fileFilter = (_req, file, cb) => {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    const err = new multer.MulterError('LIMIT_UNEXPECTED_FILE');
    err.message = 'Only JPEG and PNG images are allowed';
    err.status = 400;
    cb(err, false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE },
});

// ── Helper: build public S3 URL ─────────────────────────────────────────────
const buildS3Url = (key) =>
  `https://${BUCKET_NAME}.s3.${AWS_REGION}.amazonaws.com/${key}`;

// ── Helper: generate a signed URL (bonus) ───────────────────────────────────
const buildSignedUrl = async (key) => {
  const command = new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key });
  return getSignedUrl(s3Client, command, { expiresIn: 3600 }); // 1 hour
};

// ── POST /upload ────────────────────────────────────────────────────────────
router.post('/', upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided. Use field name "image".' });
    }

    if (!BUCKET_NAME) {
      return res.status(500).json({ error: 'S3_BUCKET_NAME is not configured on the server.' });
    }

    const ext = req.file.mimetype === 'image/png' ? 'png' : 'jpg';
    const key = `uploads/${uuidv4()}.${ext}`;

    // ── Bonus: resize image to max 1920 px wide (preserves aspect ratio) ───
    let imageBuffer = req.file.buffer;
    imageBuffer = await sharp(imageBuffer)
      .resize({ width: 1920, withoutEnlargement: true })
      .toBuffer();

    // ── Upload to S3 ────────────────────────────────────────────────────────
    const putCommand = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      Body: imageBuffer,
      ContentType: req.file.mimetype,
    });

    await s3Client.send(putCommand);

    const publicUrl = buildS3Url(key);

    // ── Bonus: generate a signed URL in addition to the public URL ──────────
    let signedUrl;
    try {
      signedUrl = await buildSignedUrl(key);
    } catch (_e) {
      // Non-critical — don't fail the whole request if signing fails
      signedUrl = null;
    }

    const PORT = process.env.PORT || 3001;
    console.log(`[Instance :${PORT}] Uploaded ${key} (${imageBuffer.length} bytes)`);

    return res.status(200).json({
      url: publicUrl,
      ...(signedUrl && { signed_url: signedUrl }),
      key,
      size_bytes: imageBuffer.length,
    });
  } catch (err) {
    return next(err);
  }
});

// ── Multer / validation error handler (must be after the route) ─────────────
// eslint-disable-next-line no-unused-vars
router.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File size must not exceed 2 MB' });
    }
    return res.status(400).json({ error: err.message });
  }
  // Re-throw to global handler
  throw err;
});

module.exports = router;
