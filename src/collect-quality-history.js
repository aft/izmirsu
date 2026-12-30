/**
 * Dam Water Quality History Collection Script
 * Adds the analysis reports missing from data/quality-history.json.
 * Values stay as published ("<0,15", "Uygun"); the site parses them.
 * Cem Baspinar - MIT License
 */

const fs = require('fs');
const path = require('path');
const izsu = require('./izsu-client');

const FILE = path.join(__dirname, '..', 'data', 'quality-history.json');
const REPORT = 'WaterQualityAnalysisReport';

/**
 * File layout, columnar to keep it small. Every list is as long as `dates`:
 * { parameters: { pH: { unit, standard } },
 *   dams: { "Tahtalı Barajı": { dates: [...], values: { pH: { treated: [...], raw: [...] } } } } }
 */
function pack(reports) {
    const dates = Object.keys(reports).sort();
    const names = new Set(dates.flatMap(date => Object.keys(reports[date])));
    const values = {};
    for (const name of names) {
        const [treated, raw] = [0, 1].map(i => dates.map(date => reports[date][name]?.[i] || ''));
        // Skip substances that were never measurable in this dam
        if (treated.some(v => /\d/.test(v))) values[name] = { treated, raw };
    }
    return { dates, values };
}

function unpack({ dates, values }) {
    return Object.fromEntries(dates.map((date, i) => [date, Object.fromEntries(
        Object.entries(values).map(([name, { treated, raw }]) => [name, [treated[i], raw[i]]])
    )]));
}

async function collect() {
    const history = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { parameters: {}, dams: {} };
    const facilities = (await izsu.getFacilities()).filter(f => f.showAnalysisStatus);

    let added = 0;
    for (const facility of facilities) {
        const reports = history.dams[facility.name] ? unpack(history.dams[facility.name]) : {};
        const { data: dates } = await izsu.getIzsu(`${REPORT}/AnalysisDateList`, { damFellFacilityId: facility.id });

        await izsu.mapLimit(dates.filter(date => !reports[date]), async analysisDate => {
            const { data } = await izsu.getIzsu(`${REPORT}/WithTypeList`, { damFellFacilityId: facility.id, analysisDate });
            reports[analysisDate] = {};
            for (const p of data.types.flatMap(type => type.parameters)) {
                const name = izsu.cleanParameter(p.waterQualityAnalysisParameter.name);
                const [treated, raw, unit, standard] = [p.treatedWater, p.rawWater, p.unit, p.standart].map(v => (v ?? '').trim());
                reports[analysisDate][name] = [treated, raw];
                history.parameters[name] = { unit, standard };
            }
            added++;
        });

        // Saved after every dam, so an interrupted run continues where it stopped
        history.dams[facility.name] = pack(reports);
        history.lastUpdated = new Date().toISOString();
        fs.writeFileSync(FILE, JSON.stringify(history) + '\n');
    }
    console.log(`Quality history: ${added} reports added`);
}

collect().catch(err => {
    console.error('Quality history failed:', err.message);
    process.exit(1);
});
