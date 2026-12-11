import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  LogOut,
  MessageCircle,
  Network,
  PauseCircle,
  Plus,
  RadioTower,
  RefreshCw,
  RotateCcw,
  Server,
  SlidersHorizontal,
  Smartphone,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import heroPlatformImg from './assets/images/hero_plataforma_internet_1796950186327.jpg';
import towerSetupLogoImg from './assets/images/logo_torre_setup_1796950186871.jpg';
import { TowerFrequencyPlayer } from './components/TowerFrequencyPlayer';
import {
  AdminDashboardState,
  AuthStatusResponse,
  ClientDeviceState,
  HostConnectionTestResult,
  PublicClientSetupInfo,
} from './types/network';

function formatBytesDetailed(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatClockTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('pt-BR', { hour12: false });
  } catch {
    return '--:--:--';
  }
}

function formatQuotaLabel(quotaMb: number): string {
  const gb = quotaMb / 1024;
  if (gb >= 1) {
    return `${quotaMb} MB (${gb.toFixed(gb % 1 === 0 ? 0 : 2)} GB)`;
  }
  return `${quotaMb} MB (${gb.toFixed(2)} GB)`;
}

const RELAY_STORAGE_KEY = 'nuvem_relay_origin';

function normalizeRelayOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function getInitialRelayBase(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = normalizeRelayOrigin(params.get('relay') || '');
    if (fromQuery) {
      window.localStorage.setItem(RELAY_STORAGE_KEY, fromQuery);
      return fromQuery;
    }
    const fromStorage = normalizeRelayOrigin(window.localStorage.getItem(RELAY_STORAGE_KEY) || '');
    if (fromStorage) return fromStorage;
  } catch {
    // Ignore storage/URL restrictions
  }
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_API_URL || '')
      : '';
  return normalizeRelayOrigin(envUrl);
}

function buildApiUrl(relayBase: string, path: string): string {
  return relayBase ? `${relayBase}${path}` : path;
}

function buildWsUrl(relayBase: string, pathAndQuery: string): string {
  if (relayBase) {
    const wsOrigin = relayBase.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    return `${wsOrigin}${pathAndQuery}`;
  }
  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${window.location.host}${pathAndQuery}`;
}

function BrandTowerLogo({ sizeClass = 'w-10 h-10' }: { sizeClass?: string }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return (
      <span
        className={`${sizeClass} inline-flex items-center justify-center rounded-xl bg-[#0b1f3d] border border-sky-700/70 text-sky-300 shrink-0`}
      >
        <RadioTower className="w-1/2 h-1/2" />
      </span>
    );
  }

  return (
    <img
      src={towerSetupLogoImg}
      alt="Logo Torre de Internet via Setup para Device"
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`${sizeClass} rounded-xl border border-sky-700/70 bg-white object-contain p-1 shrink-0`}
    />
  );
}

function getClientTokenFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('cliente');
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

export default function App() {
  const clientSetupToken = getClientTokenFromUrl();

  if (clientSetupToken) {
    return <ClientSetupPortal clientToken={clientSetupToken} />;
  }

  return <AdminControlPlatform />;
}

