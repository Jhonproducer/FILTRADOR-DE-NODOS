const { createApp, ref, computed, watch, onMounted, onUnmounted, nextTick } = Vue;

const generateUid = () => Date.now().toString(36) + Math.random().toString(36).substring(2);

// Puente propio en Cloudflare Workers: consulta Mysterium en tiempo real (GB + residencial + WireGuard) sin CORS
const CLOUDFLARE_WORKER_URL = 'https://mysterium-puente.jhonfranknavarrosomoza.workers.dev/';

// Backend propio en Cloudflare Workers + D1: base de datos en la nube, login y proxy privado IPQS/ipapi.is
const ALIENS_API_URL = 'https://aliens-api.jhonfranknavarrosomoza.workers.dev';
const AUTH_STORAGE_KEY = 'vpn_nexus_cloud_pass';
const CLOUD_SYNC_DEBOUNCE_MS = 1200;

// Configuración de automatización y cuota diaria de IPQualityScore (Plan Gratis: 35/día)
const AUTO_NODES_INTERVAL_MS = 10 * 60 * 1000; // 10 minutos exactos para Mysterium
const AUTO_IP_TICK_MS = 2 * 60 * 1000;         // Revisa cada 2 minutos si toca vigilar alguna IP limpia
const IPQS_DAILY_LIMIT = 35;                   // Cuota diaria gratis de IPQS
const IPQS_AUTO_BUDGET = 25;                   // Tope automático (reserva 10 consultas diarias para uso manual)
const IPAPI_DAILY_LIMIT = 1000;                // Cuota diaria gratis de ipapi.is (con API Key gratis)

const STORAGE_KEYS = {
    accounts: 'vpn_nexus_acc',
    blacklist: 'vpn_nexus_blk',
    pool: 'vpn_nexus_pool',
    maxPorCiudad: 'vpn_nexus_max_ciudad',
    nodosVistosApi: 'vpn_nexus_vistos',
    verificados: 'vpn_nexus_verificados',
    encuestas: 'vpn_nexus_encuestas',
    lastFetch: 'vpn_nexus_last_fetch',
    ispAudit: 'vpn_nexus_isp_audit',
    autoConfig: 'vpn_nexus_auto_cfg',
    ipqsQuota: 'vpn_nexus_ipqs_quota',
    ipapiQuota: 'vpn_nexus_ipapi_quota'
};

// Minutos tras los cuales la etiqueta pasa a ámbar para recordarte refrescar en vivo
const FRESH_BADGE_MINUTES = 15;

// ============================================================================
// REGISTRO OFICIAL VERIFICADO (RIPE NCC / OFCOM / BGP.TOOLS — REINO UNIDO)
// Solo ASNs comprobados como proveedores residenciales de hogar, fibra altnet
// o redes móviles oficiales (Eyeball / Home ISP).
// Excluye automáticamente datacenters, hosting, VPS y granjas proxy (ej. AS402072 Ozonti).
// ============================================================================
const VERIFIED_UK_ASNS = {
    // --- Grandes ISPs Residenciales del Reino Unido (Hogar) ---
    '2856':   { name: 'BT / EE UK', type: 'Hogar' },
    '6871':   { name: 'Plusnet / BT', type: 'Hogar' },
    '5607':   { name: 'Sky UK', type: 'Hogar' },
    '5089':   { name: 'Virgin Media', type: 'Hogar' },
    '13285':  { name: 'TalkTalk', type: 'Hogar' },
    '8586':   { name: 'TalkTalk', type: 'Hogar' },
    '5378':   { name: 'Vodafone Broadband', type: 'Hogar' },
    '13037':  { name: 'Zen Internet', type: 'Hogar' },
    '12390':  { name: 'KCOM Group', type: 'Hogar' },
    '20712':  { name: 'Andrews & Arnold', type: 'Hogar' },

    // --- Redes Móviles Oficiales del Reino Unido (MNOs + sus MVNOs) ---
    '12576':  { name: 'EE Limited Mobile', type: 'Móvil' },
    '35228':  { name: 'O2 / Telefonica UK', type: 'Móvil' },
    '206067': { name: 'Three / Hutchison 3G UK', type: 'Móvil' },
    '25135':  { name: 'Vodafone Mobile UK', type: 'Móvil' },

    // --- Altnets de Fibra Residencial Comprobadas en RIPE NCC (Eyeball / Home ISP) ---
    '56478':  { name: 'Hyperoptic', type: 'Fibra' },
    '201838': { name: 'Community Fibre', type: 'Fibra' },
    '56329':  { name: 'Gigaclear', type: 'Fibra' },
    '212655': { name: 'YouFibre', type: 'Fibra' },
    '208632': { name: 'Netomnia / YouFibre', type: 'Fibra' },
    '60377':  { name: 'toob', type: 'Fibra' },
    '48101':  { name: 'Trooli', type: 'Fibra' },
    '51809':  { name: 'BRSK', type: 'Fibra' },
    '213671': { name: '4th Utility / Vision Fibre', type: 'Fibra' },
    '43915':  { name: 'TrueSpeed', type: 'Fibra' },
    '8468':   { name: 'CityFibre', type: 'Fibra' },
    '60426':  { name: 'WightFibre', type: 'Fibra' },
    '206347': { name: 'Wessex Internet', type: 'Fibra' },
    '57099':  { name: 'Quickline', type: 'Fibra' },
    '58273':  { name: 'B4RN', type: 'Fibra' },
    '202282': { name: 'Fibrus', type: 'Fibra' },
    '199468': { name: 'Grain Connect', type: 'Fibra' },
    '42611':  { name: 'Full Fibre / Zzoomm', type: 'Fibra' },
    '208189': { name: 'AllPoints Fibre / Swish', type: 'Fibra' },
    '198440': { name: 'AllPoints Fibre / Giganet', type: 'Fibra' },
    '5482':   { name: 'AllPoints Fibre', type: 'Fibra' },
    '205975': { name: 'Connect Fibre', type: 'Fibra' },
    '202596': { name: 'G.Network', type: 'Fibra' },
    '203568': { name: 'Airband', type: 'Fibra' },
    '204731': { name: 'FibreNest', type: 'Fibra' },
    '51263':  { name: 'County Broadband', type: 'Fibra' },
    '42689':  { name: 'Glide Residential', type: 'Fibra' },
    '41230':  { name: 'ASK4 Residential', type: 'Fibra' }
};

// Detecta el ASN limpio (ej. "2856" desde 2856 o "2856 British Telecommunications...")
const extractAsn = (asnOrCombined) => {
    const m = String(asnOrCombined || '').trim().match(/^(?:AS)?(\d+)/i);
    return m ? m[1] : '';
};

// Clasifica un nodo según el registro RIPE/Ofcom (y marca EE en AS2856 como Móvil/Hogar EE)
const getVerifiedIspMeta = (asnInput, ispName) => {
    const asn = extractAsn(asnInput);
    const meta = VERIFIED_UK_ASNS[asn];
    if (!meta) return null;
    if (asn === '2856' && /\bee\s+limited\b/i.test(ispName || '')) {
        return { name: 'EE Limited', type: 'Móvil' };
    }
    return meta;
};

// Preset rápido: tus 5 ISPs fijas principales (sin EE ni Plusnet)
const ISP_TOP5 = [
    /british telecommunications/i,
    /sky uk/i,
    /virgin media/i,
    /talktalk/i,
    /vodafone/i
];

const isTop5Isp = (isp) => ISP_TOP5.some(rx => rx.test(isp || ''));
const normalizeNodeId = (id) => (id || '').toString().trim().toLowerCase().substring(0, 14);
const normalizarCodigo = (c) => (c || '').toString().trim().toUpperCase().replace(/\s+/g, '');
const getTodayKey = () => new Date().toISOString().slice(0, 10);

const safeParseJSON = (key, fallback) => {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (_) {
        return fallback;
    }
};

const safeSaveJSON = (key, value) => {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
        console.warn(`No se pudo guardar ${key} en localStorage:`, e);
    }
};

const dedupeEncuestas = (lista) => {
    const vistos = new Set();
    const limpias = [];
    (Array.isArray(lista) ? lista : []).forEach(e => {
        const codigo = normalizarCodigo(e && e.codigo);
        if (!codigo || vistos.has(codigo)) return;
        vistos.add(codigo);
        limpias.push({
            codigo,
            nota: (e.nota || '').trim(),
            fecha: e.fecha || getTodayKey()
        });
    });
    return limpias;
};

const normalizeAccount = (a) => ({
    uid: (a && a.uid) || generateUid(),
    name: (a && a.name) || '',
    fecha: (a && a.fecha) || '',
    nodeId: normalizeNodeId(a && a.nodeId),
    city: (a && a.city) || '',
    ip: (a && a.ip) || '',
    isp: (a && a.isp) || 'Desconocido',
    county: (a && a.county) || 'Desconocido',
    previousIp: (a && a.previousIp) || null,
    ipqs: (a && a.ipqs && typeof a.ipqs === 'object') ? a.ipqs : null,
    ipapi: (a && a.ipapi && typeof a.ipapi === 'object') ? a.ipapi : null
});

const normalizePoolItem = (n) => {
    const asnIsp = (n && n.asn_isp ? String(n.asn_isp) : '').trim() || 'Desconocida';
    const asn = extractAsn((n && n.asn) || asnIsp);
    const isp = (n && n.isp) || asnIsp.replace(/^\d+\s*/, '').trim() || 'Desconocida';
    const meta = getVerifiedIspMeta(asn, isp);
    return {
        ...n,
        id: normalizeNodeId(n && n.id),
        asn,
        isp,
        asn_isp: asnIsp,
        ispType: (n && n.ispType) || (meta ? meta.type : 'Hogar')
    };
};

