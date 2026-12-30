/**
 * IZSU Data Fetcher
 * Builds izsu-data.json (the only file the site reads its data from) and
 * writes it to the gist. Run hourly by GitHub Actions.
 *
 * Local dry run, without touching the gist:
 *   node src/fetch-izsu-data.js --previous old.json --out new.json
 *
 * Cem Baspinar - MIT License
 */

const fs = require('fs');
const izsu = require('./izsu-client');

const GIST_FILE = 'izsu-data.json';
const PRODUCTION_START_YEAR = 2009;
const DAY_MS = 24 * 60 * 60 * 1000;
// Recent days are fetched again on every run, since IZSU may still correct them.
const REFETCH_DAYS = 3;
// Several computers start this every hour as each other's backup. Younger data is left alone.
// Clearly below an hour: a run that starts a few seconds early must not be skipped.
const MIN_AGE_MS = 45 * 60 * 1000;
// The weekly analyses are a large page that changes once a week.
const WEEKLY_REFETCH_MS = 12 * 60 * 60 * 1000;

const monthNumber = (year, month) => year * 12 + month - 1;

// --- Gist -------------------------------------------------------------------

function gistHeaders() {
    return {
        authorization: `token ${process.env.GIST_TOKEN}`,
        accept: 'application/vnd.github+json',
        'user-agent': 'IZSU-Fetcher'
    };
}

/**
 * Read the data published by the previous run. It holds history that no API
 * serves any more, so a failure here must stop the run instead of losing it.
 */
async function readGist() {
    const gist = await izsu.getJson(`https://api.github.com/gists/${process.env.GIST_ID}`, gistHeaders());
    const file = gist.files?.[GIST_FILE];
    if (!file) return {};
    // The gist API cuts file contents off at 1 MB; raw_url always has all of it.
    return file.truncated ? izsu.getJson(file.raw_url) : JSON.parse(file.content);
}

async function writeGist(data) {
    const response = await fetch(`https://api.github.com/gists/${process.env.GIST_ID}`, {
        method: 'PATCH',
        headers: { ...gistHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(data) } } })
    });
    if (!response.ok) throw new Error(`Gist update failed: HTTP ${response.status}`);
}

// --- Production ---------------------------------------------------------------

/** Official monthly totals. Months that were published before are only refreshed for the last two years. */
async function getMonthlyProduction(previous) {
    const currentYear = new Date().getFullYear();
    const archived = (previous || []).filter(r => !r._days);
    const archivedYears = new Set(archived.map(r => r.Yil));

    const years = [];
    for (let year = PRODUCTION_START_YEAR; year <= currentYear; year++) {
        if (year >= currentYear - 1 || !archivedYears.has(year)) years.push(year);
    }

    const fetched = (await izsu.mapLimit(years, async year =>
        (await izsu.getIzsu('WaterProductionMonthly', { year })).data || []
    )).flat().map(r => ({
        UretimKaynagi: izsu.cleanName(r.damWellFacility.name),
        UretimMiktari: Number(r.amount) || 0,
        Yil: r.year,
        Ay: r.month
    }));
    if (!fetched.length) throw new Error('WaterProductionMonthly: no records');

    // The new API has no production history for Urkmez, Alacati and Odemis: keep the archived records.
    const merged = new Map();
    for (const r of [...archived, ...fetched]) merged.set(`${r.UretimKaynagi}|${r.Yil}|${r.Ay}`, r);
    return [...merged.values()].sort((a, b) => monthNumber(a.Yil, a.Ay) - monthNumber(b.Yil, b.Ay));
}

/**
 * Daily production of the months that have no official total yet.
 * Returns { "2026-12": { "2026-12-01": { "Tahtalı Barajı": 123, ... }, ... } }
 */
async function getPendingDays(facilities, official, latestDaily, previous) {
    const lastOfficial = Math.max(...official.map(r => monthNumber(r.Yil, r.Ay)));
    const firstDay = Date.UTC(Math.floor(lastOfficial / 12), (lastOfficial % 12) + 1, 1);
    const lastDay = Date.parse(`${latestDaily.UretimTarihi.slice(0, 10)}T00:00:00Z`);

    const pending = {};
    const missing = [];
    for (let time = firstDay; time <= lastDay; time += DAY_MS) {
        const date = new Date(time).toISOString().slice(0, 10);
        const month = date.slice(0, 7);
        pending[month] = pending[month] || {};
        const known = previous?.[month]?.[date];
        if (known && lastDay - time >= REFETCH_DAYS * DAY_MS) pending[month][date] = known;
        else missing.push(date);
    }

    await izsu.mapLimit(missing, async date => {
        const day = await izsu.getDailyProduction(facilities, date);
        if (!day) return;
        pending[date.slice(0, 7)][date] = Object.fromEntries(
            day.BarajKuyuUretimleri.map(p => [p.BarajKuyuAdi, p.UretimMiktari])
        );
    });
    return pending;
}

