# IZSU Veri Goruntuleme

Izmir Su ve Kanalizasyon Idaresi (IZSU) acik verilerini goruntuleyen veri görselleştirme uygulamasıdır. Site `https://aft.github.io/izmirsu` adresinden ulaşılabilir.


## Ozellikler

- **Baraj Durumlari**: Guncel doluluk oranlari, su seviyeleri ve kapasite bilgileri
- **Su Uretimi**: Gunluk ve aylik uretim verileri, kaynaklara gore dagilim
- **Su Tuketimi**: Aylara, ilcelere, abone gruplarina ve mahallelere gore faturalanan su
- **Su Kesintileri**: Ariza kaynakli ve planli kesintiler, etkilenen bolgeler
- **Su Kalitesi Analizleri**: Merkez ve cevre ilcelerdeki son analizler, baraj raporlari ve 2009'dan bu yana baraj su kalitesi. Her deger IZSU'nun yayimladigi sinirla karsilastirilir.
- **Baraj ve Kuyular**: Konum bilgileri ve interaktif harita

## Teknik Ozellikler

- **Sifir Backend**: Tamamen istemci tarafinda calisan statik site
- **Akilli Onbellekleme**: localStorage ile API verilerini onbellekler (varsayilan 24 saat)
- **Ayarlanabilir TTL**: Onbellek suresi kullanici tarafindan degistirilebilir


## Kullanilan API'ler

Veriler [Izmir Buyuksehir Belediyesi Acik Veri API](https://acikveriwapi.izmir.bel.tr/docs/#izsu-api) uzerinden saatlik olarak alinir (`src/fetch-izsu-data.js`).

| Endpoint | Aciklama |
|----------|----------|
| `/AcikVeriIzsuApi/DamWaterStatus` | Baraj doluluk oranlari |
| `/AcikVeriIzsuApi/DamWellFacility` | Baraj, kuyu ve tesis listesi |
| `/AcikVeriIzsuApi/WaterProductionDaily` | Gunluk su uretimi |
| `/AcikVeriIzsuApi/WaterProductionMonthly` | Aylik uretim dagilimi |
| `/AcikVeriIzsuApi/Analysis/DistrictPointList` | Ilce olcum noktalari |
| `/AcikVeriIzsuApi/Analysis/AnalysisDistrictResult` | Ilce su analizleri |
| `/AcikVeriIzsuApi/WaterQualityAnalysisReport/WithTypeList` | Baraj su kalitesi |
| `/AcikVeriIzsuApi/WaterQualityAnalysisReport/AnalysisDateList` | Baraj analiz tarihleri |
| `/AcikVeriIzsu/yillik-mahalle-bazli-tuketim-oranlari/{yil}/{ay}` | Mahalle bazli tuketim |

Su kesintileri ve merkez ilcelerin haftalik analizleri API'de yoktur, [izsu.gov.tr](https://www.izsu.gov.tr) sayfalarindan okunur. O sayfalarin yapisi degisirse haftalik analizlerde son alinan veri, kesintilerde hata mesaji gosterilir.

Is akislarini birden fazla bilgisayardaki zamanlanmis gorevler baslatir (`gh workflow run fetch-data.yml`). Veri 45 dakikadan yeniyse calisma atlanir. Yine de calistirmak icin `force` secenegi kullanilir.

Haftada bir toplanip `data/` klasorune yazilan veriler (4 gunden yeniyse atlanir):

| Betik | Dosya |
|-------|-------|
| `src/collect-water-data.js` | `data/history.json` (aylik doluluk) |
| `src/collect-quality-history.js` | `data/quality-history.json` (baraj su kalitesi gecmisi) |
| `src/collect-consumption.js` | `data/consumption.json` (tuketim) |

## Bagimliliklar

- [Chart.js](https://www.chartjs.org/) - Grafik kutuphanesi
- [Leaflet](https://leafletjs.com/) - Harita kutuphanesi
- [JetBrains Mono](https://www.jetbrains.com/lp/mono/) - Yazi tipi

## Lisans

MIT
