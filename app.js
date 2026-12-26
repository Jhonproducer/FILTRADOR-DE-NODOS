const { createApp, ref, computed, watch, onMounted, nextTick } = Vue;

const generateUid = () => Date.now().toString(36) + Math.random().toString(36).substring(2);

// Puente propio en Cloudflare Workers:
// - Ruta "/"          -> Mysterium en tiempo real (GB + residencial + WireGuard)
// - Ruta "/ipqs?ip=X" -> IPQualityScore (tu API Key vive privada en Cloudflare, nunca en GitHub)
const CLOUDFLARE_WORKER_URL = 'https://script.google.com/macros/s/AKfycbzBGjhPlVYi69zHZpNS55tRzpt84PH_0p4SF8aCPn_5Z4zTMatXLtELwsnDWVRqeP9j/exec';

const STORAGE_KEYS = {
    accounts: 'vpn_nexus_acc',
    blacklist: 'vpn_nexus_blk',
    pool: 'vpn_nexus_pool',
    maxPorCiudad: 'vpn_nexus_max_ciudad',
    nodosVistosApi: 'vpn_nexus_vistos',
    verificados: 'vpn_nexus_verificados',
    encuestas: 'vpn_nexus_encuestas',
    lastFetch: 'vpn_nexus_last_fetch',
    ispAudit: 'vpn_nexus_isp_audit'
};

// Minutos tras los cuales la etiqueta pasa a ámbar para recordarte refrescar en vivo
const FRESH_BADGE_MINUTES = 15;

// ============================================================================
// REGISTRO OFICIAL VERIFICADO (RIPE NCC / OFCOM / BGP.TOOLS — REINO UNIDO)
// Solo ASNs comprobados como proveedores residenciales de hogar, fibra altnet
// o redes móviles oficiales (Eyeball / Home ISP).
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

const extractAsn = (asnOrCombined) => {
    const m = String(asnOrCombined || '').trim().match(/^(?:AS)?(\d+)/i);
    return m ? m[1] : '';
};

const getVerifiedIspMeta = (asnInput, ispName) => {
    const asn = extractAsn(asnInput);
    const meta = VERIFIED_UK_ASNS[asn];
    if (!meta) return null;
    if (asn === '2856' && /\bee\s+limited\b/i.test(ispName || '')) {
        return { name: 'EE Limited', type: 'Móvil' };
    }
    return meta;
};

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

const isValidIP = (ip) => {
    const clean = (ip || '').toString().trim();
    if (!clean || clean === '0.0.0.0' || clean === 'Pendiente') return false;
    return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(clean) || /^[0-9a-f:]+:[0-9a-f:]+$/i.test(clean);
};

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
            fecha: e.fecha || new Date().toISOString().slice(0, 10)
        });
    });
    return limpias;
};

