// The standalone proxy: settings, detection and connection tests.

export interface ProxySettings {
  enabled: boolean;
  /** http://, https://, socks5:// or socks5h:// (optional username:password@host:port). */
  url: string;
  /** Pass --disable-http2 (and GODEBUG=http2client=0) when launching Antigravity. */
  forceHttp1: boolean;
}

export interface DetectedProxy {
  url: string;
  protocol: 'http' | 'socks5';
  port: number;
  source: 'port' | 'system' | 'env';
  label: string;
}

export interface ProxyTestResult {
  ok: boolean;
  proxyReachable: boolean;
  latencyMs?: number;
  targetStatus?: number;
  targetUrl: string;
  forceHttp1: boolean;
  usedRelay: boolean;
  error?: string;
  checkedAt: string;
}

export interface ProxyStatusResponse {
  enabled: boolean;
  /** Password redacted when present (http://user:•••@host:port). */
  url: string;
  hasAuth: boolean;
  forceHttp1: boolean;
  relay: {
    running: boolean;
    url: string | null;
    /** The loopback port it listens on; kept across starts so launch flags stay valid. */
    port: number | null;
    /** Since this ZeroG service started: the kept port was taken by another program and the relay moved. */
    moved?: { from: number; to: number; at: string };
    error?: string;
  };
  effectiveProxyUrl: string | null;
  launchArgs: string[];
  detected: DetectedProxy[];
}
