import http from 'node:http';
import { config } from './config.js';
import { openDatabase } from './db/database.js';
import { createApp } from './app.js';

const db = openDatabase(config.dbPath);
const server = http.createServer(createApp({ db, config }));

server.listen(config.port, config.host, () => {
  console.log(`Налоговый сервис запущен: http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
});

function shutdown(signal) {
  console.log(`${signal}: завершение работы...`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
