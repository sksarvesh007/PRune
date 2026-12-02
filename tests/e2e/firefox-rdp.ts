import net from 'node:net';

interface RdpMessage {
  from?: string;
  [key: string]: unknown;
}

class FirefoxRdpClient {
  private readonly socket: net.Socket;
  private buffer = Buffer.alloc(0);
  private readonly waiters: Array<(msg: RdpMessage) => void> = [];

  private constructor(socket: net.Socket) {
    this.socket = socket;
    socket.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.drainMessages();
    });
  }

  static async connect(port: number, retries = 25): Promise<FirefoxRdpClient> {
    let lastError: Error | null = null;
    for (let i = 0; i < retries; i++) {
      try {
        const socket = await new Promise<net.Socket>((resolve, reject) => {
          const s = net.createConnection(port, '127.0.0.1');
          s.once('connect', () => resolve(s));
          s.once('error', (err) => {
            s.destroy();
            reject(err);
          });
        });
        const client = new FirefoxRdpClient(socket);
        await client.nextMessage(); // Consume initial root greeting
        return client;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    throw lastError ?? new Error(`Failed to connect to Firefox RDP on port ${port}`);
  }

  private drainMessages(): void {
    while (true) {
      const colonIdx = this.buffer.indexOf(0x3a); // ':'
      if (colonIdx === -1) return;
      const len = Number.parseInt(this.buffer.subarray(0, colonIdx).toString('ascii'), 10);
      if (!Number.isFinite(len) || this.buffer.length < colonIdx + 1 + len) return;

      const jsonBuf = this.buffer.subarray(colonIdx + 1, colonIdx + 1 + len);
      this.buffer = this.buffer.subarray(colonIdx + 1 + len);
      const parsed = JSON.parse(jsonBuf.toString('utf8')) as RdpMessage;
      const waiter = this.waiters.shift();
      if (waiter) waiter(parsed);
    }
  }

  private nextMessage(): Promise<RdpMessage> {
    return new Promise((resolve) => {
      this.waiters.push(resolve);
    });
  }

  async request(payload: Record<string, unknown>): Promise<RdpMessage> {
    const raw = JSON.stringify(payload);
    const frame = `${Buffer.byteLength(raw, 'utf8')}:${raw}`;
    const responsePromise = this.nextMessage();
    this.socket.write(frame);
    return responsePromise;
  }

  close(): void {
    this.socket.destroy();
  }
}

export async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close();
        reject(new Error('Could not allocate free port'));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

export async function installFirefoxTempAddon(
  rdpPort: number,
  addonPath: string,
  addonId: string,
): Promise<{ extensionBaseUrl: string }> {
  const client = await FirefoxRdpClient.connect(rdpPort);
  try {
    const root = await client.request({ to: 'root', type: 'getRoot' });
    const addonsActor = root.addonsActor;
    if (typeof addonsActor !== 'string') {
      throw new Error('Firefox RDP did not expose addonsActor');
    }

    await client.request({
      to: addonsActor,
      type: 'installTemporaryAddon',
      addonPath,
    });

    const listResp = await client.request({ to: 'root', type: 'listAddons' });
    const addons = Array.isArray(listResp.addons) ? (listResp.addons as Array<Record<string, unknown>>) : [];
    const installed = addons.find((a) => a.id === addonId);
    const manifestUrl = installed?.manifestURL;
    if (typeof manifestUrl !== 'string') {
      throw new Error(`Addon ${addonId} was not found in Firefox listAddons response`);
    }

    const parsed = new URL(manifestUrl);
    return { extensionBaseUrl: `${parsed.protocol}//${parsed.host}` };
  } finally {
    client.close();
  }
}
