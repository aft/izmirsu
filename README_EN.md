# IZSU Data Visualization

A minimalist web application for visualizing Izmir Water and Sewerage Administration (IZSU) open data. Site is at `https://aft.github.io/izmirsu`..


## Features

- **Dam Status**: Current fill rates, water levels and capacity information
- **Water Production**: Daily and monthly production data, distribution by source
- **Water Outages**: Fault-based outages, affected areas
- **Water Quality Analysis**: Weekly, district-based and dam water quality reports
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

Water outages and weekly water analyses are not part of the new API. Outages are still requested from the old service (`openapi.izmir.bel.tr`); for weekly analyses the last published data is shown.

## Dependencies

- [Chart.js](https://www.chartjs.org/) - Chart library
- [Leaflet](https://leafletjs.com/) - Map library
- [JetBrains Mono](https://www.jetbrains.com/lp/mono/) - Font

## License

MIT