function ClientSetupPortal({ clientToken }: { clientToken: string }) {
  const [info, setInfo] = useState<PublicClientSetupInfo | null>(null);
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [setupMode, setSetupMode] = useState<'local' | 'roteador'>('local');
  const [lanHostIp, setLanHostIp] = useState('192.168.8.1');

  const relayBase = getInitialRelayBase();
  const origin = relayBase || window.location.origin;
  const isRouterMode = setupMode === 'roteador';
  const scriptUrl = `${origin}/api/setup/${encodeURIComponent(clientToken)}/cliente.mjs${isRouterMode ? '?modo=roteador' : ''}`;
  const cleanLanIp = lanHostIp.trim().replace(/[^a-zA-Z0-9.-]/g, '') || '192.168.8.1';
  const pacUrl = `${origin}/api/setup/${encodeURIComponent(clientToken)}/proxy.pac${isRouterMode ? `?host=${encodeURIComponent(cleanLanIp)}` : ''}`;
  const installCommand = isRouterMode
    ? `curl -fsSL "${scriptUrl}" -o roteador-setup.mjs && node roteador-setup.mjs`
    : `pkg update -y && pkg install -y nodejs curl && curl -fsSL "${scriptUrl}" -o setup-cliente.mjs && node setup-cliente.mjs`;

  const fetchInfo = useCallback(async () => {
    try {
      const resp = await fetch(buildApiUrl(relayBase, `/api/setup/${encodeURIComponent(clientToken)}/info`));
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('application/json')) {
        setError(
          contentType.includes('text/html')
            ? 'Este endereço hospeda apenas a interface visual. Abra o link de setup gerado no servidor Node.js/Relay ativo.'
            : 'Este link de setup foi revogado ou não existe.'
        );
        setInfo(null);
      } else {
        const data = (await resp.json()) as PublicClientSetupInfo;
        setInfo(data);
        setError('');
      }
    } catch {
      setError('Não foi possível consultar a plataforma no momento.');
    } finally {
      setLoading(false);
    }
  }, [clientToken, relayBase]);

  useEffect(() => {
    fetchInfo();
    const timer = setInterval(fetchInfo, 5000);
    return () => clearInterval(timer);
  }, [fetchInfo]);

  const handleCopyTermux = async () => {
    try {
      await navigator.clipboard.writeText(installCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="min-h-screen bg-[#07152b] text-white">
      <header className="bg-[#0b1f3d] border-b border-sky-800/60">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandTowerLogo sizeClass="w-10 h-10" />
            <span className="font-display text-base font-bold text-white whitespace-nowrap truncate">
              Setup de Recebimento de Rede
            </span>
          </div>
          <a
            href="/"
            className="text-xs font-medium text-sky-300 hover:text-white whitespace-nowrap shrink-0"
          >
            Ir para Painel Admin
          </a>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {loading ? (
          <div className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-8 text-sm text-sky-100">
            Carregando status da sua liberação...
          </div>
        ) : error || !info ? (
          <div className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-8 space-y-2">
            <h1 className="text-lg font-bold text-white">Link inválido</h1>
            <p className="text-sm text-sky-100/80">{error}</p>
          </div>
        ) : (
          <>
            <section className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-sky-300">Dispositivo Autorizado</p>
                  <h1 className="text-xl font-bold text-white">{info.label}</h1>
                </div>
                <div className="flex items-center gap-2 text-xs font-medium">
                  {info.status === 'liberado' ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      Liberado na Plataforma
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-red-300">
                      <PauseCircle className="h-4 w-4" />
                      Bloqueado pelo Administrador
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 pt-4 border-t border-sky-800/60 text-xs">
                <div>
                  <div className="text-sky-200/70">Nuvem / Aparelho Provedor</div>
                  <div className="font-semibold text-white mt-0.5">
                    {info.hostOnline ? 'Online (Transmitindo)' : 'Offline no momento'}
                  </div>
                </div>
                <div>
                  <div className="text-sky-200/70">IPv4 / Túnel Atribuído</div>
                  <div className="font-mono tabular-nums font-semibold text-white mt-0.5">
                    {info.tunnelIp} · {info.allowedIp}
                  </div>
                </div>
                <div>
                  <div className="text-sky-200/70">Consumo Liberado</div>
                  <div className="font-mono tabular-nums font-semibold text-white mt-0.5">
                    {info.usedMb} / {info.quotaMb} MB
                  </div>
                </div>
              </div>
            </section>

            <section className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-white">
                  1. Baixe e inicie o Setup Receptor
                </h2>
                <div className="inline-flex rounded-lg border border-sky-700/70 overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setSetupMode('local')}
                    className={`px-3 py-1.5 font-medium transition-colors ${
                      setupMode === 'local'
                        ? 'bg-sky-600 text-white'
                        : 'bg-[#07152b] text-sky-200 hover:text-white'
                    }`}
                  >
                    Celular (127.0.0.1)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSetupMode('roteador')}
                    className={`px-3 py-1.5 font-medium transition-colors ${
                      setupMode === 'roteador'
                        ? 'bg-sky-600 text-white'
                        : 'bg-[#07152b] text-sky-200 hover:text-white'
                    }`}
                  >
                    Roteador / Rede (0.0.0.0)
                  </button>
                </div>
              </div>

              <p className="text-sm text-sky-100/85 leading-relaxed">
                {isRouterMode ? (
                  <>
                    Modo para rodar no <strong className="text-white">Roteador Linux/OpenWrt</strong>{' '}
                    ou em um aparelho central no Wi-Fi escutando em{' '}
                    <span className="font-mono font-semibold text-white">0.0.0.0:8080</span>,
                    liberando a internet para os celulares da rede sem precisar de Termux neles.
                  </>
                ) : (
                  <>
                    Este setup abre um Proxy HTTP local na porta{' '}
                    <span className="font-mono font-semibold text-white">127.0.0.1:8080</span> que
                    recebe a internet diretamente do aparelho provedor através desta plataforma.
                  </>
                )}
              </p>

              <div className="bg-[#050f20] border border-sky-900/70 text-sky-100 p-4 rounded-lg overflow-x-auto">
                <pre className="text-xs font-mono leading-relaxed whitespace-pre-wrap break-all">
                  <code>{installCommand}</code>
                </pre>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleCopyTermux}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-lg hover:bg-sky-500 transition-colors whitespace-nowrap"
                >
                  {copiedCmd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCmd
                    ? 'Comando Copiado'
                    : isRouterMode
                      ? 'Copiar Comando p/ Roteador'
                      : 'Copiar Comando Termux'}
                </button>
                <a
                  href={scriptUrl}
                  download
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  {isRouterMode ? 'Baixar roteador-setup.mjs' : 'Baixar setup-cliente.mjs'}
                </a>
              </div>
            </section>

            <section className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-white">
                2. Aponte o Proxy do dispositivo para receber a banda
              </h2>

              {isRouterMode && (
                <label className="block space-y-1 text-xs text-sky-100">
                  <span>IP local do roteador ou aparelho rodando o script (ex.: 192.168.8.1)</span>
                  <input
                    type="text"
                    value={lanHostIp}
                    onChange={(e) => setLanHostIp(e.target.value)}
                    className="w-56 px-3 py-1.5 text-xs font-mono bg-[#07152b] border border-sky-700/70 text-white rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </label>
              )}

              <ol className="list-decimal list-inside space-y-2 text-sm text-sky-100/90">
                <li>
                  No celular conectado ao Wi-Fi, abra as configurações da rede e toque em{' '}
                  <strong className="text-white">Proxy → Manual</strong> (ou Proxy Automático PAC).
                </li>
                <li>
                  Se escolher <strong className="text-white">Manual</strong>, preencha Servidor:{' '}
                  <span className="font-mono font-semibold text-white">
                    {isRouterMode ? cleanLanIp : '127.0.0.1'}
                  </span>{' '}
                  e Porta: <span className="font-mono font-semibold text-white">8080</span>.
                </li>
                <li>
                  Se usar <strong className="text-white">Configuração Automática (PAC)</strong>,
                  cole a URL: <span className="font-mono text-xs break-all text-sky-300">{pacUrl}</span>
                </li>
              </ol>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function AdminControlPlatform() {
  const [relayBase, setRelayBase] = useState<string>(() => getInitialRelayBase());
  const [relayUrlInput, setRelayUrlInput] = useState<string>(() => getInitialRelayBase());
  const [connectingRelay, setConnectingRelay] = useState(false);
  const [relayConnectMsg, setRelayConnectMsg] = useState('');
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [bearerToken, setBearerToken] = useState<string | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [changePasswordMsg, setChangePasswordMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [dashboard, setDashboard] = useState<AdminDashboardState | null>(null);
  const [newClientLabel, setNewClientLabel] = useState('');
  const [newClientIp, setNewClientIp] = useState('Qualquer IP (via Token)');
  const [newClientQuotaUnit, setNewClientQuotaUnit] = useState<'MB' | 'GB'>('GB');
  const [newClientQuotaInput, setNewClientQuotaInput] = useState<string>('2');
  const [editingQuotaClientId, setEditingQuotaClientId] = useState<string | null>(null);
  const [editingQuotaUnit, setEditingQuotaUnit] = useState<'MB' | 'GB'>('GB');
  const [editingQuotaValue, setEditingQuotaValue] = useState<string>('2');
  const [savingQuota, setSavingQuota] = useState(false);
  const [clearingTerminal, setClearingTerminal] = useState<'tcp' | 'traffic' | null>(null);
  const [hostNameInput, setHostNameInput] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [selectedQrClient, setSelectedQrClient] = useState<ClientDeviceState | null>(null);
  const [setupSendMode, setSetupSendMode] = useState<'local' | 'roteador'>('local');
  const [routerLanIpInput, setRouterLanIpInput] = useState('192.168.8.1');
  const [qrImageUrl, setQrImageUrl] = useState('');
  const [testingHost, setTestingHost] = useState(false);
  const [hostTestResult, setHostTestResult] = useState<HostConnectionTestResult | null>(null);
  const [browserNetTest, setBrowserNetTest] = useState<{
    checking: boolean;
    message: string;
    ok: boolean | null;
  }>({ checking: false, message: '', ok: null });
  const [showFloatingPromo, setShowFloatingPromo] = useState(true);

  const fetchAuthStatus = useCallback(
    async (token: string | null, overrideBase?: string) => {
      const targetBase = overrideBase !== undefined ? overrideBase : relayBase;
      try {
        const resp = await fetch(buildApiUrl(targetBase, '/api/auth/status'), {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const contentType = resp.headers.get('content-type') || '';
        if (!resp.ok || !contentType.includes('application/json')) {
          setBackendUnavailable(true);
          return;
        }
        const data = (await resp.json()) as AuthStatusResponse;
        setBackendUnavailable(false);
        setAuthStatus(data);
        if (!data.authenticated && token) {
          setBearerToken(null);
        }
      } catch {
        setBackendUnavailable(true);
      }
    },
    [relayBase]
  );

  const fetchDashboard = useCallback(
    async (token: string) => {
      try {
        const resp = await fetch(buildApiUrl(relayBase, '/api/admin/state'), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.status === 401) {
          setBearerToken(null);
          return;
        }
        if (resp.ok) {
          const data = (await resp.json()) as AdminDashboardState;
          setDashboard(data);
          setHostNameInput((prev) => prev || data.hostNode.name);
        }
      } catch {
        // Ignore transient poll errors
      }
    },
    [relayBase]
  );

  useEffect(() => {
    fetchAuthStatus(bearerToken);
  }, [fetchAuthStatus, bearerToken]);

  useEffect(() => {
    if (!bearerToken) return;
    fetchDashboard(bearerToken);
    const interval = setInterval(() => fetchDashboard(bearerToken), 1500);
    return () => clearInterval(interval);
  }, [bearerToken, fetchDashboard]);

  useEffect(() => {
    if (!selectedQrClient || !dashboard) {
      setQrImageUrl('');
      return;
    }
    const setupUrl = `${dashboard.origin}/?cliente=${encodeURIComponent(selectedQrClient.clientToken)}`;
    QRCode.toDataURL(setupUrl, { width: 220, margin: 2 })
      .then(setQrImageUrl)
      .catch(() => setQrImageUrl(''));
  }, [selectedQrClient, dashboard]);

  const handleConnectRelayServer = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeRelayOrigin(relayUrlInput);
    if (!normalized) {
      setRelayConnectMsg('Informe uma URL válida (ex.: https://meu-relay.onrender.com).');
      return;
    }
    setConnectingRelay(true);
    setRelayConnectMsg('');
    try {
      const resp = await fetch(`${normalized}/api/health`);
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('application/json')) {
        setRelayConnectMsg('Esse endereço não respondeu como servidor Nuvem IPv4 Relay.');
        return;
      }
      const health = (await resp.json()) as { ok?: boolean; service?: string };
      if (!health.ok || health.service !== 'nuvem-ipv4-relay') {
        setRelayConnectMsg('Serviço não reconhecido nesse endereço.');
        return;
      }
      try {
        window.localStorage.setItem(RELAY_STORAGE_KEY, normalized);
      } catch {
        // Ignore storage error
      }
      setRelayBase(normalized);
      setRelayUrlInput(normalized);
      setBearerToken(null);
      setRelayConnectMsg('');
      await fetchAuthStatus(null, normalized);
    } catch {
      setRelayConnectMsg(
        'Não foi possível conectar nesse servidor. Verifique se ele está ligado e com HTTPS.'
      );
    } finally {
      setConnectingRelay(false);
    }
  };

  const handleClearRelayServer = async () => {
    try {
      window.localStorage.removeItem(RELAY_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
    setRelayBase('');
    setRelayUrlInput('');
    setBearerToken(null);
    setDashboard(null);
    await fetchAuthStatus(null, '');
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authStatus) return;
    setAuthSubmitting(true);
    setAuthError('');
    try {
      const endpoint = buildApiUrl(
        relayBase,
        authStatus.configured ? '/api/auth/login' : '/api/auth/setup'
      );
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput }),
      });
      const data = (await resp.json()) as { token?: string; error?: string };
      if (!resp.ok || !data.token) {
        setAuthError(data.error || 'Não foi possível entrar.');
      } else {
        setBearerToken(data.token);
        setPasscodeInput('');
      }
    } catch {
      setAuthError('Erro de conexão com o servidor.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (bearerToken) {
      await fetch(buildApiUrl(relayBase, '/api/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearerToken}` },
      }).catch(() => {});
    }
    setBearerToken(null);
    setDashboard(null);
    setShowChangePassword(false);
    setHostTestResult(null);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bearerToken) return;
    setChangingPassword(true);
    setChangePasswordMsg(null);
    try {
      const resp = await fetch(buildApiUrl(relayBase, '/api/auth/change-password'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearerToken}`,
        },
        body: JSON.stringify({
          currentPasscode: currentPasswordInput,
          newPasscode: newPasswordInput,
        }),
      });
      const data = (await resp.json()) as { token?: string; error?: string };
      if (!resp.ok || !data.token) {
        setChangePasswordMsg({
          ok: false,
          text: data.error || 'Não foi possível alterar a senha.',
        });
      } else {
        setBearerToken(data.token);
        setCurrentPasswordInput('');
        setNewPasswordInput('');
        setChangePasswordMsg({
          ok: true,
          text: 'Senha alterada com sucesso.',
        });
      }
    } catch {
      setChangePasswordMsg({
        ok: false,
        text: 'Erro de conexão com o servidor.',
      });
    } finally {
      setChangingPassword(false);
    }
  };

  const computedNewQuotaMb = (() => {
    const parsed = Number(String(newClientQuotaInput).replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return 2048;
    const rawMb = newClientQuotaUnit === 'GB' ? parsed * 1024 : parsed;
    return Math.max(1, Math.min(10485760, Math.round(rawMb)));
  })();

  const handleSwitchNewQuotaUnit = (nextUnit: 'MB' | 'GB') => {
    if (nextUnit === newClientQuotaUnit) return;
    const currentVal = Number(String(newClientQuotaInput).replace(',', '.'));
    if (Number.isFinite(currentVal) && currentVal > 0) {
      const converted =
        nextUnit === 'GB'
          ? Number((currentVal / 1024).toFixed(2)).toString()
          : Math.round(currentVal * 1024).toString();
      setNewClientQuotaInput(converted);
    }
    setNewClientQuotaUnit(nextUnit);
  };

  const handleApplyNewQuotaPreset = (mb: number, preferredUnit: 'MB' | 'GB') => {
    setNewClientQuotaUnit(preferredUnit);
    setNewClientQuotaInput(
      preferredUnit === 'GB' ? Number((mb / 1024).toFixed(2)).toString() : String(mb)
    );
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bearerToken || !newClientLabel.trim()) return;
    const resp = await fetch(buildApiUrl(relayBase, '/api/admin/clients'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({
        label: newClientLabel.trim(),
        allowedIp: newClientIp.trim() || 'Qualquer IP (via Token)',
        quotaMb: computedNewQuotaMb,
      }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { client: ClientDeviceState };
      setNewClientLabel('');
      setSelectedQrClient(data.client);
      fetchDashboard(bearerToken);
    }
  };

  const startEditingClientQuota = (client: ClientDeviceState) => {
    setEditingQuotaClientId(client.id);
    if (client.quotaMb >= 1024) {
      setEditingQuotaUnit('GB');
      setEditingQuotaValue(Number((client.quotaMb / 1024).toFixed(2)).toString());
    } else {
      setEditingQuotaUnit('MB');
      setEditingQuotaValue(String(client.quotaMb));
    }
  };

  const handleSaveClientQuota = async (clientId: string) => {
    if (!bearerToken) return;
    const parsed = Number(String(editingQuotaValue).replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const nextMb = Math.max(
      1,
      Math.min(10485760, Math.round(editingQuotaUnit === 'GB' ? parsed * 1024 : parsed))
    );
    setSavingQuota(true);
    try {
      await fetch(buildApiUrl(relayBase, `/api/admin/clients/${clientId}`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearerToken}`,
        },
        body: JSON.stringify({ quotaMb: nextMb }),
      });
      setEditingQuotaClientId(null);
      fetchDashboard(bearerToken);
    } finally {
      setSavingQuota(false);
    }
  };

  const handleClearTerminal = async (target: 'tcp' | 'traffic') => {
    if (!bearerToken) return;
    setClearingTerminal(target);
    try {
      await fetch(buildApiUrl(relayBase, '/api/admin/terminal/clear'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearerToken}`,
        },
        body: JSON.stringify({ target }),
      });
      fetchDashboard(bearerToken);
    } finally {
      setClearingTerminal(null);
    }
  };

  const handleToggleClientStatus = async (client: ClientDeviceState) => {
    if (!bearerToken) return;
    const nextStatus = client.status === 'liberado' ? 'bloqueado' : 'liberado';
    await fetch(buildApiUrl(relayBase, `/api/admin/clients/${client.id}`), {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({ status: nextStatus }),
    });
    fetchDashboard(bearerToken);
  };

  const handleResetClientUsage = async (clientId: string) => {
    if (!bearerToken) return;
    await fetch(buildApiUrl(relayBase, `/api/admin/clients/${clientId}`), {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({ resetUsage: true, status: 'liberado' }),
    });
    fetchDashboard(bearerToken);
  };

  const handleDeleteClient = async (clientId: string) => {
    if (!bearerToken) return;
    await fetch(buildApiUrl(relayBase, `/api/admin/clients/${clientId}`), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (selectedQrClient?.id === clientId) setSelectedQrClient(null);
    if (editingQuotaClientId === clientId) setEditingQuotaClientId(null);
    fetchDashboard(bearerToken);
  };

  const handleRotateHostToken = async () => {
    if (!bearerToken) return;
    await fetch(buildApiUrl(relayBase, '/api/admin/host/rotate'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({ name: hostNameInput }),
    });
    setHostTestResult(null);
    fetchDashboard(bearerToken);
  };

  const handleDisconnectHost = async () => {
    if (!bearerToken) return;
    await fetch(buildApiUrl(relayBase, '/api/admin/host/disconnect'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    setHostTestResult(null);
    fetchDashboard(bearerToken);
  };

  const handleTestHostConnection = async () => {
    if (!bearerToken) return;
    setTestingHost(true);
    try {
      const resp = await fetch(buildApiUrl(relayBase, '/api/admin/host/test'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${bearerToken}` },
      });
      if (resp.ok) {
        const data = (await resp.json()) as HostConnectionTestResult;
        setHostTestResult(data);
        fetchDashboard(bearerToken);
      } else {
        setHostTestResult({
          ok: false,
          hostOnline: false,
          latencyMs: 0,
          internetReachable: false,
          platform: '',
          nodeVersion: '',
          message: 'Não foi possível executar o teste no servidor.',
        });
      }
    } catch {
      setHostTestResult({
        ok: false,
        hostOnline: false,
        latencyMs: 0,
        internetReachable: false,
        platform: '',
        nodeVersion: '',
        message: 'Erro de rede ao tentar falar com a plataforma.',
      });
    } finally {
      setTestingHost(false);
    }
  };

  const handleTestBrowserPath = async () => {
    setBrowserNetTest({
      checking: true,
      message: 'Testando HTTPS e WebSocket (wss://) com a nuvem...',
      ok: null,
    });
    const started = performance.now();
    try {
      const resp = await fetch(buildApiUrl(relayBase, '/api/auth/status'), {
        headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {},
      });
      if (!resp.ok) {
        setBrowserNetTest({
          checking: false,
          ok: false,
          message: `Plataforma respondeu com status ${resp.status}.`,
        });
        return;
      }

      const wsProbeOk = await new Promise<boolean>((resolve) => {
        const ws = new WebSocket(buildWsUrl(relayBase, '/ws-relay?role=probe'));
        const timer = setTimeout(() => {
          try {
            ws.close();
          } catch {
            // ignore
          }
          resolve(false);
        }, 3500);
        ws.addEventListener('message', (ev) => {
          if (String(ev.data).includes('probe_ok')) {
            clearTimeout(timer);
            resolve(true);
          }
        });
        ws.addEventListener('error', () => {
          clearTimeout(timer);
          resolve(false);
        });
      });

      const rtt = Math.round(performance.now() - started);
      setBrowserNetTest({
        checking: false,
        ok: wsProbeOk,
        message: wsProbeOk
          ? `Plataforma online em ${rtt} ms (HTTPS + WebSocket funcionando).`
          : `HTTPS respondeu em ${rtt} ms, mas o WebSocket não completou.`,
      });
    } catch {
      setBrowserNetTest({
        checking: false,
        ok: false,
        message: 'Falha ao alcançar a plataforma a partir deste navegador.',
      });
    }
  };

  const copyToClipboard = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const hostDownloadUrl =
    bearerToken && dashboard
      ? `${dashboard.origin}/api/agent/host.mjs?token=${encodeURIComponent(dashboard.hostNode.nodeToken)}`
      : '';
  const hostTermuxCmd = hostDownloadUrl
    ? `pkg update -y && pkg install -y nodejs curl && curl -fsSL "${hostDownloadUrl}" -o host-provedor.mjs && node host-provedor.mjs`
    : '';

  return (
    <div className="min-h-screen bg-[#07152b] text-white">
      {/* Top Bar Contract (3 zonas) */}
      <header className="sticky top-0 z-30 bg-[#0b1f3d]/95 backdrop-blur border-b border-sky-800/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a href="/" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <BrandTowerLogo sizeClass="w-10 h-10" />
            <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              Nuvem IPv4 Relay
            </span>
          </a>

          {bearerToken ? (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-sky-100/80">
              <a href="#meu-aparelho" className="hover:text-white whitespace-nowrap shrink-0">
                1. Meu Aparelho
              </a>
              <a href="#terminais-ao-vivo" className="hover:text-white whitespace-nowrap shrink-0">
                Terminais TCP/IP &amp; Mbps
              </a>
              <a
                href="#cadastrar-cliente"
                className="hover:text-white whitespace-nowrap shrink-0"
              >
                2. Liberar Dispositivo
              </a>
              <a href="#lista-clientes" className="hover:text-white whitespace-nowrap shrink-0">
                3. Setups Ativos
              </a>
            </nav>
          ) : (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-sky-100/80">
              <a href="#visao-geral" className="hover:text-white whitespace-nowrap shrink-0">
                Torre &amp; Play
              </a>
              <a href="#como-funciona" className="hover:text-white whitespace-nowrap shrink-0">
                Plataforma &amp; Setup
              </a>
              <a href="#acesso-admin" className="hover:text-white whitespace-nowrap shrink-0">
                Painel Restrito
              </a>
            </nav>
          )}

          {bearerToken ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sair
            </button>
          ) : (
            <a
              href="#acesso-admin"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-lg hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Lock className="h-3.5 w-3.5" />
              Entrar no Painel
            </a>
          )}
        </div>
      </header>

      {!bearerToken ? (
        /* TELA PRINCIPAL PÚBLICA — Fundo azul profundo com textos em branco */
        <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-5 pb-24 space-y-8">
          <section
            id="visao-geral"
            className="bg-[#0d2244] border border-sky-800/60 rounded-xl overflow-hidden"
          >
            {/* Cabeçalho unificado junto com a animação bem no topo */}
            <div className="px-5 py-4 border-b border-sky-800/60 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <BrandTowerLogo sizeClass="w-16 h-16" />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-sky-300">
                    Administrador · Raimundo Netto
                  </div>
                  <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white text-balance leading-snug">
                    Internet liberada pela plataforma direto para cada device
                  </h1>
                </div>
              </div>
              <div className="text-xs text-sky-200/80 whitespace-nowrap">
                Torre IPv4 · Frequências via Setup
              </div>
            </div>

            <div className="p-4 sm:p-5 grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-8">
                <TowerFrequencyPlayer />
              </div>

              <div className="lg:col-span-4 flex flex-col justify-center">
                <div id="acesso-admin" className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <Lock className="h-3.5 w-3.5 text-sky-300" />
                    <span>
                      {authStatus && !authStatus.configured
                        ? 'Primeiro acesso · Defina sua senha'
                        : 'Acesso ao painel de execução'}
                    </span>
                  </div>

                  <form onSubmit={handleAuthSubmit} className="space-y-2.5">
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={passcodeInput}
                      onChange={(e) => setPasscodeInput(e.target.value)}
                      placeholder="Digite sua senha de administrador"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#07152b] border border-sky-700/70 text-white placeholder:text-sky-200/50 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    />
                    <button
                      type="submit"
                      disabled={authSubmitting || !authStatus}
                      className="w-full px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 rounded-lg hover:bg-sky-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      {authSubmitting
                        ? 'Entrando...'
                        : authStatus && !authStatus.configured
                          ? 'Salvar Senha e Entrar'
                          : 'Desbloquear Painel'}
                    </button>
                  </form>

                  {authError && <p className="text-xs font-medium text-red-300">{authError}</p>}

                  {relayBase && !backendUnavailable && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-sky-200/80 pt-1">
                      <span className="truncate font-mono">Relay: {relayBase}</span>
                      <button
                        type="button"
                        onClick={handleClearRelayServer}
                        className="text-sky-300 hover:text-white underline shrink-0"
                      >
                        Trocar
                      </button>
                    </div>
                  )}

                  {backendUnavailable && (
                    <div className="p-3.5 bg-[#081730] border border-amber-600/70 rounded-lg text-xs text-amber-100 space-y-2.5">
                      <div className="font-semibold text-white">
                        Conectar Vercel ao Servidor Relay
                      </div>
                      <p className="text-sky-100/85 leading-relaxed">
                        A Vercel hospeda esta tela visual, e o servidor Node.js/WebSocket roda no
                        Render, Railway ou VPS. Cole abaixo a URL do seu servidor para desbloquear
                        direto daqui:
                      </p>
                      <form onSubmit={handleConnectRelayServer} className="space-y-2">
                        <input
                          type="url"
                          required
                          value={relayUrlInput}
                          onChange={(e) => setRelayUrlInput(e.target.value)}
                          placeholder="https://seu-relay.onrender.com"
                          className="w-full px-3 py-2 text-xs font-mono bg-[#050f20] border border-sky-700/70 text-white placeholder:text-sky-200/40 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400"
                        />
                        <button
                          type="submit"
                          disabled={connectingRelay}
                          className="w-full px-3 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-md hover:bg-emerald-500 disabled:opacity-50 transition-colors"
                        >
                          {connectingRelay ? 'Verificando servidor...' : 'Conectar Servidor Relay'}
                        </button>
                      </form>
                      {relayConnectMsg && (
                        <p className="text-[11px] font-medium text-red-300">{relayConnectMsg}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section
            id="como-funciona"
            className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-center border-t border-sky-800/60 pt-8"
          >
            <div className="lg:col-span-6">
              {heroImgFailed ? (
                <div className="min-h-[240px] rounded-xl border border-sky-800/60 bg-[#0d2244] flex flex-col items-center justify-center p-8 text-center space-y-3">
                  <BrandTowerLogo sizeClass="w-20 h-20" />
                  <div className="text-sm font-semibold text-white">
                    Plataforma IPv4 &amp; Setup para Devices
                  </div>
                </div>
              ) : (
                <img
                  src={heroPlatformImg}
                  alt="Plataforma de internet IPv4 e torre liberando sinal pelo setup para smartphone e computador"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full max-h-[340px] object-cover rounded-xl border border-sky-800/60"
                />
              )}
            </div>

            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-sky-300">01. Torre de Frequência</div>
                <h2 className="text-base font-bold text-white">
                  Saída centralizada pela plataforma
                </h2>
                <p className="text-sm text-sky-100/80 leading-relaxed">
                  Toda a execução do agente provedor fica protegida dentro do painel após a senha.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-sky-300">02. Setup para Device</div>
                <h2 className="text-base font-bold text-white">
                  Entrega direta para celular e computador
                </h2>
                <p className="text-sm text-sky-100/80 leading-relaxed">
                  Cada aparelho autorizado recebe seu link de setup, QR Code e proxy local pronto.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-sky-300">03. Controle de Banda</div>
                <h2 className="text-base font-bold text-white">
                  Liberação e bloqueio em tempo real
                </h2>
                <p className="text-sm text-sky-100/80 leading-relaxed">
                  Gerencie franquias em megabytes e pause qualquer dispositivo com um clique.
                </p>
              </div>

              <div className="pt-4 border-t border-sky-800/60 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-sky-300">Compre seu setup</div>
                  <div className="text-sm font-bold text-white">
                    Falar direto com Raimundo Netto · (96) 98115-3517
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="https://wa.me/5596981153517?text=Ol%C3%A1%20Raimundo%20Netto%2C%20quero%20comprar%20meu%20setup!"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-500 transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Chamar no WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => copyToClipboard('whatsapp-num', '96 98115-3517')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] transition-colors whitespace-nowrap"
                  >
                    {copiedId === 'whatsapp-num' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-300" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === 'whatsapp-num' ? 'Copiado' : 'Copiar Número'}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </main>
      ) : (
        /* PAINEL COMPLETO DE EXECUÇÃO — Fundo azul profundo com escritas em branco */
        <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-24 space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-sky-800/60">
            <div className="flex items-center gap-3">
              <BrandTowerLogo sizeClass="w-14 h-14" />
              <div>
                <div className="text-xs font-medium text-sky-300">
                  Administrador · Raimundo Netto
                </div>
                <h1 className="text-lg font-bold text-white">
                  Painel de Execução e Distribuição IPv4
                </h1>
              </div>
            </div>

            {!authStatus?.viaEnv && (
              <button
                type="button"
                onClick={() => {
                  setShowChangePassword((prev) => !prev);
                  setChangePasswordMsg(null);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] transition-colors whitespace-nowrap"
              >
                <Lock className="h-3.5 w-3.5" />
                {showChangePassword ? 'Fechar Troca de Senha' : 'Alterar Senha'}
              </button>
            )}
          </div>

          {showChangePassword && !authStatus?.viaEnv && (
            <section className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-6 space-y-4">
              <div className="text-sm font-semibold text-white">
                Alterar senha de administrador
              </div>
              <form onSubmit={handleChangePassword} className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  required
                  value={currentPasswordInput}
                  onChange={(e) => setCurrentPasswordInput(e.target.value)}
                  placeholder="Senha atual"
                  className="w-48 px-3 py-2 text-sm bg-[#07152b] border border-sky-700/70 text-white placeholder:text-sky-200/50 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <input
                  type="password"
                  required
                  minLength={4}
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="Nova senha (mín. 4 caracteres)"
                  className="w-56 px-3 py-2 text-sm bg-[#07152b] border border-sky-700/70 text-white placeholder:text-sky-200/50 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <button
                  type="submit"
                  disabled={changingPassword}
                  className="px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-lg hover:bg-sky-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {changingPassword ? 'Salvando...' : 'Salvar Nova Senha'}
                </button>
              </form>
              {changePasswordMsg && (
                <p
                  className={`text-xs font-medium ${
                    changePasswordMsg.ok ? 'text-emerald-300' : 'text-red-300'
                  }`}
                >
                  {changePasswordMsg.text}
                </p>
              )}
            </section>
          )}

          {/* PASSO 1: Conectar seu celular/PC como provedor */}
          <section
            id="meu-aparelho"
            className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-sky-300">Passo 01 · Seu Aparelho Provedor</p>
                <h2 className="text-lg font-bold text-white">
                  Ligar seu celular ou PC à plataforma como nuvem de saída
                </h2>
              </div>

              <div className="text-xs font-medium">
                {dashboard?.hostNode.online ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Aparelho Conectado · IPv4 {dashboard.hostNode.observedIpv4 || 'detectado'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-amber-300">
                    <AlertCircle className="h-4 w-4" />
                    Aguardando conexão do seu aparelho
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-end">
              <label className="lg:col-span-5 space-y-1.5 text-xs font-medium text-sky-100">
                <span>Nome do seu Aparelho Provedor</span>
                <input
                  type="text"
                  value={hostNameInput || 'Meu Celular / PC Provedor'}
                  onChange={(e) => setHostNameInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#07152b] border border-sky-700/70 text-white rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </label>

              <div className="lg:col-span-7 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => copyToClipboard('host-cmd', hostTermuxCmd)}
                  disabled={!hostTermuxCmd}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-lg hover:bg-sky-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {copiedId === 'host-cmd' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedId === 'host-cmd'
                    ? 'Comando Termux Copiado'
                    : 'Copiar Comando p/ Meu Celular (Termux)'}
                </button>

                {hostDownloadUrl && (
                  <a
                    href={hostDownloadUrl}
                    download="host-provedor.mjs"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Baixar host-provedor.mjs
                  </a>
                )}

                {dashboard?.hostNode.online && (
                  <button
                    type="button"
                    onClick={handleDisconnectHost}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-200 bg-red-950/60 border border-red-700/70 rounded-lg hover:bg-red-900/60 transition-colors whitespace-nowrap"
                  >
                    <PauseCircle className="h-3.5 w-3.5" />
                    Desconectar Agora
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleRotateHostToken}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-sky-100 bg-[#122c52] border border-sky-800/70 rounded-lg hover:bg-[#183868] transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Trocar Chave
                </button>
              </div>
            </div>

            <div className="bg-[#050f20] border border-sky-900/70 text-sky-100 p-4 rounded-lg overflow-x-auto">
              <pre className="text-xs font-mono leading-relaxed whitespace-pre-wrap break-all">
                <code>{hostTermuxCmd || 'Carregando comando...'}</code>
              </pre>
            </div>

            {/* Área de Teste Real de Conexão */}
            <div className="p-4 bg-[#081730] border border-sky-800/50 rounded-lg space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-white">
                    Verificação de Conexão ao Vivo
                  </div>
                  <p className="text-xs text-sky-100/80">
                    Teste se o agente no seu aparelho já conectou na nuvem e consegue navegar na
                    internet externa.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleTestBrowserPath}
                    disabled={browserNetTest.checking}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Activity className="h-3.5 w-3.5" />
                    {browserNetTest.checking ? 'Testando...' : 'Testar Navegador -> Nuvem'}
                  </button>

                  <button
                    type="button"
                    onClick={handleTestHostConnection}
                    disabled={testingHost}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Activity className="h-3.5 w-3.5" />
                    {testingHost ? 'Testando Aparelho...' : 'Testar Conexão do Meu Aparelho'}
                  </button>
                </div>
              </div>

              {browserNetTest.message && (
                <div
                  className={`text-xs font-medium ${
                    browserNetTest.ok ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {browserNetTest.message}
                </div>
              )}

              {hostTestResult && (
                <div className="pt-3 border-t border-sky-800/60 space-y-2 text-xs">
                  <div
                    className={`font-semibold flex items-center gap-1.5 ${
                      hostTestResult.ok ? 'text-emerald-300' : 'text-red-300'
                    }`}
                  >
                    {hostTestResult.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0" />
                    )}
                    <span>{hostTestResult.message}</span>
                  </div>

                  {hostTestResult.hostOnline && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 pt-1 font-mono tabular-nums text-sky-100">
                      <div>
                        Latência: <strong className="text-white">{hostTestResult.latencyMs} ms</strong>
                      </div>
                      <div>
                        IPv4:{' '}
                        <strong className="text-white">
                          {hostTestResult.observedIpv4 || 'local'}
                        </strong>
                      </div>
                      <div>
                        Saída 1.1.1.1:{' '}
                        <strong className="text-white">
                          {hostTestResult.internetReachable ? 'OK' : 'Falhou'}
                        </strong>
                      </div>
                      <div>
                        Sistema:{' '}
                        <strong className="text-white">
                          {hostTestResult.platform || 'Node.js'}
                        </strong>
                      </div>
                    </div>
                  )}

                  {!hostTestResult.hostOnline && (
                    <div className="p-3 bg-amber-950/50 border border-amber-700/60 rounded-md text-xs text-amber-100 space-y-1">
                      <div className="font-semibold text-white">Por que aparece desconectado?</div>
                      <p>
                        1. Só abrir esta página no navegador não conecta o túnel — o arquivo{' '}
                        <span className="font-mono text-white">host-provedor.mjs</span> precisa
                        estar aberto e rodando no <strong className="text-white">Termux</strong> (ou
                        PC).
                      </p>
                      {window.location.hostname.startsWith('ais-dev-') && (
                        <p>
                          2. Você está no link privado de edição (
                          <span className="font-mono text-white">ais-dev</span>). O Termux no
                          celular não consegue autenticar no Google para acessar esse link privado —
                          para conectar o celular pelo Termux, peça para{' '}
                          <strong className="text-white">publicar o app</strong> e abra pela URL
                          publicada.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Comando para desconectar no Termux */}
            <div className="p-4 bg-[#081730] border border-sky-800/50 rounded-lg space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-white">
                    Como desconectar no Termux
                  </div>
                  <p className="text-xs text-sky-100/80">
                    No terminal aberto onde o agente está rodando, aperte{' '}
                    <strong className="text-white">Ctrl + C</strong>. Se estiver em segundo plano ou
                    em outra aba do Termux, use o comando abaixo:
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyToClipboard('host-stop-cmd', 'pkill -f host-provedor.mjs')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] transition-colors whitespace-nowrap"
                >
                  {copiedId === 'host-stop-cmd' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedId === 'host-stop-cmd' ? 'Comando Copiado' : 'Copiar pkill'}
                </button>
              </div>
              <div className="bg-[#050f20] border border-sky-900/70 text-sky-100 px-3.5 py-2.5 rounded-md font-mono text-xs overflow-x-auto">
                pkill -f host-provedor.mjs
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-sky-200/75">
              <p>
                <strong className="text-white">Dica no Android (Termux):</strong> toque em{' '}
                <strong className="text-white">Baixar host-provedor.mjs</strong> acima para salvar
                o arquivo direto no seu celular, depois abra o Termux e rode:{' '}
                <span className="font-mono text-white">
                  pkg install nodejs -y && termux-setup-storage && node ~/storage/downloads/host-provedor.mjs
                </span>
              </p>
              {dashboard && (
                <p className="font-mono text-sky-200/80">
                  Histórico do agente provedor:{' '}
                  {dashboard.hostNode.lastSeenAt
                    ? `Última conexão registrada em ${dashboard.hostNode.lastSeenAt}`
                    : 'Nenhuma conexão recebida ainda — o agente host-provedor.mjs ainda não rodou no aparelho.'}
                </p>
              )}
            </div>
          </section>

          {/* DOIS TERMINAIS AO VIVO: TCP/IP PROTOCOLOS + CONSUMO DETALHADO (Mbps / MB / GB) */}
          <section id="terminais-ao-vivo" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-sky-300">
                  Telemetria Real do Relay em Tempo Real
                </p>
                <h2 className="text-lg font-bold text-white">
                  Terminais ao Vivo: Protocolos TCP/IP &amp; Consumo em Megabits / GB
                </h2>
              </div>
              <div className="text-xs font-mono tabular-nums text-sky-200 bg-[#0d2244] border border-sky-800/60 px-3 py-1.5 rounded-lg">
                Sobre 2048 MB: <strong className="text-white">2048 MB = 2,00 GB</strong> de
                franquia padrão por aparelho
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 items-stretch">
              {/* TERMINAL 01: CONEXÕES TCP/IP & PROTOCOLOS */}
              <div className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-5 flex flex-col space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-[#081730] border border-sky-700/70 text-sky-300 inline-flex items-center justify-center shrink-0">
                      <Network className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-sm font-bold text-white">
                        Terminal 01 · Conexões TCP/IP e Protocolos
                      </div>
                      <div className="text-xs text-sky-200/80 font-mono tabular-nums">
                        {dashboard?.activeTcpConnections.length || 0} conexões TCP abertas agora
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleClearTerminal('tcp')}
                    disabled={clearingTerminal === 'tcp'}
                    className="px-3 py-1.5 text-xs font-medium text-sky-100 bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {clearingTerminal === 'tcp' ? 'Limpando...' : 'Limpar Terminal TCP/IP'}
                  </button>
                </div>

                {/* Tabela de sockets TCP/IP ativos */}
                <div className="bg-[#050f20] border border-sky-900/70 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-sky-300 border-b border-sky-900/80 pb-1.5">
                    <span>SOCKETS TCP/IP ATIVOS (SYN / ESTABLISHED)</span>
                    <span className="tabular-nums">
                      {dashboard?.hostNode.online ? 'PROVEDOR ONLINE' : 'PROVEDOR OFFLINE'}
                    </span>
                  </div>

                  {!dashboard || dashboard.activeTcpConnections.length === 0 ? (
                    <div className="py-3 text-xs font-mono text-sky-200/70">
                      0 conexões TCP/IP ativas no momento — quando um celular receptor navegar, cada
                      fluxo TCP (HTTPS/TLS:443, HTTP:80, DNS:53...) aparece aqui ao vivo.
                    </div>
                  ) : (
                    <div className="max-h-44 overflow-auto space-y-1.5 font-mono text-[11px] tabular-nums">
                      {dashboard.activeTcpConnections.map((conn) => (
                        <div
                          key={conn.streamId}
                          className="flex flex-wrap items-center justify-between gap-2 bg-[#081730] border border-sky-900/60 rounded px-2.5 py-1.5 text-sky-100"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span
                              className={`font-semibold ${
                                conn.state === 'ESTABLISHED' ? 'text-emerald-300' : 'text-amber-300'
                              }`}
                            >
                              [{conn.state}]
                            </span>
                            <span className="text-sky-300 font-semibold">{conn.protocol}</span>
                            <span className="text-white truncate">{conn.deviceLabel}</span>
                            <span className="text-sky-200/80">
                              {conn.sourceIp} ({conn.tunnelIp}) →{' '}
                              <strong className="text-white">
                                {conn.targetHost}:{conn.targetPort}
                              </strong>
                            </span>
                          </div>
                          <div className="text-right shrink-0 text-emerald-300 font-semibold">
                            {conn.totalMbps.toFixed(2)} Mbps · ↓{formatBytesDetailed(conn.bytesDown)} / ↑
                            {formatBytesDetailed(conn.bytesUp)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Log cronológico de protocolos TCP/IP */}
                <div className="bg-[#050f20] border border-sky-900/70 rounded-lg p-3 flex-1 flex flex-col space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-sky-300 border-b border-sky-900/80 pb-1.5">
                    <span>FLUXO DE PROTOCOLOS TCP/IP &amp; HANDSHAKES</span>
                    <span>ÚLTIMOS EVENTOS</span>
                  </div>

                  {!dashboard || dashboard.tcpTerminal.length === 0 ? (
                    <div className="py-6 text-xs font-mono text-sky-200/70">
                      $ aguardando eventos TCP/IP (WS-RELAY, SYN, ESTABLISHED, FIN, RST)...
                    </div>
                  ) : (
                    <div className="max-h-64 overflow-y-auto space-y-1 font-mono text-[11px] leading-relaxed tabular-nums">
                      {dashboard.tcpTerminal.map((entry) => {
                        const stateColor =
                          entry.tcpState === 'ESTABLISHED' || entry.tcpState === 'WS_HOST'
                            ? 'text-emerald-300'
                            : entry.tcpState === 'SYN' || entry.tcpState === 'PING'
                              ? 'text-sky-300'
                              : entry.tcpState === 'RST'
                                ? 'text-red-300'
                                : 'text-amber-300';
                        return (
                          <div
                            key={entry.id}
                            className="border-b border-sky-950/80 pb-1 text-sky-100 break-words"
                          >
                            <span className="text-sky-400">[{formatClockTime(entry.timestamp)}]</span>{' '}
                            <span className={`font-semibold ${stateColor}`}>[{entry.tcpState}]</span>{' '}
                            <span className="text-sky-300">{entry.protocol}</span>{' '}
                            <span className="text-white font-semibold">{entry.deviceLabel}</span>{' '}
                            <span className="text-sky-200/80">
                              ({entry.sourceIp} → {entry.target})
                            </span>{' '}
                            {entry.mbps > 0 && (
                              <span className="text-emerald-300 font-semibold">
                                [{entry.mbps.toFixed(2)} Mbps]
                              </span>
                            )}{' '}
                            <span className="text-sky-100/90">— {entry.message}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* TERMINAL 02: CONSUMO DETALHADO (Mbps DO CELULAR + POR DEVICE) */}
              <div className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-5 flex flex-col space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-[#081730] border border-sky-700/70 text-emerald-300 inline-flex items-center justify-center shrink-0">
                      <Terminal className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-sm font-bold text-white">
                        Terminal 02 · Consumo Detalhado (Mbps · MB · GB)
                      </div>
                      <div className="text-xs text-sky-200/80 font-mono tabular-nums">
                        Puxando do seu celular agora:{' '}
                        <strong className="text-emerald-300">
                          {(dashboard?.hostNode.totalMbps || 0).toFixed(2)} Mbps
                        </strong>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleClearTerminal('traffic')}
                    disabled={clearingTerminal === 'traffic'}
                    className="px-3 py-1.5 text-xs font-medium text-sky-100 bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {clearingTerminal === 'traffic' ? 'Limpando...' : 'Limpar Terminal Consumo'}
                  </button>
                </div>

                {/* Leitura ao vivo do provedor */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono tabular-nums">
                  <div className="bg-[#081730] border border-sky-800/60 rounded-lg p-2.5">
                    <div className="text-[11px] text-sky-300 flex items-center gap-1">
                      <ArrowDown className="h-3 w-3 text-emerald-300" />
                      Download
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      {(dashboard?.hostNode.downMbps || 0).toFixed(2)} Mbps
                    </div>
                  </div>
                  <div className="bg-[#081730] border border-sky-800/60 rounded-lg p-2.5">
                    <div className="text-[11px] text-sky-300 flex items-center gap-1">
                      <ArrowUp className="h-3 w-3 text-sky-300" />
                      Upload
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      {(dashboard?.hostNode.upMbps || 0).toFixed(2)} Mbps
                    </div>
                  </div>
                  <div className="bg-[#081730] border border-sky-800/60 rounded-lg p-2.5">
                    <div className="text-[11px] text-sky-300">Total Puxado</div>
                    <div className="text-sm font-bold text-emerald-300 mt-0.5">
                      {(dashboard?.hostNode.totalMbps || 0).toFixed(2)} Mbps
                    </div>
                  </div>
                  <div className="bg-[#081730] border border-sky-800/60 rounded-lg p-2.5">
                    <div className="text-[11px] text-sky-300">Acumulado Geral</div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      {formatBytesDetailed(dashboard?.hostNode.totalUsedBytes || 0)}
                    </div>
                  </div>
                </div>

                {/* Detalhamento ao vivo por cada device celular */}
                <div className="bg-[#050f20] border border-sky-900/70 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-sky-300 border-b border-sky-900/80 pb-1.5">
                    <span>CONSUMO POR DISPOSITIVO (COMO ESTÁ SENDO PUXADO)</span>
                    <span>MB · GB · % BANDA</span>
                  </div>

                  {!dashboard || dashboard.clients.length === 0 ? (
                    <div className="py-2 text-xs font-mono text-sky-200/70">
                      Nenhum dispositivo receptor cadastrado.
                    </div>
                  ) : (
                    <div className="max-h-44 overflow-y-auto space-y-2 font-mono text-[11px] tabular-nums">
                      {dashboard.clients.map((c) => {
                        const hostMbps = dashboard.hostNode.totalMbps;
                        const sharePct =
                          hostMbps > 0 ? Math.min(100, Math.round((c.totalMbps / hostMbps) * 100)) : 0;
                        const usedMbNum = c.usedBytes / (1024 * 1024);
                        const usedGbNum = c.usedBytes / (1024 * 1024 * 1024);
                        const quotaPct =
                          c.quotaMb > 0 ? Math.min(100, Math.round((usedMbNum / c.quotaMb) * 100)) : 0;

                        return (
                          <div
                            key={c.id}
                            className="bg-[#081730] border border-sky-900/60 rounded px-2.5 py-2 space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-white font-semibold">
                                {c.label}{' '}
                                <span className="text-sky-300 font-normal">({c.tunnelIp})</span>
                              </span>
                              <span className="text-emerald-300 font-semibold">
                                {c.totalMbps.toFixed(2)} Mbps{' '}
                                <span className="text-sky-200/80 font-normal">
                                  (↓{c.downMbps.toFixed(2)} / ↑{c.upMbps.toFixed(2)}) · {sharePct}% da
                                  banda
                                </span>
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-sky-200/90">
                              <span>
                                Consumido: <strong className="text-white">{usedMbNum.toFixed(2)} MB</strong>{' '}
                                ({usedGbNum.toFixed(3)} GB)
                              </span>
                              <span>
                                Limite: <strong className="text-white">{formatQuotaLabel(c.quotaMb)}</strong>{' '}
                                ({quotaPct}%)
                              </span>
                            </div>
                            <svg
                              className="w-full h-1.5 rounded-full overflow-hidden block"
                              viewBox="0 0 100 4"
                              preserveAspectRatio="none"
                              aria-label={`Uso da franquia de ${c.label}: ${quotaPct}%`}
                            >
                              <rect x="0" y="0" width="100" height="4" fill="#0f294f" />
                              <rect
                                x="0"
                                y="0"
                                width={quotaPct}
                                height="4"
                                fill={quotaPct >= 90 ? '#f87171' : '#38bdf8'}
                              />
                            </svg>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Log cronológico do consumo em tempo real */}
                <div className="bg-[#050f20] border border-sky-900/70 rounded-lg p-3 flex-1 flex flex-col space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-sky-300 border-b border-sky-900/80 pb-1.5">
                    <span>TERMINAL DE MEDIÇÃO EM TEMPO REAL (Mbps / FRANQUIA)</span>
                    <span>AUTO-ATUALIZA 1,5s</span>
                  </div>

                  {!dashboard || dashboard.trafficTerminal.length === 0 ? (
                    <div className="py-6 text-xs font-mono text-sky-200/70">
                      $ 0.00 Mbps · Nenhum tráfego passando pelo túnel ainda. Quando houver uso ou
                      alteração de franquia MB/GB, o detalhamento aparece aqui.
                    </div>
                  ) : (
                    <div className="max-h-64 overflow-y-auto space-y-1 font-mono text-[11px] leading-relaxed tabular-nums">
                      {dashboard.trafficTerminal.map((item) => {
                        const badgeColor =
                          item.kind === 'host'
                            ? 'text-sky-300'
                            : item.kind === 'stream'
                              ? 'text-emerald-300'
                              : item.kind === 'quota'
                                ? 'text-amber-300'
                                : 'text-indigo-300';
                        return (
                          <div
                            key={item.id}
                            className="border-b border-sky-950/80 pb-1 text-sky-100 break-words"
                          >
                            <span className="text-sky-400">[{formatClockTime(item.timestamp)}]</span>{' '}
                            <span className={`font-semibold uppercase ${badgeColor}`}>
                              [{item.kind}]
                            </span>{' '}
                            <span className="text-white font-semibold">{item.deviceLabel}</span>{' '}
                            <span className="text-sky-300">({item.target})</span>{' '}
                            {item.mbps > 0 && (
                              <span className="text-emerald-300 font-semibold">
                                {item.mbps.toFixed(2)} Mbps
                              </span>
                            )}{' '}
                            {item.bytesTransferred > 0 && (
                              <span className="text-sky-200/80">
                                [{formatBytesDetailed(item.bytesTransferred)}]
                              </span>
                            )}{' '}
                            <span className="text-sky-100/90">— {item.message}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* PASSO 2: Cadastrar novo dispositivo / IP + Controlador de GB & MB */}
          <section
            id="cadastrar-cliente"
            className="bg-[#0d2244] border border-sky-800/60 rounded-xl p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-sky-300">
                  Passo 02 · Cadastrar Receptor &amp; Controlador GB / MB
                </p>
                <h2 className="text-lg font-bold text-white">
                  Liberar um novo dispositivo e definir franquia em Megabytes (MB) ou Gigabytes (GB)
                </h2>
              </div>
              <div className="text-xs text-sky-100/85 bg-[#081730] border border-sky-800/60 px-3 py-2 rounded-lg max-w-md">
                <strong className="text-white">O que é 2048 MB?</strong> É o limite máximo de dados
                (<strong className="text-sky-300">2048 MB = 2,00 GB</strong>) que o aparelho pode
                consumir antes da plataforma pausar o acesso automaticamente.
              </div>
            </div>

            <form
              onSubmit={handleCreateClient}
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12 items-end"
            >
              <label className="lg:col-span-3 space-y-1.5 text-xs font-medium text-sky-100">
                <span>Nome do Dispositivo / Pessoa</span>
                <input
                  type="text"
                  required
                  value={newClientLabel}
                  onChange={(e) => setNewClientLabel(e.target.value)}
                  placeholder="Ex: Celular da Maria"
                  className="w-full px-3 py-2 text-sm bg-[#07152b] border border-sky-700/70 text-white placeholder:text-sky-200/50 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </label>

              <label className="lg:col-span-3 space-y-1.5 text-xs font-medium text-sky-100">
                <span>Restringir ao IPv4 (opcional)</span>
                <input
                  type="text"
                  value={newClientIp}
                  onChange={(e) => setNewClientIp(e.target.value)}
                  placeholder="Qualquer IP (via Token)"
                  className="w-full px-3 py-2 text-sm font-mono bg-[#07152b] border border-sky-700/70 text-white placeholder:text-sky-200/50 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </label>

              <div className="lg:col-span-3 space-y-1.5 text-xs font-medium text-sky-100">
                <div className="flex items-center justify-between">
                  <span>Controlador de Limite ({newClientQuotaUnit})</span>
                  <div className="inline-flex rounded border border-sky-700/70 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => handleSwitchNewQuotaUnit('MB')}
                      className={`px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                        newClientQuotaUnit === 'MB'
                          ? 'bg-sky-600 text-white'
                          : 'bg-[#07152b] text-sky-200 hover:text-white'
                      }`}
                    >
                      MB
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchNewQuotaUnit('GB')}
                      className={`px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                        newClientQuotaUnit === 'GB'
                          ? 'bg-sky-600 text-white'
                          : 'bg-[#07152b] text-sky-200 hover:text-white'
                      }`}
                    >
                      GB
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  step={newClientQuotaUnit === 'GB' ? '0.1' : '1'}
                  min={newClientQuotaUnit === 'GB' ? '0.05' : '1'}
                  value={newClientQuotaInput}
                  onChange={(e) => setNewClientQuotaInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#07152b] border border-sky-700/70 text-white rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>

              <div className="lg:col-span-3">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-lg hover:bg-sky-500 transition-colors h-[38px] whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  Cadastrar e Gerar Setup
                </button>
              </div>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-sky-800/50 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sky-200/80 mr-1">Atalhos rápidos:</span>
                {[
                  { label: '500 MB', mb: 500, unit: 'MB' as const },
                  { label: '2 GB (2048 MB)', mb: 2048, unit: 'GB' as const },
                  { label: '10 GB', mb: 10240, unit: 'GB' as const },
                  { label: '50 GB', mb: 51200, unit: 'GB' as const },
                  { label: '100 GB', mb: 102400, unit: 'GB' as const },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleApplyNewQuotaPreset(preset.mb, preset.unit)}
                    className={`px-2.5 py-1 rounded border text-[11px] font-mono transition-colors ${
                      computedNewQuotaMb === preset.mb
                        ? 'bg-sky-600 border-sky-500 text-white'
                        : 'bg-[#081730] border-sky-800/70 text-sky-200 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="font-mono tabular-nums text-sky-200">
                Limite configurado:{' '}
                <strong className="text-white">{formatQuotaLabel(computedNewQuotaMb)}</strong>
              </div>
            </div>
          </section>

          {/* PASSO 3: Tabela de Dispositivos e Painel de Envio do Setup */}
          <section id="lista-clientes" className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            <div className="lg:col-span-8 bg-[#0d2244] border border-sky-800/60 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-sky-800/60 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-sky-300">
                    Passo 03 · Controle Web &amp; Ajuste GB / MB
                  </p>
                  <h2 className="text-base font-bold text-white">
                    Dispositivos cadastrados ({dashboard?.clients.length || 0})
                  </h2>
                </div>
                <Server className="h-4 w-4 text-sky-300" />
              </div>

              {!dashboard || dashboard.clients.length === 0 ? (
                <div className="p-8 text-center text-sm text-sky-100/80">
                  Nenhum dispositivo cadastrado ainda. Use o formulário acima para liberar o
                  primeiro.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-sky-800/60 bg-[#081730] text-xs font-medium text-sky-200">
                        <th className="py-3 px-4">Dispositivo</th>
                        <th className="py-3 px-4">IP Permitido / Túnel</th>
                        <th className="py-3 px-4 text-right">Banda &amp; Consumo (MB / GB)</th>
                        <th className="py-3 px-4">Estado</th>
                        <th className="py-3 px-4 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-800/50 text-sm">
                      {dashboard.clients.map((client) => {
                        const usedMb = client.usedBytes / (1024 * 1024);
                        const usedGb = client.usedBytes / (1024 * 1024 * 1024);
                        const quotaPct =
                          client.quotaMb > 0
                            ? Math.min(100, Math.round((usedMb / client.quotaMb) * 100))
                            : 0;
                        const isSelected = selectedQrClient?.id === client.id;
                        const isEditingQuota = editingQuotaClientId === client.id;
                        return (
                          <tr
                            key={client.id}
                            className={`hover:bg-[#122c52]/70 ${isSelected ? 'bg-[#14315c]' : ''}`}
                          >
                            <td className="py-3.5 px-4">
                              <div className="font-medium text-white">{client.label}</div>
                              <div className="text-xs text-sky-200/70 font-mono tabular-nums">
                                {client.activeStreams > 0
                                  ? `${client.activeStreams} TCP ativos`
                                  : client.connectedSockets > 0
                                    ? `${client.connectedSockets} socket pronto`
                                    : client.createdAt}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 font-mono tabular-nums text-xs">
                              <div className="text-white">{client.allowedIp}</div>
                              <div className="text-sky-200/70">Túnel {client.tunnelIp}</div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-white space-y-1">
                              <div className="text-emerald-300 font-semibold">
                                {client.totalMbps.toFixed(2)} Mbps{' '}
                                <span className="text-sky-200/75 font-normal">
                                  (↓{client.downMbps.toFixed(2)} / ↑{client.upMbps.toFixed(2)})
                                </span>
                              </div>
                              <div>
                                {usedMb.toFixed(1)} MB ({usedGb.toFixed(2)} GB) /{' '}
                                {formatQuotaLabel(client.quotaMb)}
                              </div>
                              <svg
                                className="w-full h-1.5 rounded-full overflow-hidden block"
                                viewBox="0 0 100 4"
                                preserveAspectRatio="none"
                                aria-label={`Consumo ${quotaPct}%`}
                              >
                                <rect x="0" y="0" width="100" height="4" fill="#081730" />
                                <rect
                                  x="0"
                                  y="0"
                                  width={quotaPct}
                                  height="4"
                                  fill={quotaPct >= 90 ? '#f87171' : '#38bdf8'}
                                />
                              </svg>

                              {isEditingQuota && (
                                <div className="pt-2 flex flex-wrap items-center justify-end gap-1.5">
                                  <input
                                    type="number"
                                    step={editingQuotaUnit === 'GB' ? '0.1' : '1'}
                                    min={editingQuotaUnit === 'GB' ? '0.05' : '1'}
                                    value={editingQuotaValue}
                                    onChange={(e) => setEditingQuotaValue(e.target.value)}
                                    className="w-20 px-2 py-1 text-xs bg-[#07152b] border border-sky-600 text-white rounded"
                                  />
                                  <select
                                    value={editingQuotaUnit}
                                    onChange={(e) =>
                                      setEditingQuotaUnit(e.target.value as 'MB' | 'GB')
                                    }
                                    className="px-1.5 py-1 text-xs bg-[#07152b] border border-sky-600 text-white rounded"
                                  >
                                    <option value="MB">MB</option>
                                    <option value="GB">GB</option>
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveClientQuota(client.id)}
                                    disabled={savingQuota}
                                    className="px-2 py-1 text-[11px] font-semibold text-white bg-emerald-600 rounded hover:bg-emerald-500 disabled:opacity-50"
                                  >
                                    Salvar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingQuotaClientId(null)}
                                    className="px-2 py-1 text-[11px] text-sky-200 bg-[#081730] rounded hover:text-white"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-xs font-medium">
                              {client.status === 'liberado' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-300">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Liberado
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-red-300">
                                  <PauseCircle className="h-3.5 w-3.5" />
                                  Bloqueado
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedQrClient(client)}
                                  className="px-2.5 py-1 text-xs font-medium text-white bg-sky-600/80 border border-sky-500/60 rounded hover:bg-sky-600 whitespace-nowrap"
                                >
                                  Ver Setup
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startEditingClientQuota(client)}
                                  title="Ajustar franquia em MB ou GB"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-sky-100 bg-[#081730] border border-sky-700/70 rounded hover:bg-[#122c52] whitespace-nowrap"
                                >
                                  <SlidersHorizontal className="h-3 w-3" />
                                  GB/MB
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleClientStatus(client)}
                                  className="px-2.5 py-1 text-xs font-medium text-white bg-[#122c52] border border-sky-700/70 rounded hover:bg-[#183868] whitespace-nowrap"
                                >
                                  {client.status === 'liberado' ? 'Bloquear' : 'Liberar'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleResetClientUsage(client.id)}
                                  title="Zerar consumo"
                                  className="p-1.5 text-sky-200 hover:text-white"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteClient(client.id)}
                                  title="Excluir"
                                  className="p-1.5 text-sky-300/70 hover:text-red-300"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Card lateral com Link / QR / Download do Setup do Cliente selecionado */}
            <div className="lg:col-span-4 bg-[#0d2244] border border-sky-800/60 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-sky-300" />
                <h3 className="text-base font-bold text-white">Setup para Enviar</h3>
              </div>

              {!selectedQrClient || !dashboard ? (
                <p className="text-xs text-sky-100/80 leading-relaxed">
                  Clique em <strong className="text-white">Ver Setup</strong> em qualquer
                  dispositivo da lista ao lado para copiar o link da página de recebimento, gerar o
                  QR Code ou baixar o arquivo do celular ou do roteador (0.0.0.0:8080).
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="text-xs text-sky-100/80">
                    Dispositivo:{' '}
                    <strong className="text-white">{selectedQrClient.label}</strong>
                  </div>

                  {/* Seletor de Modo: Celular (127.0.0.1) vs Roteador / Rede Local (0.0.0.0:8080) */}
                  <div className="grid grid-cols-2 rounded-lg border border-sky-700/70 overflow-hidden text-xs">
                    <button
                      type="button"
                      onClick={() => setSetupSendMode('local')}
                      className={`py-2 px-2 font-medium transition-colors ${
                        setupSendMode === 'local'
                          ? 'bg-sky-600 text-white'
                          : 'bg-[#07152b] text-sky-200 hover:text-white'
                      }`}
                    >
                      Celular (127.0.0.1)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSetupSendMode('roteador')}
                      className={`py-2 px-2 font-medium transition-colors ${
                        setupSendMode === 'roteador'
                          ? 'bg-sky-600 text-white'
                          : 'bg-[#07152b] text-sky-200 hover:text-white'
                      }`}
                    >
                      Roteador (0.0.0.0)
                    </button>
                  </div>

                  {setupSendMode === 'roteador' && (
                    <div className="p-3 bg-[#081730] border border-sky-800/70 rounded-lg space-y-2 text-xs">
                      <p className="text-sky-100/90 leading-relaxed">
                        Roda no roteador Linux/OpenWrt ou aparelho central abrindo a porta{' '}
                        <span className="font-mono text-white font-semibold">0.0.0.0:8080</span> na
                        rede Wi-Fi — os celulares da rede só configuram o Proxy, sem Termux.
                      </p>
                      <label className="block space-y-1">
                        <span className="text-sky-200/80">IP do Roteador na rede Wi-Fi:</span>
                        <input
                          type="text"
                          value={routerLanIpInput}
                          onChange={(e) => setRouterLanIpInput(e.target.value)}
                          placeholder="192.168.8.1"
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#07152b] border border-sky-700/70 text-white rounded focus:outline-none focus:ring-2 focus:ring-sky-400"
                        />
                      </label>
                    </div>
                  )}

                  {qrImageUrl && (
                    <div className="flex justify-center p-4 bg-[#081730] border border-sky-800/60 rounded-lg">
                      <img
                        src={qrImageUrl}
                        alt={`QR Code do setup de ${selectedQrClient.label}`}
                        className="w-44 h-44 bg-white p-2 rounded border border-sky-700/60"
                      />
                    </div>
                  )}

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(
                          `link-${selectedQrClient.id}`,
                          `${dashboard.origin}/?cliente=${encodeURIComponent(selectedQrClient.clientToken)}`
                        )
                      }
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-lg hover:bg-sky-500 transition-colors"
                    >
                      {copiedId === `link-${selectedQrClient.id}` ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === `link-${selectedQrClient.id}`
                        ? 'Link Copiado'
                        : 'Copiar Link do Setup Web'}
                    </button>

                    <a
                      href={`${dashboard.origin}/api/setup/${encodeURIComponent(selectedQrClient.clientToken)}/cliente.mjs${
                        setupSendMode === 'roteador' ? '?modo=roteador' : ''
                      }`}
                      download
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#122c52] border border-sky-700/70 rounded-lg hover:bg-[#183868] transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {setupSendMode === 'roteador'
                        ? 'Baixar Modo Roteador (0.0.0.0:8080)'
                        : 'Baixar setup-cliente.mjs'}
                    </a>

                    {setupSendMode === 'roteador' && (
                      <button
                        type="button"
                        onClick={() =>
                          copyToClipboard(
                            `router-cmd-${selectedQrClient.id}`,
                            `curl -fsSL "${dashboard.origin}/api/setup/${encodeURIComponent(
                              selectedQrClient.clientToken
                            )}/cliente.mjs?modo=roteador" -o roteador-setup.mjs && node roteador-setup.mjs`
                          )
                        }
                        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 border border-emerald-600/70 rounded-lg hover:bg-emerald-600 transition-colors"
                      >
                        {copiedId === `router-cmd-${selectedQrClient.id}` ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === `router-cmd-${selectedQrClient.id}`
                          ? 'Comando Roteador Copiado'
                          : 'Copiar Comando p/ Roteador (Linux)'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        const safeIp =
                          routerLanIpInput.trim().replace(/[^a-zA-Z0-9.-]/g, '') || '192.168.8.1';
                        copyToClipboard(
                          `pac-${selectedQrClient.id}`,
                          `${dashboard.origin}/api/setup/${encodeURIComponent(selectedQrClient.clientToken)}/proxy.pac${
                            setupSendMode === 'roteador' ? `?host=${encodeURIComponent(safeIp)}` : ''
                          }`
                        );
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#081730] border border-sky-800/70 rounded-lg hover:bg-[#122c52] transition-colors"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedId === `pac-${selectedQrClient.id}`
                        ? 'URL PAC Copiada'
                        : setupSendMode === 'roteador'
                          ? 'Copiar URL PAC do Roteador (.pac)'
                          : 'Copiar URL Proxy Automático (.pac)'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </main>
      )}

      {showFloatingPromo && (
        <aside
          aria-label="Divulgação de compra de setup e contato WhatsApp"
          className="fixed bottom-3 right-3 left-3 sm:left-auto z-40 sm:max-w-md bg-[#0b1f3d]/95 backdrop-blur border border-sky-500/60 rounded-xl px-3.5 py-2.5 shadow-lg flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-emerald-600/20 border border-emerald-500/50 text-emerald-300 inline-flex items-center justify-center shrink-0">
              <MessageCircle className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                Compre seu setup · Raimundo Netto
              </div>
              <div className="text-xs font-mono tabular-nums text-sky-200 truncate">
                WhatsApp (96) 98115-3517
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href="https://wa.me/5596981153517?text=Ol%C3%A1%20Raimundo%20Netto%2C%20quero%20comprar%20meu%20setup!"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-500 transition-colors whitespace-nowrap"
            >
              Falar Direto
            </a>
            <button
              type="button"
              onClick={() => setShowFloatingPromo(false)}
              aria-label="Fechar divulgação"
              className="p-1 text-sky-200 hover:text-white rounded-md hover:bg-sky-900/60 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}