createApp({
    setup() {
        const currentTab = ref('dashboard');
        const isSidebarOpen = ref(window.innerWidth >= 768);
        const syncStatus = ref('');

        // Autenticación y sincronización con Cloudflare D1
        const isAuthenticated = ref(false);
        const authPassword = ref('');
        const loginPasswordInput = ref('');
        const loginError = ref('');
        const isLoggingIn = ref(false);
        const cloudStatus = ref('idle'); // 'idle' | 'loading' | 'saving' | 'synced' | 'error' 
        const ipinfoToken = '8c97cc52a98a48';

        const accounts = ref([]);
        const accountSearch = ref('');
        const accountSort = ref({ field: null, desc: false });
        const analyzingUid = ref(null);
        const isScanningRisk = ref(false);
        const analyzingIpapiUid = ref(null);
        const isScanningIpapi = ref(false);

        // Automatización y cuota diaria de IPQS (35/día: 25 auto + 10 manual)
        const autoNodesEnabled = ref(true);
        const autoIpEnabled = ref(true);
        const quotaState = ref({ date: getTodayKey(), used: 0 });
        const ipapiQuotaState = ref({ date: getTodayKey(), used: 0 });
        const burnedAlerts = ref([]);

        const pool = ref([]);
        const poolFilters = ref({ nodeId: '', isp: '', city: '', minQuality: '' });
        const poolSort = ref({ field: null, desc: false });
        const isFetchingPool = ref(false);
        const lastFetchInfo = ref(null);
        const nowTick = ref(Date.now());

        const ispAudit = ref(null);
        const showAuditModal = ref(false);

        const blacklist = ref([]);
        const verificados = ref([]);
        const bulkBlacklistText = ref('');

        const showBulkLoadModal = ref(false);
        const bulkLoadText = ref('');
        const bulkReplaceExisting = ref(true);

        const showAccountSelectModal = ref(false);
        const nodeToAssign = ref('');
        const nodeToAssignCity = ref('');
        const maxPorCiudad = ref(2);

        const nodosVistosApi = ref([]);
        const showArchivedQuarantine = ref(false);

        const showVerifyModal = ref(false);
        const nodeToVerify = ref(null);
        const notaVerificacion = ref('');

        const showEncuestasModal = ref(false);
        const encuestasBloqueadas = ref([]);
        const encuestaBusqueda = ref('');
        const bulkEncuestasText = ref('');

        let chartInstance = null;
        let statusTimer = null;
        let nodesAutoTimer = null;
        let ipAutoTimer = null;
        let tickTimer = null;
        let cloudSaveTimer = null;
        let isHydratingCloud = false;
        let pendingCloudBatch = {};
        const saveTimers = {};

        const showStatus = (msg, duration = 3500) => {
            if (statusTimer) clearTimeout(statusTimer);
            syncStatus.value = msg;
            if (duration > 0) {
                statusTimer = setTimeout(() => {
                    syncStatus.value = '';
                    statusTimer = null;
                }, duration);
            }
        };

        const reinitIcons = () => {
            nextTick(() => {
                if (window.lucide) lucide.createIcons();
            });
        };

        const flushCloudBatch = async () => {
            if (!isAuthenticated.value || !authPassword.value) return;
            const keys = Object.keys(pendingCloudBatch);
            if (keys.length === 0) return;

            const batchToSend = { ...pendingCloudBatch };
            pendingCloudBatch = {};
            cloudStatus.value = 'saving';

            try {
                const res = await fetch(`${ALIENS_API_URL}/state`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-aliens-pass': authPassword.value
                    },
                    body: JSON.stringify({ batch: batchToSend })
                });
                if (res.status === 401) {
                    cloudStatus.value = 'error';
                    showStatus('Sesión expirada. Vuelve a iniciar sesión.', 5000);
                    return;
                }
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                if (!data || !data.ok) throw new Error((data && data.error) || 'Error guardando en D1');
                cloudStatus.value = 'synced';
            } catch (err) {
                console.warn('Error sincronizando con Cloudflare D1:', err);
                // Re-encolar para reintentar en el próximo cambio
                pendingCloudBatch = { ...batchToSend, ...pendingCloudBatch };
                cloudStatus.value = 'error';
            }
        };

        const queueCloudKey = (key, value) => {
            if (!isAuthenticated.value || isHydratingCloud) return;
            pendingCloudBatch[key] = value;
            if (cloudSaveTimer) clearTimeout(cloudSaveTimer);
            cloudSaveTimer = setTimeout(() => {
                cloudSaveTimer = null;
                flushCloudBatch();
            }, CLOUD_SYNC_DEBOUNCE_MS);
        };

        const scheduleSave = (key, getter, delay = 250) => {
            if (saveTimers[key]) clearTimeout(saveTimers[key]);
            saveTimers[key] = setTimeout(() => {
                const val = getter();
                safeSaveJSON(key, val);
                queueCloudKey(key, val);
                delete saveTimers[key];
            }, delay);
        };

        const selectTab = (tab) => {
            currentTab.value = tab;
            if (window.innerWidth < 768) {
                isSidebarOpen.value = false;
            }
        };

        const syncDailyQuotaDate = () => {
            const today = getTodayKey();
            if (quotaState.value.date !== today) {
                quotaState.value = { date: today, used: 0 };
            }
            if (ipapiQuotaState.value.date !== today) {
                ipapiQuotaState.value = { date: today, used: 0 };
            }
        };

        const incrementDailyQuota = () => {
            syncDailyQuotaDate();
            quotaState.value = {
                date: quotaState.value.date,
                used: quotaState.value.used + 1
            };
        };

        const incrementIpapiQuota = () => {
            syncDailyQuotaDate();
            ipapiQuotaState.value = {
                date: ipapiQuotaState.value.date,
                used: ipapiQuotaState.value.used + 1
            };
        };

        const toggleSidebar = () => {
            isSidebarOpen.value = !isSidebarOpen.value;
            setTimeout(() => { updateCharts(); }, 350);
        };

        const openAuditModal = () => {
            showAuditModal.value = true;
            reinitIcons();
        };

        const loadData = () => {
            const savedAcc = safeParseJSON(STORAGE_KEYS.accounts, []);
            const savedBlk = safeParseJSON(STORAGE_KEYS.blacklist, []);
            const savedPool = safeParseJSON(STORAGE_KEYS.pool, []);
            const savedMax = safeParseJSON(STORAGE_KEYS.maxPorCiudad, 2);
            const savedVistos = safeParseJSON(STORAGE_KEYS.nodosVistosApi, []);
            const savedVerificados = safeParseJSON(STORAGE_KEYS.verificados, []);
            const savedEncuestas = safeParseJSON(STORAGE_KEYS.encuestas, []);
            const savedLastFetch = safeParseJSON(STORAGE_KEYS.lastFetch, null);
            const savedAudit = safeParseJSON(STORAGE_KEYS.ispAudit, null);
            const savedAutoCfg = safeParseJSON(STORAGE_KEYS.autoConfig, null);
            const savedQuota = safeParseJSON(STORAGE_KEYS.ipqsQuota, null);
            const savedIpapiQuota = safeParseJSON(STORAGE_KEYS.ipapiQuota, null);

            accounts.value = Array.isArray(savedAcc) ? savedAcc.map(normalizeAccount) : [];
            blacklist.value = Array.isArray(savedBlk)
                ? Array.from(new Set(savedBlk.map(normalizeNodeId).filter(Boolean)))
                : [];
            pool.value = Array.isArray(savedPool) ? savedPool.map(normalizePoolItem).filter(n => n.id) : [];
            if (typeof savedMax === 'number' && savedMax > 0) maxPorCiudad.value = savedMax;
            nodosVistosApi.value = Array.isArray(savedVistos)
                ? Array.from(new Set(savedVistos.map(normalizeNodeId).filter(Boolean)))
                : [];
            verificados.value = Array.isArray(savedVerificados)
                ? savedVerificados.map(normalizePoolItem).filter(n => n.id)
                : [];
            encuestasBloqueadas.value = dedupeEncuestas(savedEncuestas);
            lastFetchInfo.value = savedLastFetch && savedLastFetch.timestamp ? savedLastFetch : null;
            ispAudit.value = savedAudit && Array.isArray(savedAudit.acceptedList) ? savedAudit : null;

            if (savedAutoCfg && typeof savedAutoCfg === 'object') {
                if (typeof savedAutoCfg.nodes === 'boolean') autoNodesEnabled.value = savedAutoCfg.nodes;
                if (typeof savedAutoCfg.ip === 'boolean') autoIpEnabled.value = savedAutoCfg.ip;
            }
            if (savedQuota && savedQuota.date === getTodayKey() && typeof savedQuota.used === 'number') {
                quotaState.value = savedQuota;
            } else {
                quotaState.value = { date: getTodayKey(), used: 0 };
            }
            if (savedIpapiQuota && savedIpapiQuota.date === getTodayKey() && typeof savedIpapiQuota.used === 'number') {
                ipapiQuotaState.value = savedIpapiQuota;
            } else {
                ipapiQuotaState.value = { date: getTodayKey(), used: 0 };
            }
        };

        const buildFullCloudBatch = () => ({
            [STORAGE_KEYS.accounts]: accounts.value,
            [STORAGE_KEYS.blacklist]: blacklist.value,
            [STORAGE_KEYS.pool]: pool.value,
            [STORAGE_KEYS.maxPorCiudad]: maxPorCiudad.value,
            [STORAGE_KEYS.nodosVistosApi]: nodosVistosApi.value,
            [STORAGE_KEYS.verificados]: verificados.value,
            [STORAGE_KEYS.encuestas]: encuestasBloqueadas.value,
            [STORAGE_KEYS.lastFetch]: lastFetchInfo.value,
            [STORAGE_KEYS.ispAudit]: ispAudit.value,
            [STORAGE_KEYS.autoConfig]: {
                nodes: autoNodesEnabled.value,
                ip: autoIpEnabled.value
            },
            [STORAGE_KEYS.ipqsQuota]: quotaState.value,
            [STORAGE_KEYS.ipapiQuota]: ipapiQuotaState.value
        });

        const uploadFullStateToCloud = async () => {
            if (!authPassword.value) return false;
            cloudStatus.value = 'saving';
            try {
                const res = await fetch(`${ALIENS_API_URL}/state`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-aliens-pass': authPassword.value
                    },
                    body: JSON.stringify({ batch: buildFullCloudBatch() })
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                if (!data || !data.ok) throw new Error((data && data.error) || 'Error subiendo a D1');
                cloudStatus.value = 'synced';
                return true;
            } catch (err) {
                console.warn('Error subiendo estado completo a D1:', err);
                cloudStatus.value = 'error';
                return false;
            }
        };

        const applyCloudState = (state) => {
            if (!state || typeof state !== 'object') return;
            isHydratingCloud = true;
            if (cloudSaveTimer) {
                clearTimeout(cloudSaveTimer);
                cloudSaveTimer = null;
            }
            pendingCloudBatch = {};

            if (Array.isArray(state[STORAGE_KEYS.accounts])) {
                accounts.value = state[STORAGE_KEYS.accounts].map(normalizeAccount);
                safeSaveJSON(STORAGE_KEYS.accounts, accounts.value);
            }
            if (Array.isArray(state[STORAGE_KEYS.blacklist])) {
                blacklist.value = Array.from(new Set(state[STORAGE_KEYS.blacklist].map(normalizeNodeId).filter(Boolean)));
                safeSaveJSON(STORAGE_KEYS.blacklist, blacklist.value);
            }
            if (Array.isArray(state[STORAGE_KEYS.pool])) {
                pool.value = state[STORAGE_KEYS.pool].map(normalizePoolItem).filter(n => n.id);
                safeSaveJSON(STORAGE_KEYS.pool, pool.value);
            }
            if (typeof state[STORAGE_KEYS.maxPorCiudad] === 'number' && state[STORAGE_KEYS.maxPorCiudad] > 0) {
                maxPorCiudad.value = state[STORAGE_KEYS.maxPorCiudad];
                safeSaveJSON(STORAGE_KEYS.maxPorCiudad, maxPorCiudad.value);
            }
            if (Array.isArray(state[STORAGE_KEYS.nodosVistosApi])) {
                nodosVistosApi.value = Array.from(new Set(state[STORAGE_KEYS.nodosVistosApi].map(normalizeNodeId).filter(Boolean)));
                safeSaveJSON(STORAGE_KEYS.nodosVistosApi, nodosVistosApi.value);
            }
            if (Array.isArray(state[STORAGE_KEYS.verificados])) {
                verificados.value = state[STORAGE_KEYS.verificados].map(normalizePoolItem).filter(n => n.id);
                safeSaveJSON(STORAGE_KEYS.verificados, verificados.value);
            }
            if (Array.isArray(state[STORAGE_KEYS.encuestas])) {
                encuestasBloqueadas.value = dedupeEncuestas(state[STORAGE_KEYS.encuestas]);
                safeSaveJSON(STORAGE_KEYS.encuestas, encuestasBloqueadas.value);
            }
            if (state[STORAGE_KEYS.lastFetch] && state[STORAGE_KEYS.lastFetch].timestamp) {
                lastFetchInfo.value = state[STORAGE_KEYS.lastFetch];
                safeSaveJSON(STORAGE_KEYS.lastFetch, lastFetchInfo.value);
            }
            if (state[STORAGE_KEYS.ispAudit] && Array.isArray(state[STORAGE_KEYS.ispAudit].acceptedList)) {
                ispAudit.value = state[STORAGE_KEYS.ispAudit];
                safeSaveJSON(STORAGE_KEYS.ispAudit, ispAudit.value);
            }
            const cfg = state[STORAGE_KEYS.autoConfig];
            if (cfg && typeof cfg === 'object') {
                if (typeof cfg.nodes === 'boolean') autoNodesEnabled.value = cfg.nodes;
                if (typeof cfg.ip === 'boolean') autoIpEnabled.value = cfg.ip;
                safeSaveJSON(STORAGE_KEYS.autoConfig, { nodes: autoNodesEnabled.value, ip: autoIpEnabled.value });
            }
            const qIpqs = state[STORAGE_KEYS.ipqsQuota];
            if (qIpqs && qIpqs.date === getTodayKey() && typeof qIpqs.used === 'number') {
                quotaState.value = qIpqs;
                safeSaveJSON(STORAGE_KEYS.ipqsQuota, quotaState.value);
            }
            const qIpapi = state[STORAGE_KEYS.ipapiQuota];
            if (qIpapi && qIpapi.date === getTodayKey() && typeof qIpapi.used === 'number') {
                ipapiQuotaState.value = qIpapi;
                safeSaveJSON(STORAGE_KEYS.ipapiQuota, ipapiQuotaState.value);
            }

            purgeNonVerifiedNodes();
            reinitIcons();
            updateCharts();

            setTimeout(() => {
                isHydratingCloud = false;
            }, 400);
        };

        const syncFromCloud = async (silent = false) => {
            if (!authPassword.value) return false;
            cloudStatus.value = 'loading';
            if (!silent) showStatus('Sincronizando desde Cloudflare D1...', 0);
            try {
                const res = await fetch(`${ALIENS_API_URL}/state?t=${Date.now()}`, {
                    method: 'GET',
                    headers: { 'x-aliens-pass': authPassword.value }
                });
                if (res.status === 401) {
                    logout();
                    return false;
                }
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                if (!data || !data.ok) throw new Error((data && data.error) || 'Respuesta inválida de D1');

                if (data.state && Object.keys(data.state).length > 0) {
                    applyCloudState(data.state);
                }
                cloudStatus.value = 'synced';
                if (!silent) showStatus('☁️ Sincronizado con Cloudflare D1.', 3000);
                return true;
            } catch (err) {
                cloudStatus.value = 'error';
                if (!silent) showStatus(`Error al sincronizar: ${err.message}`, 4500);
                return false;
            }
        };

        const stopBackgroundTimers = () => {
            if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
            if (nodesAutoTimer) { clearInterval(nodesAutoTimer); nodesAutoTimer = null; }
            if (ipAutoTimer) { clearInterval(ipAutoTimer); ipAutoTimer = null; }
        };

        const runCatchUpChecks = () => {
            if (!isAuthenticated.value) return;
            syncDailyQuotaDate();
            if (autoNodesEnabled.value) {
                const lastTs = lastFetchInfo.value && lastFetchInfo.value.timestamp ? Number(lastFetchInfo.value.timestamp) : 0;
                if (!lastTs || (Date.now() - lastTs) >= AUTO_NODES_INTERVAL_MS) {
                    fetchMysteriumAPI(true);
                }
            }
            if (autoIpEnabled.value) {
                runAutoIpTick();
            }
        };

        const startBackgroundTimers = () => {
            stopBackgroundTimers();
            tickTimer = setInterval(() => {
                nowTick.value = Date.now();
                syncDailyQuotaDate();
            }, 30000);

            nodesAutoTimer = setInterval(() => {
                if (autoNodesEnabled.value && isAuthenticated.value) {
                    fetchMysteriumAPI(true);
                }
            }, AUTO_NODES_INTERVAL_MS);

            ipAutoTimer = setInterval(() => {
                if (isAuthenticated.value) {
                    runAutoIpTick();
                }
            }, AUTO_IP_TICK_MS);
        };

        const loginWithPassword = async (pwd, isAuto = false) => {
            const cleanPwd = (pwd || '').trim();
            if (!cleanPwd) return;
            isLoggingIn.value = true;
            loginError.value = '';
            cloudStatus.value = 'loading';

            try {
                const res = await fetch(`${ALIENS_API_URL}/state?t=${Date.now()}`, {
                    method: 'GET',
                    headers: { 'x-aliens-pass': cleanPwd }
                });

                if (res.status === 401) {
                    if (isAuto) {
                        localStorage.removeItem(AUTH_STORAGE_KEY);
                    } else {
                        loginError.value = 'Contraseña incorrecta. Intenta de nuevo.';
                    }
                    isAuthenticated.value = false;
                    cloudStatus.value = 'idle';
                    return;
                }

                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                if (!data || !data.ok) throw new Error((data && data.error) || 'Error conectando con Cloudflare');

                authPassword.value = cleanPwd;
                localStorage.setItem(AUTH_STORAGE_KEY, cleanPwd);
                isAuthenticated.value = true;
                loginPasswordInput.value = '';

                const cloudHasData = data.state && Object.keys(data.state).length > 0;
                if (cloudHasData) {
                    applyCloudState(data.state);
                    cloudStatus.value = 'synced';
                } else {
                    // Primera vez en la nube: subimos los datos locales que ya tenías en esta PC
                    loadData();
                    purgeNonVerifiedNodes();
                    const hasLocalData =
                        accounts.value.length > 0 ||
                        blacklist.value.length > 0 ||
                        verificados.value.length > 0 ||
                        encuestasBloqueadas.value.length > 0 ||
                        pool.value.length > 0;
                    if (hasLocalData) {
                        await uploadFullStateToCloud();
                        showStatus('☁️ Tus datos de esta PC se migraron a Cloudflare D1.', 5000);
                    } else {
                        cloudStatus.value = 'synced';
                    }
                }

                reinitIcons();
                updateCharts();
                startBackgroundTimers();
                setTimeout(() => runCatchUpChecks(), 1500);
            } catch (err) {
                loginError.value = `No se pudo conectar con Cloudflare: ${err.message}`;
                cloudStatus.value = 'error';
            } finally {
                isLoggingIn.value = false;
            }
        };

        const submitLogin = () => {
            loginWithPassword(loginPasswordInput.value, false);
        };

        const logout = () => {
            stopBackgroundTimers();
            localStorage.removeItem(AUTH_STORAGE_KEY);
            authPassword.value = '';
            isAuthenticated.value = false;
            cloudStatus.value = 'idle';
            loginError.value = '';
        };

        // Watchers independientes con debounce
        watch(accounts, () => scheduleSave(STORAGE_KEYS.accounts, () => accounts.value), { deep: true });
        watch(blacklist, () => scheduleSave(STORAGE_KEYS.blacklist, () => blacklist.value), { deep: true });
        watch(pool, () => scheduleSave(STORAGE_KEYS.pool, () => pool.value), { deep: true });
        watch(maxPorCiudad, () => scheduleSave(STORAGE_KEYS.maxPorCiudad, () => maxPorCiudad.value));
        watch(nodosVistosApi, () => scheduleSave(STORAGE_KEYS.nodosVistosApi, () => nodosVistosApi.value), { deep: true });
        watch(verificados, () => scheduleSave(STORAGE_KEYS.verificados, () => verificados.value), { deep: true });
        watch(encuestasBloqueadas, () => scheduleSave(STORAGE_KEYS.encuestas, () => encuestasBloqueadas.value), { deep: true });
        watch(lastFetchInfo, () => scheduleSave(STORAGE_KEYS.lastFetch, () => lastFetchInfo.value, 50), { deep: true });
        watch(ispAudit, () => scheduleSave(STORAGE_KEYS.ispAudit, () => ispAudit.value, 50), { deep: true });
        watch([autoNodesEnabled, autoIpEnabled], () => {
            scheduleSave(STORAGE_KEYS.autoConfig, () => ({
                nodes: autoNodesEnabled.value,
                ip: autoIpEnabled.value
            }), 50);
        });
        watch(quotaState, () => scheduleSave(STORAGE_KEYS.ipqsQuota, () => quotaState.value, 50), { deep: true });
        watch(ipapiQuotaState, () => scheduleSave(STORAGE_KEYS.ipapiQuota, () => ipapiQuotaState.value, 50), { deep: true });

        // --- ANÁLISIS DE RIESGO IPQUALITYSCORE (VÍA GOOGLE APPS SCRIPT) ---
        const isValidIpForRisk = (ip) => {
            const clean = (ip || '').trim();
            return Boolean(clean && clean !== '0.0.0.0' && clean !== 'Pendiente' && clean.includes('.'));
        };

        const isIpqsBurned = (ipqsObj) => {
            if (!ipqsObj) return false;
            return (
                ipqsObj.label === 'VPN' ||
                ipqsObj.label === 'PROXY' ||
                ipqsObj.label === 'TOR' ||
                Number(ipqsObj.score || 0) >= 75
            );
        };

        // Solo vigila en automático las cuentas que YA tienen puntaje y NO están quemadas (<75 y sin PROXY/VPN/TOR)
        const monitoredCleanAccounts = computed(() =>
            accounts.value.filter(a => isValidIpForRisk(a.ip) && a.ipqs && !isIpqsBurned(a.ipqs))
        );

        // Matemática en 24h: reparte el tope automático (25/día) solo entre las IPs limpias vigiladas
        // para no tocar jamás las 10 consultas reservadas para uso manual.
        const dynamicIpCooldownMinutes = computed(() => {
            const count = Math.max(1, monitoredCleanAccounts.value.length);
            const minsPerIp = Math.ceil((count * 1440) / IPQS_AUTO_BUDGET);
            return Math.max(60, minsPerIp);
        });

        const dismissBurnedAlerts = () => {
            burnedAlerts.value = [];
        };

        const analyzeAccountRisk = async (acc, silent = false) => {
            if (!acc || !isValidIpForRisk(acc.ip)) return false;
            syncDailyQuotaDate();
            if (quotaState.value.used >= IPQS_DAILY_LIMIT) {
                if (!silent) alert('⚠️ Alcanzaste el límite diario de 35 consultas en IPQualityScore. Se reinicia mañana.');
                return false;
            }

            const ipClean = acc.ip.trim();
            const prevState = acc.ipqs ? { ...acc.ipqs } : null;
            analyzingUid.value = acc.uid;

            try {
                const res = await fetch(`${ALIENS_API_URL}/ip-check?service=ipqs&ip=${encodeURIComponent(ipClean)}`, {
                    method: 'GET',
                    headers: { 'x-aliens-pass': authPassword.value }
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();

                if (!data || data.success === false) {
                    throw new Error((data && (data.message || data.error)) || 'Respuesta inválida de IPQualityScore');
                }

                incrementDailyQuota();

                const score = Number(data.fraud_score || 0);
                const isTor = Boolean(data.tor || data.active_tor);
                const isVpn = Boolean(data.vpn || data.active_vpn);
                const isProxy = Boolean(data.proxy);
                const recentAbuse = Boolean(data.recent_abuse);
                const botStatus = Boolean(data.bot_status);

                let label = 'LIMPIA';
                if (isTor) label = 'TOR';
                else if (isVpn) label = 'VPN';
                else if (isProxy) label = 'PROXY';
                else if (score >= 75) label = 'RIESGO';
                else if (score >= 40) label = 'MEDIA';

                const isBurnedNow = label === 'VPN' || label === 'PROXY' || label === 'TOR' || score >= 75;
                const wasCleanBefore = prevState && !isIpqsBurned(prevState);

                acc.ipqs = {
                    score,
                    label,
                    proxy: isProxy,
                    vpn: isVpn,
                    tor: isTor,
                    recentAbuse,
                    botStatus,
                    checkedAt: Date.now()
                };

                if (wasCleanBefore && isBurnedNow) {
                    const alreadyAlerted = burnedAlerts.value.some(b => b.uid === acc.uid && b.ip === ipClean);
                    if (!alreadyAlerted) {
                        burnedAlerts.value.unshift({
                            uid: acc.uid,
                            name: acc.name || 'Cuenta',
                            ip: ipClean,
                            score,
                            label,
                            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        });
                    }
                    showStatus(`🚨 ALERTA: ${acc.name} (${ipClean}) pasó a ${score}/100 · ${label}`, 7000);
                } else if (!silent) {
                    showStatus(`IPQS ${acc.name}: ${score}/100 (${label})`, 3500);
                }
                return true;
            } catch (err) {
                if (!silent) {
                    alert(`🚫 Error consultando IPQualityScore para ${ipClean}:\n\n${err.message}`);
                } else {
                    console.warn('Error en auto-chequeo IPQS:', err);
                }
                return false;
            } finally {
                if (analyzingUid.value === acc.uid) analyzingUid.value = null;
            }
        };

        // Botón manual: analiza pendientes primero; si todas ya tienen puntaje, permite re-escanear solo las limpias/medias
        const analyzeAllPendingRisk = async () => {
            if (isScanningRisk.value) return;
            syncDailyQuotaDate();
            const disponibles = Math.max(0, IPQS_DAILY_LIMIT - quotaState.value.used);
            if (disponibles === 0) {
                alert('⚠️ Ya alcanzaste el límite diario de 35 consultas en IPQualityScore. Se reinicia mañana.');
                return;
            }

            let objetivo = accounts.value.filter(a => isValidIpForRisk(a.ip) && !a.ipqs);
            if (objetivo.length === 0) {
                const limpias = monitoredCleanAccounts.value;
                if (limpias.length === 0) {
                    showStatus('No hay IPs limpias para re-escanear (las quemadas se omiten; haz clic en su etiqueta si quieres revisar una).', 4500);
                    return;
                }
                const reescanear = confirm(`Todas las cuentas ya tienen puntaje IPQS.\n\n¿Volver a re-escanear las ${limpias.length} IP(s) limpias/medias para verificar si alguna subió de riesgo?\n(Se omiten las ya quemadas · Te quedan ${disponibles}/${IPQS_DAILY_LIMIT} créditos hoy)`);
                if (!reescanear) return;
                objetivo = limpias;
            }

            if (objetivo.length > disponibles) {
                const seguir = confirm(`Se analizarán ${disponibles} de ${objetivo.length} cuentas (son los créditos que te quedan hoy).\n\n¿Continuar?`);
                if (!seguir) return;
            }

            isScanningRisk.value = true;
            let okCount = 0;
            const lote = objetivo.slice(0, disponibles);
            showStatus(`Analizando IPQS (0/${lote.length})...`, 0);

            for (let i = 0; i < lote.length; i++) {
                syncDailyQuotaDate();
                if (quotaState.value.used >= IPQS_DAILY_LIMIT) {
                    showStatus(`Tope diario alcanzado (${quotaState.value.used}/${IPQS_DAILY_LIMIT}).`, 4500);
                    break;
                }
                const acc = lote[i];
                showStatus(`Analizando IPQS (${i + 1}/${lote.length}): ${acc.name}...`, 0);
                const ok = await analyzeAccountRisk(acc, true);
                if (ok) okCount++;
                await new Promise(r => setTimeout(r, 450));
            }

            isScanningRisk.value = false;
            showStatus(`✓ IPQS completado: ${okCount}/${lote.length} cuentas analizadas.`, 4500);
        };

        // --- ANÁLISIS DE RIESGO IPAPI.IS (VÍA GOOGLE APPS SCRIPT · 1,000/DÍA GRATIS) ---
        const analyzeAccountIpapi = async (acc, silent = false) => {
            if (!acc || !isValidIpForRisk(acc.ip)) return false;
            syncDailyQuotaDate();
            if (ipapiQuotaState.value.used >= IPAPI_DAILY_LIMIT) {
                if (!silent) alert('⚠️ Alcanzaste el límite diario de 1,000 consultas en ipapi.is. Se reinicia mañana.');
                return false;
            }

            const ipClean = acc.ip.trim();
            const prevIpapi = acc.ipapi ? { ...acc.ipapi } : null;
            analyzingIpapiUid.value = acc.uid;

            try {
                const res = await fetch(`${ALIENS_API_URL}/ip-check?service=ipapi&ip=${encodeURIComponent(ipClean)}`, {
                    method: 'GET',
                    headers: { 'x-aliens-pass': authPassword.value }
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();

                if (!data || data.error) {
                    throw new Error((data && data.error) || 'Respuesta inválida de ipapi.is');
                }
                if (typeof data.is_proxy === 'undefined' && typeof data.is_vpn === 'undefined') {
                    throw new Error('Falta tu IPAPI_KEY en Secrets de Cloudflare Workers (sin clave no devuelve is_proxy ni is_vpn).');
                }

                incrementIpapiQuota();

                const isTor = Boolean(data.is_tor);
                const isVpn = Boolean(data.is_vpn);
                const isProxy = Boolean(data.is_proxy);
                const isDatacenter = Boolean(data.is_datacenter);
                const isAbuser = Boolean(data.is_abuser);
                const isMobile = Boolean(data.is_mobile);
                const companyType = (data.company && data.company.type) || (data.asn && data.asn.type) || 'isp';
                const abuserScore = (data.company && data.company.abuser_score) || (data.asn && data.asn.abuser_score) || '';
                const vpnService = (data.vpn && data.vpn.service) || '';
                const vpnLastSeen = (data.vpn && data.vpn.last_seen_str) ? String(data.vpn.last_seen_str).slice(0, 10) : '';

                let label = 'LIMPIA';
                let level = 'clean';
                if (isTor) { label = 'TOR'; level = 'danger'; }
                else if (isVpn) { label = vpnService ? `VPN (${vpnService})` : 'VPN'; level = 'danger'; }
                else if (isProxy) { label = 'PROXY'; level = 'danger'; }
                else if (isDatacenter) { label = 'DATACENTER'; level = 'danger'; }
                else if (isAbuser) { label = 'ABUSER'; level = 'danger'; }
                else if (/\b(high|very high)\b/i.test(abuserScore)) { label = 'RIESGO ALTO'; level = 'danger'; }
                else if (/\belevated\b/i.test(abuserScore)) { label = 'ELEVADO'; level = 'warn'; }

                acc.ipapi = {
                    label,
                    level,
                    isTor,
                    isVpn,
                    isProxy,
                    isDatacenter,
                    isAbuser,
                    isMobile,
                    companyType,
                    abuserScore,
                    vpnService,
                    vpnLastSeen,
                    checkedAt: Date.now()
                };

                if (prevIpapi && prevIpapi.level !== 'danger' && level === 'danger') {
                    const alreadyAlerted = burnedAlerts.value.some(b => b.uid === acc.uid && b.ip === ipClean);
                    if (!alreadyAlerted) {
                        burnedAlerts.value.unshift({
                            uid: acc.uid,
                            name: acc.name || 'Cuenta',
                            ip: ipClean,
                            score: 'ipapi',
                            label,
                            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        });
                    }
                    showStatus(`🚨 ALERTA ipapi.is: ${acc.name} (${ipClean}) pasó a ${label}`, 6500);
                } else if (!silent) {
                    showStatus(`ipapi.is ${acc.name}: ${label}${abuserScore ? ' · ' + abuserScore : ''}`, 3500);
                }
                return true;
            } catch (err) {
                if (!silent) {
                    alert(`🚫 Error consultando ipapi.is para ${ipClean}:\n\n${err.message}`);
                } else {
                    console.warn('Error consultando ipapi.is:', err);
                }
                return false;
            } finally {
                if (analyzingIpapiUid.value === acc.uid) analyzingIpapiUid.value = null;
            }
        };

        const analyzeAllPendingIpapi = async () => {
            if (isScanningIpapi.value) return;
            syncDailyQuotaDate();
            const disponibles = Math.max(0, IPAPI_DAILY_LIMIT - ipapiQuotaState.value.used);
            if (disponibles === 0) {
                alert('⚠️ Ya alcanzaste el límite diario de 1,000 consultas en ipapi.is. Se reinicia mañana.');
                return;
            }

            let objetivo = accounts.value.filter(a => isValidIpForRisk(a.ip) && !a.ipapi);
            if (objetivo.length === 0) {
                const conIp = accounts.value.filter(a => isValidIpForRisk(a.ip));
                if (conIp.length === 0) {
                    showStatus('No hay cuentas con IP válida para analizar.', 3500);
                    return;
                }
                const reescanear = confirm(`Todas las cuentas ya tienen resultado de ipapi.is.\n\n¿Volver a re-escanear las ${conIp.length} cuenta(s) con IP para detectar cambios?\n(Te quedan ${disponibles}/${IPAPI_DAILY_LIMIT} consultas hoy)`);
                if (!reescanear) return;
                objetivo = conIp;
            }

            isScanningIpapi.value = true;
            let okCount = 0;
            const lote = objetivo.slice(0, disponibles);
            showStatus(`Analizando ipapi.is (0/${lote.length})...`, 0);

            for (let i = 0; i < lote.length; i++) {
                syncDailyQuotaDate();
                if (ipapiQuotaState.value.used >= IPAPI_DAILY_LIMIT) {
                    showStatus(`Tope diario ipapi.is alcanzado (${ipapiQuotaState.value.used}/${IPAPI_DAILY_LIMIT}).`, 4500);
                    break;
                }
                const acc = lote[i];
                showStatus(`Analizando ipapi.is (${i + 1}/${lote.length}): ${acc.name}...`, 0);
                const ok = await analyzeAccountIpapi(acc, true);
                if (ok) okCount++;
                await new Promise(r => setTimeout(r, 350));
            }

            isScanningIpapi.value = false;
            showStatus(`✓ ipapi.is completado: ${okCount}/${lote.length} cuentas analizadas.`, 4500);
        };


        // Disparador automático ahorrador de IPQS:
        // 1. Se detiene al llegar a 25/día (reserva 10 diarias para tus pruebas manuales).
        // 2. Ignora las IPs ya quemadas (100/100 PROXY o >=75) y las pendientes sin estrenar.
        // 3. Vigila únicamente tus IPs limpias/medias respetando el ritmo matemático en 24h.
        const runAutoIpTick = async () => {
            if (!autoIpEnabled.value || isScanningRisk.value || analyzingUid.value) return;
            syncDailyQuotaDate();
            if (quotaState.value.used >= IPQS_AUTO_BUDGET) return;

            const now = Date.now();
            const cooldownMs = dynamicIpCooldownMinutes.value * 60 * 1000;

            const candidatos = monitoredCleanAccounts.value
                .map(a => ({
                    acc: a,
                    lastChecked: a.ipqs && a.ipqs.checkedAt ? Number(a.ipqs.checkedAt) : 0
                }))
                .filter(item => (now - item.lastChecked) >= cooldownMs)
                .sort((a, b) => a.lastChecked - b.lastChecked);

            if (candidatos.length === 0) return;

            await analyzeAccountRisk(candidatos[0].acc, true);
        };

        const toggleAutoNodes = () => {
            autoNodesEnabled.value = !autoNodesEnabled.value;
            showStatus(autoNodesEnabled.value ? 'Auto-Radar Mysterium activado (cada 10 min).' : 'Auto-Radar Mysterium pausado.');
        };

        const toggleAutoIp = () => {
            autoIpEnabled.value = !autoIpEnabled.value;
            showStatus(autoIpEnabled.value
                ? `Auto-IPQS activado (solo limpias · cada ~${dynamicIpCooldownMinutes.value} min/IP · tope ${IPQS_AUTO_BUDGET}/día).`
                : 'Auto-IPQS pausado.'
            );
        };

        // --- BADGE DE FRESCURA EN LA POOL ---
        const lastFetchBadge = computed(() => {
            if (!lastFetchInfo.value || !lastFetchInfo.value.timestamp) return null;
            const mins = Math.max(0, Math.round((nowTick.value - lastFetchInfo.value.timestamp) / 60000));
            const tiempoTxt = mins < 1 ? 'recién actualizado' : mins < 60 ? `hace ${mins} min` : `hace ${Math.round(mins / 60)} h`;
            const stale = mins > FRESH_BADGE_MINUTES;
            return {
                stale,
                text: `${lastFetchInfo.value.source} · ${tiempoTxt}`
            };
        });

        // --- CARGA MASIVA DE CUENTAS ---
        const processBulkLoad = () => {
            if (!bulkLoadText.value.trim()) return;
            const lineas = bulkLoadText.value.trim().split('\n');

            const cityLookup = new Map();
            pool.value.forEach(n => { if (n.id && n.city) cityLookup.set(n.id, n.city); });
            verificados.value.forEach(n => { if (n.id && n.city) cityLookup.set(n.id, n.city); });
            accounts.value.forEach(a => { if (a.nodeId && a.city) cityLookup.set(a.nodeId, a.city); });

            const nuevasCuentas = [];
            lineas.forEach(linea => {
                const partes = linea.trim().split(/\s+/);
                if (partes.length >= 2) {
                    const nodeIdAsignado = partes.length >= 3 ? normalizeNodeId(partes[2]) : '';
                    nuevasCuentas.push({
                        uid: generateUid(),
                        name: partes[0],
                        fecha: partes[1],
                        nodeId: nodeIdAsignado,
                        city: nodeIdAsignado ? (cityLookup.get(nodeIdAsignado) || '') : '',
                        ip: partes.length >= 4 ? partes[3] : '',
                        isp: 'Desconocido',
                        county: 'Desconocido',
                        previousIp: null,
                        ipqs: null,
                        ipapi: null
                    });
                }
            });

            if (nuevasCuentas.length === 0) {
                alert('No se detectaron líneas válidas para cargar.');
                return;
            }

            if (bulkReplaceExisting.value && accounts.value.length > 0) {
                const okReplace = confirm(`Ya tienes ${accounts.value.length} cuenta(s) en la tabla. ¿Reemplazarlas por estas ${nuevasCuentas.length} nuevas?`);
                if (!okReplace) return;
            }

            const resultadoFinal = bulkReplaceExisting.value
                ? nuevasCuentas
                : [...accounts.value, ...nuevasCuentas];

            const conteo = {};
            resultadoFinal.forEach(c => {
                if (c.nodeId && c.city) conteo[c.city] = (conteo[c.city] || 0) + 1;
            });
            const excedidas = Object.entries(conteo).filter(([, n]) => n > maxPorCiudad.value);
            if (excedidas.length > 0) {
                const detalle = excedidas.map(([ciudad, n]) => `• ${ciudad}: ${n} cuentas (tope: ${maxPorCiudad.value})`).join('\n');
                const seguro = confirm(`⚠️ Esta carga supera el tope recomendado por ciudad:\n\n${detalle}\n\n¿Cargar de todas formas?`);
                if (!seguro) return;
            }

            accounts.value = resultadoFinal;
            showBulkLoadModal.value = false;
            bulkLoadText.value = '';
            showStatus(`¡Cargadas ${nuevasCuentas.length} cuentas! Iniciando escáner...`);
            reinitIcons();
            forceEnrichmentSweep();
        };

        // --- CONTROL DE ENCUESTAS ---
        const openEncuestasModal = () => {
            encuestaBusqueda.value = '';
            bulkEncuestasText.value = '';
            showEncuestasModal.value = true;
            reinitIcons();
        };

        const resultadosBusquedaEncuesta = computed(() => {
            const pedazo = normalizarCodigo(encuestaBusqueda.value);
            if (!pedazo) return [];
            return encuestasBloqueadas.value.filter(e => e.codigo.includes(pedazo));
        });

        const cargarCodigosEncuesta = () => {
            const lineas = bulkEncuestasText.value.split('\n').map(l => l.trim()).filter(Boolean);
            if (lineas.length === 0) {
                alert('Pega al menos un código.');
                return;
            }
            const existentes = new Set(encuestasBloqueadas.value.map(e => e.codigo));
            const nuevos = [];
            const repetidos = [];
            lineas.forEach(linea => {
                const [codigoRaw, ...resto] = linea.split(',');
                const codigo = normalizarCodigo(codigoRaw);
                if (!codigo) return;
                if (existentes.has(codigo)) {
                    if (!repetidos.includes(codigo)) repetidos.push(codigo);
                    return;
                }
                existentes.add(codigo);
                nuevos.push({ codigo, nota: resto.join(',').trim(), fecha: getTodayKey() });
            });

            if (nuevos.length > 0) encuestasBloqueadas.value.unshift(...nuevos);
            bulkEncuestasText.value = '';

            let msg = `${nuevos.length} código(s) nuevo(s) marcado(s) como "no abrir".`;
            if (repetidos.length > 0) {
                msg += ` Ya estaban: ${repetidos.slice(0, 6).join(', ')}${repetidos.length > 6 ? ` y ${repetidos.length - 6} más` : ''}.`;
            }
            showStatus(msg, 4500);
        };

        const eliminarCodigoEncuesta = (codigo) => {
            encuestasBloqueadas.value = encuestasBloqueadas.value.filter(e => e.codigo !== codigo);
        };

        const eliminarTodasEncuestas = () => {
            if (encuestasBloqueadas.value.length === 0) return;
            if (!confirm(`⚠️ Esto va a BORRAR LOS ${encuestasBloqueadas.value.length} CÓDIGOS marcados de una sola vez. No se puede deshacer.\n\n¿Seguro que quieres continuar?`)) return;
            if (!confirm('Última confirmación: ¿de verdad quieres eliminar TODOS los códigos ahora mismo?')) return;
            encuestasBloqueadas.value = [];
            showStatus('Todos los códigos de encuestas fueron eliminados.');
        };

        // --- ENRIQUECIMIENTO (IPINFO + NOMINATIM) ---
        const fetchSingleISP = async (acc) => {
            if (!acc.ip || acc.ip === '0.0.0.0' || !acc.ip.includes('.')) return;
            try {
                const res = await fetch(`https://ipinfo.io/${acc.ip}/json?token=${ipinfoToken}`);
                if (!res.ok) return;
                const data = await res.json();
                const org = data.org || 'Desconocido';
                acc.isp = org.replace(/^AS\d+\s/, '').trim();

                if (data.loc) {
                    const [lat, lon] = data.loc.split(',');
                    try {
                        const nomRes = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`);
                        const nomData = await nomRes.json();
                        if (nomData && nomData.address) {
                            let div = nomData.address.state_district || nomData.address.county || nomData.address.city || data.city;
                            const ignorar = ['england', 'scotland', 'wales', 'northern ireland', 'united kingdom', 'uk', 'great britain'];
                            if (div && ignorar.includes(div.toLowerCase())) {
                                div = nomData.address.city || nomData.address.town || nomData.address.municipality || data.city || 'Desconocida';
                            }
                            if (div && div.toLowerCase() === 'london' && nomData.address.state_district) {
                                div = nomData.address.state_district;
                            }
                            acc.county = div || data.city || data.region || 'Desconocido';
                        } else {
                            acc.county = data.city || data.region || 'Desconocido';
                        }
                    } catch (_) {
                        acc.county = data.city || data.region || 'Desconocido';
                    }
                } else {
                    acc.county = data.city || data.region || 'Desconocido';
                }
            } catch (_) {}
        };

        const forceEnrichmentSweep = async () => {
            showStatus('Escaneando proveedores y regiones...', 0);
            for (const acc of accounts.value) {
                if (acc.ip && acc.ip !== 'Pendiente' && (!acc.isp || acc.isp === 'Desconocido' || acc.county === 'England' || acc.county === 'Desconocido')) {
                    await fetchSingleISP(acc);
                    await new Promise(r => setTimeout(r, 1100));
                }
            }
            showStatus('¡Escaneo completado!');
            updateCharts();
        };

        // --- DETECCIÓN DE IP Y DESHACER ---
        const autoDetectIP = async (acc) => {
            if (acc.ip && acc.ip !== '0.0.0.0' && acc.ip !== 'Pendiente') {
                const confirmed = confirm(`¿Aseguraste que el VPN de [${acc.name}] está encendido?\n\nEsto reemplazará la IP: ${acc.ip}`);
                if (!confirmed) return;
            }

            showStatus(`Detectando red para ${acc.name}...`, 0);
            try {
                const res = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
                const data = await res.json();

                acc.previousIp = acc.ip;
                acc.ip = data.ip;
                acc.ipqs = null;
            acc.ipapi = null;

                await fetchSingleISP(acc);

                if (hasCollision(acc)) {
                    alert(`🚨 ¡ALERTA DE COLISIÓN!\nLa IP ${acc.ip} choca con otra cuenta (mismo bloque /24). Quema este nodo o usa Deshacer si fue un error.`);
                    showStatus('⚠️ Colisión detectada en /24.');
                } else {
                    showStatus('IP limpia. Conexión segura.');
                }
            } catch (_) {
                alert('Error detectando IP. Verifica tu conexión a internet.');
                showStatus('');
            }
            updateCharts();
        };

        const undoIp = async (acc) => {
            if (acc.previousIp) {
                acc.ip = acc.previousIp;
                acc.previousIp = null;
                acc.ipqs = null;
            acc.ipapi = null;
                showStatus('¡Se restauró la IP anterior por seguridad!');
                await fetchSingleISP(acc);
                updateCharts();
            }
        };

        const manualIPCheck = async (acc) => {
            if (acc.ip && acc.ip.includes('.')) {
                acc.ipqs = null;
            acc.ipapi = null;
                if (hasCollision(acc)) {
                    alert(`🚨 ¡ALERTA DE COLISIÓN!\nLa IP ${acc.ip} choca con otra cuenta activa.`);
                }
                await fetchSingleISP(acc);
                updateCharts();
            }
        };

        const addAccount = () => {
            const num = accounts.value.length + 1;
            accounts.value.push({
                uid: generateUid(),
                name: `LON-${num < 10 ? '0' + num : num}`,
                fecha: '',
                nodeId: '',
                city: '',
                ip: '',
                isp: 'Desconocido',
                county: 'Desconocido',
                previousIp: null,
                ipqs: null,
                ipapi: null
            });
            reinitIcons();
        };

        const removeAccount = (uid) => {
            if (confirm('¿Eliminar fila completa?')) {
                accounts.value = accounts.value.filter(a => a.uid !== uid);
            }
        };

        const deleteAllAccounts = () => {
            if (accounts.value.length === 0) return;
            if (!confirm(`⚠️ Esto va a BORRAR LAS ${accounts.value.length} CUENTAS de la granja de una sola vez. No se puede deshacer.\n\n¿Seguro que quieres continuar?`)) return;
            if (!confirm('Última confirmación: ¿de verdad quieres eliminar TODAS las cuentas ahora mismo?')) return;
            accounts.value = [];
            burnedAlerts.value = [];
            showStatus('Todas las cuentas fueron eliminadas.');
        };

        const burnNodeFromAccount = (uid) => {
            const acc = accounts.value.find(a => a.uid === uid);
            if (!acc) return;
            const nodeStr = normalizeNodeId(acc.nodeId);
            if (nodeStr && !blacklist.value.includes(nodeStr)) {
                blacklist.value.unshift(nodeStr);
                showStatus(`Nodo ${nodeStr} enviado a cuarentena.`);
            }
            acc.nodeId = '';
            acc.city = '';
            acc.ip = '';
            acc.isp = 'Desconocido';
            acc.county = 'Desconocido';
            acc.previousIp = null;
            acc.ipqs = null;
            acc.ipapi = null;
            burnedAlerts.value = burnedAlerts.value.filter(b => b.uid !== uid);
            updateCharts();
        };

        const hasCollision = (currentAccount) => {
            if ((!currentAccount.ip || currentAccount.ip === 'Pendiente') && !currentAccount.nodeId) return false;
            return accounts.value.some(acc => {
                if (acc.uid === currentAccount.uid) return false;
                const curNode = normalizeNodeId(currentAccount.nodeId);
                const accNode = normalizeNodeId(acc.nodeId);
                if (accNode && curNode && accNode === curNode) return true;

                const curIp = (currentAccount.ip || '').trim();
                const accIp = (acc.ip || '').trim();
                if (curIp && accIp && curIp !== 'Pendiente' && accIp !== 'Pendiente') {
                    const octCur = curIp.split('.');
                    const octAcc = accIp.split('.');
                    if (octCur.length === 4 && octAcc.length === 4) {
                        if (octCur[0] === octAcc[0] && octCur[1] === octAcc[1] && octCur[2] === octAcc[2]) return true;
                    }
                }
                return false;
            });
        };

        const collisionCount = computed(() => accounts.value.filter(acc => hasCollision(acc)).length);

        const toggleAccountSort = (field) => {
            if (accountSort.value.field === field) accountSort.value.desc = !accountSort.value.desc;
            else { accountSort.value.field = field; accountSort.value.desc = false; }
            reinitIcons();
        };

        const processedAccounts = computed(() => {
            let result = accounts.value;
            if (accountSearch.value) {
                const s = accountSearch.value.toLowerCase().trim();
                result = result.filter(a =>
                    (a.name || '').toLowerCase().includes(s) ||
                    (a.nodeId || '').toLowerCase().includes(s) ||
                    (a.ip || '').toLowerCase().includes(s) ||
                    (a.isp || '').toLowerCase().includes(s) ||
                    (a.county || '').toLowerCase().includes(s) ||
                    ((a.ipqs && a.ipqs.label) || '').toLowerCase().includes(s) ||
                    ((a.ipapi && a.ipapi.label) || '').toLowerCase().includes(s)
                );
            }
            if (accountSort.value.field) {
                result = [...result].sort((a, b) => {
                    if (accountSort.value.field === 'ipqs') {
                        const scoreA = a.ipqs ? Number(a.ipqs.score) : -1;
                        const scoreB = b.ipqs ? Number(b.ipqs.score) : -1;
                        return accountSort.value.desc ? scoreB - scoreA : scoreA - scoreB;
                    }
                    if (accountSort.value.field === 'ipapi') {
                        const rank = (x) => !x ? -1 : x.level === 'danger' ? 3 : x.level === 'warn' ? 2 : 1;
                        const rA = rank(a.ipapi);
                        const rB = rank(b.ipapi);
                        return accountSort.value.desc ? rB - rA : rA - rB;
                    }
                    const valA = (a[accountSort.value.field] || '').toLowerCase();
                    const valB = (b[accountSort.value.field] || '').toLowerCase();
                    if (valA < valB) return accountSort.value.desc ? 1 : -1;
                    if (valA > valB) return accountSort.value.desc ? -1 : 1;
                    return 0;
                });
            }
            return result;
        });

        // --- MOTOR DE EXTRACCIÓN EN VIVO (SOLO WIREGUARD + INGLATERRA + ASNs VERIFICADOS EN RIPE/OFCOM) ---
        const purgeNonVerifiedNodes = () => {
            pool.value = pool.value.filter(n =>
                (n.region || '').toLowerCase() === 'england' &&
                Boolean(getVerifiedIspMeta(n.asn || n.asn_isp, n.isp || n.asn_isp))
            );
        };

        const processNodeData = (data) => {
            const currentPoolMap = new Map();
            const vistosSet = new Set();
            const acceptedAuditMap = new Map();
            const excludedAuditMap = new Map();
            let acceptedNodesTotal = 0;
            let excludedNodesTotal = 0;

            data.forEach(nodo => {
                if (!nodo || !nodo.provider_id) return;

                if (nodo.service_type && String(nodo.service_type).toLowerCase() !== 'wireguard') return;

                const idCorto = normalizeNodeId(nodo.provider_id);
                if (!idCorto) return;
                vistosSet.add(idCorto);

                if ((nodo.location?.region || '').toLowerCase() !== 'england') return;

                const asnStr = extractAsn(nodo.location?.asn);
                const ispNombre = (nodo.location?.isp || 'Desconocida').trim();
                const asnIsp = `${asnStr} ${ispNombre}`.trim();
                const auditKey = asnIsp.toLowerCase();
                const verifiedMeta = getVerifiedIspMeta(asnStr, ispNombre);

                if (!verifiedMeta) {
                    excludedNodesTotal += 1;
                    if (!excludedAuditMap.has(auditKey)) {
                        excludedAuditMap.set(auditKey, { label: asnIsp, count: 0 });
                    }
                    excludedAuditMap.get(auditKey).count += 1;
                    return;
                }

                acceptedNodesTotal += 1;
                if (!acceptedAuditMap.has(auditKey)) {
                    acceptedAuditMap.set(auditKey, { label: asnIsp, type: verifiedMeta.type, count: 0 });
                }
                acceptedAuditMap.get(auditKey).count += 1;

                currentPoolMap.set(idCorto, {
                    id: idCorto,
                    city: nodo.location?.city || 'Desconocida',
                    region: nodo.location?.region || '',
                    asn: asnStr,
                    isp: ispNombre,
                    asn_isp: asnIsp,
                    ispType: verifiedMeta.type,
                    q_score: Number(nodo.quality?.quality || 0).toFixed(2)
                });
            });

            const acceptedList = Array.from(acceptedAuditMap.values())
                .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
            const excludedList = Array.from(excludedAuditMap.values())
                .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

            ispAudit.value = {
                acceptedIsps: acceptedList.length,
                acceptedNodes: acceptedNodesTotal,
                excludedIsps: excludedList.length,
                excludedNodes: excludedNodesTotal,
                acceptedList,
                excludedList
            };

            nodosVistosApi.value = Array.from(vistosSet);

            const blockedIds = new Set(blacklist.value.map(normalizeNodeId));
            const usedIds = new Set(accounts.value.map(a => normalizeNodeId(a.nodeId)).filter(Boolean));
            const verifiedIds = new Set(verificados.value.map(v => normalizeNodeId(v.id)).filter(Boolean));

            const rawPool = [];
            currentPoolMap.forEach(n => {
                if (!blockedIds.has(n.id) && !usedIds.has(n.id) && !verifiedIds.has(n.id)) {
                    rawPool.push(n);
                }
            });

            pool.value = rawPool;
            nowTick.value = Date.now();
            return {
                cleanCount: rawPool.length,
                acceptedIsps: acceptedList.length,
                excludedIsps: excludedList.length,
                excludedNodes: excludedNodesTotal
            };
        };

        const fetchMysteriumAPI = async (silent = false) => {
            if (isFetchingPool.value) return;
            isFetchingPool.value = true;
            if (!silent) showStatus('Consultando Mysterium en vivo...', 0);

            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 15000);

            try {
                const res = await fetch(`${CLOUDFLARE_WORKER_URL}?t=${Date.now()}`, {
                    headers: { 'Accept': 'application/json' },
                    cache: 'no-store',
                    signal: controller.signal
                });

                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const parsed = await res.json();
                const nodos = Array.isArray(parsed) ? parsed : parsed.nodes;

                if (!Array.isArray(nodos) || nodos.length === 0 || !nodos[0].provider_id) {
                    throw new Error('La API no devolvió nodos válidos en este momento');
                }

                const stats = processNodeData(nodos);
                lastFetchInfo.value = { source: silent ? 'Auto 10m · RIPE' : 'En Vivo · RIPE Verificado', timestamp: Date.now() };
                showStatus(`✓ ${stats.cleanCount} nodos limpios (${stats.acceptedIsps} ISPs verificadas · ${stats.excludedIsps} excluidas).`, 4500);
            } catch (e) {
                const motivo = e.name === 'AbortError' ? 'Tiempo de espera agotado (15s)' : e.message;
                console.warn('Error consultando Worker de Cloudflare:', e);
                if (!silent) {
                    alert(`🚫 No se pudieron traer los nodos en vivo.\n\nDetalle: ${motivo}\n\nVerifica tu internet o intenta de nuevo en unos segundos (también puedes usar 'Subir JSON Manual').`);
                    showStatus('Error al conectar en vivo.', 4000);
                }
            } finally {
                clearTimeout(timeout);
                isFetchingPool.value = false;
            }
        };

        const importPoolJSON = (event) => {
            const file = event.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const parsed = JSON.parse(e.target.result);
                    let nodes = null;
                    if (Array.isArray(parsed)) nodes = parsed;
                    else if (Array.isArray(parsed.nodes)) nodes = parsed.nodes;
                    else if (parsed.contents) nodes = JSON.parse(parsed.contents);

                    if (!Array.isArray(nodes)) throw new Error('Formato inválido');
                    const stats = processNodeData(nodes);
                    lastFetchInfo.value = { source: 'JSON Manual · RIPE', timestamp: Date.now() };
                    showStatus(`JSON cargado: ${stats.cleanCount} nodos (${stats.acceptedIsps} ISPs verificadas · ${stats.excludedIsps} excluidas).`, 5000);
                } catch (_) {
                    alert('🚫 Error al leer el archivo JSON.');
                }
                event.target.value = null;
            };
            reader.readAsText(file);
        };

        const burnDirectlyFromPool = (nodeId) => {
            const cleanId = normalizeNodeId(nodeId);
            if (cleanId && !blacklist.value.includes(cleanId)) {
                blacklist.value.unshift(cleanId);
                pool.value = pool.value.filter(n => n.id !== cleanId);
                showStatus(`Nodo ${cleanId} enviado a cuarentena.`);
            }
        };

        // --- NODOS VERIFICADOS ---
        const openVerifyModal = (nodeId) => {
            const nodo = pool.value.find(n => n.id === nodeId);
            if (!nodo) return;
            nodeToVerify.value = nodo;
            notaVerificacion.value = '';
            showVerifyModal.value = true;
            reinitIcons();
        };

        const confirmSaveVerified = () => {
            if (!nodeToVerify.value) return;
            const nodo = nodeToVerify.value;
            if (!verificados.value.some(v => v.id === nodo.id)) {
                verificados.value.unshift({
                    ...nodo,
                    nota: notaVerificacion.value.trim(),
                    fechaGuardado: new Date().toISOString()
                });
            }
            pool.value = pool.value.filter(n => n.id !== nodo.id);
            showVerifyModal.value = false;
            showStatus(`Nodo ${nodo.id} guardado en Verificados.`);
        };

        const devolverAlPool = (nodeId) => {
            const nodo = verificados.value.find(n => n.id === nodeId);
            if (!nodo) return;
            const { nota, fechaGuardado, ...nodoLimpio } = nodo;
            if (!pool.value.some(n => n.id === nodoLimpio.id)) {
                pool.value.unshift(nodoLimpio);
            }
            verificados.value = verificados.value.filter(n => n.id !== nodeId);
            showStatus(`Nodo ${nodeId} devuelto al Pool.`);
        };

        const burnFromVerified = (nodeId) => {
            const cleanId = normalizeNodeId(nodeId);
            if (cleanId && !blacklist.value.includes(cleanId)) {
                blacklist.value.unshift(cleanId);
                verificados.value = verificados.value.filter(n => n.id !== cleanId);
                showStatus(`Nodo ${cleanId} enviado a cuarentena desde Verificados.`);
            }
        };

        // --- ASIGNACIÓN DE NODO A CUENTA ---
        const openAccountSelectModal = (nodeId) => {
            nodeToAssign.value = normalizeNodeId(nodeId);
            const nodo = pool.value.find(n => n.id === nodeToAssign.value) || verificados.value.find(n => n.id === nodeToAssign.value);
            nodeToAssignCity.value = nodo ? nodo.city : '';
            showAccountSelectModal.value = true;
            reinitIcons();
        };

        const cityCounts = computed(() => {
            const counts = {};
            accounts.value.forEach(a => {
                if (a.nodeId && a.city) {
                    counts[a.city] = (counts[a.city] || 0) + 1;
                }
            });
            return counts;
        });

        const cuentasEnCiudad = (city) => cityCounts.value[city] || 0;

        const confirmAssign = (uid) => {
            const acc = accounts.value.find(a => a.uid === uid);
            if (!acc) return;
            const yaHayEnEsaCiudad = cuentasEnCiudad(nodeToAssignCity.value);
            if (nodeToAssignCity.value && yaHayEnEsaCiudad >= maxPorCiudad.value) {
                const seguro = confirm(`⚠️ Ya hay ${yaHayEnEsaCiudad} cuenta(s) en "${nodeToAssignCity.value}" (tope: ${maxPorCiudad.value}).\n\nPara mayor seguridad entre cuentas, se recomienda no repetir localización.\n\n¿Asignar de todas formas?`);
                if (!seguro) return;
            }
            acc.nodeId = nodeToAssign.value;
            acc.city = nodeToAssignCity.value;
            acc.ip = '';
            acc.isp = 'Desconocido';
            acc.county = 'Desconocido';
            acc.previousIp = null;
            acc.ipqs = null;
            acc.ipapi = null;
            showAccountSelectModal.value = false;
            showStatus(`Nodo asignado con éxito a ${acc.name}`);

            pool.value = pool.value.filter(n => n.id !== nodeToAssign.value);
            verificados.value = verificados.value.filter(n => n.id !== nodeToAssign.value);
        };

        const togglePoolSort = (field) => {
            if (poolSort.value.field === field) poolSort.value.desc = !poolSort.value.desc;
            else { poolSort.value.field = field; poolSort.value.desc = false; }
            reinitIcons();
        };

        const baseCleanPool = computed(() => {
            const blockedSet = new Set(blacklist.value.map(normalizeNodeId));
            const usedSet = new Set(accounts.value.map(a => normalizeNodeId(a.nodeId)).filter(Boolean));
            const verifiedSet = new Set(verificados.value.map(v => normalizeNodeId(v.id)).filter(Boolean));

            return pool.value.filter(n => {
                const id = normalizeNodeId(n.id);
                return (
                    !blockedSet.has(id) &&
                    !usedSet.has(id) &&
                    !verifiedSet.has(id) &&
                    (n.region || '').toLowerCase() === 'england' &&
                    Boolean(getVerifiedIspMeta(n.asn || n.asn_isp, n.isp || n.asn_isp))
                );
            });
        });

        const totalPoolCount = computed(() => baseCleanPool.value.length);

        const top5PoolCount = computed(() =>
            baseCleanPool.value.filter(n => isTop5Isp(n.isp || n.asn_isp)).length
        );

        const mobilePoolCount = computed(() =>
            baseCleanPool.value.filter(n => n.ispType === 'Móvil').length
        );

        const fixedPoolCount = computed(() =>
            baseCleanPool.value.filter(n => n.ispType !== 'Móvil').length
        );

        const availableIspOptions = computed(() => {
            const map = new Map();
            baseCleanPool.value.forEach(n => {
                const raw = (n.asn_isp || 'Desconocida').trim();
                const lower = raw.toLowerCase();
                if (!map.has(lower)) {
                    map.set(lower, { value: lower, label: raw, type: n.ispType || 'Hogar', count: 0 });
                }
                map.get(lower).count += 1;
            });

            const selectedRaw = (poolFilters.value.isp || '').trim();
            const selectedLower = selectedRaw.toLowerCase();
            const presets = new Set(['', '__top5__', '__fixed__', '__mobile__']);
            if (!presets.has(selectedLower) && !map.has(selectedLower)) {
                map.set(selectedLower, { value: selectedLower, label: selectedRaw, type: 'Hogar', count: 0 });
            }

            return Array.from(map.values())
                .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
        });

        const filteredPool = computed(() => {
            let result = baseCleanPool.value;

            if (poolFilters.value.nodeId) {
                const s = poolFilters.value.nodeId.toLowerCase().trim();
                result = result.filter(n => n.id.toLowerCase().includes(s));
            }
            if (poolFilters.value.isp === '__TOP5__') {
                result = result.filter(n => isTop5Isp(n.isp || n.asn_isp));
            } else if (poolFilters.value.isp === '__MOBILE__') {
                result = result.filter(n => n.ispType === 'Móvil');
            } else if (poolFilters.value.isp === '__FIXED__') {
                result = result.filter(n => n.ispType !== 'Móvil');
            } else if (poolFilters.value.isp) {
                const targetIsp = poolFilters.value.isp.toLowerCase().trim();
                result = result.filter(n => (n.asn_isp || 'Desconocida').trim().toLowerCase() === targetIsp);
            }
            if (poolFilters.value.city) {
                const s = poolFilters.value.city.toLowerCase().trim();
                result = result.filter(n => (n.city || '').toLowerCase().includes(s));
            }

            let minQAplicado = null;
            if (poolFilters.value.minQuality !== '' && poolFilters.value.minQuality !== null && poolFilters.value.minQuality !== undefined) {
                const minQ = parseFloat(String(poolFilters.value.minQuality).replace(',', '.'));
                if (!isNaN(minQ)) {
                    minQAplicado = minQ;
                    result = result.filter(n => parseFloat(n.q_score) >= minQ);
                }
            }

            if (poolSort.value.field) {
                result = [...result].sort((a, b) => {
                    let valA = a[poolSort.value.field] || '';
                    let valB = b[poolSort.value.field] || '';
                    if (poolSort.value.field === 'q_score') {
                        return poolSort.value.desc
                            ? parseFloat(valA) - parseFloat(valB)
                            : parseFloat(valB) - parseFloat(valA);
                    }
                    valA = valA.toLowerCase();
                    valB = valB.toLowerCase();
                    if (valA < valB) return poolSort.value.desc ? 1 : -1;
                    if (valA > valB) return poolSort.value.desc ? -1 : 1;
                    return 0;
                });
            } else if (minQAplicado !== null) {
                result = [...result].sort((a, b) => parseFloat(a.q_score) - parseFloat(b.q_score));
            } else {
                result = [...result].sort((a, b) => parseFloat(b.q_score) - parseFloat(a.q_score));
            }
            return result;
        });

        // --- DASHBOARD CHARTS ---
        const ispStats = computed(() => {
            const counts = {};
            const accountsWithIp = accounts.value.filter(a => a.ip && a.ip !== 'Pendiente').length || 1;
            accounts.value.forEach(acc => {
                if (acc.isp && acc.isp !== 'Desconocido') {
                    const shortIsp = acc.isp.split(',')[0].substring(0, 18);
                    counts[shortIsp] = (counts[shortIsp] || 0) + 1;
                }
            });
            return Object.entries(counts)
                .map(([name, count]) => ({ name, count, percentage: Math.round((count / accountsWithIp) * 100) }))
                .sort((a, b) => b.count - a.count);
        });

        const updateCharts = () => {
            if (currentTab.value !== 'dashboard') return;
            nextTick(() => {
                const ctx = document.getElementById('ispChart');
                if (!ctx) return;
                const labels = ispStats.value.map(s => s.name);
                const data = ispStats.value.map(s => s.count);
                if (chartInstance) chartInstance.destroy();
                chartInstance = new Chart(ctx, {
                    type: 'doughnut',
                    data: {
                        labels,
                        datasets: [{
                            data,
                            backgroundColor: [
                                'rgba(79, 70, 229, 0.9)',
                                'rgba(16, 185, 129, 0.9)',
                                'rgba(244, 63, 94, 0.9)',
                                'rgba(245, 158, 11, 0.9)',
                                'rgba(14, 165, 233, 0.9)',
                                'rgba(168, 85, 247, 0.9)'
                            ],
                            borderColor: '#1e293b',
                            borderWidth: 3
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { display: false } },
                        cutout: '65%'
                    }
                });
            });
        };

        watch(ispStats, () => updateCharts(), { deep: true });

        // --- CUARENTENA ---
        const processBulkBlacklist = () => {
            if (!bulkBlacklistText.value.trim()) return;
            const rawItems = bulkBlacklistText.value.split(/[\n,\s]+/);
            const existentes = new Set(blacklist.value.map(normalizeNodeId));
            const agregados = [];

            rawItems.forEach(item => {
                const limpio = item.trim();
                if (limpio.length >= 10) {
                    const truncado = normalizeNodeId(limpio);
                    if (truncado && !existentes.has(truncado)) {
                        existentes.add(truncado);
                        agregados.push(truncado);
                    }
                }
            });

            if (agregados.length > 0) {
                blacklist.value.unshift(...agregados);
                const nuevosSet = new Set(agregados);
                pool.value = pool.value.filter(n => !nuevosSet.has(n.id));
                verificados.value = verificados.value.filter(n => !nuevosSet.has(n.id));
            }
            bulkBlacklistText.value = '';
            showStatus(`${agregados.length} nodo(s) enviados a Cuarentena.`);
        };

        const removeBlacklistNode = (nodeIdOValor) => {
            blacklist.value = blacklist.value.filter(n => n !== nodeIdOValor);
        };

        const vistosApiSet = computed(() => new Set(nodosVistosApi.value.map(normalizeNodeId)));

        const blacklistActivos = computed(() => {
            if (nodosVistosApi.value.length === 0) return blacklist.value;
            return blacklist.value.filter(id => vistosApiSet.value.has(normalizeNodeId(id)));
        });

        const blacklistArchivados = computed(() => {
            if (nodosVistosApi.value.length === 0) return [];
            return blacklist.value.filter(id => !vistosApiSet.value.has(normalizeNodeId(id)));
        });

        const toggleArchivedQuarantine = () => {
            showArchivedQuarantine.value = !showArchivedQuarantine.value;
            reinitIcons();
        };

        const exportQuarantineExcel = () => {
            const activos = blacklistActivos.value;
            const archivados = blacklistArchivados.value;
            const totalFilas = Math.max(activos.length, archivados.length);

            const datos = [['OK (Activos)', 'No Aparecen (Archivados)']];
            for (let i = 0; i < totalFilas; i++) {
                datos.push([activos[i] || '', archivados[i] || '']);
            }

            const hoja = XLSX.utils.aoa_to_sheet(datos);
            hoja['!cols'] = [{ wch: 20 }, { wch: 24 }];
            const libro = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(libro, hoja, 'Cuarentena');

            const fechaArchivo = getTodayKey();
            XLSX.writeFile(libro, `Nodos_Bloqueados_${fechaArchivo}.xlsx`);
            showStatus('Lista de nodos bloqueados exportada (.xlsx).');
        };

        const copyToClipboard = async (text, type = 'Dato') => {
            try {
                const value = type === 'Nodo' ? normalizeNodeId(text) : text;
                await navigator.clipboard.writeText(value);
                showStatus(`¡${type} copiado!`);
            } catch (_) {}
        };

        // --- RESPALDO COMPLETO (v2 — compatible con backups viejos v1) ---
        const downloadBackup = () => {
            const backup = {
                version: 2,
                fecha: new Date().toISOString(),
                accounts: accounts.value,
                blacklist: blacklist.value,
                pool: pool.value,
                verificados: verificados.value,
                encuestasBloqueadas: encuestasBloqueadas.value,
                maxPorCiudad: maxPorCiudad.value,
                nodosVistosApi: nodosVistosApi.value,
                lastFetchInfo: lastFetchInfo.value,
                ispAudit: ispAudit.value
            };
            const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const fechaCorta = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
            a.href = url;
            a.download = `respaldo-aliens-${fechaCorta}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            showStatus('¡Respaldo completo descargado!');
        };

        const restoreBackup = (event) => {
            const file = event.target.files[0];
            if (!file) return;
            const confirmed = confirm('Esto va a REEMPLAZAR tus datos actuales por los del archivo de respaldo. ¿Continuar?');
            if (!confirmed) { event.target.value = null; return; }

            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = JSON.parse(e.target.result);
                    if (!data || typeof data !== 'object') throw new Error('Formato inválido');

                    if (Array.isArray(data.accounts)) accounts.value = data.accounts.map(normalizeAccount);
                    if (Array.isArray(data.blacklist)) {
                        blacklist.value = Array.from(new Set(data.blacklist.map(normalizeNodeId).filter(Boolean)));
                    }
                    if (Array.isArray(data.pool)) pool.value = data.pool.map(normalizePoolItem).filter(n => n.id);
                    if (Array.isArray(data.verificados)) verificados.value = data.verificados.map(normalizePoolItem).filter(n => n.id);
                    if (Array.isArray(data.encuestasBloqueadas)) encuestasBloqueadas.value = dedupeEncuestas(data.encuestasBloqueadas);
                    if (typeof data.maxPorCiudad === 'number' && data.maxPorCiudad > 0) maxPorCiudad.value = data.maxPorCiudad;
                    if (Array.isArray(data.nodosVistosApi)) {
                        nodosVistosApi.value = Array.from(new Set(data.nodosVistosApi.map(normalizeNodeId).filter(Boolean)));
                    }
                    if (data.lastFetchInfo && data.lastFetchInfo.timestamp) lastFetchInfo.value = data.lastFetchInfo;
                    if (data.ispAudit && Array.isArray(data.ispAudit.acceptedList)) ispAudit.value = data.ispAudit;

                    purgeNonVerifiedNodes();
                    reinitIcons();
                    updateCharts();
                    if (isAuthenticated.value) uploadFullStateToCloud();
                    showStatus('¡Respaldo restaurado y subido a Cloudflare D1!');
                } catch (_) {
                    alert('🚫 Error al leer el archivo de respaldo. Verifica que sea el JSON correcto.');
                }
                event.target.value = null;
            };
            reader.readAsText(file);
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible' && isAuthenticated.value) {
                runCatchUpChecks();
            }
        };

        onMounted(() => {
            document.addEventListener('visibilitychange', handleVisibilityChange);
            const savedPass = localStorage.getItem(AUTH_STORAGE_KEY);
            if (savedPass) {
                loginWithPassword(savedPass, true);
            } else {
                reinitIcons();
            }
        });

        onUnmounted(() => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            stopBackgroundTimers();
            if (cloudSaveTimer) clearTimeout(cloudSaveTimer);
        });

        watch(currentTab, () => {
            reinitIcons();
            if (currentTab.value === 'dashboard') updateCharts();
        });

        return {
            currentTab, isSidebarOpen, toggleSidebar, selectTab, isAuthenticated, loginPasswordInput, loginError, isLoggingIn, submitLogin, logout, cloudStatus, syncFromCloud, accounts, pool, blacklist, syncStatus, bulkBlacklistText,
            collisionCount, hasCollision, addAccount, removeAccount, deleteAllAccounts, processBulkBlacklist, removeBlacklistNode,
            fetchMysteriumAPI, importPoolJSON, copyToClipboard, burnDirectlyFromPool, burnNodeFromAccount,
            filteredPool, poolFilters, poolSort, togglePoolSort, lastFetchBadge,
            totalPoolCount, top5PoolCount, fixedPoolCount, mobilePoolCount, availableIspOptions,
            ispAudit, showAuditModal, openAuditModal,
            processedAccounts, accountSearch, accountSort, toggleAccountSort,
            analyzingUid, isScanningRisk, isValidIpForRisk, isIpqsBurned, analyzeAccountRisk, analyzeAllPendingRisk,
            analyzingIpapiUid, isScanningIpapi, analyzeAccountIpapi, analyzeAllPendingIpapi, ipapiQuotaState, IPAPI_DAILY_LIMIT,
            autoNodesEnabled, autoIpEnabled, toggleAutoNodes, toggleAutoIp,
            quotaState, IPQS_DAILY_LIMIT, IPQS_AUTO_BUDGET, dynamicIpCooldownMinutes, monitoredCleanAccounts, burnedAlerts, dismissBurnedAlerts,
            showBulkLoadModal, bulkLoadText, bulkReplaceExisting, processBulkLoad, fetchSingleISP, forceEnrichmentSweep,
            ispStats, autoDetectIP, manualIPCheck, undoIp,
            showAccountSelectModal, nodeToAssign, nodeToAssignCity, openAccountSelectModal, confirmAssign,
            downloadBackup, restoreBackup, isFetchingPool,
            maxPorCiudad, cityCounts, cuentasEnCiudad,
            blacklistActivos, blacklistArchivados, showArchivedQuarantine, toggleArchivedQuarantine, exportQuarantineExcel,
            verificados, showVerifyModal, nodeToVerify, notaVerificacion, openVerifyModal, confirmSaveVerified, devolverAlPool, burnFromVerified,
            showEncuestasModal, encuestasBloqueadas, encuestaBusqueda, bulkEncuestasText,
            openEncuestasModal, resultadosBusquedaEncuesta, cargarCodigosEncuesta, eliminarCodigoEncuesta, eliminarTodasEncuestas
        };
    }
}).mount('#app');
