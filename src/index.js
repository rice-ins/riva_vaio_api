const config = require('./configs');
const app = require('./app');
const db = require('./db');

const start = async () => {
  await db.connect(config.mongoUri);
  const server = app.listen(config.port, () => {
    console.log(
      `[vaio-api] đang chạy ở cổng ${config.port} (${config.NODE_ENV})`,
    );
  });

  const shutdown = (signal) => {
    console.log(`[vaio-api] nhận ${signal}, đang dừng…`);
    server.close(async () => {
      await db.disconnect();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

start().catch((err) => {
  console.error('[vaio-api] không khởi động được:', err.message);
  process.exit(1);
});
