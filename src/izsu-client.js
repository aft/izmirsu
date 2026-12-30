/**
 * IZSU Open Data Client (Node.js, used by GitHub Actions)
 * Talks to acikveriwapi.izmir.bel.tr and maps its records to the
 * field names the frontend has always used.
 * API docs: https://acikveriwapi.izmir.bel.tr/docs/#izsu-api
 * Cem Baspinar - MIT License
 */

const API_BASE = 'https://acikveriwapi.izmir.bel.tr/AcikVeriIzsuApi';
const IZSU_SITE = 'https://www.izsu.gov.tr/bilgi-merkezi';
const RETRY_COUNT = 3;
const TIMEOUT_MS = 30000;
const CONCURRENCY = 4;
const RATE_LIMIT_WAIT_S = 30;

const FACILITY_TYPES = { 0: 'Baraj', 1: 'Kuyu' };

// The new API does not publish coordinates; these come from the retired one.
const DAM_COORDS = {
    'Tahtalı Barajı': ['38.157434', '27.122630'],
    'Balçova Barajı': ['38.372622', '27.037422'],
    'Ürkmez Barajı': ['38.097069', '26.957450'],
    'Gördes Barajı': ['38.760674', '28.065418'],
    'Alaçatı Kutlu Aktaş Barajı': ['38.288570', '26.413594']
};

// The new API lowercases chemical symbols ("Selenyum (se)", "Ph").
const PARAMETER_NAMES = new Map([
    'pH', 'Alüminyum (Al)', 'Arsenik (As)', 'Bakır (Cu)', 'Baryum (Ba)', 'Bor (B)', 'Civa (Hg)',
    'Çinko (Zn)', 'Demir (Fe)', 'Kadmiyum (Cd)', 'Koloni Sayımı (22oC)', 'Kurşun (Pb)', 'Mangan (Mn)',
    'Nikel (Ni)', 'Nitratlar ( NO3)', 'Nitrit ( NO2)', 'Polisiklik Aromatik Hidrokarbonlar (PAH)',
    'Selenyum (Se)', 'Sülfat (SO4 2 -)', 'T.Krom (Cr)'
].map(name => [name.toLowerCase(), name]));

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * GET a JSON document, retrying on network errors and non-2xx responses.
 * The status check matters: retired endpoints answer 410 with a JSON body.
 */
async function getJson(url, headers = {}, timeoutMs = TIMEOUT_MS) {
    let lastError;
    for (let attempt = 1; attempt <= RETRY_COUNT; attempt++) {
        let retryAfter = 0;
        try {
            const response = await fetch(url, {
                headers: { accept: 'application/json', ...headers },
                signal: AbortSignal.timeout(timeoutMs)
            });
            if (response.status === 429) {
                retryAfter = Number(response.headers.get('retry-after')) || RATE_LIMIT_WAIT_S;
            }
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return await response.json();
        } catch (error) {
            lastError = error;
            if (attempt < RETRY_COUNT) await sleep(1000 * (retryAfter || attempt));
        }
    }
    throw new Error(`${url}: ${lastError.message}`);
}

async function getIzsu(path, params = {}) {
    const query = new URLSearchParams(params).toString();
    const body = await getJson(`${API_BASE}/${path}${query ? `?${query}` : ''}`);
    if (!body || body.ok !== true) {
        throw new Error(`${path}: ${body?.errorMessage || 'unexpected response'}`);
    }
    return body;
}

/**
 * Read a JSON value embedded in a page of izsu.gov.tr. The weekly analyses and the
 * outages are published there but not in the open data API.
 * @param {string} page - Path below /bilgi-merkezi
 * @param {string} key - Property name of the value inside the page data
 * @param {RegExp} [emptyText] - Notice shown in place of the value when there are no records
 */
