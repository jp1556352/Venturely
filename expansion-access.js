'use strict';

function createExpansionAccess({ loadClient, fetcher, getLocation, loadDeveloper, getCatalog, isMultiplayer } = {}) {
    const productionEndpoint = 'https://vclrpbebqwdogtkhhxzi.supabase.co/functions/v1/ve-expansion-access';
    const productionPublicKey = 'sb_publishable_JLjQw6JMK7l5H4HMzb7N3w_7tIJoPOL';
    const clientLoader = loadClient || (() => import('./js/wix/client.js'));
    const request = fetcher || ((...args) => fetch(...args));
    const pageLocation = getLocation || (() => globalThis.location);
    let status = { verified: false, owned: [], test: [], error: null };
    let checkedAt = 0;
    let pending = null;
    let generation = 0;
    const cacheMs = 30000;

    function localTestPack() {
        const current = pageLocation();
        const host = current?.hostname;
        const requested = new URLSearchParams(current?.search || '').get('ve-test-expansion');
        return ['localhost', '127.0.0.1'].includes(host) && requested === 'europe' ? 'europe' : null;
    }

    function accessBackend() {
        const host = pageLocation()?.hostname;
        if (['localhost', '127.0.0.1'].includes(host)) {
            const config = globalThis.VentureEmpireExpansionConfig;
            const base = typeof config?.supabaseUrl === 'string' ? config.supabaseUrl.replace(/\/+$/, '') : '';
            const key = typeof config?.publishableKey === 'string' ? config.publishableKey : '';
            if (!base || !key) throw new Error('Configure a non-production Supabase test project first.');
            const url = new URL(base);
            if (url.hostname === 'vclrpbebqwdogtkhhxzi.supabase.co' ||
                (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))) {
                throw new Error('Use a local or non-production Supabase project for testing.');
            }
            return { endpoint: base + '/functions/v1/ve-expansion-access', publicKey: key };
        }
        return { endpoint: productionEndpoint, publicKey: productionPublicKey };
    }

    let masterPacks = [];
    let masterRequest = 0;
    let masterVerified = false;
    const developerLoader = loadDeveloper || (() => import('./developer-auth.js?v=3'));
    const catalogLoader = getCatalog || (() => globalThis.ExpansionCatalog.packs);
    const multiplayer = isMultiplayer || (() => {
        const current = pageLocation();
        return (typeof Multiplayer !== 'undefined' && Multiplayer.active) ||
            new URLSearchParams(current?.search || '').get('coop') === '1' ||
            /^#multiplayer(?:\/|$)/.test(current?.hash || '');
    });
    function revokeDeveloper() {
        ++masterRequest;
        masterVerified = false;
        masterPacks = [];
    }
    async function verifyDeveloper() {
        const version = ++masterRequest;
        if (multiplayer()) { revokeDeveloper(); return null; }
        try {
            const { getDeveloperPermissions } = await developerLoader();
            const access = await getDeveloperPermissions();
            if (version !== masterRequest) return null;
            if (multiplayer() || !access?.master_access) { revokeDeveloper(); return null; }
            masterVerified = true;
            return access;
        } catch (error) {
            if (version === masterRequest) revokeDeveloper();
            throw error;
        }
    }
    async function setDeveloperPacks(ids) {
        const allowed = new Set(catalogLoader().map(pack => pack.id));
        if (!Array.isArray(ids) || ids.some(id => !allowed.has(id))) throw new Error('Unknown expansion pack.');
        const access = await verifyDeveloper();
        if (!access || !masterVerified || multiplayer()) throw new Error('Developer access denied.');
        masterPacks = [...new Set(ids)];
        return developerPacks();
    }
    function developerPacks() {
        return masterVerified && !multiplayer() ? [...masterPacks] : [];
    }
    // In an active room, only the in-memory roster response can authorise
    // gameplay. Personal entitlements and test flags are a separate path.
    const inTeam = () => typeof Multiplayer !== 'undefined' && Multiplayer.active;
    function snapshot() {
        if (inTeam()) {
            const team = Multiplayer.teamAccess();
            return { verified: team.length > 0, team, owned: [], test: [], developer: [],
                checked: true, loading: false, error: null };
        }
        const developer = developerPacks();
        return { ...status, team: [], verified: status.verified || developer.length > 0, owned: [...status.owned],
            test: multiplayer() ? [] : [...new Set([...status.test, ...developer])], developer,
            checked: checkedAt > 0, loading: Boolean(pending) };
    }

    async function check(force = false) {
        if (inTeam()) return snapshot();
        const devPack = localTestPack();
        if (devPack) {
            status = { verified: true, owned: [], test: [devPack], error: null };
            checkedAt = Date.now();
            return snapshot();
        }
        if (!force && Date.now() - checkedAt < cacheMs) return snapshot();
        if (pending) return pending;
        const requestGeneration = generation;
        pending = (async () => {
            try {
                const api = await clientLoader();
                if (generation !== requestGeneration) return snapshot();
                if (api.loadTokens()?.role !== 'member') {
                    status = { verified: false, owned: [], test: [], error: 'Sign in to verify expansion access.' };
                    checkedAt = Date.now();
                    return snapshot();
                }
                const token = await api.accessToken();
                if (generation !== requestGeneration) return snapshot();
                if (api.loadTokens()?.role !== 'member') {
                    status = { verified: false, owned: [], test: [], error: 'Sign in to verify expansion access.' };
                    checkedAt = Date.now();
                    return snapshot();
                }
                const backend = accessBackend();
                const response = await request(backend.endpoint, {
                    method: 'POST',
                    headers: { apikey: backend.publicKey, 'Content-Type': 'application/json', 'x-wix-token': token },
                    body: JSON.stringify({ action: 'access' }),
                    signal: AbortSignal.timeout(15000)
                });
                const result = await response.json();
                if (!response.ok || result.error) throw new Error(result.error || 'Expansion access could not be verified.');
                if (generation !== requestGeneration) return snapshot();
                status = {
                    verified: true,
                    owned: Array.isArray(result.owned) ? result.owned : [],
                    test: Array.isArray(result.test) ? result.test : [],
                    error: null
                };
            } catch (error) {
                if (generation !== requestGeneration) return snapshot();
                status = {
                    verified: false,
                    owned: [],
                    test: [],
                    error: error?.message || 'Expansion access could not be verified.'
                };
            } finally {
                if (generation === requestGeneration) {
                    checkedAt = Date.now();
                    pending = null;
                }
            }
            return snapshot();
        })();
        return pending;
    }

    function has(packId) {
        if (inTeam()) return Multiplayer.teamAccess().includes(packId);
        return developerPacks().includes(packId) || status.verified && (status.owned.includes(packId) || (!multiplayer() && status.test.includes(packId)));
    }

    function clear() {
        if (inTeam()) Multiplayer.clearTeamAccess();
        revokeDeveloper();
        generation++;
        status = { verified: false, owned: [], test: [], error: null };
        checkedAt = 0;
        pending = null;
    }

    return { check, has, snapshot, clear, verifyDeveloper, revokeDeveloper, setDeveloperPacks, developerPacks };
}

const ExpansionAccess = createExpansionAccess();
ExpansionAccess.create = createExpansionAccess;
if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
        if (event.key === null || event.key === 'wix-visitor-7a91fed0-08bf-4a27-be69-041817c0d435')
            ExpansionAccess.clear();
    });
    window.addEventListener('pagehide', () => ExpansionAccess.clear());
}

if (typeof module !== 'undefined' && module.exports) module.exports = ExpansionAccess;

