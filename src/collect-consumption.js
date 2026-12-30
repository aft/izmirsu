/**
 * Water Consumption Collection Script
 * Summarises the neighbourhood consumption records (about 2 MB a month) into
 * data/consumption.json: monthly totals by district and subscriber group, and
 * the neighbourhoods of the latest month.
 * Cem Baspinar - MIT License
 */

const fs = require('fs');
const path = require('path');
const izsu = require('./izsu-client');

const FILE = path.join(__dirname, '..', 'data', 'consumption.json');
const API = 'https://acikveriwapi.izmir.bel.tr/AcikVeriIzsu/yillik-mahalle-bazli-tuketim-oranlari';
const YEARS = 3; // calendar years, to compare the same month
const TIMEOUT_MS = 60000; // months nobody asked for recently are slow
const HOUSEHOLD = 'Konut';

const monthKey = (year, month) => `${year}-${String(month).padStart(2, '0')}`;

/** Sum [consumption in m3, subscribers read] per key. */
function sumBy(records, getKey) {
    const sums = {};
    for (const r of records) {
        const sum = sums[getKey(r)] = sums[getKey(r)] || [0, 0];
        sum[0] += r.tuketim;
        sum[1] += r.okunanabonesayisi;
    }
    for (const sum of Object.values(sums)) sum[0] = Math.round(sum[0]);
    return sums;
}

async function getRecords(key) {
    const [year, month] = key.split('-');
    const records = await izsu.getJson(`${API}/${year}/${month}`, {}, TIMEOUT_MS);
    // "Atiksu" rows bill the same water a second time, as waste water
    return records.filter(r => r.tur === 'Su');
}

function summariseMonth(records) {
    const districts = {};
    for (const name of new Set(records.map(r => r.ilce))) {
        districts[izsu.titleCaseTr(name)] = sumBy(records.filter(r => r.ilce === name), r => r.grup);
    }
    return districts;
}

function summariseNeighbourhoods(records) {
    const households = sumBy(records.filter(r => r.grup === HOUSEHOLD), r => `${r.ilce}|${r.mahalle}`);
    return Object.entries(sumBy(records, r => `${r.ilce}|${r.mahalle}`)).map(([key, [total]]) => {
        const [district, name] = key.split('|').map(izsu.titleCaseTr);
        const [household, subscribers] = households[key] || [0, 0];
        return { district, name, total, household, subscribers };
    });
}

async function collect() {
    const file = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { months: {} };

    // The current month is still being read, so the latest usable one is the month before
    const now = new Date();
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const keys = [];
    for (let year = last.getUTCFullYear() - YEARS + 1; year <= last.getUTCFullYear(); year++) {
        for (let month = 1; month <= 12; month++) keys.push(monthKey(year, month));
    }
    while (keys.at(-1) > monthKey(last.getUTCFullYear(), last.getUTCMonth() + 1)) keys.pop();

    // The last two months are fetched again, since late readings are still added to them
    const missing = keys.filter((key, i) => !file.months[key] || i >= keys.length - 2);

    let latest = null;
    await izsu.mapLimit(missing, async key => {
        const records = await getRecords(key);
        if (!records.length) return;
        file.months[key] = summariseMonth(records);
        if (!latest || key > latest.key) latest = { key, records };
    }, 2);

    if (latest) file.neighbourhoods = { month: latest.key, items: summariseNeighbourhoods(latest.records) };
    file.months = Object.fromEntries(keys.filter(key => file.months[key]).map(key => [key, file.months[key]]));
    file.lastUpdated = now.toISOString();
    fs.writeFileSync(FILE, JSON.stringify(file) + '\n');
    console.log(`Consumption: ${missing.length} months fetched, latest ${latest?.key}`);
}

collect().catch(err => {
    console.error('Consumption failed:', err.message);
    process.exit(1);
});
