/**
 * IZSU Water Quality Module
 * Compares analysis values with the limit published next to them
 * Cem Baspinar - MIT License
 */

const Quality = (function() {
    'use strict';

    // Above this share of the limit a value is shown as "close to the limit"
    const WARNING_RATIO = 0.8;

    const NUMBER = '\\d+(?:[.,]\\d+)?';
    // "0,578", "<0.06", ">240", "7,1 (25 °C)"
    const VALUE_PATTERN = new RegExp(`^([<>]?)\\s*(${NUMBER})(?:\\s*\\(.*\\))?$`);
    // "6,5-9,5", "6,5<=pH<=9,5"
    const RANGE_PATTERN = new RegExp(`^(${NUMBER})\\s*(?:-|<=\\s*pH\\s*<=)\\s*(${NUMBER})$`, 'i');

    function toNumber(text) {
        return parseFloat(text.replace(',', '.'));
    }

    /**
     * Read a published value
     * @param {*} value - Value as published, for example "<0,15" or "Saptanamadı"
     * @returns {{number: number, below: boolean, above: boolean}|null} null when it is not a measurement
     */
    function parseValue(value) {
        const text = String(value ?? '').trim();
        const match = text.match(VALUE_PATTERN);
        if (match) return { number: toNumber(match[2]), below: match[1] === '<', above: match[1] === '>' };
        // "Saptanamadı" (also misspelled) and "spt": not detected
        if (/^(spt$|sapta)/i.test(text)) return { number: 0, below: true, above: false };
        return null;
    }

    /**
     * Read a published limit
     * @param {*} standard - Limit as published, for example "0,5" or "6,5-9,5"
     * @returns {{min: number|undefined, max: number}|null} null when there is no numeric limit
     */
    function parseLimit(standard) {
        const text = String(standard ?? '').trim();
        const range = text.match(RANGE_PATTERN);
        if (range) return { min: toNumber(range[1]), max: toNumber(range[2]) };
        return new RegExp(`^${NUMBER}$`).test(text) ? { min: undefined, max: toNumber(text) } : null;
    }

    /**
     * Write a limit for display: "6,5<=pH<=9,5" becomes "6,5 - 9,5"
     */
    function formatLimit(standard) {
        const range = String(standard).trim().match(RANGE_PATTERN);
        return range ? `${range[1]} - ${range[2]}` : String(standard).trim();
    }

    /**
     * Compare a value with its limit
     * @param {*} value - Value as published
     * @param {*} standard - Limit as published
     * @returns {string} 'good', 'warning', 'danger' or 'unknown' (no limit, or not measured)
     */
    function evaluate(value, standard) {
        const text = String(value ?? '').trim().toLocaleLowerCase('tr');
        if (/^uygun de[gğ]il/.test(text)) return 'danger';
        if (text === 'uygun') return 'good';

        const limit = parseLimit(standard);
        const parsed = parseValue(value);
        if (!limit || !parsed) return 'unknown';

        const { number, below, above } = parsed;
        if (below) return number <= limit.max ? 'good' : 'unknown';
        if (number > limit.max || (above && number >= limit.max)) return 'danger';
        if (limit.min !== undefined) return number < limit.min ? 'danger' : 'good';
        return number > limit.max * WARNING_RATIO ? 'warning' : 'good';
    }

    /**
     * Get the CSS class of a value
     * @returns {string} CSS class name
     */
    function getValueClass(value, standard) {
        const level = evaluate(value, standard);
        return level === 'unknown' ? 'value-normal' : `value-${level}`;
    }

    /**
     * Summarise the analyses of one point
     * @param {Array} analyses - Items with ParametreDegeri and Standart
     * @returns {{good: number, warning: number, danger: number, unknown: number, level: string}} Counts and the worst level
     */
    function summarise(analyses) {
        const summary = { good: 0, warning: 0, danger: 0, unknown: 0 };
        (analyses || []).forEach(a => summary[evaluate(a.ParametreDegeri, a.Standart)]++);
        summary.level = ['danger', 'warning', 'good'].find(level => summary[level]) || 'unknown';
        return summary;
    }

    /**
     * Put the values that need attention first. The rest goes by name, because the
     * published order differs from point to point.
     */
    function sortBySeverity(analyses) {
        const rank = a => ({ danger: 0, warning: 1 })[evaluate(a.ParametreDegeri, a.Standart)] ?? 2;
        return [...analyses].sort((a, b) => rank(a) - rank(b) ||
            String(a.ParametreAdi).localeCompare(String(b.ParametreAdi), 'tr'));
    }

    return {
        parseValue,
        parseLimit,
        formatLimit,
        evaluate,
        getValueClass,
        summarise,
        sortBySeverity
    };
})();

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Quality;
}
