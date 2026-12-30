/**
 * IZSU Tables Module
 * Handles rendering of outages, analysis, and quality tables
 * Cem Baspinar - MIT License
 */

const Tables = (function() {
    'use strict';

    // View mode preferences
    let analysisViewMode = localStorage.getItem('izsu_analysisViewMode') || 'card';
    let districtViewMode = localStorage.getItem('izsu_districtViewMode') || 'card';
    let damQualityViewMode = localStorage.getItem('izsu_damQualityViewMode') || 'card';

    // Parameters shown on a card before the rest is folded
    const VISIBLE_PARAMS = 8;

    /**
     * Describe the comparison of a value with its limit, for tooltips
     */
    function getLimitTitle(standard, unit) {
        return Quality.parseLimit(standard)
            ? `${I18n.t('quality.limit')}: ${Quality.formatLimit(standard)} ${Utils.translateUnit(unit)}`.trim()
            : I18n.t('quality.noLimit');
    }

    /**
     * Render the parameters of a card, values that need attention first
     * @param {Array} analyses - Items with ParametreAdi, ParametreDegeri, Standart and Birim
     */
    function renderParams(analyses) {
        const rows = Quality.sortBySeverity(analyses).map(a => `
            <div class="analysis-param" title="${Utils.escapeHtml(getLimitTitle(a.Standart, a.Birim))}">
                <span class="param-name">${Utils.escapeHtml(Utils.translateParam(a.ParametreAdi))}</span>
                <span class="param-value ${Quality.getValueClass(a.ParametreDegeri, a.Standart)}">${Utils.escapeHtml(Utils.translateValue(a.ParametreDegeri) || '-')} ${Utils.escapeHtml(Utils.translateUnit(a.Birim))}</span>
            </div>
        `);
        const rest = rows.slice(VISIBLE_PARAMS);

        return `
            <div class="analysis-params">${rows.slice(0, VISIBLE_PARAMS).join('')}</div>
            ${rest.length ? `
                <details class="analysis-more">
                    <summary>${I18n.t('quality.showRest', { n: rest.length })}</summary>
                    <div class="analysis-params">${rest.join('')}</div>
                </details>
            ` : ''}
        `;
    }

    /**
     * Render one parameter as a table cell
     */
    function renderCell(analysis) {
        if (!analysis) return '<td class="text-center" data-value="">-</td>';
        const value = analysis.ParametreDegeri;
        return `<td class="text-center ${Quality.getValueClass(value, analysis.Standart)}" data-value="${Utils.escapeHtml(value || '')}" title="${Utils.escapeHtml(getLimitTitle(analysis.Standart, analysis.Birim))}">${Utils.escapeHtml(Utils.translateValue(value) || '-')}</td>`;
    }

    /**
     * Render how many values of a card are over, close to or within the limit
     */
    function renderSummary(analyses) {
        const summary = Quality.summarise(analyses);
        return `<div class="analysis-summary">${['danger', 'warning', 'good']
            .filter(level => summary[level])
            .map(level => `<span class="value-${level}">${summary[level]} ${I18n.t(`quality.${level}`)}</span>`)
            .join('')}</div>`;
    }

    /**
     * Bring a dam parameter to the shape of the other analyses: treated water, or raw water
     * when that is all there is. Raw water is not drinking water, so it gets no limit.
     */
    function toDamAnalysis(element) {
        const isRaw = !element.IslenmisSu && element.IslenmemisSu;
        return {
            ...element,
            ParametreDegeri: isRaw ? `${element.IslenmemisSu} (${I18n.t('quality.raw')})` : element.IslenmisSu,
            Standart: isRaw ? null : element.Standart
        };
    }

    /**
     * Get the state of an outage. Times are published in Turkish time without an offset.
     * @returns {string} 'active', 'upcoming' or 'ended'
     */
    function getOutageState(outage) {
        const start = Date.parse(`${outage.KesintiTarihi}+03:00`);
        const end = Date.parse(`${outage.ArizaGiderilmeTarihi}+03:00`);
        if (end < Date.now()) return 'ended';
        return start > Date.now() ? 'upcoming' : 'active';
    }

    /**
     * Render outage section
     * @param {Object} data - Application data
     */
    function renderOutageSection(data) {
        const outages = data.outages || [];

        const statsContainer = document.getElementById('outageStats');
        const activeOutages = outages.filter(o => getOutageState(o) === 'active');
        const districts = [...new Set(outages.map(o => o.IlceAdi))];

        statsContainer.innerHTML = `
            <div class="stat-mini">
                <div class="stat-mini-label">${I18n.t('outages.active')}</div>
                <div class="stat-mini-value">${activeOutages.length}</div>
            </div>
            <div class="stat-mini">
                <div class="stat-mini-label">${I18n.t('outages.total')}</div>
                <div class="stat-mini-value">${outages.length}</div>
            </div>
            <div class="stat-mini">
                <div class="stat-mini-label">${I18n.t('outages.districts')}</div>
                <div class="stat-mini-value">${districts.length}</div>
            </div>
        `;

        const districtFilter = document.getElementById('districtFilter');
        districtFilter.innerHTML = `<option value="">${I18n.t('outages.filterAll')}</option>` +
            districts.sort().map(d => `<option value="${Utils.escapeHtml(d)}">${Utils.escapeHtml(d)}</option>`).join('');

        renderOutageList(outages);
        Charts.createOutageDistrictChart(outages);

        // An unreachable source must not look like "no outages"
        if (data.outagesError) {
            statsContainer.innerHTML = '';
            document.getElementById('outageList').innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.outageDataError')}</p></div>`;
        }
    }

    /**
     * Render outage list
     * @param {Array} outages - Outage data
     * @param {string} filterDistrict - Optional district filter
     */
    function renderOutageList(outages, filterDistrict = '') {
        const container = document.getElementById('outageList');
        let filtered = outages || [];

        if (filterDistrict) {
            filtered = filtered.filter(o => o.IlceAdi === filterDistrict);
        }

        if (!filtered.length) {
            container.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.outageNotFound')}</p></div>`;
            return;
        }

        const order = ['active', 'upcoming', 'ended'];
        filtered = [...filtered].sort((a, b) => order.indexOf(getOutageState(a)) - order.indexOf(getOutageState(b)));

        container.innerHTML = filtered.map(outage => {
            const state = getOutageState(outage);
            const neighborhoods = (outage.Mahalleler || '').split(',').map(m => m.trim()).filter(m => m);

            return `
                <div class="outage-card ${state}">
                    <div class="outage-card-header">
                        <div class="outage-location">
                            <span class="outage-district">${Utils.escapeHtml(outage.IlceAdi || I18n.t('dams.unknown'))}</span>
                        </div>
                        <span class="outage-status ${state}">${I18n.t(`outages.state.${state}`)}</span>
                    </div>
                    <div class="outage-meta">
                        <span>${I18n.t('outages.type')}: ${outage.Planli ? `${I18n.t('outages.planned')} - ` : ''}${Utils.escapeHtml(outage.Tip || '-')}</span>
                        ${outage.Birim ? `<span>${I18n.t('outages.unit')}: ${Utils.escapeHtml(outage.Birim)}</span>` : ''}
                        <span>${I18n.t('labels.start')}: ${Utils.formatDateTime(outage.KesintiTarihi)}</span>
                        <span>${I18n.t('outages.expectedEnd')}: ${Utils.formatDateTime(outage.ArizaGiderilmeTarihi)}</span>
                    </div>
                    <div class="outage-description">${Utils.escapeHtml(outage.KesintiSuresi || '')}</div>
                    ${outage.Aciklama ? `<div class="outage-description mt-4">${Utils.escapeHtml(outage.Aciklama)}</div>` : ''}
                    ${neighborhoods.length ? `
                        <div class="outage-neighborhoods">
                            <div class="outage-neighborhoods-label">${I18n.t('labels.affectedNeighborhoods')}:</div>
                            <div class="outage-neighborhoods-list">
                                ${neighborhoods.map(n => `<span class="neighborhood-tag">${Utils.escapeHtml(n)}</span>`).join('')}
                            </div>
                        </div>
                    ` : ''}
                </div>
            `;
        }).join('');
    }

    /**
     * Render analysis section
     * @param {Object} data - Application data
     */
    function renderAnalysisSection(data) {
        renderQualityStats(data);
        renderWeeklyAnalysis(data);
        renderDistrictAnalysis(data);
        renderDamQuality(data);
    }

    /**
     * Render the state of the latest analyses above the tabs
     */
    function renderQualityStats(data) {
        const weekly = (data.weeklyAnalysis?.TumAnalizler || []).filter(p => p.analizSonuclari?.length);
        const districts = (Array.isArray(data.districtAnalysis) ? data.districtAnalysis : [])
            .flatMap(d => (d.Noktalar || []).map(p => ({ ...p, AnalizTarihi: p.AnalizTarihi || d.AnalizTarihi })));
        const total = Quality.summarise([
            ...weekly.flatMap(p => p.analizSonuclari),
            ...districts.flatMap(p => p.NoktaAnalizleri || [])
        ]);
        const latest = dates => Utils.formatDate(dates.filter(Boolean).sort().pop());

        const tile = (label, value, note, valueClass = '') => `
            <div class="stat-mini">
                <div class="stat-mini-label">${label}</div>
                <div class="stat-mini-value ${valueClass}">${value}</div>
                <div class="stat-mini-label">${note}</div>
            </div>
        `;
        // Without data "0 values over the limit" would be false reassurance
        document.getElementById('qualityStats').innerHTML = !weekly.length && !districts.length ? '' : [
            tile(I18n.t('quality.overLimit'), total.danger, I18n.t('quality.ofValues', { n: Utils.formatNumber(total.good + total.warning + total.danger) }), total.danger ? 'value-danger' : 'value-good'),
            tile(I18n.t('quality.nearLimit'), total.warning, I18n.t('quality.nearLimitNote'), total.warning ? 'value-warning' : ''),
            tile(I18n.t('quality.centralPoints'), weekly.length, `${I18n.t('quality.latest')}: ${latest(weekly.map(p => p.analizSonuclari[0].SonucTarihi))}`),
            tile(I18n.t('quality.districtPoints'), districts.length, `${I18n.t('quality.latest')}: ${latest(districts.map(p => p.AnalizTarihi))}`)
        ].join('');
    }

    /**
     * Render weekly analysis
     * @param {Object} data - Application data
     * @param {string} filterParam - Optional parameter filter
     */
    function renderWeeklyAnalysis(data, filterParam = '') {
        const weeklyData = data.weeklyAnalysis;
        const cardContainer = document.getElementById('weeklyAnalysisList');
        const tableContainer = document.getElementById('weeklyAnalysisTable');

        if (data.weeklyAnalysisError) {
            cardContainer.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.weeklyAnalysisError')}<br><span class="text-muted">${Utils.escapeHtml(data.weeklyAnalysisError)}</span><br><button class="btn btn-secondary mt-4" onclick="App.refreshData()">${I18n.t('errors.retry')}</button></p></div>`;
            cardContainer.classList.remove('hidden');
            tableContainer.classList.add('hidden');
            return;
        }

        const getDate = a => a.analizSonuclari?.[0]?.SonucTarihi || '';
        const analyses = [...(Array.isArray(weeklyData) ? weeklyData : (weeklyData?.TumAnalizler || []))]
            .sort((a, b) => getDate(b).localeCompare(getDate(a)));

        if (!analyses.length) {
            cardContainer.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.weeklyAnalysisNotFound')}</p></div>`;
            cardContainer.classList.remove('hidden');
            tableContainer.classList.add('hidden');
            return;
        }

        const allParams = new Set();
        analyses.forEach(a => {
            if (a.analizSonuclari) {
                a.analizSonuclari.forEach(s => allParams.add(s.ParametreAdi));
            }
        });

        const paramFilter = document.getElementById('parameterFilter');
        const currentValue = paramFilter.value;
        paramFilter.innerHTML = `<option value="">${I18n.t('outages.filterAll')}</option>` +
            [...allParams].sort().map(p => `<option value="${Utils.escapeHtml(p)}"${p === currentValue ? ' selected' : ''}>${Utils.escapeHtml(Utils.translateParam(p))}</option>`).join('');

        if (analysisViewMode === 'table') {
            cardContainer.classList.add('hidden');
            tableContainer.classList.remove('hidden');
            renderWeeklyAnalysisTable(analyses, filterParam);
        } else {
            cardContainer.classList.remove('hidden');
            tableContainer.classList.add('hidden');
            renderWeeklyAnalysisCards(analyses, filterParam, cardContainer);
        }
    }

    /**
     * Render weekly analysis as cards
     */
    function renderWeeklyAnalysisCards(analyses, filterParam, container) {
        container.innerHTML = analyses.map(analysis => {
            let results = analysis.analizSonuclari || [];

            if (filterParam) {
                results = results.filter(r => r.ParametreAdi === filterParam);
            }

            if (!results.length) return '';

            const latestDate = results.length ? Utils.formatDate(results[0].SonucTarihi) : '-';

            return `
                <div class="analysis-card">
                    <div class="analysis-card-header">
                        <div class="analysis-card-title">${Utils.escapeHtml(analysis.NoktaTanimi || I18n.t('dams.unknown'))}</div>
                        <div class="analysis-card-date">${latestDate}</div>
                    </div>
                    ${renderSummary(results)}
                    ${renderParams(results)}
                </div>
            `;
        }).filter(html => html).join('');

        if (!container.innerHTML) {
            container.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.noResults')}</p></div>`;
        }
    }

    /**
     * Render weekly analysis as table
     */
    function renderWeeklyAnalysisTable(analyses, filterParam) {
        const container = document.getElementById('weeklyAnalysisTable');

        const allParams = new Set();
        analyses.forEach(a => {
            if (a.analizSonuclari) {
                a.analizSonuclari.forEach(s => {
                    if (!filterParam || s.ParametreAdi === filterParam) {
                        allParams.add(s.ParametreAdi);
                    }
                });
            }
        });

        const params = [...allParams].sort();
        if (!params.length) {
            container.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.noResults')}</p></div>`;
            return;
        }

        container.innerHTML = `
            <table class="data-table sortable-table analysis-table" id="weeklyAnalysisTableData">
                <thead>
                    <tr>
                        <th class="sortable" data-col="0">${I18n.t('labels.point')}</th>
                        <th class="sortable" data-col="1">${I18n.t('analysis.date')}</th>
                        ${params.map((p, i) => `<th class="text-center sortable" data-col="${i + 2}"><span class="th-rotated">${Utils.escapeHtml(Utils.translateParam(p))}</span></th>`).join('')}
                    </tr>
                </thead>
                <tbody>
                    ${analyses.map(analysis => {
                        const results = analysis.analizSonuclari || [];
                        if (!results.length) return '';

                        const latestDate = Utils.formatDate(results[0].SonucTarihi);
                        const rawDate = results[0].SonucTarihi || '';
                        const valueMap = {};
                        results.forEach(r => {
                            valueMap[r.ParametreAdi] = r;
                        });

                        return `
                            <tr>
                                <td data-value="${Utils.escapeHtml(analysis.NoktaTanimi || '')}">${Utils.escapeHtml(analysis.NoktaTanimi || I18n.t('dams.unknown'))}</td>
                                <td data-value="${rawDate}">${latestDate}</td>
                                ${params.map(p => renderCell(valueMap[p])).join('')}
                            </tr>
                        `;
                    }).filter(html => html).join('')}
                </tbody>
            </table>
        `;

        UI.initSortableTable('weeklyAnalysisTableData');
    }

    /**
     * Render district analysis
     * @param {Object} data - Application data
     * @param {string} filterDistrict - Optional district filter
     */
    function renderDistrictAnalysis(data, filterDistrict = '') {
        const districtData = data.districtAnalysis;
        const cardContainer = document.getElementById('districtAnalysisList');
        const tableContainer = document.getElementById('districtAnalysisTable');

        if (data.districtAnalysisError) {
            cardContainer.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.districtAnalysisError')}<br><span class="text-muted">${Utils.escapeHtml(data.districtAnalysisError)}</span><br><button class="btn btn-secondary mt-4" onclick="App.refreshData()">${I18n.t('errors.retry')}</button></p></div>`;
            cardContainer.classList.remove('hidden');
            tableContainer.classList.add('hidden');
            return;
        }

        let districts = Array.isArray(districtData) ? districtData : (districtData?.Ilceler || []);

        if (!districts.length) {
            cardContainer.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.districtAnalysisNotFound')}</p></div>`;
            cardContainer.classList.remove('hidden');
            tableContainer.classList.add('hidden');
            return;
        }

        const districtFilter = document.getElementById('analysisDistrictFilter');
        const currentValue = districtFilter.value;
        districtFilter.innerHTML = `<option value="">${I18n.t('outages.filterAll')}</option>` +
            districts.map(d => `<option value="${Utils.escapeHtml(d.IlceAdi)}"${d.IlceAdi === currentValue ? ' selected' : ''}>${Utils.escapeHtml(d.IlceAdi)}</option>`).join('');

        if (filterDistrict) {
            districts = districts.filter(d => d.IlceAdi === filterDistrict);
        }

        if (districtViewMode === 'table') {
            cardContainer.classList.add('hidden');
            tableContainer.classList.remove('hidden');
            renderDistrictAnalysisTable(districts);
        } else {
            cardContainer.classList.remove('hidden');
            tableContainer.classList.add('hidden');
            renderDistrictAnalysisCards(districts, cardContainer);
        }
    }

    /**
     * Render district analysis as cards
     */
    function renderDistrictAnalysisCards(districts, container) {
        container.innerHTML = districts.map(district => {
            const points = district.Noktalar || [];

            return points.map(point => {
                const analyses = point.NoktaAnalizleri || [];

                return `
                    <div class="analysis-card">
                        <div class="analysis-card-header">
                            <div class="analysis-card-title">${Utils.escapeHtml(district.IlceAdi)} - ${Utils.escapeHtml(point.Adres || I18n.t('dams.unknown'))}</div>
                            <div class="analysis-card-date">${Utils.formatDate(point.AnalizTarihi || district.AnalizTarihi)}</div>
                        </div>
                        ${renderSummary(analyses)}
                        ${renderParams(analyses)}
                    </div>
                `;
            }).join('');
        }).join('');

        if (!container.innerHTML) {
            container.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.noResults')}</p></div>`;
        }
    }

    /**
     * Render district analysis as table
     */
    function renderDistrictAnalysisTable(districts) {
        const container = document.getElementById('districtAnalysisTable');

        const allParams = new Set();
        const rows = [];

        districts.forEach(district => {
            const points = district.Noktalar || [];
            points.forEach(point => {
                const analyses = point.NoktaAnalizleri || [];
                const valueMap = {};
                analyses.forEach(a => {
                    allParams.add(a.ParametreAdi);
                    valueMap[a.ParametreAdi] = a;
                });
                rows.push({
                    district: district.IlceAdi,
                    address: point.Adres,
                    date: point.AnalizTarihi || district.AnalizTarihi,
                    values: valueMap
                });
            });
        });

        const params = [...allParams].sort();
        if (!rows.length) {
            container.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.noResults')}</p></div>`;
            return;
        }

        container.innerHTML = `
            <table class="data-table sortable-table analysis-table" id="districtTable">
                <thead>
                    <tr>
                        <th class="sortable" data-col="0">${I18n.t('outages.district')}</th>
                        <th class="sortable" data-col="1">${I18n.t('analysis.address')}</th>
                        <th class="sortable" data-col="2">${I18n.t('analysis.date')}</th>
                        ${params.map((p, i) => `<th class="text-center sortable" data-col="${i + 3}"><span class="th-rotated">${Utils.escapeHtml(Utils.translateParam(p))}</span></th>`).join('')}
                    </tr>
                </thead>
                <tbody>
                    ${rows.map(row => `
                        <tr>
                            <td data-value="${Utils.escapeHtml(row.district)}">${Utils.escapeHtml(row.district)}</td>
                            <td data-value="${Utils.escapeHtml(row.address || '')}">${Utils.escapeHtml(row.address || '-')}</td>
                            <td data-value="${row.date || ''}">${Utils.formatDate(row.date)}</td>
                            ${params.map(p => renderCell(row.values[p])).join('')}
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;

        UI.initSortableTable('districtTable');
    }

    /**
     * Render dam quality reports
     * @param {Object} data - Application data
     * @param {string} filterDam - Optional dam filter
     */
    function renderDamQuality(data, filterDam = '') {
        const qualityData = data.damQuality;
        const cardContainer = document.getElementById('damQualityList');
        const tableContainer = document.getElementById('damQualityTable');

        if (data.damQualityError) {
            cardContainer.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.damQualityError')}<br><span class="text-muted">${Utils.escapeHtml(data.damQualityError)}</span><br><button class="btn btn-secondary mt-4" onclick="App.refreshData()">${I18n.t('errors.retry')}</button></p></div>`;
            cardContainer.classList.remove('hidden');
            tableContainer.classList.add('hidden');
            return;
        }

        if (!qualityData || !qualityData.BarajAnalizleri) {
            cardContainer.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.damQualityNotFound')}</p></div>`;
            cardContainer.classList.remove('hidden');
            tableContainer.classList.add('hidden');
            return;
        }

        let dams = qualityData.BarajAnalizleri;

        const damFilter = document.getElementById('damQualityFilter');
        const currentValue = damFilter.value;
        damFilter.innerHTML = `<option value="">${I18n.t('outages.filterAll')}</option>` +
            dams.map(d => `<option value="${Utils.escapeHtml(d.BarajAdi)}"${d.BarajAdi === currentValue ? ' selected' : ''}>${Utils.escapeHtml(d.BarajAdi)}</option>`).join('');

        if (filterDam) {
            dams = dams.filter(d => d.BarajAdi === filterDam);
        }

        if (damQualityViewMode === 'table') {
            cardContainer.classList.add('hidden');
            tableContainer.classList.remove('hidden');
            renderDamQualityTable(dams);
        } else {
            cardContainer.classList.remove('hidden');
            tableContainer.classList.add('hidden');
            renderDamQualityCards(dams, cardContainer);
        }
    }

    /**
     * Render dam quality as cards
     */
    function renderDamQualityCards(dams, container) {
        container.innerHTML = dams.map(dam => {
            const analyses = dam.Analizler || [];

            return `
                <div class="analysis-card">
                    <div class="analysis-card-header">
                        <div class="analysis-card-title">${Utils.escapeHtml(dam.BarajAdi || I18n.t('dams.unknown'))}</div>
                        <div class="analysis-card-date">${Utils.formatDate(dam.Tarih)}</div>
                    </div>
                    ${renderSummary(analyses.flatMap(a => a.AnalizElemanlari || []).map(toDamAnalysis))}
                    ${analyses.map(analysis => {
                        const elements = (analysis.AnalizElemanlari || []).map(toDamAnalysis);
                        return `
                            <div class="mb-4">
                                <div class="text-muted" style="font-size: 0.75rem; margin-bottom: 0.5rem;">${Utils.escapeHtml(analysis.AnalizTipAdi || '')}</div>
                                ${renderParams(elements)}
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
        }).join('');

        if (!container.innerHTML) {
            container.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.noResults')}</p></div>`;
        }
    }

    /**
     * Render dam quality as table
     */
    function renderDamQualityTable(dams) {
        const container = document.getElementById('damQualityTable');

        const allParams = new Set();
        const rows = [];

        dams.forEach(dam => {
            const analyses = dam.Analizler || [];
            analyses.forEach(analysis => {
                const valueMap = {};
                (analysis.AnalizElemanlari || []).map(toDamAnalysis).forEach(e => {
                    allParams.add(e.ParametreAdi);
                    valueMap[e.ParametreAdi] = e;
                });
                rows.push({
                    dam: dam.BarajAdi,
                    type: analysis.AnalizTipAdi,
                    date: dam.Tarih,
                    values: valueMap
                });
            });
        });

        const params = [...allParams].sort();
        if (!rows.length) {
            container.innerHTML = `<div class="empty-state"><p class="empty-state-text">${I18n.t('errors.noResults')}</p></div>`;
            return;
        }

        container.innerHTML = `
            <table class="data-table sortable-table analysis-table" id="damQualityTableData">
                <thead>
                    <tr>
                        <th class="sortable" data-col="0">${I18n.t('dams.dam')}</th>
                        <th class="sortable" data-col="1">${I18n.t('labels.analysisType')}</th>
                        <th class="sortable" data-col="2">${I18n.t('analysis.date')}</th>
                        ${params.map((p, i) => `<th class="text-center sortable" data-col="${i + 3}"><span class="th-rotated">${Utils.escapeHtml(Utils.translateParam(p))}</span></th>`).join('')}
                    </tr>
                </thead>
                <tbody>
                    ${rows.map(row => `
                        <tr>
                            <td data-value="${Utils.escapeHtml(row.dam)}">${Utils.escapeHtml(row.dam)}</td>
                            <td data-value="${Utils.escapeHtml(row.type || '')}">${Utils.escapeHtml(row.type || '-')}</td>
                            <td data-value="${row.date || ''}">${Utils.formatDate(row.date)}</td>
                            ${params.map(p => renderCell(row.values[p])).join('')}
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;

        UI.initSortableTable('damQualityTableData');
    }

    /**
     * Set analysis view mode
     * @param {string} mode - View mode: 'card' or 'table'
     */
    function setAnalysisViewMode(mode) {
        analysisViewMode = mode;
        localStorage.setItem('izsu_analysisViewMode', mode);
    }

    /**
     * Set district view mode
     * @param {string} mode - View mode: 'card' or 'table'
     */
    function setDistrictViewMode(mode) {
        districtViewMode = mode;
        localStorage.setItem('izsu_districtViewMode', mode);
    }

    /**
     * Set dam quality view mode
     * @param {string} mode - View mode: 'card' or 'table'
     */
    function setDamQualityViewMode(mode) {
        damQualityViewMode = mode;
        localStorage.setItem('izsu_damQualityViewMode', mode);
    }

    /**
     * Get current view modes
     * @returns {Object} Current view modes
     */
    function getViewModes() {
        return {
            analysisViewMode,
            districtViewMode,
            damQualityViewMode
        };
    }

    return {
        renderOutageSection,
        renderOutageList,
        renderAnalysisSection,
        renderWeeklyAnalysis,
        renderDistrictAnalysis,
        renderDamQuality,
        setAnalysisViewMode,
        setDistrictViewMode,
        setDamQualityViewMode,
        getViewModes
    };
})();

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Tables;
}
