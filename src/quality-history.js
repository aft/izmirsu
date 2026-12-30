/**
 * IZSU Quality History Module
 * Charts the dam water analyses since 2009 (data/quality-history.json)
 * Cem Baspinar - MIT License
 */

const QualityHistory = (function() {
    'use strict';

    const DEFAULT_PARAMETER = 'Arsenik (As)';
    const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;

    // Metals were first published in mg/lt under a µg/lt label: in every dam the values jump
    // a thousandfold at these dates. Older values would look far below the limit, so skip them.
    const UNIT_VALID_SINCE = {
        'Alüminyum (Al)': '2010-01-01',
        'Antimon ( Sb)': '2010-01-01',
        'Arsenik (As)': '2010-01-01',
        'Demir (Fe)': '2010-01-01',
        'Kadmiyum (Cd)': '2010-01-01',
        'Kurşun (Pb)': '2010-01-01',
        'Mangan (Mn)': '2010-01-01',
        'Nikel (Ni)': '2010-01-01',
        'Selenyum (Se)': '2010-01-01',
        'T.Krom (Cr)': '2010-01-01',
        'Baryum (Ba)': '2020-01-01',
        'Çinko (Zn)': '2020-01-01'
    };

    // Values this many times the usual one get a warning: they are often unit or typing errors
    const OUTLIER_RATIO = 100;

    let history = null;

    /**
     * Load the history and draw the chart
     */
    async function load() {
        const damSelect = document.getElementById('historyDam');
        const parameterSelect = document.getElementById('historyParameter');

        try {
            const response = await fetch('data/quality-history.json');
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            history = await response.json();
        } catch (error) {
            console.warn('Could not load quality history:', error);
            document.getElementById('historyNote').textContent = I18n.t('errors.sectionDataError');
            return;
        }

        damSelect.innerHTML = Object.keys(history.dams)
            .map(name => `<option value="${Utils.escapeHtml(name)}">${Utils.escapeHtml(name)}</option>`).join('');
        damSelect.addEventListener('change', () => {
            renderParameters();
            render();
        });
        parameterSelect.addEventListener('change', render);

        renderParameters();
        render();
    }

    /**
     * Get the measurements of a parameter, treated and raw water side by side
     */
    function getRows(damName, parameter) {
        const { dates, values } = history.dams[damName];
        const read = text => ({ text, ...Quality.parseValue(text) });
        return dates.map((date, i) => ({
            date,
            time: Date.parse(date),
            treated: read(values[parameter].treated[i]),
            raw: read(values[parameter].raw[i])
        })).filter(row => (row.treated.number !== undefined || row.raw.number !== undefined) &&
            row.date >= (UNIT_VALID_SINCE[parameter] || ''));
    }

    /**
     * List the parameters measured in the selected dam, keeping the selection when possible
     */
    function renderParameters() {
        const select = document.getElementById('historyParameter');
        const damName = document.getElementById('historyDam').value;
        const names = Object.keys(history.dams[damName].values)
            .filter(name => getRows(damName, name).some(row => row.treated.number !== undefined))
            .sort((a, b) => Utils.translateParam(a).localeCompare(Utils.translateParam(b), 'tr'));
        const current = [select.value, DEFAULT_PARAMETER, names[0]].find(name => names.includes(name));

        select.innerHTML = names.map(name =>
            `<option value="${Utils.escapeHtml(name)}"${name === current ? ' selected' : ''}>${Utils.escapeHtml(Utils.translateParam(name))}</option>`).join('');
    }

    /**
     * Draw the selected parameter
     */
    function render() {
        const name = document.getElementById('historyParameter').value;
        const { unit, standard } = history.parameters[name];
        const limit = Quality.parseLimit(standard);
        const unitLabel = Utils.translateUnit(unit === '-' ? '' : unit);

        const rows = getRows(document.getElementById('historyDam').value, name);

        const colors = Charts.getColors();
        const measurements = (label, key, color, width, radius) => ({
            label,
            data: rows.map(row => ({ x: row.time, y: row[key].number ?? null })),
            texts: rows.map(row => row[key].text),
            borderColor: color,
            borderWidth: width,
            pointRadius: radius,
            pointHoverRadius: radius + 2,
            pointBorderColor: color,
            // Hollow: below what the laboratory can measure
            pointBackgroundColor: rows.map(row => row[key].below ? 'transparent' : color),
            backgroundColor: color,
            spanGaps: true
        });
        const limitLine = (label, value) => ({
            label,
            data: rows.map(row => ({ x: row.time, y: value })),
            borderColor: colors.textPrimary,
            backgroundColor: colors.textPrimary,
            borderWidth: 1.5,
            borderDash: [6, 4],
            pointStyle: 'line',
            pointRadius: 0,
            pointHoverRadius: 0
        });

        const datasets = [measurements(I18n.t('quality.treatedWater'), 'treated', colors.accent, 2, 3)];
        if (rows.some(row => row.raw.number !== undefined)) {
            datasets.push(measurements(I18n.t('quality.rawWater'), 'raw', colors.textSecondary, 1, 2));
        }
        if (limit) {
            datasets.push(limitLine(limit.min === undefined ? I18n.t('quality.limit') : I18n.t('quality.upperLimit'), limit.max));
            if (limit.min !== undefined) datasets.push(limitLine(I18n.t('quality.lowerLimit'), limit.min));
        }

        const span = rows[rows.length - 1].time - rows[0].time;
        Charts.createChart('qualityHistoryChart', 'line', { datasets }, {
            interaction: { mode: 'index', intersect: false },
            plugins: {
                // Let the limit show as a line in the legend
                legend: { labels: { pointStyle: null } },
                tooltip: {
                    filter: item => item.dataset.texts !== undefined,
                    callbacks: {
                        title: items => items.length ? Utils.formatDate(rows[items[0].dataIndex].date) : '',
                        label: item => `${item.dataset.label}: ${Utils.translateValue(item.dataset.texts[item.dataIndex])} ${unitLabel}`.trim()
                    }
                }
            },
            scales: {
                x: {
                    type: 'linear',
                    min: rows[0].time,
                    max: rows[rows.length - 1].time,
                    afterBuildTicks: axis => { axis.ticks = getTimeTicks(rows[0].time, rows[rows.length - 1].time); },
                    ticks: {
                        maxRotation: 0,
                        callback: value => {
                            const date = new Date(value);
                            return span > 3 * YEAR_MS
                                ? String(date.getUTCFullYear())
                                : `${I18n.t('time.months')[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
                        }
                    }
                },
                y: {
                    beginAtZero: limit?.min === undefined,
                    title: { display: Boolean(unitLabel), text: unitLabel, color: colors.textSecondary }
                }
            }
        });

        renderNote(rows, standard, limit, unitLabel);
        renderWarnings(rows, name);
    }

    /**
     * Get axis ticks at the start of each year, or of each quarter for a short history
     */
    function getTimeTicks(from, to) {
        const step = to - from > 3 * YEAR_MS ? 12 : 3;
        const ticks = [];
        for (let month = 0; ; month += step) {
            const value = Date.UTC(new Date(from).getUTCFullYear(), month, 1);
            if (value > to) return ticks;
            if (value >= from) ticks.push({ value });
        }
    }

    /**
     * Summarise the treated water in words below the chart
     */
    function renderNote(rows, standard, limit, unitLabel) {
        const treated = rows.filter(row => row.treated.number !== undefined);
        const describe = row => `${Utils.translateValue(row.treated.text)} (${Utils.formatDate(row.date)})`;
        const items = [];

        items.push([I18n.t('quality.limit'), limit ? `${Quality.formatLimit(standard)} ${unitLabel}` : I18n.t('quality.noLimit')]);
        if (treated.length) {
            const highest = treated.reduce((max, row) => row.treated.number > max.treated.number ? row : max);
            items.push([I18n.t('quality.measurements'), treated.length]);
            items.push([I18n.t('quality.latest'), describe(treated[treated.length - 1])]);
            items.push([I18n.t('quality.highest'), describe(highest)]);
            if (limit) {
                items.push([I18n.t('quality.overLimit'),
                    treated.filter(row => Quality.evaluate(row.treated.text, standard) === 'danger').length]);
            }
        }

        document.getElementById('historyNote').innerHTML = items
            .map(([label, value]) => `<span>${label}: <strong>${Utils.escapeHtml(String(value))}</strong></span>`).join('');
    }

    /**
     * Point out values that are left out or probably wrong
     */
    function renderWarnings(rows, name) {
        const warnings = [];
        if (UNIT_VALID_SINCE[name]) {
            warnings.push(I18n.t('quality.unitNote', { year: UNIT_VALID_SINCE[name].slice(0, 4) }));
        }

        const measured = rows.filter(row => row.treated.number > 0);
        const sorted = measured.map(row => row.treated.number).sort((a, b) => a - b);
        const usual = sorted[Math.floor(sorted.length / 2)];
        const outliers = measured.filter(row => !row.treated.below && row.treated.number > usual * OUTLIER_RATIO);
        if (outliers.length) {
            warnings.push(I18n.t('quality.outlierNote', {
                ratio: OUTLIER_RATIO,
                dates: outliers.map(row => Utils.formatDate(row.date)).join(', ')
            }));
        }

        document.getElementById('historyWarnings').innerHTML = warnings.map(w => `<p>${Utils.escapeHtml(w)}</p>`).join('');
    }

    return {
        load
    };
})();

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = QualityHistory;
}
