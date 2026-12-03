/** Records unique same-origin requests (method + URL) observed on attached pages. */

export interface CollectedRequest {
  method: string;
  url: string;
  resourceType: string;
}

export interface ObservedRequest {
  url(): string;
  method(): string;
  resourceType(): string;
}

export interface RequestSource {
  on(event: 'request', listener: (request: ObservedRequest) => void): unknown;
}

export interface RequestCollector {
  readonly requests: CollectedRequest[];
  attach(page: RequestSource): void;
}

export function createRequestCollector(origin: string): RequestCollector {
  const requests: CollectedRequest[] = [];
  const keys = new Set<string>();
  return {
    requests,
    attach(page) {
      page.on('request', (request) => {
        try {
          const url = new URL(request.url());
          if (url.origin !== origin) return;
          const item = { method: request.method(), url: url.toString(), resourceType: request.resourceType() };
          const key = `${item.method} ${item.url}`;
          if (!keys.has(key)) {
            keys.add(key);
            requests.push(item);
          }
        } catch {
          // Unparseable request URLs are outside every scope; ignore them.
        }
      });
    },
  };
}
