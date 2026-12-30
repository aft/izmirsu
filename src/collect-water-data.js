/**
 * Monthly Water Data Collection Script
 * Rebuilds data/history.json with the dam levels on the first recorded day
 * of each of the last 24 months. The API serves past days too, so a missed
 * run leaves no gap: the next one fills it in.
 * Cem Baspinar - MIT License
 */

const fs = require('fs');
const path = require('path');
const izsu = require('./izsu-client');

const HISTORY_FILE = path.join(__dirname, '..', 'data', 'history.json');
const MONTHS = 24;

async function collectData() {
    const now = new Date();
    const firstMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - MONTHS + 1, 1));
    const from = firstMonth.toISOString().slice(0, 10);

    const facilities = await izsu.getFacilities();
    const byDate = new Map();
    for (let year = firstMonth.getUTCFullYear(); year <= now.getUTCFullYear(); year++) {
        const { data } = await izsu.getIzsu('DamWaterStatus', { year });
        for (const dam of izsu.toDamStatus(data || [], facilities)) {
            const date = dam.DurumTarihi.slice(0, 10);
            if (date < from) continue;
            if (!byDate.has(date)) byDate.set(date, []);
            byDate.get(date).push(dam);
        }
    }

    const firstDays = new Map();
    for (const date of [...byDate.keys()].sort()) {
        const month = date.slice(0, 7);
        if (!firstDays.has(month)) firstDays.set(month, date);
    }
    if (!firstDays.size) throw new Error('No dam records found');

    const dates = [...firstDays.values()].reverse(); // newest first
    const entries = await izsu.mapLimit(dates, async date =>
        createEntry(date, byDate.get(date), await izsu.getDailyProduction(facilities, date))
    );

    fs.writeFileSync(HISTORY_FILE, JSON.stringify({
        entries,
        lastUpdated: now.toISOString(),
        note: 'This file is updated by GitHub Actions (collect-water-data.yml).'
    }, null, 2) + '\n');
    console.log(`History updated with ${entries.length} entries (${dates.at(-1)} - ${dates[0]})`);
}

function createEntry(date, damStatus, dailyProduction) {
    const dams = damStatus.map(dam => ({
        name: dam.BarajKuyuAdi,
        fillRate: dam.DolulukOrani,
        currentVolume: dam.SuDurumu,
        maxCapacity: dam.MaksimumSuKapasitesi,
        minCapacity: dam.MinimumSuKapasitesi
    }));

    const totalCurrent = dams.reduce((sum, d) => sum + (d.currentVolume || 0), 0);
    const totalMax = dams.reduce((sum, d) => sum + (d.maxCapacity || 0), 0);
    const totalMin = dams.reduce((sum, d) => sum + (d.minCapacity || 0), 0);
    const avgFillRate = dams.reduce((sum, d) => sum + (d.fillRate || 0), 0) / dams.length;

    return {
        date,
        summary: {
            totalCurrentVolume: totalCurrent,
            totalMaxCapacity: totalMax,
            totalMinCapacity: totalMin,
            usableWater: totalCurrent - totalMin,
            usableCapacity: totalMax - totalMin,
            averageFillRate: Math.round(avgFillRate * 10) / 10
        },
        dams,
        production: dailyProduction && {
            date: dailyProduction.UretimTarihi,
            total: dailyProduction.BarajKuyuUretimleri.reduce((sum, p) => sum + p.UretimMiktari, 0),
            sources: dailyProduction.BarajKuyuUretimleri.map(p => ({
                name: p.BarajKuyuAdi,
                amount: p.UretimMiktari
            }))
        }
    };
}

collectData()
    .then(() => console.log('Data collection complete'))
    .catch(err => {
        console.error('Data collection failed:', err.message);
        process.exit(1);
    });
