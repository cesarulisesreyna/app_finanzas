import { execFileSync } from 'node:child_process';
import net from 'node:net';
import { join } from 'node:path';

const port = Number(process.env.PORT_DEMO ?? 5174);
const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');

execFileSync(join(sdk, 'platform-tools', 'adb'), ['reverse', `tcp:${port}`, `tcp:${port}`]);

net
  .createServer((client) => {
    const backend = net.connect(port, '::1');
    client.pipe(backend).pipe(client);
    client.on('error', () => backend.destroy());
    backend.on('error', () => client.destroy());
  })
  .on('error', (err) => {
    if (err.code !== 'EADDRINUSE') throw err;
    console.log(`El backend ya escucha en IPv4: no hace falta puente. Puerto ${port} redirigido.`);
  })
  .listen(port, '127.0.0.1', () => console.log(`Puente listo: emulador → localhost:${port}. Ctrl+C para cerrar.`));
