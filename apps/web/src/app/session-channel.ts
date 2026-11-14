const channelName = 'boss-battle:session:v1';
type Channel = Pick<
  BroadcastChannel,
  'postMessage' | 'addEventListener' | 'removeEventListener' | 'close'
>;
type ChannelFactory = () => Channel;
const browserChannel: ChannelFactory = () => new BroadcastChannel(channelName);

export function notifySessionEnded(
  cacheCleared: boolean,
  create: ChannelFactory = browserChannel,
): boolean {
  let channel: Channel | undefined;
  try {
    channel = create();
    channel.postMessage({ type: 'session-ended', version: 1, cacheCleared });
    return true;
  } catch {
    return false;
  } finally {
    try {
      channel?.close();
    } catch {
      /* Notification failure cannot undo logout. */
    }
  }
}

export function subscribeToSessionEnd(
  onEnd: (cacheCleared: boolean) => void,
  create: ChannelFactory = browserChannel,
): () => void {
  let channel: Channel;
  try {
    channel = create();
  } catch {
    return () => {};
  }
  const listener = (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (
      data !== null &&
      typeof data === 'object' &&
      'type' in data &&
      data.type === 'session-ended' &&
      'version' in data &&
      data.version === 1 &&
      'cacheCleared' in data &&
      typeof data.cacheCleared === 'boolean'
    ) {
      onEnd(data.cacheCleared);
    }
  };
  channel.addEventListener('message', listener);
  return () => {
    channel.removeEventListener('message', listener);
    channel.close();
  };
}

export function observePrivateSessionEnd(
  onEnd: (cacheCleared: boolean) => void,
  events: EventTarget,
  create: ChannelFactory = browserChannel,
): () => void {
  let active = true;
  const end = (cacheCleared: boolean) => {
    if (!active) return;
    active = false;
    onEnd(cacheCleared);
  };
  const unsubscribe = subscribeToSessionEnd(end, create);
  // A back/forward-cache restoration must pass through fresh session gating.
  const restored = (event: Event) => {
    if ((event as PageTransitionEvent).persisted === true) end(true);
  };
  events.addEventListener('pageshow', restored);
  return () => {
    active = false;
    unsubscribe();
    events.removeEventListener('pageshow', restored);
  };
}
