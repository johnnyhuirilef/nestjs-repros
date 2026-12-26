import { appendFileSync } from 'node:fs';
import * as net from 'node:net';

// Holds port 6222, which the NATS container of integration/docker-compose.yml
// publishes in CI, and makes Math.random() return 0.6222. The spec then picks
// 6222 as its TCP port, as it did in the failing CircleCI run.
const PORT = 6222;

const holder = net.createServer();
await new Promise<void>(resolve => holder.listen(PORT, '0.0.0.0', resolve));
appendFileSync(process.env.REPRO_LOG ?? '/dev/null', `holding ${PORT}\n`);

Math.random = () => PORT / 10000;