const normalizeIpqsData = (d) => {
    if (!d || typeof d !== 'object' || typeof d.score !== 'number') return null;
    return {
        score: d.score,
        proxy: Boolean(d.proxy),
        vpn: Boolean(d.vpn),
        activeVpn: Boolean(d.activeVpn),
        tor: Boolean(d.tor),
        recentAbuse: Boolean(d.recentAbuse),
        botStatus: Boolean(d.botStatus),
        connectionType: d.connectionType || '',
        abuseVelocity: d.abuseVelocity || '',
        checkedIp: (d.checkedIp || '').trim(),
        checkedAt: d.checkedAt || null
    };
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
    ipqs: normalizeIpqsData(a && a.ipqs),
    previousIpqs: normalizeIpqsData(a && a.previousIpqs)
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
        const isSidebarOpen = ref(true);
        const syncStatus = ref('');
        const ipinfoToken = '8c97cc52a98a48';

        const accounts = ref([]);
        const accountSearch = ref('');
        const accountSort = ref({ field: null, desc: false });

        // Estado de carga IPQualityScore por cuenta y en lote
        const ipqsLoadingMap = ref({});
        const isSweepingIPQS = ref(false);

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

        const scheduleSave = (key, getter, delay = 250) => {
            if (saveTimers[key]) clearTimeout(saveTimers[key]);
            saveTimers[key] = setTimeout(() => {
                safeSaveJSON(key, getter());
                delete saveTimers[key];
            }, delay);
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
        };

        watch(accounts, () => scheduleSave(STORAGE_KEYS.accounts, () => accounts.value), { deep: true });
        watch(blacklist, () => scheduleSave(STORAGE_KEYS.blacklist, () => blacklist.value), { deep: true });
        watch(pool, () => scheduleSave(STORAGE_KEYS.pool, () => pool.value), { deep: true });
        watch(maxPorCiudad, () => scheduleSave(STORAGE_KEYS.maxPorCiudad, () => maxPorCiudad.value));
        watch(nodosVistosApi, () => scheduleSave(STORAGE_KEYS.nodosVistosApi, () => nodosVistosApi.value), { deep: true });
        watch(verificados, () => scheduleSave(STORAGE_KEYS.verificados, () => verificados.value), { deep: true });
        watch(encuestasBloqueadas, () => scheduleSave(STORAGE_KEYS.encuestas, () => encuestasBloqueadas.value), { deep: true });
        watch(lastFetchInfo, () => scheduleSave(STORAGE_KEYS.lastFetch, () => lastFetchInfo.value, 50), { deep: true });
        watch(ispAudit, () => scheduleSave(STORAGE_KEYS.ispAudit, () => ispAudit.value, 50), { deep: true });

        // --- HELPERS VISUALES IPQUALITYSCORE ---
        const getIpqsBadgeClass = (score) => {
            if (score === null || score === undefined) return 'bg-slate-800 text-slate-400 border-slate-700';
            if (score >= 85) return 'bg-rose-900/50 text-rose-300 border-rose-500/70';
            if (score >= 75) return 'bg-orange-900/50 text-orange-300 border-orange-600/60';
            if (score >= 30) return 'bg-amber-900/40 text-amber-300 border-amber-600/60';
            return 'bg-emerald-900/40 text-emerald-300 border-emerald-600/60';
        };

        const getIpqsFlags = (ipqs) => {
            if (!ipqs) return [];
            const flags = [];
            if (ipqs.tor) flags.push({ text: 'TOR', cls: 'bg-rose-600/30 text-rose-300 border border-rose-500/40' });
            if (ipqs.activeVpn || ipqs.vpn) flags.push({ text: 'VPN', cls: 'bg-rose-600/30 text-rose-300 border border-rose-500/40' });
            if (ipqs.proxy) flags.push({ text: 'PROXY', cls: 'bg-amber-600/30 text-amber-300 border border-amber-500/40' });
            if (ipqs.recentAbuse) flags.push({ text: 'ABUSO', cls: 'bg-rose-600/30 text-rose-300 border border-rose-500/40' });
            if (ipqs.botStatus) flags.push({ text: 'BOT', cls: 'bg-purple-600/30 text-purple-300 border border-purple-500/40' });
            if (flags.length === 0) flags.push({ text: 'LIMPIA', cls: 'bg-emerald-600/20 text-emerald-400 border border-emerald-600/30' });
            return flags;
        };

        const getIpqsTooltip = (ipqs) => {
            if (!ipqs) return '';
            const fecha = ipqs.checkedAt ? new Date(ipqs.checkedAt).toLocaleString() : '';
            const partes = [
                `Fraud Score: ${ipqs.score}/100`,
                ipqs.connectionType ? `Conexión: ${ipqs.connectionType}` : '',
                `Proxy: ${ipqs.proxy ? 'Sí' : 'No'} · VPN: ${ipqs.vpn || ipqs.activeVpn ? 'Sí' : 'No'} · Tor: ${ipqs.tor ? 'Sí' : 'No'}`,
                `Abuso reciente: ${ipqs.recentAbuse ? 'Sí' : 'No'} · Bot: ${ipqs.botStatus ? 'Sí' : 'No'}`,
                ipqs.abuseVelocity ? `Velocidad de abuso: ${ipqs.abuseVelocity}` : '',
                fecha ? `Analizada: ${fecha}` : ''
            ].filter(Boolean);
            return partes.join('\n');
        };

        const pendingIpqsCount = computed(() =>
            accounts.value.filter(a => {
                const ip = (a.ip || '').trim();
                return isValidIP(ip) && (!a.ipqs || a.ipqs.checkedIp !== ip);
            }).length
        );

        const highRiskIpqsCount = computed(() =>
            accounts.value.filter(a => a.ipqs && typeof a.ipqs.score === 'number' && a.ipqs.score >= 75).length
        );

        // --- CONSULTA INDIVIDUAL A IPQUALITYSCORE VÍA CLOUDFLARE WORKER ---
        const fetchSingleIPQS = async (acc, force = false) => {
            const ip = (acc.ip || '').trim();
            if (!isValidIP(ip)) return { ok: false, skipped: true };

            if (!force && acc.ipqs && acc.ipqs.checkedIp === ip) {
                return { ok: true, cached: true };
            }

            if (ipqsLoadingMap.value[acc.uid]) return { ok: false, skipped: true };
            ipqsLoadingMap.value[acc.uid] = true;

            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 15000);

            try {
                const url = `${CLOUDFLARE_WORKER_URL}/ipqs?ip=${encodeURIComponent(ip)}&t=${Date.now()}`;
                const res = await fetch(url, {
                    headers: { 'Accept': 'application/json' },
                    cache: 'no-store',
                    signal: controller.signal
                });

                const data = await res.json();

                if (Array.isArray(data)) {
                    throw new Error('Tu Cloudflare Worker aún no tiene el código actualizado de /ipqs. Pega el código nuevo en Cloudflare y pulsa Deploy.');
                }

                if (!res.ok || data.success === false || data.error) {
                    throw new Error(data.message || data.error || `HTTP ${res.status}`);
                }

                acc.ipqs = {
                    score: typeof data.fraud_score === 'number' ? data.fraud_score : 0,
                    proxy: Boolean(data.proxy),
                    vpn: Boolean(data.vpn),
                    activeVpn: Boolean(data.active_vpn),
                    tor: Boolean(data.tor),
                    recentAbuse: Boolean(data.recent_abuse),
                    botStatus: Boolean(data.bot_status),
                    connectionType: data.connection_type || '',
                    abuseVelocity: data.abuse_velocity || '',
                    checkedIp: ip,
                    checkedAt: new Date().toISOString()
                };

                if (force) {
                    showStatus(`IPQS [${acc.name}]: puntaje ${acc.ipqs.score}/100`, 3500);
                }
                return { ok: true, data: acc.ipqs };
            } catch (e) {
                const msg = e.name === 'AbortError' ? 'Tiempo de espera agotado (15s)' : e.message;
                console.warn(`Error IPQualityScore para ${ip}:`, e);
                if (force) {
                    alert(`🚫 Error consultando IPQualityScore para ${ip}:\n\n${msg}`);
                }
                return { ok: false, error: msg };
            } finally {
                clearTimeout(timeout);
                delete ipqsLoadingMap.value[acc.uid];
            }
        };

        // --- ESCANEO EN LOTE (SOLO IPS SIN ANALIZAR O CAMBIADAS) ---
        const sweepPendingIPQS = async () => {
            if (isSweepingIPQS.value) return;
            const pendientes = accounts.value.filter(a => {
                const ip = (a.ip || '').trim();
                return isValidIP(ip) && (!a.ipqs || a.ipqs.checkedIp !== ip);
            });

            if (pendientes.length === 0) {
                showStatus('Todas las cuentas con IP ya tienen su puntaje IPQS al día.');
                return;
            }

            const ok = confirm(`Se analizarán ${pendientes.length} IP(s) pendiente(s) en IPQualityScore (consumirá ${pendientes.length} consulta(s) de tu cuenta).\n\n¿Continuar?`);
            if (!ok) return;

            isSweepingIPQS.value = true;
            let exitosas = 0;
            let ultimoError = '';

            for (let i = 0; i < pendientes.length; i++) {
                const acc = pendientes[i];
                showStatus(`Analizando IPQS (${i + 1}/${pendientes.length}): ${acc.name}...`, 0);
                const r = await fetchSingleIPQS(acc, false);
                if (r.ok) {
                    exitosas += 1;
                } else if (r.error) {
                    ultimoError = r.error;
                    if (/credit|quota|limit|key|worker/i.test(r.error)) {
                        alert(`🚫 Análisis detenido:\n\n${r.error}`);
                        break;
                    }
                }
                if (i < pendientes.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, 350));
                }
            }

            isSweepingIPQS.value = false;
            if (exitosas > 0) {
                showStatus(`¡IPQS listo! ${exitosas} de ${pendientes.length} IP(s) analizadas.`, 4500);
            } else if (ultimoError) {
                showStatus(`Error IPQS: ${ultimoError}`, 5000);
            }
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
            const ipqsLookup = new Map();
            pool.value.forEach(n => { if (n.id && n.city) cityLookup.set(n.id, n.city); });
            verificados.value.forEach(n => { if (n.id && n.city) cityLookup.set(n.id, n.city); });
            accounts.value.forEach(a => {
                if (a.nodeId && a.city) cityLookup.set(a.nodeId, a.city);
                if (a.ip && a.ipqs && a.ipqs.checkedIp === a.ip.trim()) ipqsLookup.set(a.ip.trim(), a.ipqs);
            });

            const nuevasCuentas = [];
            lineas.forEach(linea => {
                const partes = linea.trim().split(/\s+/);
                if (partes.length >= 2) {
                    const nodeIdAsignado = partes.length >= 3 ? normalizeNodeId(partes[2]) : '';
                    const ipAsignada = partes.length >= 4 ? partes[3].trim() : '';
                    nuevasCuentas.push({
                        uid: generateUid(),
                        name: partes[0],
                        fecha: partes[1],
                        nodeId: nodeIdAsignado,
                        city: nodeIdAsignado ? (cityLookup.get(nodeIdAsignado) || '') : '',
                        ip: ipAsignada,
                        isp: 'Desconocido',
                        county: 'Desconocido',
                        previousIp: null,
                        ipqs: ipAsignada ? (ipqsLookup.get(ipAsignada) || null) : null,
                        previousIpqs: null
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
                nuevos.push({ codigo, nota: resto.join(',').trim(), fecha: new Date().toISOString().slice(0, 10) });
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

        // --- DETECCIÓN DE IP, CAMBIO MANUAL Y DESHACER (CON AUTO-ANÁLISIS IPQS) ---
        const autoDetectIP = async (acc) => {
            if (acc.ip && acc.ip !== '0.0.0.0' && acc.ip !== 'Pendiente') {
                const confirmed = confirm(`¿Aseguraste que el VPN de [${acc.name}] está encendido?\n\nEsto reemplazará la IP: ${acc.ip}`);
                if (!confirmed) return;
            }

            showStatus(`Detectando red y puntaje IPQS para ${acc.name}...`, 0);
            try {
                const res = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
                const data = await res.json();

                acc.previousIp = acc.ip;
                acc.previousIpqs = acc.ipqs ? { ...acc.ipqs } : null;
                acc.ip = data.ip;
                acc.ipqs = null;

                await Promise.all([
                    fetchSingleISP(acc),
                    fetchSingleIPQS(acc, false)
                ]);

                if (hasCollision(acc)) {
                    alert(`🚨 ¡ALERTA DE COLISIÓN!\nLa IP ${acc.ip} choca con otra cuenta (mismo bloque /24). Quema este nodo o usa Deshacer si fue un error.`);
                    showStatus('⚠️ Colisión detectada en /24.');
                } else if (acc.ipqs && acc.ipqs.score >= 75) {
                    showStatus(`⚠️ IP detectada con riesgo alto IPQS: ${acc.ipqs.score}/100`, 5000);
                } else if (acc.ipqs) {
                    showStatus(`IP limpia · Puntaje IPQS: ${acc.ipqs.score}/100`, 4000);
                } else {
                    showStatus('IP detectada.');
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
                acc.ipqs = acc.previousIpqs ? { ...acc.previousIpqs } : null;
                acc.previousIp = null;
                acc.previousIpqs = null;
                showStatus('¡Se restauró la IP anterior por seguridad!');
                await fetchSingleISP(acc);
                updateCharts();
            }
        };

        const manualIPCheck = async (acc) => {
            const ip = (acc.ip || '').trim();
            acc.ip = ip;
            if (!ip) {
                acc.ipqs = null;
                return;
            }
            if (isValidIP(ip)) {
                if (hasCollision(acc)) {
                    alert(`🚨 ¡ALERTA DE COLISIÓN!\nLa IP ${ip} choca con otra cuenta activa.`);
                }
                const ipChanged = !acc.ipqs || acc.ipqs.checkedIp !== ip;
                if (ipChanged) {
                    acc.ipqs = null;
                    await Promise.all([
                        fetchSingleISP(acc),
                        fetchSingleIPQS(acc, false)
                    ]);
                } else {
                    await fetchSingleISP(acc);
                }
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
                previousIpqs: null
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
            acc.previousIpqs = null;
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
                result = result.filter(a => {
                    const flagsStr = a.ipqs ? getIpqsFlags(a.ipqs).map(f => f.text).join(' ').toLowerCase() : '';
                    const scoreStr = a.ipqs && typeof a.ipqs.score === 'number' ? String(a.ipqs.score) : '';
                    return (
                        (a.name || '').toLowerCase().includes(s) ||
                        (a.nodeId || '').toLowerCase().includes(s) ||
                        (a.ip || '').toLowerCase().includes(s) ||
                        (a.isp || '').toLowerCase().includes(s) ||
                        (a.county || '').toLowerCase().includes(s) ||
                        flagsStr.includes(s) ||
                        scoreStr.includes(s)
                    );
                });
            }
            if (accountSort.value.field) {
                const f = accountSort.value.field;
                result = [...result].sort((a, b) => {
                    if (f === 'ipqsScore') {
                        const valA = a.ipqs && typeof a.ipqs.score === 'number' ? a.ipqs.score : -1;
                        const valB = b.ipqs && typeof b.ipqs.score === 'number' ? b.ipqs.score : -1;
                        return accountSort.value.desc ? valB - valA : valA - valB;
                    }
                    const valA = (a[f] || '').toLowerCase();
                    const valB = (b[f] || '').toLowerCase();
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

        const fetchMysteriumAPI = async () => {
            if (isFetchingPool.value) return;
            isFetchingPool.value = true;
            showStatus('Consultando Mysterium en vivo...', 0);

            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 15000);

            try {
                const res = await fetch(`${CLOUDFLARE_WORKER_URL}/?t=${Date.now()}`, {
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
                lastFetchInfo.value = { source: 'En Vivo · RIPE Verificado', timestamp: Date.now() };
                showStatus(`✓ ${stats.cleanCount} nodos limpios (${stats.acceptedIsps} ISPs verificadas · ${stats.excludedIsps} excluidas).`, 5000);
            } catch (e) {
                const motivo = e.name === 'AbortError' ? 'Tiempo de espera agotado (15s)' : e.message;
                console.warn('Error consultando Worker de Cloudflare:', e);
                alert(`🚫 No se pudieron traer los nodos en vivo.\n\nDetalle: ${motivo}\n\nVerifica tu internet o intenta de nuevo en unos segundos (también puedes usar 'Subir JSON Manual').`);
                showStatus('Error al conectar en vivo.', 4000);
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
            acc.previousIpqs = null;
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

            const fechaArchivo = new Date().toISOString().slice(0, 10);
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
                    showStatus('¡Respaldo restaurado con éxito!');
                } catch (_) {
                    alert('🚫 Error al leer el archivo de respaldo. Verifica que sea el JSON correcto.');
                }
                event.target.value = null;
            };
            reader.readAsText(file);
        };

        onMounted(() => {
            loadData();
            purgeNonVerifiedNodes();
            reinitIcons();
            updateCharts();
            setInterval(() => { nowTick.value = Date.now(); }, 30000);
        });

        watch(currentTab, () => {
            reinitIcons();
            if (currentTab.value === 'dashboard') updateCharts();
        });

        return {
            currentTab, isSidebarOpen, toggleSidebar, accounts, pool, blacklist, syncStatus, bulkBlacklistText,
            collisionCount, hasCollision, addAccount, removeAccount, deleteAllAccounts, processBulkBlacklist, removeBlacklistNode,
            fetchMysteriumAPI, importPoolJSON, copyToClipboard, burnDirectlyFromPool, burnNodeFromAccount,
            filteredPool, poolFilters, poolSort, togglePoolSort, lastFetchBadge,
            totalPoolCount, top5PoolCount, fixedPoolCount, mobilePoolCount, availableIspOptions,
            ispAudit, showAuditModal, openAuditModal,
            processedAccounts, accountSearch, accountSort, toggleAccountSort,
            showBulkLoadModal, bulkLoadText, bulkReplaceExisting, processBulkLoad, fetchSingleISP, forceEnrichmentSweep,
            ispStats, autoDetectIP, manualIPCheck, undoIp,
            isValidIP, ipqsLoadingMap, isSweepingIPQS, pendingIpqsCount, highRiskIpqsCount,
            fetchSingleIPQS, sweepPendingIPQS, getIpqsBadgeClass, getIpqsFlags, getIpqsTooltip,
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
