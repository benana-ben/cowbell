// Starts the dev server with the packager hostname pinned to this machine's
// real LAN address.
//
// Expo picks the address it puts in the QR code by walking Node's interface
// list and taking the first non-internal IPv4. This machine carries several
// disconnected adapters that still hold 169.254.x.x link-local addresses, and
// Windows ranks one of them (Ethernet 3, metric 5) ahead of the Wi-Fi that
// actually carries traffic (metric 30). When one of those wins, the QR encodes
// an address the phone cannot reach and the scan hangs until it times out --
// intermittently, since which adapter is enumerated varies between runs.
//
// Resolving the address here rather than hardcoding it keeps this working
// across DHCP lease changes and different networks.

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import os from 'node:os';

const LINK_LOCAL = /^169\.254\./;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/;

function lanAddresses() {
  const found = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (LINK_LOCAL.test(a.address)) continue;   // adapter with no DHCP lease
      found.push({ name, address: a.address });
    }
  }
  // A routable private address beats anything else on offer.
  return found.sort((a, b) => PRIVATE.test(b.address) - PRIVATE.test(a.address));
}

const args = process.argv.slice(2);
const env = { ...process.env };

// --tunnel and --localhost deliberately do not use a LAN address, so pinning
// one would fight the flag the caller asked for.
const picksOwnHost = args.some(a => a === '--tunnel' || a === '--localhost');

if (!picksOwnHost && !env.REACT_NATIVE_PACKAGER_HOSTNAME) {
  const [best, ...rest] = lanAddresses();
  if (best) {
    env.REACT_NATIVE_PACKAGER_HOSTNAME = best.address;
    console.log(`Serving on ${best.address} (${best.name})`);
    if (rest.length) {
      const others = rest.map(r => `${r.address} (${r.name})`).join(', ');
      console.log(`Other addresses available, not used: ${others}`);
    }
  } else {
    console.log('No routable LAN address found; letting Expo choose.');
    console.log('If the QR code shows a 169.254.x.x address, check Wi-Fi.');
  }
}

const require = createRequire(import.meta.url);
const cli = require.resolve('expo/bin/cli');

const child = spawn(process.execPath, [cli, 'start', ...args], {
  stdio: 'inherit',
  env,
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
