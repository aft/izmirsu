/**
 * IZSU Consumption Module
 * Renders the billed water consumption (data/consumption.json)
 * Cem Baspinar - MIT License
 */

const Consumption = (function() {
    'use strict';

    const HOUSEHOLD = 'Konut';
    const MAX_ROWS = 50;
    // Averages of a few subscribers say nothing about a neighbourhood
    const MIN_SUBSCRIBERS = 50;

    let months = {};
    let neighbourhoods = null;

    /**
     * Load the consumption data and render the section
     */
    async function load() {
        const select = document.getElementById('consumptionDistrict');

        try {
            const response = await fetch('data/consumption.json');
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            ({ months, neighbourhoods } = await response.json());
        } catch (error) {
            console.warn('Could not load consumption data:', error);
            document.getElementById('consumptionStats').innerHTML =
                `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.sectionDataError')}</p></div>`;
            return;
        }

        const districts = Object.keys(months[getLatest()]).sort((a, b) => a.localeCompare(b, 'tr'));
        select.innerHTML = `<option value="">${I18n.t('consumption.allDistricts')}</option>` +
            districts.map(d => `<option value="${Utils.escapeHtml(d)}">${Utils.escapeHtml(d)}</option>`).join('');
        select.addEventListener('change', render);
        document.getElementById('consumptionMetric').addEventListener('change', renderDistrictChart);

        render();
    }

    function getLatest() {
        return Object.keys(months).pop();
    }

    function getDistrict() {
        return document.getElementById('consumptionDistrict').value;
    }

    /**
     * Sum a month as { group: [m3, subscribers] }, for one district or all
     */
    function getGroups(key, district) {
        const totals = {};
        Object.entries(months[key] || {}).forEach(([name, groups]) => {
            if (district && name !== district) return;
            Object.entries(groups).forEach(([group, [amount, subscribers]]) => {
                totals[group] = totals[group] || [0, 0];
                totals[group][0] += amount;
                totals[group][1] += subscribers;
            });
        });
        return totals;
    }

    function getTotal(key, district) {
        return Object.values(getGroups(key, district)).reduce((sum, [amount]) => sum + amount, 0);
    }

    /** Axis label: "20 milyon" rather than "20.00 milyon" */
    function formatTick(value) {
        return Utils.formatLargeNumber(value).replace(/\.0+ /, ' ');
    }

    /**
     * Get the average daily consumption of the latest 12 months. A whole year, because
     * consumption is almost half as high again in summer as in winter.
     * @returns {number|null} m3 per day, or null when the data is not available
     */
    function getDailyAverage() {
        const keys = Object.keys(months).slice(-12);
        if (keys.length < 12) return null;
        const days = keys.reduce((sum, key) => {
            const [year, month] = key.split('-').map(Number);
            return sum + new Date(year, month, 0).getDate();
        }, 0);
        return keys.reduce((sum, key) => sum + getTotal(key), 0) / days;
    }

    function getPerSubscriber(amount, subscribers) {
        return subscribers >= MIN_SUBSCRIBERS ? Math.round(amount / subscribers * 10) / 10 : null;
    }

    function formatMonth(key) {
        const [year, month] = key.split('-').map(Number);
        return `${I18n.t('time.months')[month - 1]} ${year}`;
    }

    function render() {
        document.getElementById('consumptionMonth').textContent = `${I18n.t('consumption.dataMonth')}: ${formatMonth(getLatest())}`;
        renderStats();
        renderMonthlyChart();
        renderGroupChart();
        renderDistrictChart();
        renderNeighbourhoods();
    }

    function renderStats() {
        const key = getLatest();
        const district = getDistrict();
        const [year, month] = key.split('-').map(Number);
        const total = getTotal(key, district);
        const lastYear = getTotal(`${year - 1}${key.slice(4)}`, district);
        const change = lastYear ? (total / lastYear - 1) * 100 : null;
        const household = getGroups(key, district)[HOUSEHOLD] || [0, 0];

        const tile = (label, value, unit) => `
            <div class="stat-mini">
                <div class="stat-mini-label">${label}</div>
                <div class="stat-mini-value">${value} <span class="stat-card-unit">${unit}</span></div>
            </div>
        `;
        document.getElementById('consumptionStats').innerHTML = [
            tile(I18n.t('consumption.total'), Utils.formatLargeNumber(total), 'm3'),
            tile(I18n.t('consumption.change'), change === null ? '-' : `${change > 0 ? '+' : ''}${Utils.formatNumber(Math.round(change * 10) / 10)}`, '%'),
            tile(I18n.t('consumption.daily'), Utils.formatLargeNumber(total / new Date(year, month, 0).getDate()), 'm3'),
            tile(I18n.t('consumption.perSubscriber'), Utils.formatNumber(getPerSubscriber(...household)), 'm3')
        ].join('');
    }

    /**
     * Compare the same months of each year: the latest year stands out
     */
    function renderMonthlyChart() {
        const district = getDistrict();
        const colors = Charts.getColors();
        const styles = [
            { color: colors.accent, width: 2.5 },
            { color: colors.textSecondary, width: 1.5 },
            { color: colors.textMuted, width: 1.5 }
        ];
        const years = [...new Set(Object.keys(months).map(key => key.slice(0, 4)))].sort().reverse();

        Charts.createChart('consumptionMonthlyChart', 'line', {
            labels: I18n.t('time.months'),
            datasets: years.map((year, i) => ({
                label: year,
                data: Array.from({ length: 12 }, (_, m) => {
                    const key = `${year}-${String(m + 1).padStart(2, '0')}`;
                    return months[key] ? getTotal(key, district) : null;
                }),
                borderColor: styles[i].color,
                backgroundColor: styles[i].color,
                borderWidth: styles[i].width,
                pointRadius: i === 0 ? 4 : 2,
                pointHoverRadius: 6
            }))
        }, {
            interaction: { mode: 'index', intersect: false },
            plugins: {
                tooltip: { callbacks: { label: item => `${item.dataset.label}: ${Utils.formatNumber(item.raw)} m3` } }
            },
            scales: { y: { beginAtZero: true, ticks: { callback: formatTick } } }
        });
    }

    /**
     * Draw ranked horizontal bars
     * @param {string} id - Canvas ID
     * @param {Array} rows - [label, value] pairs
     * @param {string} unit - Unit for the tooltip
     * @param {Array|string} color - Bar color(s)
     */
    function createBars(id, rows, unit, color) {
        Charts.createChart(id, 'bar', {
            labels: rows.map(([label]) => label),
            datasets: [{ data: rows.map(([, value]) => value), backgroundColor: color, borderRadius: 4, maxBarThickness: 16 }]
        }, {
            indexAxis: 'y',
            interaction: { mode: 'index', axis: 'y', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: item => `${Utils.formatNumber(item.raw)} ${unit}` } }
            },
            scales: {
                x: { beginAtZero: true, ticks: { maxRotation: 0, maxTicksLimit: window.innerWidth < 768 ? 4 : 9, callback: formatTick } },
                y: { ticks: { autoSkip: false }, grid: { display: false } }
            }
        });
    }

    function renderGroupChart() {
        const rows = Object.entries(getGroups(getLatest(), getDistrict()))
            .map(([group, [amount]]) => [I18n.t(`consumption.groups.${group}`), amount])
            .sort((a, b) => b[1] - a[1]);
        createBars('consumptionGroupChart', rows, 'm3', Charts.getColors().accent);
    }

    /**
     * Rank the districts; the selected one stands out
     */
    function renderDistrictChart() {
        const perSubscriber = document.getElementById('consumptionMetric').value === 'subscriber';
        const key = getLatest();
        const selected = getDistrict();
        const colors = Charts.getColors();

        const rows = Object.keys(months[key]).map(district => [
            district,
            perSubscriber ? getPerSubscriber(...(getGroups(key, district)[HOUSEHOLD] || [0, 0])) : getTotal(key, district)
        ]).sort((a, b) => b[1] - a[1]);

        createBars('consumptionDistrictChart', rows, 'm3',
            rows.map(([district]) => !selected || district === selected ? colors.accent : colors.textMuted));
    }

    function renderNeighbourhoods() {
        const container = document.getElementById('consumptionNeighbourhoods');
        const district = getDistrict();
        const items = neighbourhoods.items.filter(n => !district || n.district === district)
            .sort((a, b) => b.total - a.total);
        const shown = district ? items : items.slice(0, MAX_ROWS);

        const number = value => `<td class="text-right" data-value="${value ?? ''}">${Utils.formatNumber(value)}</td>`;
        const columns = ['outages.district', 'consumption.neighbourhood', 'consumption.totalShort', 'consumption.household',
            'consumption.subscribers', 'consumption.perSubscriber'];

        container.innerHTML = `
            <table class="data-table sortable-table" id="consumptionTable">
                <thead>
                    <tr>${columns.map((c, i) => `<th class="sortable${i > 1 ? ' text-right' : ''}" data-col="${i}">${I18n.t(c)}</th>`).join('')}</tr>
                </thead>
                <tbody>
                    ${shown.map(n => `
                        <tr>
                            <td>${Utils.escapeHtml(n.district)}</td>
                            <td>${Utils.escapeHtml(n.name)}</td>
                            ${number(n.total)}${number(n.household)}${number(n.subscribers)}${number(getPerSubscriber(n.household, n.subscribers))}
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
        document.getElementById('consumptionTableNote').textContent = district
            ? I18n.t('consumption.tableDistrict', { district, n: items.length })
            : I18n.t('consumption.tableAll', { n: MAX_ROWS, total: Utils.formatNumber(items.length) });

        UI.initSortableTable('consumptionTable');
    }

    return {
        load,
        getDailyAverage
    };
})();

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Consumption;
}
