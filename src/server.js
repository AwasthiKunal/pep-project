'use strict';

require('dotenv').config();
const express = require('express');
const uploadRouter = require('./routes/upload');

const app = express();
const PORT = process.env.PORT || 3001;

// ── Request logger (shows which instance handled the request) ──────────────
app.use((req, res, next) => {
  console.log(`[Instance :${PORT}] ${new Date().toISOString()} ${req.method} ${req.url}`);
  next();
});

// ── Health check ───────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', instance: `localhost:${PORT}` });
});

// ── Upload route ───────────────────────────────────────────────────────────
app.use('/upload', uploadRouter);

// ── 404 catch-all ─────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ── Global error handler ───────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(`[Instance :${PORT}] Error:`, err.message);
  const status = err.status || 500;
  res.status(status).json({ error: err.message || 'Internal server error' });
});

// ── Start ──────────────────────────────────────────────────────────────────
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`[Instance :${PORT}] Server running on port ${PORT}`);
  });
}

module.exports = app;
