# IZSU Data Visualization

A minimalist web application for visualizing Izmir Water and Sewerage Administration (IZSU) open data. Site is at `https://aft.github.io/izmirsu`..


## Features

- **Dam Status**: Current fill rates, water levels and capacity information
- **Water Production**: Daily and monthly production data, distribution by source
- **Water Consumption**: Billed water by month, district, subscriber group and neighborhood
- **Water Outages**: Outages caused by faults and planned work, affected areas
- **Water Quality Analysis**: Latest analyses in the central and outer districts, dam reports, and dam water quality since 2009. Each value is compared with the limit published by IZSU.
- **Dams and Wells**: Location information and interactive map

## Technical Features

- **Zero Backend**: Fully client-side static site
- **Smart Caching**: Caches API data with localStorage (default 24 hours)
- **Configurable TTL**: Cache duration can be changed by user

## APIs Used

Data is fetched hourly from the [Izmir Metropolitan Municipality Open Data API](https://acikveriwapi.izmir.bel.tr/docs/#izsu-api) (`src/fetch-izsu-data.js`).

| Endpoint | Description |
|----------|----------|
| `/AcikVeriIzsuApi/DamWaterStatus` | Dam fill rates |
| `/AcikVeriIzsuApi/DamWellFacility` | Dam, well and facility list |
| `/AcikVeriIzsuApi/WaterProductionDaily` | Daily water production |
| `/AcikVeriIzsuApi/WaterProductionMonthly` | Monthly production distribution |
| `/AcikVeriIzsuApi/Analysis/DistrictPointList` | District measurement points |
| `/AcikVeriIzsuApi/Analysis/AnalysisDistrictResult` | District water analysis |
| `/AcikVeriIzsuApi/WaterQualityAnalysisReport/WithTypeList` | Dam water quality |
| `/AcikVeriIzsuApi/WaterQualityAnalysisReport/AnalysisDateList` | Dam analysis dates |
| `/AcikVeriIzsu/yillik-mahalle-bazli-tuketim-oranlari/{year}/{month}` | Consumption by neighborhood |

Water outages and the weekly analyses of the central districts are not part of the API, so they are read from the pages of [izsu.gov.tr](https://www.izsu.gov.tr). If the structure of those pages changes, the site keeps the last weekly analyses and shows an error message for outages.

The workflows are started by scheduled tasks on more than one computer (`gh workflow run fetch-data.yml`). A run is skipped when the data is less than 45 minutes old; use the `force` option to run it anyway.

Data collected weekly into the `data/` folder (skipped when less than 4 days old):

| Script | File |
|--------|------|
| `src/collect-water-data.js` | `data/history.json` (monthly fill rates) |
| `src/collect-quality-history.js` | `data/quality-history.json` (dam water quality history) |
| `src/collect-consumption.js` | `data/consumption.json` (consumption) |

## Dependencies

- [Chart.js](https://www.chartjs.org/) - Chart library
- [Leaflet](https://leafletjs.com/) - Map library
- [JetBrains Mono](https://www.jetbrains.com/lp/mono/) - Font

## License

MIT