/** Sum the pending days into monthly records. _days marks them as not official. */
function toPartialMonths(pending) {
    return Object.entries(pending).flatMap(([monthKey, days]) => {
        const [year, month] = monthKey.split('-').map(Number);
        const totals = {};
        for (const day of Object.values(days)) {
            for (const [name, amount] of Object.entries(day)) totals[name] = (totals[name] || 0) + amount;
        }
        return Object.entries(totals).map(([name, amount]) => ({
            UretimKaynagi: name,
            UretimMiktari: Math.round(amount),
            Yil: year,
            Ay: month,
            _days: Object.keys(days).length,
            _daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate()
        }));
    });
}

// --- Water quality --------------------------------------------------------------

/** Latest report of every dam, in the old `barajsukaliteraporlari` shape. */
async function getDamQuality(facilities, previous) {
    const reports = await izsu.mapLimit(facilities.filter(f => f.showAnalysisStatus), async facility => {
        const { data } = await izsu.getIzsu('WaterQualityAnalysisReport/WithTypeList', { damFellFacilityId: facility.id });
        return {
            BarajAdi: facility.name,
            Tarih: `${data.analysisDate}T00:00:00`,
            Analizler: data.types.map(type => ({
                AnalizTipAdi: izsu.cleanName(type.waterQualityAnalysisType.name),
                AnalizElemanlari: type.parameters.map(p => ({
                    ParametreAdi: izsu.cleanParameter(p.waterQualityAnalysisParameter.name),
                    Standart: p.standart,
                    Birim: p.unit,
                    IslenmisSu: p.treatedWater,
                    IslenmemisSu: p.rawWater,
                    Regulasyon: p.regulasyon
                }))
            }))
        };
    });

    // Dams whose reports are no longer listed keep their last (dated) report.
    const names = new Set(reports.map(r => r.BarajAdi));
    const archived = (previous?.BarajAnalizleri || []).filter(r => !names.has(r.BarajAdi));
    archived.flatMap(r => r.Analizler).flatMap(a => a.AnalizElemanlari).forEach(e => { e.ParametreAdi = e.ParametreAdi.trim(); });
    return { BarajAnalizleri: [...reports, ...archived] };
}

/** Latest drinking water analysis of every point, in the old `cevreilcesuanalizleri` shape. */
async function getDistrictAnalysis(previous) {
    const known = new Map((Array.isArray(previous) ? previous : [])
        .flatMap(d => d.Noktalar || [])
        .filter(p => p.NoktaId)
        .map(p => [`${p.NoktaId}|${p.AnalizTarihi}`, p]));

    const { data: points } = await izsu.getIzsu('Analysis/DistrictPointList');
    const analysed = points.filter(p => p.analysisDateList?.length);
    if (!analysed.length) throw new Error('DistrictPointList: no analysed points');

    const results = await izsu.mapLimit(analysed, async point => {
        const latest = `${[...point.analysisDateList].sort().pop()}T00:00:00`;
        const existing = known.get(`${point.pointId}|${latest}`);
        if (existing) return existing;

        const { date, data } = await izsu.getIzsu('Analysis/AnalysisDistrictResult', { pointId: point.pointId });
        const measurements = (data || []).flatMap(group => group.results || []);
        return {
            NoktaId: point.pointId,
            NoktaKodu: measurements[0]?.pointCode,
            Adres: point.address,
            AnalizTarihi: `${date}T00:00:00`,
            NoktaAnalizleri: measurements.map(m => ({
                ParametreAdi: m.parameterName,
                Standart: m.parameterStandard,
                ParametreDegeri: m.measurement,
                Birim: m.parameterUnit
            }))
        };
    });

    const districts = new Map();
    analysed.forEach((point, i) => {
        if (!results[i].NoktaAnalizleri.length) return;
        const name = izsu.titleCaseTr(point.name);
        if (!districts.has(name)) {
            districts.set(name, { IlceAdi: name, IlceKodu: Number(point.districtCode), AnalizTarihi: null, Noktalar: [] });
        }
        const district = districts.get(name);
        district.Noktalar.push(results[i]);
        if (!district.AnalizTarihi || results[i].AnalizTarihi > district.AnalizTarihi) {
            district.AnalizTarihi = results[i].AnalizTarihi;
        }
    });
    return [...districts.values()].sort((a, b) => a.IlceAdi.localeCompare(b.IlceAdi, 'tr'));
}

/** Latest analysis of every point in the central districts, in the old `haftaliksuanalizleri` shape. */
async function getWeeklyAnalysis(previous) {
    if (Date.now() - Date.parse(previous?.AlinmaTarihi) < WEEKLY_REFETCH_MS) return previous;

    const { data: points } = await izsu.getFromSite('analiz-sonuclari/haftalik-analiz-sonuclari', 'initialData');
    if (!points?.length) throw new Error('no points');
    return {
        AlinmaTarihi: new Date().toISOString(),
        TumAnalizler: points.filter(p => p.results?.length).map(p => ({
            NoktaTanimi: p.pointName,
            Enlem: p.latitude,
            Boylam: p.longitude,
            analizSonuclari: p.results.map(r => ({
                ParametreAdi: r.parameterName,
                Standart: r.parameterStandard,
                ParametreDegeri: r.measurement,
                Birim: r.parameterUnit,
                SonucTarihi: `${r.date}T00:00:00`
            }))
        }))
    };
}

