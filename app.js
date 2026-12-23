const { createApp, ref, computed, watch, onMounted, nextTick } = Vue;

const generateUid = () => Date.now().toString(36) + Math.random().toString(36).substring(2);

const STORAGE_KEYS = {
    accounts: 'vpn_nexus_acc',
    blacklist: 'vpn_nexus_blk',
    pool: 'vpn_nexus_pool',
    maxPorCiudad: 'vpn_nexus_max_ciudad',
    nodosVistosApi: 'vpn_nexus_vistos',
    verificados: 'vpn_nexus_verificados',
    encuestas: 'vpn_nexus_encuestas',
    lastFetch: 'vpn_nexus_last_fetch'
};

// Antigüedad máxima (en minutos) para aceptar data/nodes-gb.json como "fresco".
// Si supera este tiempo, el sistema salta automáticamente a los proxies en vivo.
const MAX_SNAPSHOT_MINUTES = 15;

// ISPs permitidas (BT Broadband sin EE/Plusnet; Sky UK; Virgin Media; TalkTalk; Vodafone)
const ISP_PERMITIDAS = [
    /british telecommunications/i,
    /sky uk/i,
    /virgin media/i,
    /talktalk/i,
    /vodafone/i
];

const isIspPermitida = (isp) => ISP_PERMITIDAS.some(rx => rx.test(isp || ''));
const normalizeNodeId = (id) => (id || '').toString().trim().toLowerCase().substring(0, 14);
const normalizarCodigo = (c) => (c || '').toString().trim().toUpperCase().replace(/\s+/g, '');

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

const normalizeAccount = (a) => ({
    uid: (a && a.uid) || generateUid(),
    name: (a && a.name) || '',
    fecha: (a && a.fecha) || '',
    nodeId: normalizeNodeId(a && a.nodeId),
    city: (a && a.city) || '',
    ip: (a && a.ip) || '',
    isp: (a && a.isp) || 'Desconocido',
    county: (a && a.county) || 'Desconocido',
    previousIp: (a && a.previousIp) || null
});

const normalizePoolItem = (n) => ({
    ...n,
    id: normalizeNodeId(n && n.id)
});

