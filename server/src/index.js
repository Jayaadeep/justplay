import { createServer } from 'node:http';
import { createApp } from './app.js';
import { connectDatabase } from './config/database.js';
import { config, isProduction } from './config/env.js';
import { attachRealtime } from './realtime/socket.js';
import { startReminderJob } from './services/notification.service.js';

if (isProduction && !config.trustProxy) {
  console.warn(
    'Warning: TRUST_PROXY is 0 in production. Set TRUST_PROXY=1 when running behind a reverse proxy (Render, Railway, Heroku, Nginx) so rate limiting uses the real client IP.',
  );
}

const disconnect = await connectDatabase();
const app = createApp();
const server = createServer(app);
const io = attachRealtime(server, app);
const stopReminders = startReminderJob(app);
server.listen(config.port, () => console.info('Just Play API at http://localhost:' + config.port));
async function close() {
  stopReminders();
  await io.close();
  await disconnect();
}
process.once('SIGINT', close);
process.once('SIGTERM', close);