// --- Other sources ----------------------------------------------------------------

/** Current faults and planned maintenance, in the old `arizakaynaklisukesintileri` shape. */
async function getOutages() {
    const page = 'ariza-ve-bakim-bilgisi-sorgulama';
    const faults = await izsu.getFromSite(page, 'waterOutageData', /Arıza[^"]*bulunmamaktadır/i);
    // Without planned maintenance the page has "Bakım bilgisi bulunmamaktadır." instead of the data
    const planned = await optional('Planned outages', [],
        () => izsu.getFromSite(page, 'plannedWaterOutageData', /Bakım bilgisi bulunmamaktadır/i));
    return [
        ...faults.map(o => ({
            IlceAdi: o.ilceAdi,
            Mahalleler: o.mahalleler,
            Tip: o.tip,
            Birim: o.birim,
            Aciklama: o.aciklama,
            KesintiSuresi: o.kesintiSuresi,
            KesintiTarihi: o.kesintiTarihi,
            ArizaGiderilmeTarihi: o.arizaGiderilmeTarihi
        })),
        ...planned.map(o => ({
            IlceAdi: o.district?.name,
            Mahalleler: o.neighborhoodNames,
            Tip: o.name,
            Aciklama: o.shortDescription,
            KesintiTarihi: o.outageStartDate,
            ArizaGiderilmeTarihi: o.outageEndDate,
            Planli: true
        }))
    ];
}

/** Run a non-essential step. On failure log it and use the fallback instead. */
async function optional(name, fallback, step) {
    try {
        return await step();
    } catch (error) {
        console.log(`::warning::${name}: ${error.message}`);
        return fallback;
    }
}

// --- Main ---------------------------------------------------------------------------

async function build(previous) {
    const old = previous.endpoints || {};

    // Essential data: any failure here aborts the run, and the published data stays as it is.
    const facilities = await izsu.getFacilities();
    const damStatus = izsu.toDamStatus((await izsu.getIzsu('DamWaterStatus')).data || [], facilities);
    if (!damStatus.length) throw new Error('DamWaterStatus: no records');
    const daily = await izsu.getDailyProduction(facilities);
    if (!daily) throw new Error('WaterProductionDaily: no records');
    const official = await getMonthlyProduction(old.suuretiminindagilimi);
    const pending = await getPendingDays(facilities, official, daily, previous.aggregatedMonthly);

    return {
        timestamp: new Date().toISOString(),
        endpoints: {
            barajdurum: damStatus,
            barajvekuyular: izsu.toSources(facilities),
            gunluksuuretimi: daily,
            // Old outages must not be shown as current ones, so there is no fallback to previous data.
            arizakaynaklisukesintileri: await optional('Outages', { error: 'Source unavailable' }, getOutages),
            haftaliksuanalizleri: await optional('Weekly analysis', old.haftaliksuanalizleri || { TumAnalizler: [] },
                () => getWeeklyAnalysis(old.haftaliksuanalizleri)),
            cevreilcesuanalizleri: await optional('District analysis', old.cevreilcesuanalizleri || [],
                () => getDistrictAnalysis(old.cevreilcesuanalizleri)),
            barajsukaliteraporlari: await optional('Dam quality', old.barajsukaliteraporlari || { BarajAnalizleri: [] },
                () => getDamQuality(facilities, old.barajsukaliteraporlari)),
            suuretiminindagilimi: [...official, ...toPartialMonths(pending)]
        },
        aggregatedMonthly: pending
    };
}

function getArg(name) {
    const index = process.argv.indexOf(name);
    return index === -1 ? null : process.argv[index + 1];
}

async function main() {
    const out = getArg('--out');
    const previousFile = getArg('--previous');
    if (!out && !(process.env.GIST_ID && process.env.GIST_TOKEN)) {
        throw new Error('GIST_ID and GIST_TOKEN are required (or use --out for a dry run)');
    }

    const previous = previousFile ? JSON.parse(fs.readFileSync(previousFile, 'utf8')) : out ? {} : await readGist();
    const age = Date.now() - Date.parse(previous.timestamp);
    if (!out && process.env.FORCE !== 'true' && age < MIN_AGE_MS) {
        console.log(`Skipped: the data is only ${Math.round(age / 60000)} minutes old`);
        return;
    }

    const data = await build(previous);

    const last = data.endpoints.suuretiminindagilimi.at(-1);
    console.log(`Dams: ${data.endpoints.barajdurum[0].DurumTarihi.slice(0, 10)}, ` +
        `daily production: ${data.endpoints.gunluksuuretimi.UretimTarihi.slice(0, 10)}, ` +
        `monthly production: ${last.Yil}-${last.Ay}${last._days ? ` (${last._days} days)` : ''}`);

    if (out) {
        fs.writeFileSync(out, JSON.stringify(data));
        console.log(`Written to ${out}`);
    } else {
        await writeGist(data);
        console.log('Gist updated');
    }
}

main().catch(error => {
    console.error('Data fetch failed:', error.message);
    process.exit(1);
});