async function getFromSite(page, key, emptyText) {
    const response = await fetch(`${IZSU_SITE}/${page}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`${page}: HTTP ${response.status}`);
    const html = await response.text();

    // Next.js streams the page data as string chunks: self.__next_f.push([1,"..."])
    let text = '';
    for (const [, chunk] of html.matchAll(/self\.__next_f\.push\((\[.*?\])\)<\/script>/gs)) {
        const [, part] = JSON.parse(chunk);
        if (typeof part === 'string') text += part;
    }

    const start = text.indexOf(`"${key}":`);
    if (start === -1) {
        if (emptyText?.test(text)) return [];
        throw new Error(`${page}: "${key}" not found, the page may have changed`);
    }
    return JSON.parse(readJsonValue(text, start + key.length + 3));
}

/** Cut the object or array starting at the given position out of a longer text. */
function readJsonValue(text, start) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (inString) {
            if (ch === '\\') i++;
            else if (ch === '"') inString = false;
        } else if (ch === '"') inString = true;
        else if (ch === '[' || ch === '{') depth++;
        else if ((ch === ']' || ch === '}') && --depth === 0) return text.slice(start, i + 1);
    }
    throw new Error('Unterminated JSON value');
}

/** Map over items with a small concurrency limit, keeping order. */
async function mapLimit(items, fn, limit = CONCURRENCY) {
    const results = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const index = next++;
            results[index] = await fn(items[index]);
        }
    }));
    return results;
}

/** "Buca Ve Sarnıç Kuyuları" -> "Buca ve Sarnıç Kuyuları", as in the historical data. */
function cleanName(name) {
    return (name || '').trim().replace(/ Ve /g, ' ve ');
}

function cleanParameter(name) {
    const trimmed = (name || '').trim();
    return PARAMETER_NAMES.get(trimmed.toLowerCase()) || trimmed;
}

/** "ALİAĞA" -> "Aliağa" */
function titleCaseTr(text) {
    return (text || '').trim().toLocaleLowerCase('tr').replace(/(^|\s)(\S)/g, (m, space, ch) => space + ch.toLocaleUpperCase('tr'));
}

async function getFacilities() {
    const { data } = await getIzsu('DamWellFacility');
    if (!data?.length) throw new Error('DamWellFacility: empty list');
    return data.map(f => ({ ...f, name: cleanName(f.name) }));
}

/** Dams and wells shown on the site, in the old `barajvekuyular` shape. */
function toSources(facilities) {
    return facilities
        .filter(f => f.showWaterStatus && FACILITY_TYPES[f.damWellFacilityType])
        .map(f => ({
            Adi: f.name,
            Enlem: DAM_COORDS[f.name]?.[0] || null,
            Boylam: DAM_COORDS[f.name]?.[1] || null,
            TurAdi: FACILITY_TYPES[f.damWellFacilityType]
        }));
}

/** Daily dam records in the old `barajdurum` shape, limited to the dams shown on the site. */
function toDamStatus(records, facilities) {
    const dams = new Map(facilities
        .filter(f => f.showWaterStatus && f.damWellFacilityType === 0)
        .map(f => [f.id, f]));

    return records.filter(r => dams.has(r.damWellFacility.id)).map(r => {
        const dam = dams.get(r.damWellFacility.id);
        return {
            BarajKuyuAdi: dam.name,
            DurumTarihi: `${r.date}T00:00:00`,
            SuDurumu: r.waterStatus,
            DolulukOrani: r.occupancyRate,
            SuYuksekligi: r.waterLevel,
            TuketilebilirSuKapasitesi: Math.max(0, r.waterStatus - dam.minimumWaterCapacity),
            KullanılabilirGolSuHacmi: dam.usableWaterCapacity,
            MaksimumSuKapasitesi: dam.maximumWaterCapacity,
            MinimumSuKapasitesi: dam.minimumWaterCapacity,
            MaksimumSuYuksekligi: dam.maximumWaterLevel,
            MinimumSuYuksekligi: dam.minimumWaterLevel,
            Enlem: DAM_COORDS[dam.name]?.[0] || null,
            Boylam: DAM_COORDS[dam.name]?.[1] || null
        };
    });
}

/** Daily production in the old `gunluksuuretimi` shape, or null when the day has no records. */
async function getDailyProduction(facilities, date) {
    const { data } = await getIzsu('WaterProductionDaily', date ? { date } : {});
    if (!data?.length) return null;
    const types = new Map(facilities.map(f => [f.id, FACILITY_TYPES[f.damWellFacilityType]]));
    return {
        UretimTarihi: `${data[0].date}T00:00:00`,
        BarajKuyuUretimleri: data.map(r => ({
            TurAdi: types.get(r.damWellFacility.id) || '-',
            BarajKuyuAdi: cleanName(r.damWellFacility.name),
            UretimMiktari: Number(r.amount) || 0
        }))
    };
}

module.exports = {
    getJson,
    getIzsu,
    getFromSite,
    mapLimit,
    cleanName,
    cleanParameter,
    titleCaseTr,
    getFacilities,
    toSources,
    toDamStatus,
    getDailyProduction
};
