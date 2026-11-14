const endpoint = 'wss://centrifugo.donationalerts.com/connection/websocket';
type Socket = Pick<
  WebSocket,
  'send' | 'close' | 'addEventListener' | 'removeEventListener'
>;
type Failure =
  | 'transport'
  | 'protocol'
  | 'authorization'
  | 'timeout'
  | 'backpressure'
  | 'intake';

/** One authenticated Centrifugo v2 session. The owner supervises leases/reconnect.
 * No credentials or provider payloads are included in failure notifications.
 */
export class DonationAlertsSocket {
  private readonly socket: Socket;
  private state:
    'connecting' | 'authorizing' | 'subscribing' | 'ready' | 'stopped' =
    'connecting';
  private timeout?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private pingId = 2;
  private waitingPing?: number;
  private queued = 0;
  private queue = Promise.resolve();
  private readonly channel: string;

  public constructor(
    private readonly options: {
      accountId: string;
      connectionToken: string;
      authorize: (
        clientId: string,
      ) => Promise<{ channel: string; token: string } | undefined>;
      receive: (resource: unknown) => Promise<void>;
      ready?: () => void;
      stopped?: () => void;
      failed: (reason: Failure) => void;
      createSocket?: (url: string) => Socket;
    },
  ) {
    if (
      !/^[1-9]\d{0,19}$/.test(options.accountId) ||
      !options.connectionToken.trim()
    )
      throw new Error('Invalid DonationAlerts socket context.');
    this.channel = `$alerts:donation_${options.accountId}`;
    this.socket = (options.createSocket ?? ((url) => new WebSocket(url)))(
      endpoint,
    );
    this.socket.addEventListener('open', this.open);
    this.socket.addEventListener('message', this.message);
    this.socket.addEventListener('close', this.closed);
    this.socket.addEventListener('error', this.closed);
    this.armTimeout();
  }

  public get receiving() {
    return this.state === 'ready';
  }
  public get stopped() {
    return this.state === 'stopped';
  }
  private isStopped() {
    return this.state === 'stopped';
  }

  public stop() {
    if (this.state === 'stopped') return;
    this.state = 'stopped';
    clearTimeout(this.timeout);
    clearInterval(this.heartbeat);
    this.socket.removeEventListener('open', this.open);
    this.socket.removeEventListener('message', this.message);
    this.socket.removeEventListener('close', this.closed);
    this.socket.removeEventListener('error', this.closed);
    try {
      this.socket.close();
    } catch {
      /* No provider exception is propagated. */
    }
    this.options.stopped?.();
  }

  private fail(reason: Failure) {
    if (this.state === 'stopped') return;
    this.stop();
    this.options.failed(reason);
  }
  private armTimeout() {
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => this.fail('timeout'), 10_000);
    this.timeout.unref?.();
  }
  private send(value: unknown) {
    try {
      this.socket.send(JSON.stringify(value));
    } catch {
      this.fail('transport');
    }
  }
  private readonly open = () => {
    if (this.state !== 'connecting') return;
    this.send({ id: 1, params: { token: this.options.connectionToken } });
  };
  private readonly closed = () => this.fail('transport');
  private readonly message = (event: Event) => {
    if (this.state === 'stopped') return;
    const value = (event as MessageEvent<unknown>).data;
    if (typeof value !== 'string' || Buffer.byteLength(value) > 262_144) {
      this.fail('protocol');
      return;
    }
    // v2 JSON transport batches replies separated by newlines, not JSON arrays.
    const lines = value.split('\n').filter((line) => line.trim());
    if (this.queued + lines.length > 128) {
      this.fail('backpressure');
      return;
    }
    for (const line of lines) {
      this.queued++;
      this.queue = this.queue
        .then(async () => {
          if (this.state === 'stopped') return;
          let reply: unknown;
          try {
            reply = JSON.parse(line);
          } catch {
            this.fail('protocol');
            return;
          }
          await this.handle(reply);
        })
        .catch(() => this.fail('intake'))
        .finally(() => {
          this.queued--;
        });
    }
  };

  private async handle(value: unknown) {
    const reply = record(value);
    if (!reply) {
      this.fail('protocol');
      return;
    }
    if (reply.error) {
      this.fail('authorization');
      return;
    }
    const result = record(reply.result);
    if (reply.id === 1 && this.state === 'connecting') {
      if (
        typeof result?.client !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          result.client,
        )
      ) {
        this.fail('protocol');
        return;
      }
      this.state = 'authorizing';
      let grant;
      try {
        grant = await this.options.authorize(result.client);
      } catch {
        this.fail('authorization');
        return;
      }
      if (this.isStopped()) return;
      if (!grant || grant.channel !== this.channel || !grant.token.trim()) {
        this.fail('authorization');
        return;
      }
      this.state = 'subscribing';
      this.armTimeout();
      this.send({ id: 2, method: 1, params: grant });
      return;
    }
    if (reply.id === 2 && this.state === 'subscribing') {
      if (
        !result ||
        (result.channel !== undefined && result.channel !== this.channel)
      ) {
        this.fail('protocol');
        return;
      }
      this.state = 'ready';
      clearTimeout(this.timeout);
      this.heartbeat = setInterval(() => {
        if (this.state !== 'ready') return;
        this.waitingPing = ++this.pingId;
        this.armTimeout();
        this.send({ id: this.waitingPing, method: 7 });
      }, 25_000);
      this.heartbeat.unref?.();
      this.options.ready?.();
      return;
    }
    if (this.waitingPing !== undefined && reply.id === this.waitingPing) {
      this.waitingPing = undefined;
      clearTimeout(this.timeout);
      return;
    }
    if (reply.id !== undefined && reply.id !== 0) return;
    if (!result || this.state !== 'ready' || result.channel !== this.channel)
      return;
    if (result.type === 3) {
      this.fail('authorization');
      return;
    }
    if (result.type !== undefined && result.type !== 0) return; // Ignore join/leave.
    const publication = record(result.data);
    if (!publication || !record(publication.data)) {
      this.fail('protocol');
      return;
    }
    await this.options.receive(publication.data);
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
