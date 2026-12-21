const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const config = require('./configs');
const { API_PREFIX } = require('./constants');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();

app.set('trust proxy', config.trustProxy);
app.disable('x-powered-by');

// Frontend ở origin khác vẫn nhúng / tải được file PDF.
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: config.clientOrigins,
    // Cho frontend đọc tên file khi tải bằng fetch/axios.
    exposedHeaders: ['Content-Disposition'],
  }),
);
app.use(express.json({ limit: '100kb' }));

app.get('/health', (req, res) => res.json({ status: 1, result: { ok: true } }));
app.use(API_PREFIX, routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
