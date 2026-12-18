import dns from 'node:dns';
import net from 'node:net';
import { env } from './env.js';

// Some local networks refuse DNS queries from the system resolver while a public
// resolver can resolve the database host. Keep the original hostname for TLS/SNI.
const resolver = env.databaseDnsServer ? new dns.Resolver() : null;
if (resolver) resolver.setServers([env.databaseDnsServer]);

const lookup = (hostname, options, callback) => {
  dns.lookup(hostname, options, (error, address, family) => {
    if (!error) return callback(null, address, family);
    resolver.resolve4(hostname, (fallbackError, addresses) => {
      if (fallbackError || !addresses?.length) return callback(fallbackError || error);
      const result = options.all ? addresses.map((item) => ({ address: item, family: 4 })) : addresses[0];
      callback(null, result, 4);
    });
  });
};

class DatabaseSocket extends net.Socket {
  connect(port, host) {
    return super.connect({ port, host, lookup });
  }
}

export const databaseStream = resolver ? () => new DatabaseSocket() : undefined;
