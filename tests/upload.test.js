'use strict';

/**
 * Integration tests for POST /upload
 *
 * The AWS S3 client is mocked so that no real AWS credentials are needed.
 * You can run these tests in CI without any cloud access.
 */

// ── Mock @aws-sdk/client-s3 before anything imports it ─────────────────────
jest.mock('@aws-sdk/client-s3', () => {
  const mockSend = jest.fn().mockResolvedValue({});
  const mockS3Client = jest.fn().mockImplementation(() => ({ send: mockSend }));
  return {
    S3Client: mockS3Client,
    PutObjectCommand: jest.fn().mockImplementation((params) => params),
    GetObjectCommand: jest.fn(),
  };
});

// ── Mock @aws-sdk/s3-request-presigner ─────────────────────────────────────
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn().mockResolvedValue('https://mock-signed-url.example.com/test.jpg'),
}));

// ── Mock sharp (image processing) ──────────────────────────────────────────
jest.mock('sharp', () => {
  return jest.fn().mockImplementation(() => ({
    resize: jest.fn().mockReturnThis(),
    toBuffer: jest.fn().mockResolvedValue(Buffer.from('mock-image-data')),
  }));
});

// ── Set required env vars ───────────────────────────────────────────────────
process.env.S3_BUCKET_NAME = 'test-bucket';
process.env.AWS_REGION = 'us-east-1';
process.env.AWS_ACCESS_KEY_ID = 'test-key';
process.env.AWS_SECRET_ACCESS_KEY = 'test-secret';

const request = require('supertest');
const app = require('../src/server');

// ── Helpers ─────────────────────────────────────────────────────────────────
const VALID_JPEG = Buffer.alloc(1024, 0xff); // 1 KB – well under 2 MB limit
const OVERSIZED  = Buffer.alloc(3 * 1024 * 1024, 0xff); // 3 MB – over limit
const TEXT_DATA  = Buffer.from('This is plain text, not an image');

describe('POST /upload', () => {
  // ── 1. Rejects non-image files ───────────────────────────────────────────
  it('should reject a plain-text file with HTTP 400', async () => {
    const res = await request(app)
      .post('/upload')
      .attach('image', TEXT_DATA, { filename: 'test.txt', contentType: 'text/plain' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
    expect(res.body.error).toMatch(/JPEG|PNG|image/i);
  });

  // ── 2. Rejects oversized files ───────────────────────────────────────────
  it('should reject a file larger than 2 MB with HTTP 400', async () => {
    const res = await request(app)
      .post('/upload')
      .attach('image', OVERSIZED, { filename: 'big.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
    expect(res.body.error).toMatch(/2 MB|size/i);
  });

  // ── 3. Accepts a valid JPEG ──────────────────────────────────────────────
  it('should upload a valid JPEG and return a URL with HTTP 200', async () => {
    const res = await request(app)
      .post('/upload')
      .attach('image', VALID_JPEG, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('url');
    expect(res.body.url).toMatch(/^https:\/\/test-bucket\.s3\./);
    expect(res.body).toHaveProperty('key');
  });

  // ── 4. Accepts a valid PNG ───────────────────────────────────────────────
  it('should upload a valid PNG and return a URL with HTTP 200', async () => {
    const res = await request(app)
      .post('/upload')
      .attach('image', VALID_JPEG, { filename: 'photo.png', contentType: 'image/png' });

    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/\.png$/);
  });

  // ── 5. Rejects missing file ──────────────────────────────────────────────
  it('should return 400 when no file is attached', async () => {
    const res = await request(app).post('/upload');

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  // ── 6. Health check is reachable ────────────────────────────────────────
  it('GET /health should return status ok', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});
