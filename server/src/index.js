import { createServer } from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { attachRealtime } from './realtime.js';
import { connectDatabase } from './db.js';

const disconnect = await connectDatabase();
const app = createApp();
const server = createServer(app);
const io = attachRealtime(server, app);
server.listen(config.port, () => console.info('Just Play API at http://localhost:' + config.port));
async function close() {
  await io.close();
  await disconnect();
}
process.once('SIGINT', close);
process.once('SIGTERM', close);