createApp({
    setup() {
        const currentTab = ref('dashboard');
        const isSidebarOpen = ref(true);
        const syncStatus = ref('');
        const ipinfoToken = '8c97cc52a98a48';

        const accounts = ref([]);
        const accountSearch = ref('');
        const accountSort = ref({ field: null, desc: false });

        const pool = ref([]);
        const poolFilters = ref({ nodeId: '', isp: '', city: '', minQuality: '' });
        const poolSort = ref({ field: null, desc: false });
        const isFetchingPool = ref(false);
        const lastFetchInfo = ref(null); // { source, timestamp, stale }
        const nowTick = ref(Date.now());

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

        const loadData = () => {
            const savedAcc = safeParseJSON(STORAGE_KEYS.accounts, []);
            const savedBlk = safeParseJSON(STORAGE_KEYS.blacklist, []);
            const savedPool = safeParseJSON(STORAGE_KEYS.pool, []);
            const savedMax = safeParseJSON(STORAGE_KEYS.maxPorCiudad, 2);
            const savedVistos = safeParseJSON(STORAGE_KEYS.nodosVistosApi, []);
            const savedVerificados = safeParseJSON(STORAGE_KEYS.verificados, []);
            const savedEncuestas = safeParseJSON(STORAGE_KEYS.encuestas, []);
            const savedLastFetch = safeParseJSON(STORAGE_KEYS.lastFetch, null);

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
        };

        // Watchers independientes con debounce: elimina lag al escribir y no destruye la gráfica innecesariamente
        watch(accounts, () => scheduleSave(STORAGE_KEYS.accounts, () => accounts.value), { deep: true });
        watch(blacklist, () => scheduleSave(STORAGE_KEYS.blacklist, () => blacklist.value), { deep: true });
        watch(pool, () => scheduleSave(STORAGE_KEYS.pool, () => pool.value), { deep: true });
        watch(maxPorCiudad, () => scheduleSave(STORAGE_KEYS.maxPorCiudad, () => maxPorCiudad.value));
        watch(nodosVistosApi, () => scheduleSave(STORAGE_KEYS.nodosVistosApi, () => nodosVistosApi.value), { deep: true });
        watch(verificados, () => scheduleSave(STORAGE_KEYS.verificados, () => verificados.value), { deep: true });
        watch(encuestasBloqueadas, () => scheduleSave(STORAGE_KEYS.encuestas, () => encuestasBloqueadas.value), { deep: true });
        watch(lastFetchInfo, () => scheduleSave(STORAGE_KEYS.lastFetch, () => lastFetchInfo.value, 50), { deep: true });

        // --- BADGE DE FRESCURA EN LA POOL ---
        const lastFetchBadge = computed(() => {
            if (!lastFetchInfo.value || !lastFetchInfo.value.timestamp) return null;
            const mins = Math.max(0, Math.round((nowTick.value - lastFetchInfo.value.timestamp) / 60000));
            const tiempoTxt = mins < 1 ? 'recién actualizado' : mins < 60 ? `hace ${mins} min` : `hace ${Math.round(mins / 60)} h`;
            const stale = Boolean(lastFetchInfo.value.stale) || mins > MAX_SNAPSHOT_MINUTES;
            return {
                stale,
                text: `${lastFetchInfo.value.source} · ${tiempoTxt}`
            };
        });

        // --- CARGA MASIVA DE CUENTAS ---
        const processBulkLoad = () => {
            if (!bulkLoadText.value.trim()) return;
            const lineas = bulkLoadText.value.trim().split('\n');

            // Mapa de referencia de ciudades conocidas (pool + verificados + cuentas existentes)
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
                        previousIp: null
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

            // Chequeo de tope por ciudad sobre el conjunto resultante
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
                showStatus('¡Se restauró la IP anterior por seguridad!');
                await fetchSingleISP(acc);
                updateCharts();
            }
        };

        const manualIPCheck = async (acc) => {
            if (acc.ip && acc.ip.includes('.')) {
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
                previousIp: null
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
                    (a.county || '').toLowerCase().includes(s)
                );
            }
            if (accountSort.value.field) {
                result = [...result].sort((a, b) => {
                    const valA = (a[accountSort.value.field] || '').toLowerCase();
                    const valB = (b[accountSort.value.field] || '').toLowerCase();
                    if (valA < valB) return accountSort.value.desc ? 1 : -1;
                    if (valA > valB) return accountSort.value.desc ? -1 : 1;
                    return 0;
                });
            }
            return result;
        });

        // --- MOTOR DE EXTRACCIÓN Y LIMPIEZA DEL POOL (SOLO WIREGUARD + SIN NODOS VIEJOS) ---
        const purgeNonAllowedIsps = () => {
            pool.value = pool.value.filter(n =>
                isIspPermitida(n.asn_isp) &&
                (n.region || '').toLowerCase() === 'england'
            );
        };

        const processNodeData = (data, { replacePool = true } = {}) => {
            const currentPoolMap = new Map();

            // Solo conserva nodos previos si expresamente se pide combinar
            if (!replacePool) {
                pool.value.forEach(n => currentPoolMap.set(n.id, n));
            }

            const vistosSet = new Set();
            data.forEach(nodo => {
                if (!nodo || !nodo.provider_id) return;

                // Solo nodos WireGuard compatibles con Mysterium Dark (descarta scraping, data_transfer, etc.)
                if (nodo.service_type && String(nodo.service_type).toLowerCase() !== 'wireguard') return;

                const idCorto = normalizeNodeId(nodo.provider_id);
                if (!idCorto) return;
                vistosSet.add(idCorto);

                const ispNombre = nodo.location?.isp || '';
                if (!isIspPermitida(ispNombre)) return;
                if ((nodo.location?.region || '').toLowerCase() !== 'england') return;

                currentPoolMap.set(idCorto, {
                    id: idCorto,
                    city: nodo.location?.city || 'Desconocida',
                    region: nodo.location?.region || '',
                    asn_isp: `${nodo.location?.asn || ''} ${nodo.location?.isp || ''}`.trim(),
                    q_score: Number(nodo.quality?.quality || 0).toFixed(2)
                });
            });

            if (replacePool) {
                nodosVistosApi.value = Array.from(vistosSet);
            }

            const blockedIds = new Set(blacklist.value.map(normalizeNodeId));
            const usedIds = new Set(accounts.value.map(a => normalizeNodeId(a.nodeId)).filter(Boolean));
            const verifiedIds = new Set(verificados.value.map(v => normalizeNodeId(v.id)).filter(Boolean));

            const rawPool = [];
            currentPoolMap.forEach(n => {
                if (!isIspPermitida(n.asn_isp)) return;
                if ((n.region || '').toLowerCase() !== 'england') return;
                if (!blockedIds.has(n.id) && !usedIds.has(n.id) && !verifiedIds.has(n.id)) {
                    rawPool.push(n);
                }
            });

            pool.value = rawPool;
            nowTick.value = Date.now();
            return rawPool.length;
        };

        const fetchMysteriumAPI = async (forceLive = false) => {
            if (isFetchingPool.value) return;
            isFetchingPool.value = true;
            showStatus(forceLive ? 'Consultando Mysterium en vivo...' : 'Conectando a Mysterium...', 0);

            const targetUrl = 'https://discovery.mysterium.network/api/v3/proposals?location_country=GB&ip_type=residential&service_type=wireguard';
            const failLog = [];
            let staleSnapshot = null;

            // PASO 1: Snapshot local de GitHub Actions (solo si es fresco <= MAX_SNAPSHOT_MINUTES y no se forzó En Vivo)
            if (!forceLive) {
                try {
                    const localRes = await fetch(`data/nodes-gb.json?t=${Date.now()}`, { cache: 'no-store' });
                    if (localRes.ok) {
                        const localParsed = JSON.parse(await localRes.text());
                        const nodos = Array.isArray(localParsed) ? localParsed : localParsed.nodes;
                        const fetchedAt = localParsed.fetched_at ? new Date(localParsed.fetched_at) : null;
                        const fetchedMs = fetchedAt && !isNaN(fetchedAt.getTime()) ? fetchedAt.getTime() : null;
                        const minutosAtras = fetchedMs ? Math.max(0, Math.round((Date.now() - fetchedMs) / 60000)) : null;

                        if (Array.isArray(nodos) && nodos.length > 0 && nodos[0].provider_id) {
                            if (minutosAtras !== null && minutosAtras <= MAX_SNAPSHOT_MINUTES) {
                                const count = processNodeData(nodos, { replacePool: true });
                                lastFetchInfo.value = { source: 'Snapshot WireGuard', timestamp: fetchedMs, stale: false };
                                showStatus(`Nodos WireGuard frescos: ${count} disponibles (hace ${minutosAtras} min).`, 4000);
                                isFetchingPool.value = false;
                                return;
                            }
                            staleSnapshot = { nodos, fetchedMs, minutosAtras };
                            failLog.push(`Snapshot local viejo (hace ${minutosAtras ?? '?'} min > ${MAX_SNAPSHOT_MINUTES} min)`);
                        } else {
                            failLog.push('Snapshot local vacío');
                        }
                    } else {
                        failLog.push(`Snapshot local HTTP ${localRes.status}`);
                    }
                } catch (e) {
                    failLog.push(`Snapshot local: ${e.message}`);
                }
            }

            // PASO 2: Proxies en vivo en paralelo
            showStatus('Consultando nodos WireGuard en vivo (proxies)...', 0);
            const attempts = [
                { name: 'AllOrigins', url: `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}` },
                { name: 'CodeTabs', url: `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}` },
                { name: 'Corsfix', url: `https://proxy.corsfix.com/?${targetUrl}` },
                { name: 'CorsX2U', url: `https://cors.x2u.in/${targetUrl}` },
                { name: 'ThingProxy', url: `https://thingproxy.freeboard.io/fetch/${targetUrl}` },
                { name: 'CorsProxy.io', url: `https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}` }
            ];

            const tryAttempt = async (attempt) => {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 10000);
                try {
                    const res = await fetch(attempt.url, {
                        headers: { 'Accept': 'application/json' },
                        cache: 'no-store',
                        signal: controller.signal
                    });
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    const text = await res.text();
                    const parsed = JSON.parse(text);
                    if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].provider_id) {
                        return { name: attempt.name, nodes: parsed };
                    }
                    throw new Error('Sin nodos válidos');
                } catch (e) {
                    failLog.push(`${attempt.name}: ${e.name === 'AbortError' ? 'Timeout' : e.message}`);
                    throw e;
                } finally {
                    clearTimeout(timeout);
                }
            };

            let liveResult = null;
            try {
                liveResult = await Promise.any(attempts.map(tryAttempt));
            } catch (_) {
                liveResult = null;
            }

            if (liveResult && Array.isArray(liveResult.nodes)) {
                const count = processNodeData(liveResult.nodes, { replacePool: true });
                lastFetchInfo.value = { source: `En Vivo WG (${liveResult.name})`, timestamp: Date.now(), stale: false };
                showStatus(`¡Radar en vivo! ${count} nodos WireGuard frescos vía ${liveResult.name}.`, 4000);
            } else if (staleSnapshot) {
                const count = processNodeData(staleSnapshot.nodos, { replacePool: true });
                lastFetchInfo.value = {
                    source: 'Snapshot atrasado',
                    timestamp: staleSnapshot.fetchedMs || Date.now(),
                    stale: true
                };
                showStatus(`⚠️ Proxies caídos. Se cargó snapshot de hace ${staleSnapshot.minutosAtras ?? '?'} min (${count} nodos).`, 6000);
            } else {
                console.warn('Fallos detallados:', failLog);
                alert(`🚫 ERROR: No se pudo conectar ni al snapshot ni a los proxies en vivo.\n\nDetalle:\n${failLog.join('\n')}\n\nUsa el botón verde 'Subir JSON Manual' mientras tanto.`);
                showStatus('Error de conexión.', 4000);
            }

            isFetchingPool.value = false;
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
                    const count = processNodeData(nodes, { replacePool: true });
                    lastFetchInfo.value = { source: 'JSON Manual (WG)', timestamp: Date.now(), stale: false };
                    showStatus(`JSON Manual cargado: ${count} nodos WireGuard disponibles.`, 4000);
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

        const filteredPool = computed(() => {
            const blockedSet = new Set(blacklist.value.map(normalizeNodeId));
            const usedSet = new Set(accounts.value.map(a => normalizeNodeId(a.nodeId)).filter(Boolean));
            const verifiedSet = new Set(verificados.value.map(v => normalizeNodeId(v.id)).filter(Boolean));

            let result = pool.value.filter(n => {
                const id = normalizeNodeId(n.id);
                return (
                    !blockedSet.has(id) &&
                    !usedSet.has(id) &&
                    !verifiedSet.has(id) &&
                    isIspPermitida(n.asn_isp) &&
                    (n.region || '').toLowerCase() === 'england'
                );
            });

            if (poolFilters.value.nodeId) {
                const s = poolFilters.value.nodeId.toLowerCase().trim();
                result = result.filter(n => n.id.toLowerCase().includes(s));
            }
            if (poolFilters.value.isp) {
                const s = poolFilters.value.isp.toLowerCase().trim();
                result = result.filter(n => (n.asn_isp || '').toLowerCase().includes(s));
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
                lastFetchInfo: lastFetchInfo.value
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

                    purgeNonAllowedIsps();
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
            purgeNonAllowedIsps();
            reinitIcons();
            updateCharts();
            // Refresca el contador de minutos ("hace X min") cada 30 segundos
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
            processedAccounts, accountSearch, accountSort, toggleAccountSort,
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
