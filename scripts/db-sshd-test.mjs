// Dev-only SSH server that runs exec requests through the local sh, for testing database dumps.
// usage: node scripts/db-sshd-test.mjs [port] [password]   (PATH of this process is used for commands)
import { spawn } from 'node:child_process';
import ssh2 from 'ssh2';

const { Server, utils } = ssh2;
const port = Number(process.argv[2]) || 2299;
const password = process.argv[3] || 'test';
const hostKey = utils.generateKeyPairSync('ed25519').private;

new Server({ hostKeys: [hostKey] }, (client) => {
  client.on('authentication', (ctx) => (ctx.method === 'password' && ctx.password === password ? ctx.accept() : ctx.reject(['password'])));
  client.on('ready', () => {
    client.on('session', (accept) => {
      accept().on('exec', (acceptExec, _reject, info) => {
        const stream = acceptExec();
        const proc = spawn('sh', ['-c', info.command], { stdio: 'pipe' });
        stream.pipe(proc.stdin);
        proc.stdout.pipe(stream, { end: false });
        proc.stderr.pipe(stream.stderr, { end: false });
        stream.on('close', () => proc.kill('SIGHUP'));
        proc.on('close', (code) => {
          stream.exit(code ?? 1);
          stream.end();
        });
      });
    });
  });
  client.on('error', () => {});
}).listen(port, '127.0.0.1', () => console.log(`test sshd on 127.0.0.1:${port}`));
