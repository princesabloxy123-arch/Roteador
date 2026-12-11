export interface AuthStatusResponse {
  configured: boolean;
  viaEnv: boolean;
  authenticated: boolean;
}

export interface HostNodeState {
  id: string;
  name: string;
  nodeToken: string;
  observedIpv4: string;
  lastSeenAt: string | null;
  online: boolean;
  downMbps: number;
  upMbps: number;
  totalMbps: number;
  totalUsedBytes: number;
  activeStreams: number;
}

export interface ClientDeviceState {
  id: string;
  label: string;
  allowedIp: string;
  tunnelIp: string;
  clientToken: string;
  quotaMb: number;
  usedBytes: number;
  status: 'liberado' | 'bloqueado';
  createdAt: string;
  connectedSockets: number;
  downMbps: number;
  upMbps: number;
  totalMbps: number;
  activeStreams: number;
}

export interface TcpConnectionSnapshot {
  streamId: string;
  clientId: string;
  deviceLabel: string;
  sourceIp: string;
  tunnelIp: string;
  targetHost: string;
  targetPort: number;
  protocol: string;
  state: 'SYN_SENT' | 'ESTABLISHED' | 'CLOSING';
  bytesUp: number;
  bytesDown: number;
  downMbps: number;
  upMbps: number;
  totalMbps: number;
  startedAt: string;
}

export interface TcpProtocolLogEntry {
  id: string;
  timestamp: string;
  protocol: string;
  tcpState: 'SYN' | 'ESTABLISHED' | 'DATA' | 'FIN' | 'RST' | 'WS_HOST' | 'PING';
  sourceIp: string;
  tunnelIp: string;
  target: string;
  deviceLabel: string;
  mbps: number;
  bytesTransferred: number;
  message: string;
}

export interface TrafficTerminalEntry {
  id: string;
  timestamp: string;
  kind: 'host' | 'stream' | 'quota' | 'control';
  deviceLabel: string;
  target: string;
  mbps: number;
  bytesTransferred: number;
  message: string;
}

export interface AdminDashboardState {
  origin: string;
  wsBase: string;
  hostNode: HostNodeState;
  clients: ClientDeviceState[];
  activeTcpConnections: TcpConnectionSnapshot[];
  tcpTerminal: TcpProtocolLogEntry[];
  trafficTerminal: TrafficTerminalEntry[];
}

export interface PublicClientSetupInfo {
  label: string;
  allowedIp: string;
  tunnelIp: string;
  status: 'liberado' | 'bloqueado';
  quotaMb: number;
  usedMb: number;
  hostOnline: boolean;
}

export interface HostConnectionTestResult {
  ok: boolean;
  hostOnline: boolean;
  latencyMs: number;
  internetReachable: boolean;
  observedIpv4?: string;
  platform: string;
  nodeVersion: string;
  message: string;
  testedAt?: string;
}
